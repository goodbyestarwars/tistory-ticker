# -*- coding: utf-8 -*-
"""코스피/코스닥 지수 + 코스피200 주간선물(FUT) + 원/달러 환율 - 네이버 국내 API 수집.
foreign_futures.py(나스닥100/S&P500/다우/SOX/VIX/WTI 등, 해외종)와 짝을 이루는 국내판.
관심지수 리본(js/quick-indices.js)의 코스피/코스닥 미니차트, "코스피 선물" 페이지
(주간선물+야간선물), "보조지수" 페이지(환율 카드)가 이 모듈의 데이터를 공유한다.

검증 경위(2026-07-15, curl 실측 - 전부 코드 작성 전에 실제 호출로 확인함):
- 코스피200 주간선물 실시간: polling.finance.naver.com/api/realtime/domestic/index/FUT
  (주의: 카테고리가 'futures'가 아니라 'index' - 과거 일봉 API(chart/domestic/futures/FUT/day)와
  카테고리 표기가 다름, 네이버 API 자체가 그렇게 나뉘어 있음). foreign_futures.py의 fetch_realtime과
  응답 필드가 완전히 동일(closePriceRaw 등)해서 그대로 재사용.
- 원/달러 환율: 현재가는 api.stock.naver.com/marketindex/exchange/FX_USDKRW(exchangeInfo,
  고가/저가 필드 없음), 과거 일봉은 같은 경로 뒤에
  /prices?page=1&pageSize=60(최대 60건 - 그 이상 요청하면 에러 메시지 반환, 실측 확인) -
  둘 다 지수/선물 API와 필드 이름이 완전히 달라 별도 파서가 필요하다. 날짜가 'YYYY-MM-DD'로
  오는데 future_chart 테이블은 다른 심볼들과 통일되게 'YYYYMMDD'로 저장한다(대시 제거) -
  프론트 toLwcTime()이 모든 심볼에 동일하게 YYYYMMDD 입력을 가정하기 때문.
User-Agent를 모바일 값으로 고정해야 함 - 아니면 404/에러 HTML이 돌아옴(foreign_futures.py와 동일).

2026-07-16(2차) - 이후 정정됨(3차 참고): 코스피 현물지수(KOSPI_CASH) 수집을 한 차례 제거했었다.
당시 chart/domestic/index/KOSPI/day가 하루 변동폭 5~10%씩 튀는 걸 보고 "신뢰 불가 데이터"로
잘못 판단했는데, 실제로는 실시간 시세(polling.finance.naver.com/api/realtime/domestic/index/*)와
정확히 일치하는 진짜 데이터였다(이 시기 실제로 변동성이 큰 장세였을 뿐) - 사용자가 지적해서
재검증 후 확인. 이 API 자체는 정상이니 앞으로 이 계열(chart/domestic/index/*)을 다시 의심하지
말 것 - 아래 3차에서 코스피/코스닥을 다시 정식으로 추가했다.

2026-07-16(3차): 위 오판을 정정하고 코스피/코스닥 지수(KOSPI/KOSDAQ)를 실시간+과거 일봉 둘 다
정식으로 추가했다(관심지수 리본이 미니차트 없이 현재가만 보여주던 문제 해결 - js/quick-indices.js
쪽에서 source를 'market'(GAS, 이력 없음)에서 'futures'(이 모듈, 이력 있음)로 전환).
KOSPI_CASH라는 이름은 되살리지 않고 그냥 심볼명을 'KOSPI'/'KOSDAQ'로 통일했다(이전엔 리본의
market 소스 키와 겹치지 않게 KOSPI_CASH로 구분했었는데, 이제 이 모듈이 유일한 소스가 됐으니
불필요). "코스피 선물"/"보조지수" 페이지는 여전히 코스피/코스닥을 안 쓴다(사용자가 리본과
중복이라고 명시적으로 뺀 부분 - 이건 데이터 품질과 무관한 별개의 스코프 결정이라 그대로 둠)."""

