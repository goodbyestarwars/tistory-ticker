# -*- coding: utf-8 -*-
"""나스닥100/S&P500/SOX/VIX/WTI 5종 - 네이버 모바일 증권 API 수집.
실시간: polling.finance.naver.com/api/realtime/worldstock/{category}/{code}
과거일봉: api.stock.naver.com/chart/foreign/{category}/{code}/day (주의: 위 realtime의 'worldstock'과
다르게 chart 쪽은 반드시 'foreign' - 네이버 API 자체가 두 표현을 섞어 씀, 실측으로 확인된 사실).
User-Agent를 모바일 값으로 고정해야 함 - 아니면 404/에러 HTML이 돌아옴(실측 확인).

2026-07-18: fetch_daily_chart 기본 조회기간을 90일 -> 400일로 확대(실측: 네이버가 실제로
282거래일치를 돌려줌, 약 1년+ 분량) - WTI 카드의 "최근 1년 평균" 참고선(main.py /futures/avg,
js/overnight-market.js) 계산에 필요한 히스토리를 DB에 쌓아두기 위함. 카드 자체의 표시 기간은
main.py /futures의 `days` 쿼리 파라미터(기본 90)가 별도로 제한하므로 이 확대가 기존 미니차트
표시에는 영향 없음 - DB에 더 많이 저장해둘 뿐."""

import json
import logging
import threading
import time
import math
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

import db_schema
import commodity_kis
import us_stocks
import home_session_chart
import market_clock

logger = logging.getLogger('foreign_futures')

UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15'

SYMBOLS = [
    {'key': 'NASDAQ100', 'name': '나스닥 100 선물', 'code': 'NQcv1', 'category': 'futures'},
    {'key': 'SP500', 'name': 'S&P500 선물', 'code': 'EScv1', 'category': 'futures'},
    # 2026-07-16 추가(사용자 요청) - 코드는 realtime/worldstock/futures/YMcv1로 실측 확인됨
    {'key': 'DOW', 'name': '다우 선물', 'code': 'YMcv1', 'category': 'futures'},
    {'key': 'SOX', 'name': '필라델피아 반도체지수', 'code': '.SOX', 'category': 'index'},
    {'key': 'VIX', 'name': 'VIX(변동성지수)', 'code': '.VIX', 'category': 'index'},
    {'key': 'WTI', 'name': 'WTI 원유', 'code': 'CLcv1', 'category': 'futures'},
    # 2026-07-17 추가(사용자 요청 - 관심지수 리본에 금 시세) - realtime/worldstock/futures/GCcv1
    # (COMEX 금 선물) curl 실측 확인됨. WTI(CLcv1)와 완전히 같은 패턴.
    {'key': 'GOLD', 'name': '금 선물', 'code': 'GCcv1', 'category': 'futures'},
    # 2026-07-16(2차) 추가 - "보조지수" 페이지에 선물뿐 아니라 실제 현물 지수도 같이 보여달라는
    # 요청. .SOX/.VIX와 동일한 category='index' 패턴이라 코드만 추가하면 됨(curl 실측 확인:
    # ac.stock.naver.com autocomplete로 .IXIC/.INX/.DJI 코드 확보, realtime 정상 응답 확인).
    {'key': 'NASDAQ_INDEX', 'name': '나스닥 종합지수', 'code': '.IXIC', 'category': 'index'},
    {'key': 'SP500_INDEX', 'name': 'S&P500 지수', 'code': '.INX', 'category': 'index'},
    {'key': 'DOW_INDEX', 'name': '다우존스 지수', 'code': '.DJI', 'category': 'index'},
]

_REALTIME_POLL_SEC = 30
_HISTORY_REFRESH_INTERVAL = 6 * 3600

