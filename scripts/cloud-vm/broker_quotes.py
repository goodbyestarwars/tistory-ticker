# -*- coding: utf-8 -*-
"""국내 현재가를 키움에서 받는다 - 2026-12-24 사용자 지시("네이버를 떠나고 싶어" → 현재가부터).

ka10095(관심종목정보)는 한 번에 100종목을 준다. 정규장 값은 KRX 코드, 장외 시간외 가격은 '_NX' 코드,
시장 구분·NXT 대상 여부는 ka10099(하루 한 번), 52주 고저가는 ka10001의 250일 값(종목당 하루 한 번, 뒤에서 채움).
저장 일봉으로 계산하면 수정주가 차이로 일부 종목이 틀렸다(2026-12-24 대조).
호출부(domestic_quotes, market_temp_data)는 실패 시 기존 네이버 조회를 예비로 쓴다.
QUOTE_SOURCE=naver면 키움을 쓰지 않는다(되돌리기 스위치).
"""
import logging
import math
import os
import threading
import time
from datetime import datetime, timedelta, timezone

import kiwoom_client

KST = timezone(timedelta(hours=9))
BATCH = 100            # ka10095 한 요청 상한(150은 거절됨, 2026-12-24 실측)
MIN_GAP_SEC = 0.25
PATH = '/api/dostk/stkinfo'
LOGGER = logging.getLogger('broker_quotes')

_gap_lock = threading.Lock()
_last_call = [0.0]
_listing_lock = threading.Lock()
_listing = {'day': '', 'rows': {}, 'stocks': set()}
STOCK_MARKET_CODES = {'0', '2', '4', '6', '10'}   # ka10099 marketCode: 거래소·인프라·뮤추얼펀드·리츠·코스닥(ETF·ETN 제외)
_range_lock = threading.Lock()
_ranges = {}          # 코드 → (받은 날짜, 최고, 최저)
_floats = {}   # 코드: (날짜, 유통주식수 천주, 유통비율 %)
_range_queue = {}     # 코드 → 요청 날짜
_range_worker = [False]


def available():
    return (os.environ.get('QUOTE_SOURCE', '').strip().lower() != 'naver'
            and bool(os.environ.get('KIWOOM_APPKEY')) and bool(os.environ.get('KIWOOM_SECRETKEY')))


def _token():
    return kiwoom_client.get_token(os.environ['KIWOOM_APPKEY'], os.environ['KIWOOM_SECRETKEY'])


def _wait():
    with _gap_lock:
        wait = MIN_GAP_SEC - (time.monotonic() - _last_call[0])
        if wait > 0:
            time.sleep(wait)
        _last_call[0] = time.monotonic()


def _call(codes):
    for attempt in (1, 2):
        _wait()
        payload = kiwoom_client.call_tr(_token(), 'ka10095', PATH, {'stk_cd': '|'.join(codes)})
        if str(payload.get('return_code')) == '0':
            return payload.get('atn_stk_infr') or []
        if attempt == 1 and (kiwoom_client.is_token_invalid(payload)
                             or kiwoom_client.is_rate_limited(None, payload)):
            time.sleep(1)
            continue
        raise RuntimeError('ka10095 응답 오류 %s: %s' % (payload.get('return_code'), payload.get('return_msg')))


def _number(value):
    try:
        result = float(str(value).replace(',', ''))
    except (TypeError, ValueError):
        return None
    return result if math.isfinite(result) else None


def base_row(raw):
    """응답 한 행 → 기존 시세 행. 가격의 +/- 부호는 방향 표시라 떼고, 값이 없으면 None."""
    code = str(raw.get('stk_cd') or '').split('_')[0]
    price = abs(_number(raw.get('cur_prc')) or 0)
    if not code or not price:
        return None
    return {'code': code, 'name': raw.get('stk_nm'), 'price': price,
            'change': _number(raw.get('pred_pre')) or 0.0,
            'changeRate': _number(raw.get('flu_rt')) or 0.0,
            'volume': _number(raw.get('trde_qty')) or 0.0}