import json
import logging
import math
import os
import threading
import time
import urllib.request
from datetime import datetime, timedelta, timezone

import db_schema
import home_session_chart
import kis_index
import source_health

logger = logging.getLogger('domestic_futures')

# 분봉 지원 심볼. KOSPI200_DAY는 네이버 chart/domestic/futures/FUT/minute 엔드포인트로
# 실측 확인됨(2026-07-15).
# 2026-08-03 버그 수정: 예전엔 여기에 KOSPI200_NIGHT도 포함돼 있었는데, refresh_minute_all()이
# 심볼과 무관하게 항상 이 카테고리(_MINUTE_CHART_CATEGORY/_MINUTE_CHART_CODE, 주간선물 FUT)만
# 조회해서 그 결과를 KOSPI200_NIGHT 이름으로도 그대로 저장하고 있었다. night_futures_ws.py가
# KIS 실시간 야간선물(TR FHKIF03020200)로 같은 (symbol='KOSPI200_NIGHT', ts) 행을 별도로
# 갱신하므로, 두 백그라운드 스레드가 서로 다른 데이터(하나는 주간선물, 하나는 실제 야간선물)로
# 같은 행을 번갈아 덮어써 "코스피 선물" 페이지의 야간선물 분봉 차트가 간헐적으로 주간선물
# 시세로 뒤바뀌는 데이터 정확성 버그가 있었다. 야간선물 분봉은 night_futures_ws.py가 유일한
# 소스여야 하므로 여기서는 제거한다 - night_futures_ws가 못 뜬 환경(KIS_APPKEY 미설정 등)에서는
# 야간선물 분봉이 그냥 비어있는 게, 다른 상품 시세로 잘못 채워지는 것보다 낫다.
MINUTE_SYMBOLS = {'KOSPI200_DAY'}
_MINUTE_CHART_CATEGORY = 'futures'
_MINUTE_CHART_CODE = 'FUT'
_MINUTE_REFRESH_INTERVAL = 5 * 60
KST = timezone(timedelta(hours=9))

UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15'

# {symbol: (표시명, 네이버 code)} - realtime/domestic/index/{code} API로 커버됨.
REALTIME_SYMBOLS = {
    'KOSPI200_DAY': ('코스피200 주간선물', 'FUT'),
    'KOSPI': ('KOSPI', 'KOSPI'),
    'KOSDAQ': ('KOSDAQ', 'KOSDAQ'),
    # 2026-11-21: 선물 시장 베이시스(주간선물 - KOSPI200 현물)용 현물 지수. /futures는 symbols=KOSPI200으로
    # 명시 요청할 때만 내려주며 기본 응답은 그대로다. 같은 네이버 API·같은 주기(30초)라 새 공급자는 없다.
    'KOSPI200': ('코스피200 현물', 'KPI200'),
}

# 과거 일봉을 수집하는 심볼 - {symbol: (네이버 chart category, 네이버 code)}.
# chart API는 realtime과 카테고리 표기가 다를 수 있음(FUT는 'futures', KOSPI/KOSDAQ는 'index').
CHART_SYMBOLS = {
    'KOSPI200_DAY': ('futures', 'FUT'),
    'KOSPI': ('index', 'KOSPI'),
    'KOSDAQ': ('index', 'KOSDAQ'),
    'KOSPI200': ('index', 'KPI200'),
}

_REALTIME_POLL_SEC = 30
# 2026-12-01 사용자 지시("네이버 1분 갱신", "장중에만 1분 갱신 · 다음날 장중까지는 갱신할 필요없어"):
# 예전 30분 저장 때문에 개장 뒤에도 어제 종가가 최대 50분 남았다(네이버 원본은 약 20분 지연).
# 주간선물 세션(거래일 08:45~16:10, 지연 원본의 종가가 들어오는 시각까지)에만 1분마다 받고 그 밖에는 받지 않는다.
# 네이버 호출이며 KIS 실시간 예산(2026-10-27 결정의 이유)과는 무관하다. 장 밖에는 마지막 저장값(종가)이 남는다.
_DAY_FUTURES_SESSION_POLL_SEC = 60
_DAY_FUTURES_SESSION_WINDOW = (8 * 60 + 45, 16 * 60 + 10)