# Existing Naver real-time route; verified OVERNIGHT payloads, not synthetic indexes.
EQUITY_ETFS = [
    {'key': 'QQQ', 'name': '나스닥100 ETF · QQQ', 'code': 'QQQ.O', 'category': 'stock'},
    {'key': 'SPY', 'name': 'S&P500 ETF · SPY', 'code': 'SPY', 'category': 'stock'},
    {'key': 'SOXX', 'name': '반도체 ETF · SOXX', 'code': 'SOXX.O', 'category': 'stock'},
]
# 2026-12-10 사용자 요청: 홈 '주요 ETF 수익률' 표 '지금' 열의 나머지 5종. 같은 네이버 시간외 경로(코드 실측:
# DIA/IWM/GLD=AMX 무접미사, SCHD=.K, TLT=.O). 요청 예산을 늘리지 않으려고 30초 주기마다 1종목씩 번갈아
# 받는다(종목별 약 2.5분 간격, 홈은 30분 넘은 관측을 '–'로 둔다). 세션 차트 기록은 하지 않는다.
EXTRA_EQUITY_ETFS = [
    {'key': 'DIA', 'name': '다우30 ETF · DIA', 'code': 'DIA', 'category': 'stock'},
    {'key': 'IWM', 'name': '러셀2000 ETF · IWM', 'code': 'IWM', 'category': 'stock'},
    {'key': 'SCHD', 'name': '배당 ETF · SCHD', 'code': 'SCHD.K', 'category': 'stock'},
    {'key': 'TLT', 'name': '미국 장기채 ETF · TLT', 'code': 'TLT.O', 'category': 'stock'},
    {'key': 'GLD', 'name': '금 ETF · GLD', 'code': 'GLD', 'category': 'stock'},
]
EXTRA_EQUITY_ETF_KEYS = tuple(s['key'] for s in EXTRA_EQUITY_ETFS)
_extra_etf_cursor = {'i': 0}


def next_extra_equity_etf():
    sym = EXTRA_EQUITY_ETFS[_extra_etf_cursor['i'] % len(EXTRA_EQUITY_ETFS)]
    _extra_etf_cursor['i'] += 1
    return sym


def _number(value):
    try:
        value = float(str(value).replace(',', ''))
        return value if math.isfinite(value) else None
    except (ValueError, TypeError):
        return None


def parse_equity_quote(row, now=None):
    """Only actual provider-session quotes; never substitute a regular close.

    Overnight payloads do not supply session volume/bid/ask. Preserve nulls,
    rather than reuse accumulatedTradingVolume from the previous regular day.
    """
    now = now or datetime.now(timezone.utc)
    session = market_clock.us_equity_session(now)
    over = row.get('overMarketPriceInfo') or {}
    expected = {'night': 'OVERNIGHT', 'pre': 'PRE_MARKET', 'after': 'AFTER_MARKET'}
    phase = session['phase']
    if phase not in expected or over.get('tradingSessionType') != expected[phase] or over.get('overMarketStatus') != 'OPEN':
        return None
    price = _number(over.get('overPriceRaw', over.get('overPrice')))
    change = _number(over.get('compareToPreviousClosePriceRaw', over.get('compareToPreviousClosePrice')))
    rate = _number(over.get('fluctuationsRatioRaw', over.get('fluctuationsRatio')))
    try:
        moment = datetime.fromisoformat(str(over.get('localTradedAt') or '').replace('Z', '+00:00'))
        actual = market_clock.us_equity_session(moment)
        if moment.tzinfo is None or not 0 <= (now - moment).total_seconds() <= 1200:
            return None
    except (ValueError, TypeError):
        return None
    if price is None or price <= 0 or (actual['tradeDate'], actual['phase']) != (session['tradeDate'], phase):
        return None
    return {'price': price, 'change': change, 'change_rate': rate, 'high': None, 'low': None,
            'traded_at': moment.isoformat(), 'market_status': 'OPEN', 'phase': phase,
            'volume': None, 'trade_value': None, 'bid': None, 'ask': None,
            'source': 'Naver 미국 ETF 시간외 시세 · 거래 장소 미제공'}


