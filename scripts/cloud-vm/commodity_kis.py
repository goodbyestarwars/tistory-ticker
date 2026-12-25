# -*- coding: utf-8 -*-
"""검증된 ICE 브렌트유 시세. KIS 상품 마스터로 근월물을 확인한다."""

import io
import json
import logging
import os
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from datetime import datetime, timedelta, timezone

import kis_client

log = logging.getLogger(__name__)
MASTER_URL = 'https://new.real.download.dws.co.kr/common/master/ffcode.mst.zip'
KST = timezone(timedelta(hours=9))
_master = {'code': None, 'checked': 0}


def front_brent_code():
    """공식 ffcode.mst의 ICE BRN 최근월물 플래그를 따른다."""
    if _master['code'] and time.time() - _master['checked'] < 12 * 3600:
        return _master['code']
    request = urllib.request.Request(MASTER_URL, headers={'User-Agent': '9Pay-market-indicators/1.0'})
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            archive = response.read(3_000_000)
        with zipfile.ZipFile(io.BytesIO(archive)) as zipped:
            lines = zipped.read('ffcode.mst').decode('cp949').splitlines()
        candidates = []
        for line in lines:
            code = line[:32].strip()
            exchange = line[-92:-82].strip()
            name = line[82:107].strip()
            recent = line[-6:-5]
            if exchange == 'ICE' and code.startswith('BRN') and not code.startswith('BRNT') and recent == '1' and name.startswith('Brent Crude-'):
                candidates.append(code)
        if len(candidates) != 1:
            raise ValueError('ICE Brent recent-month contract count: %s' % len(candidates))
        _master.update(code=candidates[0], checked=time.time())
        return candidates[0]
    except Exception:
        log.exception('KIS Brent master unavailable')
        return _master['code']


# 2026-12-22: 네이버 선물 실시간 응답이 12-17부터 비어 CME 지수선물이 멈췄다. 브렌트와 같은 KIS 해외선물 현재가(HHDFC55010000)로
# 나스닥100·S&P500·다우 근월물을 받는다. 근월물 코드는 공식 ffcode.mst(거래소 CME, 최근월 플래그)로 확인한다.
CME_FRONT = {
    'NASDAQ100': ('NQ', 'E-mini Nasdaq100-'),
    'SP500': ('ES', 'E-mini S&P500-'),
    'DOW': ('YM', 'Mini Dow($5)-'),
    # 2026-12-22: WTI는 일반 CL이 HTTP 500이라 1/10 크기 마이크로 WTI(MCL, 가격 동일)를 쓴다(운영 계정 실측).
    'WTI': ('MCL', 'Micro Crude Oil-'),
    # 2026-12-23: 금도 같은 방식(마이크로 금 MGC, 가격 동일).
    'GOLD': ('MGC', 'Micro Gold-'),
}
_INDEX_KEYS = ('NASDAQ100', 'SP500', 'DOW')
_cme_master = {'codes': {}, 'checked': 0}
_gold_retry_after = [0.0]   # KIS가 금(COMEX)을 거절하면(EGW00203 확인) 6시간 동안 다시 묻지 않는다.
_cme_denied_until = [0.0]   # 지수선물용. WTI는 거래소 시세 권한이 달라 지수 거절의 영향을 받지 않는다.


def parse_cme_front_codes(lines):
    """ffcode.mst 줄에서 CME 지수선물 근월물 코드를 키별로 하나씩 고른다(후보가 하나가 아니면 그 키는 제외)."""
    found = {key: [] for key in CME_FRONT}
    for line in lines:
        code = line[:32].strip()
        exchange = line[-92:-82].strip()
        name = line[82:107].strip()
        if exchange != 'CME' or line[-6:-5] != '1':
            continue
        for key, (prefix, name_prefix) in CME_FRONT.items():
            if code.startswith(prefix) and name.startswith(name_prefix):
                found[key].append(code)
    return {key: codes[0] for key, codes in found.items() if len(codes) == 1}


def front_cme_codes():
    if _cme_master['codes'] and time.time() - _cme_master['checked'] < 12 * 3600:
        return _cme_master['codes']
    request = urllib.request.Request(MASTER_URL, headers={'User-Agent': '9Pay-market-indicators/1.0'})
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            archive = response.read(3_000_000)
        with zipfile.ZipFile(io.BytesIO(archive)) as zipped:
            lines = zipped.read('ffcode.mst').decode('cp949').splitlines()
        codes = parse_cme_front_codes(lines)
        if codes:
            _cme_master.update(codes=codes, checked=time.time())
        return codes or _cme_master['codes']
    except Exception:
        log.exception('KIS CME master unavailable')
        return _cme_master['codes']