def day_futures_in_session(now=None):
    """주간선물 현재가·분봉을 받을 시간인가(거래일 08:45~16:10 KST)."""
    import market_clock
    now = (now or datetime.now(KST)).astimezone(KST)
    minute = now.hour * 60 + now.minute
    start, end = _DAY_FUTURES_SESSION_WINDOW
    return start <= minute < end and market_clock.is_kr_trading_day(now)


def day_futures_poll_interval(now=None):
    """주간선물 현재가 저장 주기(초): 세션 창이면 1분, 아니면 None(받지 않음)."""
    return _DAY_FUTURES_SESSION_POLL_SEC if day_futures_in_session(now) else None
_OFF_HOURS_POLL_SEC = 120
_HISTORY_REFRESH_INTERVAL = 6 * 3600


def _get_json(url):
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=15) as res:
        return json.loads(res.read().decode('utf-8'))


# ---- 코스피200 주간선물 / 코스피 현물지수 (foreign_futures.py의 fetch_realtime과 응답 구조 동일) ----

def _from_kis(label, call):
    """KIS가 주 소스. 못 받으면 None을 돌려 네이버 예비 경로로 넘긴다."""
    if not kis_index.available():
        return None
    try:
        result = call()
    except Exception:
        source_health.record('index_futures', False)
        logger.warning('KIS %s 실패 - 네이버 예비 조회', label, exc_info=True)
        return None
    if result is not False:   # False는 KIS가 다루지 않는 코드라 실패가 아니다.
        source_health.record('index_futures', bool(result))
    return result or None


def fetch_index_realtime(code):
    found = _from_kis('현재가 ' + code, lambda: kis_index.supports(code) and kis_index.realtime(code))
    if found:
        return found
    url = 'https://polling.finance.naver.com/api/realtime/domestic/index/%s' % code
    data = _get_json(url)
    datas = data.get('datas') or []
    if not datas:
        return None
    d = datas[0]
    try:
        price = float(d['closePriceRaw'])
        change = float(d['compareToPreviousClosePriceRaw'])
        change_rate = float(d['fluctuationsRatioRaw'])
        high = float(d['highPriceRaw'])
        low = float(d['lowPriceRaw'])
    except (KeyError, ValueError, TypeError):
        return None
    try:
        opening = float(d['openPriceRaw'])
    except (KeyError, ValueError, TypeError):
        opening = None
    sign = (d.get('compareToPreviousPrice') or {}).get('name')
    if sign in ('FALLING', 'LOWER_LIMIT'):
        change = -abs(change)
        change_rate = -abs(change_rate)
    return {'price': price, 'change': change, 'change_rate': change_rate, 'high': high, 'low': low,
            'open': opening, 'traded_at': d.get('localTradedAt'), 'market_status': d.get('marketStatus')}


# 2026-11-30 사용자 신고("선물지수가 안맞아. 날짜도 지수도. 대시보드 선물도"): 실측(같은 날 15:50~16:10 KST)으로
# 네이버 FUT 실시간·분봉은 현재 시각보다 정확히 약 20분 늦은 시계(localTradedAt = 지금-20분)로 온다. 그런데 서버는
# 수신 시각(now)만 updated_at으로 남겨 '15:50 갱신'처럼 보였고, 주간선물은 30분 간격 스냅샷이라 최대 50분 전 값이었다.
# 또 일봉은 6시간마다만 다시 받아 오늘 봉이 비거나(기준일이 직전 거래일) 장중 오래된 값으로 남았다.
# 추가 호출 없이 이미 받은 실시간 응답으로 (1) 공급자 시각을 source_at으로 따로 저장하고 (2) 오늘 일봉을 갱신한다.
def source_time(quote):
    """공급자 시세 기준 시각을 UTC ISO로. 시간대가 없거나 형식이 다르면 None(서버 시각으로 대신하지 않는다)."""
    try:
        moment = datetime.fromisoformat(str((quote or {}).get('traded_at') or '').replace('Z', '+00:00'))
    except (TypeError, ValueError):
        return None
    if moment.tzinfo is None:
        return None
    return moment.astimezone(timezone.utc).isoformat()