def _raw(codes):
    out = []
    for start in range(0, len(codes), BATCH):
        out.extend(_call(codes[start:start + BATCH]))
    return out


def fetch_basic(codes):
    """정규장 기준 현재가/등락/거래량(증시온도용)."""
    return [row for row in (base_row(raw) for raw in _raw(list(codes))) if row]


def fetch_market_caps(codes):
    """{코드: 시가총액(억원)} - 현재가 × 상장주식수(stkcnt, 천주). 값이 없는 종목은 넣지 않는다."""
    caps = {}
    for raw in _raw(list(codes)):
        row = base_row(raw)
        shares = _number(raw.get('stkcnt'))
        if row and shares and shares > 0:
            caps[row['code']] = round(row['price'] * shares / 100000)
    return caps


def listing():
    """{코드: (시장, NXT 대상)} - 하루 한 번 받는다. 실패하면 직전 값을 그대로 쓴다."""
    today = datetime.now(KST).strftime('%Y%m%d')
    with _listing_lock:
        if _listing['day'] == today:
            return _listing['rows']
        try:
            rows, stocks = {}, set()
            for market_type, market in (('0', 'KOSPI'), ('10', 'KOSDAQ')):
                _wait()
                for page in kiwoom_client.call_tr_pages(_token(), 'ka10099', PATH, {'mrkt_tp': market_type},
                                                        max_pages=10, gap_sec=1.0):
                    for item in page.get('list') or []:
                        rows[str(item.get('code'))] = (market, item.get('nxtEnable') == 'Y')
                        if str(item.get('marketCode')) in STOCK_MARKET_CODES:
                            stocks.add(str(item.get('code')))
            if rows:
                _listing.update(day=today, rows=rows, stocks=stocks)
        except Exception:
            LOGGER.warning('ka10099 listing failed', exc_info=True)
        return _listing['rows']


def listed_stocks():
    """ETF·ETN을 뺀 상장 종목 코드. listing()과 같은 하루 한 번 자료다."""
    listing()
    return _listing['stocks']


def _fill_ranges():
    """ka10001은 한 종목씩이라 요청 밖에서 채운다. 다음 갱신부터 화면에 실린다."""
    while True:
        with _range_lock:
            if not _range_queue:
                _range_worker[0] = False
                return
            code = next(iter(_range_queue))
            day = _range_queue.pop(code)
        try:
            _wait()
            payload = kiwoom_client.call_tr(_token(), 'ka10001', PATH, {'stk_cd': code})
            if str(payload.get('return_code')) != '0':
                continue   # 다음 요청 때 다시 줄에 선다
            high = abs(_number(payload.get('250hgst')) or 0)
            low = abs(_number(payload.get('250lwst')) or 0)
            with _range_lock:
                _ranges[code] = (day, high, low)
        except Exception:
            LOGGER.warning('ka10001 52-week range failed: %s', code, exc_info=True)


def share_float(code, now):
    """(유통주식수 천주, 유통비율 %) - KIS 현재가에는 없어 키움 ka10001 값을 종목당 하루 한 번 받는다.

    우선주·ETF처럼 키움도 주지 않는 종목은 (None, None). 호출 실패는 저장하지 않아 다음 조회 때 다시 시도한다.
    """
    day = now.strftime('%Y%m%d')
    cached = _floats.get(code)
    if cached and cached[0] == day:
        return cached[1:]
    _wait()
    payload = kiwoom_client.call_tr(_token(), 'ka10001', PATH, {'stk_cd': code})
    if str(payload.get('return_code')) != '0':
        raise RuntimeError('ka10001 return_code=%s' % payload.get('return_code'))
    shares, ratio = _number(payload.get('dstr_stk')) or None, _number(payload.get('dstr_rt')) or None
    _floats[code] = (day, shares, ratio)
    return shares, ratio