def fetch_cme_quote(key):
    """CME 지수선물(NASDAQ100·SP500·DOW) KIS 현재가. 못 받으면 None(호출부가 다른 경로를 쓴다)."""
    # 계정이 CME(CBOT 서브거래소) 시세를 신청하지 않으면(EGW00552) 매 주기 같은 거절을 반복하므로 6시간 건너뛴다.
    if key in _INDEX_KEYS and time.time() < _cme_denied_until[0]:
        return None
    if key == 'GOLD' and time.time() < _gold_retry_after[0]:
        return None
    code = front_cme_codes().get(key)
    if not code:
        return None
    # 진단용(2026-12-22): 권한 없음·시세 지연·필드 불일치를 구분해 남긴다. 값·키·토큰은 남기지 않는다.
    why = []
    try:
        quote = fetch_price(code, exchange='CME', why=why)
    except Exception as exc:
        if 'EGW00552' in str(exc) and key in _INDEX_KEYS:
            _cme_denied_until[0] = time.time() + 6 * 3600
        if key == 'GOLD':
            _gold_retry_after[0] = time.time() + 6 * 3600
        log.warning('KIS CME quote unavailable: %s code=%s error=%s', key, code, exc)
        return None
    if not quote:
        log.warning('KIS CME quote rejected: %s code=%s reason=%s', key, code, '; '.join(why) or 'empty response')
    elif key == 'WTI':
        # KIS는 원유 가격을 100배 정수로 준다(8406 = 84.06달러). 범위를 벗어나면 단위가 바뀐 것으로 보고 버린다.
        quote = dict(quote, **{k: quote[k] / 100 for k in ('price', 'change', 'high', 'low')})
        if not 10 <= quote['price'] <= 500:
            log.warning('KIS WTI quote rejected: unexpected scale price=%s', quote['price'])
            return None
    elif key == 'GOLD':
        # 배율을 확정할 문서가 없어 온스당 1,000~10,000달러에 들어오는 10의 배수를 고른다(구간이 한 자릿수 폭이라 하나뿐).
        divisor = 1
        while quote['price'] / divisor >= 10000:
            divisor *= 10
        quote = dict(quote, **{k: quote[k] / divisor for k in ('price', 'change', 'high', 'low')})
        if quote['price'] < 1000:
            log.warning('KIS gold quote rejected: unexpected scale price=%s', quote['price'])
            return None
    return quote


def _request(path, tr_id, params):
    key = os.environ.get('KIS_APPKEY', '').strip()
    secret = os.environ.get('KIS_APPSECRET', '').strip()
    if not key or not secret:
        return None

    def call(token):
        url = kis_client.BASE_URL + path + '?' + urllib.parse.urlencode(params)
        request = urllib.request.Request(url, headers={
            'authorization': 'Bearer ' + token, 'appkey': key, 'appsecret': secret,
            'tr_id': tr_id, 'content-type': 'application/json; charset=utf-8',
        })
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                data = json.load(response)
        except urllib.error.HTTPError as error:
            # KIS 권한 실패 응답이 JSON이 아닌 형태로 올 수 있다. 비밀값은 로그에 남기지 않는다.
            # 2026-12-22: 응답 본문의 오류 코드·메시지(msg_cd/msg1)만 덧붙인다(권한 없음 등 원인 구분). 키·토큰은 응답에 없다.
            detail = ''
            try:
                body = json.loads(error.read().decode('utf-8', 'replace'))
                detail = ' %s %s' % (str(body.get('msg_cd') or '')[:20], str(body.get('msg1') or '')[:80])
            except Exception:
                pass
            raise RuntimeError('KIS Brent HTTP %s%s' % (error.code, detail)) from None
        if data.get('rt_cd') != '0':
            raise RuntimeError('KIS Brent API %s' % data.get('msg_cd'))
        return data

    token = kis_client.get_token(key, secret)
    return kis_client._with_token_retry(call, token, key, secret)


def fetch_price(code, exchange='ICE', why=None):
    data = _request('/uapi/overseas-futureoption/v1/quotations/inquire-price',
                    'HHDFC55010000', {'SRS_CD': code})
    row = (data or {}).get('output1') or {}
    if isinstance(row, list):
        row = row[0] if row else {}
    try:
        observed = datetime.strptime(str(row['proc_date']) + str(row['proc_time']), '%Y%m%d%H%M%S').replace(tzinfo=KST)
        if not 0 <= (datetime.now(KST) - observed).total_seconds() <= 20 * 60:
            if why is not None:
                why.append('stale_quote age_sec=%d' % (datetime.now(KST) - observed).total_seconds())
            return None
        price = float(row['last_price'])
        change_rate = float(row['prev_diff_rate'])
        change = price - float(row['prev_price'])
        high = float(row['high_price'])
        low = float(row['low_price'])
        if price <= 0 or high < low or row.get('exch_cd') != exchange:
            if why is not None:
                why.append('invalid_fields exch_cd=%s' % row.get('exch_cd'))
            return None
    except (KeyError, TypeError, ValueError) as exc:
        if why is not None:
            why.append('missing_or_bad_field %s rows=%d keys=%s' % (type(exc).__name__, len(row), ','.join(sorted(row))[:120]))
        return None
    return {'price': price, 'change': change, 'change_rate': change_rate,
            'high': high, 'low': low, 'observed_at': observed.astimezone(timezone.utc).isoformat()}