def fetch_equity_quote(sym, now=None):
    data = _get_json('https://polling.finance.naver.com/api/realtime/worldstock/stock/' + sym['code'])
    rows = data.get('datas') or []
    if not rows or rows[0].get('symbolCode') != sym['key']:
        return None
    return parse_equity_quote(rows[0], now)


def _get_json(url):
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=15) as res:
        return json.loads(res.read().decode('utf-8'))


def fetch_realtime(sym):
    url = 'https://polling.finance.naver.com/api/realtime/worldstock/%s/%s' % (sym['category'], sym['code'])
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
    sign = (d.get('compareToPreviousPrice') or {}).get('name')
    if sign in ('FALLING', 'LOWER_LIMIT'):
        change = -abs(change)
        change_rate = -abs(change_rate)
    return {'price': price, 'change': change, 'change_rate': change_rate, 'high': high, 'low': low,
            'traded_at': d.get('localTradedAt'), 'market_status': d.get('marketStatus')}


def fetch_daily_chart(sym, days=400):
    date2 = datetime.now().strftime('%Y%m%d')
    date1 = (datetime.now() - timedelta(days=days)).strftime('%Y%m%d')
    url = ('https://api.stock.naver.com/chart/foreign/%s/%s/day?startDateTime=%s&endDateTime=%s'
           % (sym['category'], sym['code'], date1, date2))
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


def _kis_cme_realtime(sym):
    """CME 지수선물은 KIS 해외선물 현재가를 먼저 쓴다(네이버 선물 응답이 12-17부터 비어 있음). 실패하면 None → 기존 네이버 경로."""
    if sym['key'] not in commodity_kis.CME_FRONT:
        return None
    quote = commodity_kis.fetch_cme_quote(sym['key'])
    if not quote:
        return None
    return {'price': quote['price'], 'change': quote['change'], 'change_rate': quote['change_rate'],
            'high': quote['high'], 'low': quote['low'], 'traded_at': quote['observed_at'], 'market_status': 'OPEN'}


YAHOO_CME = {'NASDAQ100': 'NQ=F', 'SP500': 'ES=F', 'DOW': 'YM=F', 'WTI': 'CL=F', 'GOLD': 'GC=F'}
_YAHOO_MAX_AGE_SEC = 30 * 60


def parse_yahoo_future(payload, now=None):
    """Yahoo 차트(range=1d, 5분봉) 응답에서 선물 현재가·등락을 뽑는다. 오래됐거나 값이 없으면 None.

    등락은 같은 응답의 chartPreviousClose(같은 계약 계열의 직전 거래일 종가) 대비다. 일봉 종가를 이어 계산하지 않는다
    (분기 롤오버로 계약이 바뀌면 일봉 종가 사이에 단차가 생긴다).
    """
    result = (((payload or {}).get('chart') or {}).get('result') or [None])[0]
    meta = (result or {}).get('meta') or {}
    try:
        price = float(meta['regularMarketPrice'])
        previous = float(meta['chartPreviousClose'])
        traded = int(meta['regularMarketTime'])
        high = float(meta.get('regularMarketDayHigh') or price)
        low = float(meta.get('regularMarketDayLow') or price)
    except (KeyError, TypeError, ValueError):
        return None
    now = now or time.time()
    if price <= 0 or previous <= 0 or high < low or not 0 <= now - traded <= _YAHOO_MAX_AGE_SEC:
        return None
    change = price - previous
    return {'price': price, 'change': change, 'change_rate': change / previous * 100, 'high': high, 'low': low,
            'traded_at': datetime.fromtimestamp(traded, tz=timezone.utc).isoformat(), 'market_status': 'OPEN'}