# 실시간 응답의 시가·고가·저가·현재가로 오늘 일봉을 갱신할 심볼과 세션 창(KST 분). 창 밖(야간 세션·새벽 지연 시계)은 쓰지 않는다.
# 2026-12-28: 코스피·코스닥도 넣었다. 일봉은 6시간마다만 다시 받아 장중 내내 개장 전 값(직전 종가)이 남았다.
DAILY_FROM_QUOTE = {'KOSPI200_DAY': (8 * 60 + 45, 17 * 60 + 59), 'KOSPI200': (9 * 60, 17 * 60 + 59),
                    'KOSPI': (9 * 60, 17 * 60 + 59), 'KOSDAQ': (9 * 60, 17 * 60 + 59)}


def quote_daily_row(conn, symbol, quote):
    """검증된 실시간 응답이면 그 거래일 일봉 1행을 돌려준다. 아니면 None.

    - 날짜는 공급자 시각(KST)의 날짜. 거래일이 아니거나 세션 창 밖이면 쓰지 않는다.
    - 전일 기준값(현재가-전일대비)이 저장된 직전 거래일 종가와 같아야 한다. 장 시작 직후 지연 시계가
      오늘인데 내용은 어제 시세인 경우를 여기서 걸러 어제 값을 오늘 날짜로 만들지 않는다.
    """
    window = DAILY_FROM_QUOTE.get(symbol)
    if not window or not quote:
        return None
    try:
        moment = datetime.fromisoformat(str(quote.get('traded_at') or '').replace('Z', '+00:00'))
        if moment.tzinfo is None:
            return None
        local = moment.astimezone(KST)
        values = [float(quote[k]) for k in ('open', 'high', 'low', 'price', 'change')]
    except (KeyError, TypeError, ValueError):
        return None
    opening, high, low, price, change = values
    if not all(math.isfinite(v) for v in values) or min(opening, high, low, price) <= 0:
        return None
    if not low <= min(opening, price) <= max(opening, price) <= high:
        return None
    import market_clock
    minute = local.hour * 60 + local.minute
    if not window[0] <= minute <= window[1] or not market_clock.is_kr_trading_day(local):
        return None
    date = local.strftime('%Y%m%d')
    previous = [r for r in db_schema.load_future_chart(conn, symbol, limit_days=15) if r['date'] < date]
    try:
        previous_close = float(previous[-1]['close']) if previous else None
    except (KeyError, TypeError, ValueError):
        previous_close = None
    if previous_close is None or abs((price - change) - previous_close) > 0.011:
        return None
    # 전일 대비 0인 날에는 위 검사로 어제 시세를 못 가른다 - 직전 거래일 봉과 네 값이 모두 같으면 쓰지 않는다.
    last = previous[-1]
    try:
        if all(abs(float(last[k]) - v) < 1e-9 for k, v in (('open', opening), ('high', high), ('low', low), ('close', price))):
            return None
    except (KeyError, TypeError, ValueError):
        return None
    return {'date': date, 'open': opening, 'high': high, 'low': low, 'close': price}


def _store_quote(conn, symbol, name, quote, now_iso):
    db_schema.upsert_future_price(
        conn, symbol, name, quote['price'], quote['change'], quote['change_rate'], quote['high'], quote['low'], now_iso,
        source_at=source_time(quote), source_status=quote.get('market_status'),
    )
    try:
        row = quote_daily_row(conn, symbol, quote)
        if row:
            db_schema.upsert_future_chart_rows(conn, symbol, [row])
    except Exception:
        logger.exception('daily bar from quote failed: %s', symbol)
    try:
        home_session_chart.record(conn, symbol, quote)
    except Exception:
        logger.exception('home session observation failed: %s', symbol)