def week52(codes, now):
    """{코드: (최고, 최저)} - 키움 250일 최고/최저를 하루 한 번 받아 둔다. 아직 없으면 빠진다(화면 '-')."""
    day = now.strftime('%Y%m%d')
    found = {}
    with _range_lock:
        for code in codes:
            cached = _ranges.get(code)
            if cached and cached[0] == day:
                found[code] = cached[1:]
            else:
                _range_queue[code] = day
        start = bool(_range_queue) and not _range_worker[0]
        if start:
            _range_worker[0] = True
    if start:
        threading.Thread(target=_fill_ranges, name='kiwoom-52week', daemon=True).start()
    return found


def apply_extended(row, raw, now):
    """NXT 프리·애프터 체결이 있으면 정규장 값 위에 덮는다(실제 체결 시각·구분 보존)."""
    over = base_row(raw)
    day, clock = str(raw.get('dt') or ''), str(raw.get('cntr_tm') or '')
    if not over or not over['volume'] or len(day) != 8 or len(clock) != 6:
        return
    if '080000' <= clock < '090000':
        phase = 'pre'
    elif clock >= '153000':
        phase = 'post'
    else:
        return
    hm = now.hour * 100 + now.minute
    active = (now.weekday() < 5 and day == now.strftime('%Y%m%d')
              and ((phase == 'pre' and 800 <= hm < 900) or (phase == 'post' and 1530 <= hm < 2000)))
    row.update(price=over['price'], change=over['change'], changeRate=over['changeRate'],
               price_session=phase, market_state=phase if active else 'closed',
               quote_time='%s-%s-%sT%s:%s:%s+09:00' % (
                   day[:4], day[4:6], day[6:], clock[:2], clock[2:4], clock[4:]))


def regular_day(raw, now):
    """정규장 중 오늘 체결이 있는 종목의 {'dayOpen','dayHigh','dayLow'}. 하나라도 없거나 전날 값이면 빈 dict."""
    values = [abs(_number(raw.get(k)) or 0) for k in ('open_pric', 'high_pric', 'low_pric')]
    regular = now.weekday() < 5 and 900 <= now.hour * 100 + now.minute < 1530
    if not regular or str(raw.get('dt') or '') != now.strftime('%Y%m%d') or not all(values):
        return {}
    return dict(zip(('dayOpen', 'dayHigh', 'dayLow'), values))


def fetch_screen(codes, now, ranges=True):
    """화면용 시세(domestic_quotes.parse와 같은 모양). ranges=False면 종목당 한 번씩 부르는 52주 값을 뺀다."""
    codes = list(codes)
    raws = _raw(codes)
    info = listing()
    ranges = week52([str(raw.get('stk_cd')) for raw in raws if raw.get('stk_cd')], now) if ranges else {}
    regular = now.weekday() < 5 and 900 <= now.hour * 100 + now.minute < 1530
    rows = []
    for raw in raws:
        row = base_row(raw)
        if not row:
            continue
        row.update(market=info.get(row['code'], ('', False))[0], time=now.strftime('%H:%M:%S'),
                   market_state='regular' if regular else 'closed', quote_time=None)
        amount = _number(raw.get('trde_prica'))   # 백만원
        if amount and amount > 0:
            row['tradeAmount'] = amount * 1000000
        high, low = ranges.get(row['code'], (None, None))
        today_high = abs(_number(raw.get('high_pric')) or 0)
        today_low = abs(_number(raw.get('low_pric')) or 0)
        if high:
            row['week52High'] = max(high, today_high)
        if low:
            row['week52Low'] = min(low, today_low) if today_low else low
        row.update(regular_day(raw, now))         # 2027-01-01 하락 채널 돌파 장중 판정용
        shares = _number(raw.get('stkcnt'))       # 천주
        if shares and shares > 0:
            row['listedShares'] = int(shares * 1000)
        rows.append(row)
    if not regular:
        targets = [row['code'] + '_NX' for row in rows if info.get(row['code'], ('', False))[1]]
        if targets:
            by_code = {row['code']: row for row in rows}
            for raw in _raw(targets):
                row = by_code.get(str(raw.get('stk_cd') or '').split('_')[0])
                if row:
                    apply_extended(row, raw, now)
    for row in rows:
        if row.get('listedShares'):
            row['marketCap'] = row['price'] * row['listedShares']
    return rows