def _yahoo_cme_realtime(sym):
    """KIS(CME 시세 미신청)와 네이버(12-17부터 빈 응답)가 모두 안 될 때 Yahoo 지연 시세(약 10분)를 쓴다. 실패는 None."""
    symbol = YAHOO_CME.get(sym['key'])
    if not symbol:
        return None
    try:
        payload = us_stocks._get_yahoo_json(
            'https://query1.finance.yahoo.com/v8/finance/chart/%s?range=1d&interval=5m' % urllib.parse.quote(symbol, safe=''))
    except Exception:
        logger.warning('Yahoo CME quote unavailable: %s', sym['key'])
        return None
    return parse_yahoo_future(payload)


# 마지막으로 값을 준 공급자(화면 출처 표기용). 같은 프로세스의 main.py가 읽는다.
_last_provider = {}


def commodity_source_label(key):
    """WTI·금의 (출처, 지연) 표기. 아직 수신 전이면 기존 네이버 표기."""
    return {'KIS': ('KIS 해외선물 시세', None),
            'Yahoo': ('Yahoo Finance 선물 시세', '약 10분 지연')}.get(
        _last_provider.get(key), ('Naver 비공식 선물 시세', '미확인'))


def _fetch_future(sym):
    for provider, fetch in (('KIS', _kis_cme_realtime), ('Yahoo', _yahoo_cme_realtime), ('Naver', fetch_realtime)):
        quote = fetch(sym)
        if quote:
            _last_provider[sym['key']] = provider
            return quote
    return None


def refresh_realtime_all():
    conn = db_schema.get_conn()
    try:
        now_iso = datetime.now(timezone.utc).isoformat()
        equity_session = market_clock.us_equity_session()
        extended = equity_session['phase'] in ('night', 'pre', 'after')
        # Replace the five closed index requests with three ETF requests outside
        # regular hours. No new poller, faster cadence or larger per-cycle budget.
        symbols = [s for s in SYMBOLS if not (extended and s['category'] == 'index')]
        for sym in symbols:
            try:
                q = _fetch_future(sym)
            except Exception:
                logger.exception('realtime fetch failed: %s', sym['key'])
                continue
            if not q:
                continue
            db_schema.upsert_future_price(
                conn, sym['key'], sym['name'], q['price'], q['change'], q['change_rate'],
                q['high'], q['low'], now_iso,
                source_at=q.get('traded_at'), source_status=q.get('market_status'),
            )
            try:
                home_session_chart.record(conn, sym['key'], q)
            except Exception:
                logger.exception('home session observation failed: %s', sym['key'])
        if extended:
            for sym in EQUITY_ETFS:
                try:
                    q = fetch_equity_quote(sym)
                    if not q:
                        continue
                    db_schema.upsert_future_price(conn, sym['key'], sym['name'], q['price'], q['change'],
                        q['change_rate'], None, None, now_iso, source_at=q['traded_at'], source_status=q['phase'])
                    home_session_chart.record_equity_observation(conn, sym['key'], q)
                except Exception:
                    logger.exception('extended ETF observation failed: %s', sym['key'])
            sym = next_extra_equity_etf()
            try:
                q = fetch_equity_quote(sym)
                if q:
                    db_schema.upsert_future_price(conn, sym['key'], sym['name'], q['price'], q['change'],
                        q['change_rate'], None, None, now_iso, source_at=q['traded_at'], source_status=q['phase'])
            except Exception:
                logger.exception('extended ETF observation failed: %s', sym['key'])
            try:
                home_session_chart.record_korean_equity_observations(conn)
            except Exception:
                logger.exception('KR matched equity observation failed')
        # ICE 브렌트유만 KIS 시세/일봉 권한과 값을 운영 계정으로 실측 확인했다.
        # 다른 원자재는 거래소 시세 권한이 없어 기존 경로를 그대로 둔다.
        try:
            code = commodity_kis.front_brent_code()
            quote = commodity_kis.fetch_price(code) if code else None
            if quote:
                db_schema.set_future_contract(conn, 'BRENT', code)
                db_schema.upsert_future_price(conn, 'BRENT', '브렌트유 선물',
                    quote['price'], quote['change'], quote['change_rate'],
                    quote['high'], quote['low'], quote['observed_at'])
        except Exception:
            logger.exception('KIS Brent quote unavailable')
    finally:
        conn.close()