def fetch_domestic_index_chart(category, code, days=250):
    date2 = datetime.now().strftime('%Y%m%d')
    date1 = (datetime.now() - timedelta(days=days)).strftime('%Y%m%d')
    found = _from_kis('일봉 ' + code, lambda: kis_index.supports(code) and kis_index.daily(code, date1, date2))
    if found:
        return found
    url = ('https://api.stock.naver.com/chart/domestic/%s/%s/day?startDateTime=%s&endDateTime=%s'
           % (category, code, date1, date2))
    data = _get_json(url)
    rows = []
    for r in data:
        try:
            rows.append({
                'date': r['localDate'],
                'open': float(r['openPrice']),
                'high': float(r['highPrice']),
                'low': float(r['lowPrice']),
                'close': float(r['closePrice']),
            })
        except (KeyError, ValueError, TypeError):
            continue
    return rows


# 코스피200 주간선물(KOSPI200_DAY) 전용 분봉 - 실측 확인된 minute 엔드포인트(2026-07-15).
# days=2면 최근 이틀치를 요청하는데, 정규장 하루 분량(약 390개)이 하루치가 아니라 오늘+어제
# 걸쳐 나오는 경우가 있어 여유를 둔다 - 어차피 upsert라 중복은 문제없다.
def fetch_domestic_index_chart_minute(category, code, days=3):
    if code == kis_index.FUTURES_NAME:   # 지수 분봉은 아직 네이버
        found = _from_kis('분봉 ' + code, kis_index.futures_minutes)
        if found:
            return found
    now = datetime.now(KST)
    date2 = now.strftime('%Y%m%d%H%M%S')
    date1 = (now - timedelta(days=days)).replace(hour=0, minute=0, second=0, microsecond=0).strftime('%Y%m%d%H%M%S')
    url = ('https://api.stock.naver.com/chart/domestic/%s/%s/minute?startDateTime=%s&endDateTime=%s'
           % (category, code, date1, date2))
    data = _get_json(url)
    rows = []
    for r in data:
        try:
            dt = datetime.strptime(str(r['localDateTime']), '%Y%m%d%H%M%S').replace(tzinfo=KST)
            rows.append({
                'ts': int(dt.timestamp()),
                'open': float(r['openPrice']),
                'high': float(r['highPrice']),
                'low': float(r['lowPrice']),
                'close': float(r['currentPrice']),
            })
        except (KeyError, ValueError, TypeError):
            continue
    return rows


# ---- 원/달러 환율 (필드 구조가 지수/선물과 달라 별도 파서 필요) ----

def fetch_fx_realtime():
    url = 'https://api.stock.naver.com/marketindex/exchange/FX_USDKRW'
    data = _get_json(url)
    info = data.get('exchangeInfo')
    if not info:
        return None
    try:
        price = float(str(info['closePrice']).replace(',', ''))
        change = float(str(info['fluctuations']).replace(',', ''))
        change_rate = float(str(info['fluctuationsRatio']).replace(',', ''))
    except (KeyError, ValueError, TypeError):
        return None
    return {'price': price, 'change': change, 'change_rate': change_rate, 'high': None, 'low': None}