# ICE 브렌트 전일 휴장(현지 날짜). 전날 장이 일찍 끝나고 당일은 열리지 않는다. 그 사이 마지막 시세는 '지연'이 아니라 '휴장'이다(2026-12-25).
ICE_BRENT_HOLIDAYS = ('2026-12-25', '2027-01-01', '2027-03-26')


def _ice_holiday(now_utc):
    """전날 18:00 UTC(조기 마감) ~ 당일 23:00 UTC. 금요일 휴장이면 이어서 주말 휴장으로 넘어간다."""
    for text in ICE_BRENT_HOLIDAYS:
        day = datetime.strptime(text, '%Y-%m-%d').replace(tzinfo=timezone.utc)
        if day - timedelta(hours=6) <= now_utc < day + timedelta(hours=23):
            return True
    return False


def public_brent_snapshot(quote, chart=None, now=None, weekend_closed=None):
    """Show a verified last quote/settlement during the futures weekend, never as live.

    ICE Brent prices stop ticking over the weekend. The 20-minute live freshness
    gate still applies while trading; a closed-market value is explicitly marked
    as a last known quote or an actual KIS daily close, never synthesized.
    """
    import math
    import market_clock

    now = now or datetime.now(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    now = now.astimezone(timezone.utc)
    if weekend_closed is None:
        weekend_closed = market_clock.us_futures_weekend_closed(now.astimezone(KST))

    fields = ('price', 'change', 'change_rate', 'high', 'low')
    out = {k: None for k in fields}
    out.update(updated_at=(quote or {}).get('updated_at'), stale=True,
               market_closed=False, quote_status='missing', price_kind=None,
               asof_date=None)

    def positive(value):
        try:
            n = float(value)
            return math.isfinite(n) and n > 0
        except (ValueError, TypeError):
            return False

    stamp = None
    if quote and quote.get('updated_at'):
        try:
            stamp = datetime.fromisoformat(str(quote['updated_at']).replace('Z', '+00:00'))
            if stamp.tzinfo is None:
                stamp = stamp.replace(tzinfo=timezone.utc)
            stamp = stamp.astimezone(timezone.utc)
        except (TypeError, ValueError, OverflowError):
            pass
    age = (now - stamp).total_seconds() if stamp else None
    valid_quote = bool(quote and positive(quote.get('price')) and age is not None
                       and -300 <= age <= 96 * 3600)
    # 휴장 전날 마감 직전까지 들어온 값은 실시간으로 두고, 20분 넘게 멈춘 뒤에만 휴장으로 본다.
    if _ice_holiday(now) and not (valid_quote and age <= 20 * 60):
        weekend_closed = True

    if valid_quote and age <= 20 * 60 and not weekend_closed:
        out.update({k: quote.get(k) for k in fields})
        out.update(stale=False, quote_status='live',
                   asof_date=stamp.astimezone(KST).strftime('%Y-%m-%d'))
        return out

    if weekend_closed:
        if valid_quote:
            out.update({k: quote.get(k) for k in fields})
            out.update(stale=False, market_closed=True, quote_status='closed',
                       price_kind='last_quote',
                       asof_date=stamp.astimezone(KST).strftime('%Y-%m-%d'))
            return out

        # KIS has an actual dated daily settlement but no usable quote.
        # The quote time must remain unknown (do not invent an intraday time).
        for bar in reversed(chart or []):
            date_text = str(bar.get('date') or '').replace('-', '')
            try:
                trade_day = datetime.strptime(date_text, '%Y%m%d').date()
            except ValueError:
                continue
            days_old = (now.astimezone(KST).date() - trade_day).days
            if not (0 <= days_old <= 4 and positive(bar.get('close'))):
                continue
            out.update(price=float(bar['close']), updated_at=None, stale=False,
                       market_closed=True, quote_status='closed',
                       price_kind='daily_close', asof_date=trade_day.isoformat())
            return out

    out['quote_status'] = 'delayed' if quote else 'missing'
    return out

def fetch_daily(code, count=40):
    data = _request('/uapi/overseas-futureoption/v1/quotations/daily-ccnl',
                    'HHDFC55020100', {'SRS_CD': code, 'EXCH_CD': 'ICE',
                    'START_DATE_TIME': '', 'CLOSE_DATE_TIME': datetime.now(KST).strftime('%Y%m%d'),
                    'QRY_TP': 'Q', 'QRY_CNT': str(min(count, 40)), 'QRY_GAP': '', 'INDEX_KEY': ''})
    rows = []
    for row in (data or {}).get('output2') or []:
        try:
            item = {'date': row['data_date'], 'open': float(row['open_price']),
                    'high': float(row['high_price']), 'low': float(row['low_price']),
                    'close': float(row['last_price'])}
            if len(item['date']) == 8 and item['close'] > 0 and item['high'] >= item['low']:
                rows.append(item)
        except (KeyError, TypeError, ValueError):
            continue
    return rows
