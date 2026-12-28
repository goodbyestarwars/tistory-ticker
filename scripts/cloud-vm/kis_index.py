# -*- coding: utf-8 -*-
"""국내 지수·주간선물을 KIS에서 받는다 - 2026-12-24 사용자 지시("지수 선물도 가능하면 옮겨").

기존 kis_client 조회 함수를 그대로 쓰고 domestic_futures가 쓰던 모양으로만 바꾼다. 네이버 주간선물은
약 20분 늦었지만 KIS는 실시간이다(2026-12-24 대조). 호출부는 실패하면 네이버를 예비로 쓴다.
QUOTE_SOURCE=naver면 쓰지 않는다. 지수 분봉과 원/달러는 여기서 다루지 않는다.
"""
import os
import time
from datetime import date, datetime, timedelta, timezone

import kis_client
from market_calendar import is_kr_trading_day

KST = timezone(timedelta(hours=9))
INDEX_CODES = {'KOSPI': '0001', 'KOSDAQ': '1001', 'KPI200': '2001'}
FUTURES_NAME = 'FUT'
FUTURES_CODE = '101000'          # 지수선물 최근월(응답 종목명으로 F 202703 확인, 2026-12-24)
INDEX_SESSION = ('0900', '1530')
FUTURES_SESSION = ('0845', '1545')
MINUTE_PAGES = 5                 # 1쪽 약 100분


def available():
    return (os.environ.get('QUOTE_SOURCE', '').strip().lower() != 'naver'
            and bool(os.environ.get('KIS_APPKEY')) and bool(os.environ.get('KIS_APPSECRET')))


def supports(code):
    return code == FUTURES_NAME or code in INDEX_CODES


def _auth():
    key, secret = os.environ['KIS_APPKEY'], os.environ['KIS_APPSECRET']
    return kis_client.get_token(key, secret), key, secret


def _number(value):
    try:
        return float(str(value).replace(',', ''))
    except (TypeError, ValueError):
        return None


def _signed(value, sign):
    number = _number(value)
    if number is None:
        return None
    return -abs(number) if str(sign) in ('4', '5') else number


def _quote(price, change, rate, high, low, opening, traded_at, is_open):
    if price is None or price <= 0 or change is None or rate is None or not high or not low:
        return None
    return {'price': price, 'change': change, 'change_rate': rate, 'high': high, 'low': low,
            'open': opening, 'traded_at': traded_at, 'market_status': 'OPEN' if is_open else 'CLOSE'}


def index_clock(now):
    """지수 응답에는 시각이 없다. 장중이면 지금, 아니면 직전 거래일 마감 시각."""
    start, end = INDEX_SESSION
    hm = now.strftime('%H%M')
    if is_kr_trading_day(now) and hm >= start:
        if hm < end:
            return now.isoformat(timespec='seconds'), True
        day = now
    else:
        day = now - timedelta(days=1)
        for _ in range(20):
            if is_kr_trading_day(day):
                break
            day -= timedelta(days=1)
    return day.replace(hour=15, minute=30, second=0, microsecond=0).isoformat(), False


def _index_quote(code, now):
    token, key, secret = _auth()
    raw = kis_client.fetch_index_price(token, key, secret, INDEX_CODES[code]) or {}
    sign = raw.get('prdy_vrss_sign')
    traded_at, is_open = index_clock(now)
    return _quote(_number(raw.get('bstp_nmix_prpr')), _signed(raw.get('bstp_nmix_prdy_vrss'), sign),
                  _signed(raw.get('bstp_nmix_prdy_ctrt'), sign), _number(raw.get('bstp_nmix_hgpr')),
                  _number(raw.get('bstp_nmix_lwpr')), _number(raw.get('bstp_nmix_oprc')), traded_at, is_open)


def _bar_time(row):
    try:
        return datetime.strptime(str(row['stck_bsop_date']) + str(row['stck_cntg_hour']).zfill(6),
                                 '%Y%m%d%H%M%S').replace(tzinfo=KST)
    except (KeyError, ValueError):
        return None


def _minute_page(now_day, hour):
    token, key, secret = _auth()
    return kis_client.fetch_time_chart(token, key, secret, 'F', FUTURES_CODE, now_day, hour, '60')