# 2026-09-16 사용자 리포트("환율이 계속 네이버랑 좀 다른거 같아"): 2026-08-16(#235)에 1년치를 한 번에 받으려고
# pageSize=365로 바꿨는데 네이버는 60 초과를 거절한다(실측 HTTP 400 "getExchangeClosingPrices.pageSize: must be
# less than or equal to 60"). 예외가 refresh_history_all에서 로그로만 삼켜져 원/달러 일봉이 8/14에서 멈췄고,
# 현재가(실시간 API)만 새 값이라 카드가 "1,362.50원인데 기간 저가 1,411.00, 4개월 평균 1,490원"처럼 어긋났다.
# 60건씩 페이지로 받는다(page=1..8 × 60건이 겹침 없이 이어지는 것 실측 확인).
FX_DAILY_PAGE_SIZE = 60
FX_DAILY_PAGES = 7          # 420거래일 - 주말 환율 리포트의 1년 관측 구간(365)을 덮는다
FX_DAILY_PAGE_GAP_SEC = 0.3


def fetch_fx_daily_chart(get_json=None, sleep=time.sleep):
    get_json = get_json or _get_json
    by_date = {}
    for page in range(1, FX_DAILY_PAGES + 1):
        url = ('https://api.stock.naver.com/marketindex/exchange/FX_USDKRW/prices?page=%d&pageSize=%d'
               % (page, FX_DAILY_PAGE_SIZE))
        try:
            data = get_json(url)
        except Exception:
            if page == 1:
                raise
            # 뒤 페이지 실패는 앞 페이지(최근 구간)만이라도 저장한다 - 기존 행은 upsert라 지워지지 않는다.
            logger.warning('USDKRW history page %d fetch failed - keeping %d rows', page, len(by_date))
            break
        if not isinstance(data, list) or not data:
            break
        for r in data:
            try:
                date = str(r['localTradedAt']).replace('-', '')  # 'YYYY-MM-DD' -> 'YYYYMMDD' 통일
                close = float(str(r['closePrice']).replace(',', ''))
            except (KeyError, ValueError, TypeError):
                continue
            by_date.setdefault(date, {'date': date, 'open': close, 'high': close, 'low': close, 'close': close})
        if len(data) < FX_DAILY_PAGE_SIZE:
            break
        if page < FX_DAILY_PAGES:
            sleep(FX_DAILY_PAGE_GAP_SEC)
    # API가 최신순으로 주므로 날짜 오름차순으로 정렬해 돌려준다(다른 심볼과 통일).
    return [by_date[date] for date in sorted(by_date)]


def refresh_realtime_all(include_day_futures=True):
    conn = db_schema.get_conn()
    try:
        now_iso = datetime.now(timezone.utc).isoformat()
        for symbol, (name, code) in REALTIME_SYMBOLS.items():
            if symbol == 'KOSPI200_DAY' and not include_day_futures:
                continue
            try:
                q = fetch_index_realtime(code)
            except Exception:
                logger.exception('domestic index realtime fetch failed: %s', symbol)
                continue
            if not q:
                continue
            _store_quote(conn, symbol, name, q, now_iso)
        try:
            fx = fetch_fx_realtime()
        except Exception:
            fx = None
            logger.exception('FX realtime fetch failed')
        if fx:
            db_schema.upsert_future_price(
                conn, 'USDKRW', '원/달러', fx['price'], fx['change'], fx['change_rate'], fx['high'], fx['low'], now_iso,
            )
    finally:
        conn.close()


def refresh_history_all():
    conn = db_schema.get_conn()
    try:
        for symbol, (category, code) in CHART_SYMBOLS.items():
            try:
                rows = fetch_domestic_index_chart(category, code)
                if rows:
                    db_schema.upsert_future_chart_rows(conn, symbol, rows)
                    logger.info('domestic futures history refreshed: %s %d rows', symbol, len(rows))
            except Exception:
                logger.exception('%s history fetch failed', symbol)
        try:
            rows = fetch_fx_daily_chart()
            if rows:
                db_schema.upsert_future_chart_rows(conn, 'USDKRW', rows)
                logger.info('domestic futures history refreshed: USDKRW %d rows', len(rows))
        except Exception:
            logger.exception('USDKRW history fetch failed')
    finally:
        conn.close()


