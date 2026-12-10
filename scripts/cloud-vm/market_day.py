# -*- coding: utf-8 -*-
"""당일 지수 하락일 판정 (market-day-v1, 관찰·표시 전용 - 주문 게이트 아님).

2026-12-10 사용자 지시: "하락장 기준을 왜 60일선으로? 그날그날 등락률로 해야지", "1.5%는 너무 좁다".
5년 검색기 신호 검증(docs/MARKET_DAY_GATE_2026-12-10.md): 매수 당일 지수 방향이 60일선보다 성과를 더 잘 가르고,
전날 등락률은 무의미하며, 당일 하락폭이 최근 20거래일 평균 절대 등락률 이상(배수 -1 이하)부터 성과가 급락한다.

판정: 당일 KOSPI 등락률 <= -(직전 20거래일 평균 절대 등락률 × 1.0) 이면 weakDay(그날 신규 매수 쉼).
변동성이 큰 장에서는 기준이 자동으로 넓어지고(예: 평균 2.2% → -2.2%) 조용한 장에서는 좁아진다(0.8% → -0.8%).
60일선은 trend60Below로 참고만 한다. 자동매매 주문 기준(TRADING_RULES의 -1.5%/-2.5%)은 이 모듈이 바꾸지 않는다.
"""
import time
from datetime import datetime, timedelta, timezone

VERSION = 'market-day-v1'
LOOKBACK = 20
MULTIPLIER = 1.0
MAX_AGE_SEC = 180
KST = timezone(timedelta(hours=9))
RULE = '당일 KOSPI 하락폭이 최근 20거래일 평균 등락폭 이상이면 그날 신규 매수 쉼(60일선은 참고)'


def _changes(closes):
    return [closes[i] / closes[i - 1] - 1 for i in range(1, len(closes)) if closes[i - 1] > 0]


def evaluate(prior_closes, change_pct, multiplier=MULTIPLIER):
    """prior_closes: 오늘을 뺀 확정 종가(오래된 순). change_pct: 오늘 등락률(%)."""
    out = dict(version=VERSION, rule=RULE, multiplier=multiplier, lookback=LOOKBACK,
               changePct=change_pct, avgAbsPct=None, ratio=None, thresholdPct=None, weakDay=None, trend60Below=None)
    closes = [float(c) for c in prior_closes if c]
    ch = _changes(closes)[-LOOKBACK:]
    if len(ch) < LOOKBACK:
        return out
    avg = sum(abs(x) for x in ch) / len(ch) * 100
    out['avgAbsPct'] = round(avg, 3)
    out['thresholdPct'] = round(-avg * multiplier, 3)
    if len(closes) >= 59 and change_pct is not None:
        today = closes[-1] * (1 + change_pct / 100)
        window = closes[-59:] + [today]
        out['trend60Below'] = today < sum(window) / 60
    if change_pct is None or avg <= 0:
        return out
    out['ratio'] = round(change_pct / avg, 3)
    out['weakDay'] = change_pct <= -avg * multiplier
    return out


def weak_dates(rows, multiplier=MULTIPLIER):
    """rows: [(date, close)] 오래된 순 확정 일봉. 하락일(weakDay)인 날짜 집합."""
    out = set()
    closes = [float(c) for _, c in rows]
    for i in range(LOOKBACK + 1, len(rows)):
        if closes[i - 1] <= 0:
            continue
        r = evaluate(closes[i - LOOKBACK - 1:i], (closes[i] / closes[i - 1] - 1) * 100, multiplier)
        if r['weakDay']:
            out.add(rows[i][0])
    return out


def entry_ok_signal_dates(rows, multiplier=MULTIPLIER):
    """다음 거래일(매수일)이 하락일이 아닌 포착일 집합. 마지막 날(매수일 미도래)은 넣지 않는다."""
    weak = weak_dates(rows, multiplier)
    known = {rows[i][0] for i in range(LOOKBACK + 1, len(rows))}
    return {rows[i][0] for i in range(len(rows) - 1) if rows[i + 1][0] in known and rows[i + 1][0] not in weak}


def _kospi_daily(conn):
    import db_schema
    since = (datetime.now(KST) - timedelta(days=200)).strftime('%Y%m%d')
    rows = []
    for r in db_schema.load_future_chart_since(conn, 'KOSPI', since):
        try:
            rows.append((str(r['date']).replace('-', ''), float(r['close'])))
        except (KeyError, TypeError, ValueError):
            continue
    return sorted(rows)


def current(conn, now=None):
    """장중 실시간 KOSPI(future_prices)로 오늘 판정. 시세가 오래됐거나 없으면 weakDay=None(미확인)."""
    import db_schema
    now = now or time.time()
    quote = next((q for q in db_schema.load_all_future_prices(conn) if q.get('symbol') == 'KOSPI'), None)
    today = datetime.fromtimestamp(now, KST).strftime('%Y%m%d')
    prior = [c for d, c in _kospi_daily(conn) if d < today]
    status, change, at = 'missing', None, None
    if quote and quote.get('change_rate') is not None:
        stamp = quote.get('source_at') or quote.get('updated_at')
        try:
            moment = datetime.fromisoformat(str(stamp).replace('Z', '+00:00'))
            if moment.tzinfo is None:
                moment = moment.replace(tzinfo=timezone.utc)
            at = moment.timestamp()
        except (TypeError, ValueError):
            at = None
        fresh = at is not None and 0 <= now - at <= MAX_AGE_SEC and datetime.fromtimestamp(at, KST).strftime('%Y%m%d') == today
        status = 'ok' if fresh else 'stale'
        change = float(quote['change_rate']) if fresh else None
    out = evaluate(prior, change)
    out.update(status=status, quoteAt=at, observationOnly=True, orderAuthorized=False)
    return out


_cache = {'at': 0.0, 'value': None}


def cached(ttl=60, now=None):
    """프로세스 안 60초 캐시. 실패는 status='error'로 돌려주며 호출부를 멈추지 않는다."""
    now = now or time.time()
    if _cache['value'] is not None and now - _cache['at'] < ttl:
        return _cache['value']
    try:
        import db_schema
        conn = db_schema.get_conn(read_only=True)
        try:
            value = current(conn, now)
        finally:
            conn.close()
    except Exception:
        value = dict(version=VERSION, rule=RULE, status='error', weakDay=None, observationOnly=True, orderAuthorized=False)
    _cache.update(at=now, value=value)
    return value