def parse_yahoo_daily(payload):
    """Yahoo 일봉 응답 → [{date 'YYYYMMDD'(거래소 현지일), open, high, low, close}]. 값이 빈 날은 건너뛴다."""
    result = (((payload or {}).get('chart') or {}).get('result') or [None])[0] or {}
    offset = (result.get('meta') or {}).get('gmtoffset') or 0
    quote = (((result.get('indicators') or {}).get('quote') or [None])[0]) or {}
    rows = {}
    for i, ts in enumerate(result.get('timestamp') or []):
        try:
            values = {f: float(quote[f][i]) for f in ('open', 'high', 'low', 'close')}
        except (KeyError, IndexError, TypeError, ValueError):
            continue
        if min(values.values()) <= 0:
            continue
        date = datetime.fromtimestamp(ts + offset, tz=timezone.utc).strftime('%Y%m%d')
        rows[date] = dict(values, date=date)
    return [rows[date] for date in sorted(rows)]


def fetch_daily_with_fallback(sym):
    """네이버 일봉을 먼저 쓰고, 실패하거나 비면(12-17부터 선물 응답 중단) Yahoo 연속 선물 일봉을 쓴다."""
    try:
        rows = fetch_daily_chart(sym)
    except Exception:
        if sym['key'] not in YAHOO_CME:
            raise
        rows = []
    if rows or sym['key'] not in YAHOO_CME:
        return rows
    payload = us_stocks._get_yahoo_json(
        'https://query1.finance.yahoo.com/v8/finance/chart/%s?range=2y&interval=1d'
        % urllib.parse.quote(YAHOO_CME[sym['key']], safe=''))
    return parse_yahoo_daily(payload)


def refresh_history_all():
    conn = db_schema.get_conn()
    try:
        for sym in SYMBOLS:
            try:
                rows = fetch_daily_with_fallback(sym)
            except Exception:
                logger.exception('history fetch failed: %s', sym['key'])
                continue
            if rows:
                db_schema.upsert_future_chart_rows(conn, sym['key'], rows)
                logger.info('foreign futures history refreshed: %s %d rows', sym['key'], len(rows))
        try:
            code = commodity_kis.front_brent_code()
            rows = commodity_kis.fetch_daily(code) if code else []
            if rows:
                db_schema.set_future_contract(conn, 'BRENT', code)
                db_schema.upsert_future_chart_rows(conn, 'BRENT', rows)
        except Exception:
            logger.exception('KIS Brent daily chart unavailable')
    finally:
        conn.close()


def _poll_loop():
    import market_clock
    last_history_refresh = 0
    settled_session = None
    while True:
        try:
            refresh_realtime_all()
        except Exception:
            logger.exception('refresh_realtime_all failed')
        now = time.time()
        # 6시간 주기만으로는 미국 장중에 받은 일봉이 마감 뒤에도 남는다. 마감 30분 뒤 한 번 더 받아 07:00 브리핑·주간 지수가
        # 최종 종가를 쓰게 한다(2026-12-25).
        session = market_clock.last_us_session(settle_minutes=30)
        if now - last_history_refresh > _HISTORY_REFRESH_INTERVAL or session != settled_session:
            settled_session = session
            try:
                refresh_history_all()
            except Exception:
                logger.exception('refresh_history_all failed')
            last_history_refresh = now
        # 2026-09-15 부하 절감: 미국 지수선물·원자재가 주말로 닫힌 동안(토 08:00~월 06:00 KST)은 15분마다만.
        time.sleep(market_clock.sleep_seconds(not market_clock.us_futures_weekend_closed(), _REALTIME_POLL_SEC))


def start_background():
    t = threading.Thread(target=_poll_loop, name='foreign-futures-poll', daemon=True)
    t.start()
    return t