def refresh_minute_all():
    conn = db_schema.get_conn()
    try:
        for symbol in MINUTE_SYMBOLS:
            try:
                rows = fetch_domestic_index_chart_minute(_MINUTE_CHART_CATEGORY, _MINUTE_CHART_CODE)
                if rows:
                    db_schema.upsert_future_chart_minute_rows(conn, symbol, rows)
                    logger.info('domestic futures minute chart refreshed: %s %d rows', symbol, len(rows))
            except Exception:
                logger.exception('%s minute chart fetch failed', symbol)
    finally:
        conn.close()


def _poll_loop(use_kis_realtime=False):
    last_day_futures_refresh = 0
    last_history_refresh = 0
    last_minute_refresh = 0
    import market_clock
    while True:
        kr_active = market_clock.kr_market_active()
        try:
            # KIS WebSocket가 정상 구성된 경우 주간선물 현재가·호가는 KIS가
            # 단일 실시간 소스가 된다. KOSPI/KOSDAQ/환율은 기존 Naver 수집을
            # 유지하되, FUT만 중복 폴링하지 않는다.
            if not use_kis_realtime:
                interval = day_futures_poll_interval()
                day_due = interval is not None and time.time() - last_day_futures_refresh >= interval
                refresh_realtime_all(include_day_futures=day_due)
                if day_due:
                    last_day_futures_refresh = time.time()
            else:
                for symbol, (name, code) in REALTIME_SYMBOLS.items():
                    if symbol != 'KOSPI200_DAY':
                        try:
                            q = fetch_index_realtime(code)
                            if q:
                                conn = db_schema.get_conn()
                                try:
                                    # 2026-10-16: KIS 모드에서도 홈 30분 차트 관측을 남긴다(_store_quote가 함께 처리).
                                    _store_quote(conn, symbol, name, q, datetime.now(timezone.utc).isoformat())
                                finally:
                                    conn.close()
                        except Exception:
                            logger.exception('domestic index realtime fetch failed: %s', symbol)
        except Exception:
            logger.exception('refresh_realtime_all failed')
        now = time.time()
        if now - last_history_refresh > _HISTORY_REFRESH_INTERVAL:
            try:
                refresh_history_all()
            except Exception:
                logger.exception('refresh_history_all failed')
            last_history_refresh = now
        # 주간선물 분봉은 장중에만 새로 생긴다(2026-12-01: 현재가와 같은 08:45~16:10 창으로 맞춤).
        if day_futures_in_session() and now - last_minute_refresh > _MINUTE_REFRESH_INTERVAL:
            try:
                refresh_minute_all()
            except Exception:
                logger.exception('refresh_minute_all failed')
            last_minute_refresh = now
        # 2026-09-15 부하 절감: 국내 장이 닫힌 시간에는 2분마다만(원/달러는 밤에도 움직여 15분까지 늦추지 않는다).
        time.sleep(_REALTIME_POLL_SEC if kr_active else _OFF_HOURS_POLL_SEC)


def start_background():
    kis_appkey = os.environ.get('KIS_APPKEY')
    kis_appsecret = os.environ.get('KIS_APPSECRET')
    # Free the KIS realtime budget for stock quotes, keeping day futures as
    # a 30-minute REST snapshot (KOSPI/KOSDAQ and FX retain fast refresh).
    use_kis_realtime = False
    if use_kis_realtime:
        try:
            import websockets  # noqa: F401
            import domestic_futures_ws
            domestic_futures_ws.start_background(kis_appkey, kis_appsecret)
            logger.info('KIS WebSocket enabled for KOSPI200 daytime futures')
        except ImportError:
            use_kis_realtime = False
            logger.warning('websockets 미설치 - 주간선물은 기존 polling으로 동작합니다')
        except Exception:
            use_kis_realtime = False
            logger.exception('KIS daytime futures WebSocket startup failed; using polling')
    t = threading.Thread(
        target=_poll_loop,
        args=(use_kis_realtime,),
        name='domestic-futures-poll',
        daemon=True,
    )
    t.start()
    return t