def _futures_quote(now):
    head, rows = _minute_page(now.strftime('%Y%m%d'), min(now.strftime('%H%M%S'), '235959'))
    moment = next((m for m in (_bar_time(r) for r in rows) if m), None)
    if not moment:
        return None
    start, end = FUTURES_SESSION
    is_open = (moment.date() == now.date() and is_kr_trading_day(now)
               and start <= now.strftime('%H%M') < end)
    sign = head.get('prdy_vrss_sign')
    return _quote(_number(head.get('futs_prpr')), _signed(head.get('futs_prdy_vrss'), sign),
                  _signed(head.get('futs_prdy_ctrt'), sign), _number(head.get('futs_hgpr')),
                  _number(head.get('futs_lwpr')), _number(head.get('futs_oprc')),
                  moment.isoformat(), is_open)


def realtime(code, now=None):
    now = (now or datetime.now(KST)).astimezone(KST)
    return _futures_quote(now) if code == FUTURES_NAME else _index_quote(code, now)


def _expiry(year, month):
    """그 달 둘째 목요일."""
    first = date(year, month, 1)
    return first + timedelta(days=(3 - first.weekday()) % 7 + 7)


def contract_code(today):
    """최근월물 실제 코드(2027년 3월물 = A01703). 일봉은 101000으로 물으면 당일 1개만 온다(2026-12-24 실측)."""
    year, month = today.year, ((today.month - 1) // 3 + 1) * 3
    if _expiry(year, month) < today:
        year, month = (year + 1, 3) if month == 12 else (year, month + 3)
    return 'A01%d%02d' % (year % 10, month)


def previous_expiry(today):
    """직전 지수선물 만기일(3·6·9·12월 둘째 목요일). 이 날 뒤의 일봉만 지금 최근월과 같은 종목이다."""
    for back in range(0, 3):
        year, month = today.year, today.month - (today.month % 3) - 3 * back
        while month <= 0:
            year, month = year - 1, month + 12
        expiry = _expiry(year, month)
        if expiry < today:
            return expiry
    raise ValueError('만기일 계산 실패: %s' % today)


def _rows(raw_rows, fields):
    out = {}
    for row in raw_rows:
        day = str(row.get('stck_bsop_date') or '')
        values = [_number(row.get(name)) for name in fields]
        if len(day) == 8 and all(v and v > 0 for v in values):
            out[day] = dict(zip(('open', 'high', 'low', 'close'), values), date=day)
    return [out[day] for day in sorted(out)]


def _without_preopen_bar(rows, session, now):
    """개장 전 KIS는 오늘 날짜 봉을 직전 종가로 채워 준다(2026-12-28 08시대 실측). 아직 없는 거래라 뺀다."""
    if now.strftime('%H%M') >= session[0]:
        return rows
    today = now.strftime('%Y%m%d')
    return [row for row in rows if row['date'] < today]


def daily(code, date1, date2, today=None, now=None):
    now = (now or datetime.now(KST)).astimezone(KST)
    token, key, secret = _auth()
    if code == FUTURES_NAME:
        today = today or now.date()
        _, raw = kis_client.fetch_period_chart(token, key, secret, 'F', contract_code(today), date1, date2)
        rows = _rows(raw, ('futs_oprc', 'futs_hgpr', 'futs_lwpr', 'futs_prpr'))
        since = previous_expiry(today).strftime('%Y%m%d')
        return _without_preopen_bar([row for row in rows if row['date'] > since], FUTURES_SESSION, now)
    _, raw = kis_client.fetch_index_period_chart(token, key, secret, INDEX_CODES[code], date1, date2)
    rows = _rows(raw, ('bstp_nmix_oprc', 'bstp_nmix_hgpr', 'bstp_nmix_lwpr', 'bstp_nmix_prpr'))
    return _without_preopen_bar(rows, INDEX_SESSION, now)


def futures_minutes(now=None, sleep=time.sleep):
    """오늘 주간선물 1분봉. 개장 시각까지 거슬러 받는다."""
    now = (now or datetime.now(KST)).astimezone(KST)
    today, hour = now.strftime('%Y%m%d'), now.strftime('%H%M%S')
    bars = {}
    for page in range(MINUTE_PAGES):
        _, raw = _minute_page(today, hour)
        found = []
        for row in raw:
            moment = _bar_time(row)
            values = [_number(row.get(n)) for n in ('futs_oprc', 'futs_hgpr', 'futs_lwpr', 'futs_prpr')]
            if not moment or moment.strftime('%Y%m%d') != today or not all(v and v > 0 for v in values):
                continue
            found.append(moment)
            bars[int(moment.timestamp())] = dict(zip(('open', 'high', 'low', 'close'), values),
                                                 ts=int(moment.timestamp()))
        if not found or min(found).strftime('%H%M') <= FUTURES_SESSION[0]:
            break
        hour = (min(found) - timedelta(minutes=1)).strftime('%H%M%S')
        sleep(0.2)
    return [bars[ts] for ts in sorted(bars)]
