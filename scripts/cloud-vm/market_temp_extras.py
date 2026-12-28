"""Aggregate the existing Oracle close and scanner snapshots for the market briefing."""
import json
import math
import sqlite3
import time
from functools import lru_cache
from threading import Lock
from datetime import date, timedelta
from pathlib import Path
from statistics import median

import db_schema
import index_daily_history
import pattern_detect
from market_calendar import is_kr_trading_day

MARKETS = ('KOSPI', 'KOSDAQ')
WINDOWS = (5, 20, 60, 224)
MASTER_PREFIX = 'window.DCF_MARKETS='
# Keyed by (day, master mtime): the close overview may ask for today and the previous session
# in the same refresh while today's nightly batch is still running (2026-12-02).
_chart_cache = {}
_history_lock = Lock()


class HistoryBusy(Exception):
    pass


def _previous_session(day):
    day -= timedelta(days=1)
    while not is_kr_trading_day(day):
        day -= timedelta(days=1)
    return day


def close_basis(now):
    day = now.date()
    # The existing daily scanner starts after 20:00 KST. Never use today's intraday bar.
    if now.hour < 20 or not is_kr_trading_day(day):
        day = _previous_session(day)
    return day


def _master_path():
    here = Path(__file__).resolve().parent
    root = here if (here / 'scripts' / 'cloud-vm').is_dir() else here.parent.parent
    return root / 'dcf-data' / 'markets.js'


def load_members(path):
    source = path.read_text(encoding='utf-8').strip()
    if not source.startswith(MASTER_PREFIX) or not source.endswith(';'):
        raise ValueError('invalid DCF market master')
    master = json.loads(source[len(MASTER_PREFIX):-1])
    markets, preferred = master['markets'], master.get('preferredFlags') or {}
    return {
        code: markets[code] for code, name in master['stocks'].items()
        if markets.get(code) in MARKETS and preferred.get(code) not in ('1', '2')
        and not pattern_detect.is_excluded_stock({'name': name}, None)
    }


def _ma_stats(windows):
    result = {}
    for window, values in windows.items():
        above, sample = sum(values), len(values)
        result[str(window)] = {
            'above': above, 'sample': sample,
            'pct': round(100 * above / sample, 1) if sample else None,
        }
    return result


def _index_ma(rows, sessions, window=60):
    """지수 종가가 최근 `window` 거래일 평균보다 위인지. 그 기간 지수 종가가 하나라도 없으면 None(0이나 추정으로 채우지 않는다)."""
    days = sessions[:window]
    if len(days) < window or not all(day in rows for day in days):
        return None
    average = math.fsum(rows[day] for day in days) / window
    return {'close': round(rows[days[0]], 2), 'ma': round(average, 2), 'above': rows[days[0]] > average}


def _investor(conn, market, basis):
    """기준일 시장별 외국인·기관·개인 순매수(억원)와 직전 5거래일 합. 기준일 행이 없으면 None(다른 날로 대체하지 않는다)."""
    try:
        rows = conn.execute(
            'SELECT date, frgn_amt, orgn_amt, ind_amt FROM investor_trend_daily '
            'WHERE market=? AND date<=? ORDER BY date DESC LIMIT 6', (market, basis.replace('-', ''))).fetchall()
    except sqlite3.OperationalError:
        return None
    if not rows or rows[0][0] != basis.replace('-', '') or not all(
            isinstance(v, (int, float)) and math.isfinite(v) for v in rows[0][1:]):
        return None
    prior = [r for r in rows[1:] if all(isinstance(v, (int, float)) and math.isfinite(v) for v in r[1:3])]

    def total(index):
        return round(math.fsum(r[index] for r in prior), 1) if len(prior) == 5 else None
    return {'date': basis, 'foreign': round(rows[0][1], 1), 'institution': round(rows[0][2], 1),
            'individual': round(rows[0][3], 1), 'foreignPrior5': total(1), 'institutionPrior5': total(2)}


def _market_result(returns, windows, index_change, index_ma=None):
    count = len(returns)
    middle = median(returns) if count else None
    return {
        'indexMA60': index_ma,
        'indexChangePct': round(index_change, 4) if index_change is not None else None,
        'medianChangePct': round(middle, 4) if middle is not None else None,
        'gapPp': round(index_change - middle, 4) if index_change is not None and middle is not None else None,
        'sample': count,
        'up': sum(value > 0 for value in returns),
        'down': sum(value < 0 for value in returns),
        'flat': sum(value == 0 for value in returns),
        'aboveMA': _ma_stats(windows),
    }


def _positive(value):
    return isinstance(value, (float, int)) and math.isfinite(value) and value > 0


def _iso_day(day):
    return day[:4] + '-' + day[4:6] + '-' + day[6:]


def market_summary(conn, members, basis, previous=None):
    """Compare exact trading dates; every MA window has its own valid denominator."""
    returns = {market: [] for market in MARKETS}
    windows = {market: {window: [] for window in WINDOWS} for market in MARKETS}
    results = {}
    series, dates = {}, set()
    for market in MARKETS:
        chart = db_schema.load_future_chart(conn, market, limit_days=250)
        closes = {_iso_day(row['date']): row['close'] for row in chart if _positive(row['close'])}
        confirmed = {row['date']: row['close'] for row in index_daily_history.peek(market)['rows']
                     if row.get('confirmed') is True and _positive(row.get('close'))}
        series[market] = closes, confirmed
        dates.update(day for rows in series[market] for day in rows if day < basis)
    sessions = [basis] + sorted(dates, reverse=True)[:WINDOWS[-1] - 1]
    previous = previous or (sessions[1] if len(sessions) > 1 else None)
    start = min(previous or basis, sessions[-1])
    for market in MARKETS:
        index_change = next(((rows[basis] / rows[previous] - 1) * 100
                             for rows in series[market] if basis in rows and previous in rows), None)
        for code, exchange in members.items():
            if exchange != market:
                continue
            bars = {
                day: (close, volume) for day, close, volume in conn.execute(
                    'SELECT date, close, volume FROM daily_prices WHERE code=? AND date BETWEEN ? AND ?',
                    (code, start, basis))
                if _positive(close)
            }
            latest = bars.get(basis)
            if latest is None or not _positive(latest[1]):
                continue
            if previous in bars:
                returns[market].append((latest[0] / bars[previous][0] - 1) * 100)
            for window in WINDOWS:
                days = sessions[:window]
                if len(days) == window and all(day in bars for day in days):
                    windows[market][window].append(latest[0] * window > math.fsum(bars[day][0] for day in days))
        closes, confirmed = series[market]
        results[market] = _market_result(returns[market], windows[market], index_change,
                                         _index_ma({**closes, **confirmed}, sessions))
        results[market]['investor'] = _investor(conn, market, basis)
    results['all'] = {'aboveMA': _ma_stats({
        window: windows['KOSPI'][window] + windows['KOSDAQ'][window] for window in WINDOWS
    })}
    return {'asOf': basis, 'previousDate': previous, 'markets': results}


def _has_market_data(summary):
    return any(row['indexChangePct'] is not None or row['sample']
               or any(window['sample'] for window in row['aboveMA'].values())
               for market, row in summary['markets'].items() if market in MARKETS)


def cached_market_summary(conn, day):
    path = _master_path()
    key = (day, path.stat().st_mtime_ns)
    now = time.monotonic()
    hit = _chart_cache.get(key)
    if hit is None or now >= hit['until']:
        members = load_members(path)
        # Keep every denominator on the same SQLite snapshot while the nightly batch writes.
        with conn:
            conn.execute('BEGIN')
            summary = market_summary(conn, members, day.isoformat(), _previous_session(day).isoformat())
        hit = {'until': now + 15 * 60, 'data': summary if _has_market_data(summary) else None}
        for old in [k for k, v in _chart_cache.items() if now >= v['until'] or k[1] != key[1]]:
            _chart_cache.pop(old, None)
        _chart_cache[key] = hit
    return hit['data']


def _has_stock_data(summary):
    """True once the basis day's stock bars are in (the index alone does not count)."""
    return bool(summary) and any(
        row.get('sample') or any(window['sample'] for window in row['aboveMA'].values())
        for market, row in summary['markets'].items() if market in MARKETS)


def close_overview(conn, scan_cache, now, logger=None):
    """Return (basis, current, shown) for the market-temperature close cards.

    The basis flips to today at 20:00 KST, but the nightly batch that stores today's stock
    bars and scanner results starts at 20:10. Until each part is ready, show the previous
    session's close for that part (each part keeps its own asOf) instead of '미집계'.
    `current` holds only today's parts and is what gets saved as today's history.
    """
    basis = close_basis(now)
    current = {'market': None, 'scanners': None}
    try:
        current['market'] = cached_market_summary(conn, basis)
    except Exception:
        if logger:
            logger.exception('마감 시장 체력 집계 실패')
    if scan_cache is not None:
        try:
            current['scanners'] = scanner_summary(conn, scan_cache, basis.isoformat(), now)
        except Exception:
            if logger:
                logger.exception('검색기 포착 현황 집계 실패')
    shown = dict(current)
    previous = _previous_session(basis)
    if not _has_stock_data(current['market']):
        try:
            fallback = cached_market_summary(conn, previous)
            if _has_stock_data(fallback):
                shown['market'] = fallback
        except Exception:
            if logger:
                logger.exception('직전 거래일 시장 체력 집계 실패')
    if current['scanners'] is None and scan_cache is not None:
        try:
            shown['scanners'] = scanner_summary(conn, scan_cache, previous.isoformat(), now)
        except Exception:
            if logger:
                logger.exception('직전 거래일 검색기 포착 현황 집계 실패')
    return basis, current, shown


def scanner_summary(conn, scan_cache, basis, now):
    from shape_scan import public_snapshot

    current = (scan_cache or {}).get('shapeSelection')
    if (not isinstance(current, dict) or current.get('status') != 'ok'
            or current.get('strategyVersion') != 'chart-first-v2'
            or scan_cache.get('dataDate') != basis):
        return None
    snapshot = public_snapshot(current, now=now, basis=basis)
    if not snapshot:
        return None

    return _scanner_counts(conn, basis, snapshot, current)


def _scanner_counts(conn, basis, snapshot=None, current=None):
    from shape_scan import GROUPS

    # Tracks count newly registered observations before the final menu filters. Compare
    # tracks with tracks, and only use dates on which the DB actually has track rows.
    prefix = 'pattern:shape-v2:'
    try:
        rows = conn.execute(
            'SELECT scanner, detected_date, COUNT(DISTINCT code) FROM pattern_tracks '
            "WHERE scanner IN (%s) AND detected_date BETWEEN date(?, '-30 days') AND ? "
            'GROUP BY scanner, detected_date' % ','.join('?' for _ in GROUPS),
            (*(prefix + key for key in GROUPS), basis, basis))
        counts = {(name[len(prefix):], date): count for name, date, count in rows}
    except sqlite3.OperationalError as error:
        if 'no such table: pattern_tracks' not in str(error):
            raise
        counts = {}

    if snapshot is None and not any(date == basis for _, date in counts):
        return None
    prior_date = max((date for key, date in counts if date < basis), default=None)
    return {
        'asOf': basis,
        'previousTrackDate': prior_date,
        # KOSPI 종가가 60일선 아래인지(True/False). 확인하지 못했으면 None.
        'marketRest': ((snapshot or {}).get('quiet') or {}).get('marketRest'),
        'groups': {
            key: {
                'candidates': (len({row['code'] for row in snapshot['groups'][key] if row.get('code')})
                               if current and key in current['groups'] else None),
                'tracked': counts.get((key, basis)),
                'trackDelta': (counts[key, basis] - counts[key, prior_date]
                               if (key, basis) in counts and (key, prior_date) in counts else None),
            } for key in GROUPS
        },
    }


def ensure_history_schema(conn):
    conn.execute('CREATE TABLE IF NOT EXISTS market_temp_close_history ('
                 'date TEXT NOT NULL PRIMARY KEY, overview_json TEXT NOT NULL)')


def save_history(conn, day, overview):
    if not any(overview.values()):
        return
    saved = _saved_overview(conn, day)
    saved.update({key: value for key, value in overview.items() if value is not None})
    row = (day, json.dumps(saved, ensure_ascii=False, separators=(',', ':')))
    with conn:
        conn.execute(
            'INSERT INTO market_temp_close_history(date, overview_json) VALUES (?, ?) '
            'ON CONFLICT(date) DO UPDATE SET overview_json=excluded.overview_json '
            'WHERE overview_json != excluded.overview_json', row)


def _saved_overview(conn, day):
    try:
        row = conn.execute('SELECT overview_json FROM market_temp_close_history WHERE date=?', (day,)).fetchone()
    except sqlite3.OperationalError as error:
        if 'no such table: market_temp_close_history' not in str(error):
            raise
        return {}
    return json.loads(row[0]) if row else {}


@lru_cache(maxsize=32)
def _reconstruct_market(day, master_path, master_mtime, cache_window):
    members = load_members(master_path)
    conn = db_schema.get_conn(read_only=True)
    try:
        conn.execute('BEGIN')
        summary = market_summary(conn, members, day)
    finally:
        conn.close()
    return summary if _has_market_data(summary) else None


def historical_overview(day):
    basis = day.isoformat()
    if not is_kr_trading_day(day):
        return {'market': None, 'scanners': None}
    conn = db_schema.get_conn(read_only=True)
    try:
        saved = _saved_overview(conn, basis)
        scanners = saved.get('scanners') or _scanner_counts(conn, basis)
    finally:
        conn.close()
    market = saved.get('market')
    if market is None:
        if not _history_lock.acquire(blocking=False):
            raise HistoryBusy
        try:
            path = _master_path()
            market = _reconstruct_market(basis, path, path.stat().st_mtime_ns, int(time.monotonic() // 900))
        finally:
            _history_lock.release()
    return {'market': market, 'scanners': scanners}


def trend_overview(conn, start, end, index_snapshots=None):
    """Read a bounded period from existing confirmed/saved data only.

    No backfill, per-day reconstruction, supplier requests, or DB writes. Missing
    trading dates remain explicit null points; weekends aren't fabricated bars.
    Investor amounts use the existing investor_trend_daily unit: 억원.
    """
    if end < start or (end - start).days > 365:
        raise ValueError('시작일부터 현재까지 최대 366일을 조회할 수 있습니다.')
    import market_temp_score
    snapshots = index_snapshots if index_snapshots is not None else {
        market: index_daily_history.peek(market) for market in MARKETS}
    dates = [start + timedelta(days=i) for i in range((end - start).days + 1)]
    sessions = [day.isoformat() for day in dates if is_kr_trading_day(day)]

    def rows(sql, args):
        try:
            return conn.execute(sql, args).fetchall()
        except sqlite3.OperationalError as error:
            if 'no such table:' not in str(error):
                raise
            return []

    archived = {}
    for day, raw in rows('SELECT date, overview_json FROM market_temp_close_history WHERE date BETWEEN ? AND ? ORDER BY date', (start.isoformat(), end.isoformat())):
        try:
            archived[day] = json.loads(raw)
        except (ValueError, TypeError):
            continue
    captured = {}
    for day, components, breadth, stamp in rows('SELECT date, components_json, breadth_json, updated_at FROM market_temp_snapshot WHERE date BETWEEN ? AND ? ORDER BY date', (start.isoformat(), end.isoformat())):
        try:
            b = json.loads(breadth) if breadth else {}
        except (ValueError, TypeError):
            b = {}
        try:
            score = market_temp_score.build_axes(json.loads(components))['score100'] if components else None
        except (ValueError, TypeError, KeyError):
            score = None
        captured[day] = {'breadth': b, 'score': score, 'updatedAt': stamp}
    investor = {market: {} for market in MARKETS}
    for market in MARKETS:
        for day, foreign, institution in rows('SELECT date, frgn_amt, orgn_amt FROM investor_trend_daily WHERE market=? AND date BETWEEN ? AND ? ORDER BY date', (market, start.strftime('%Y%m%d'), end.strftime('%Y%m%d'))):
            investor[market][_iso_day(day)] = {'foreignNet': foreign, 'institutionNet': institution}

    def finite(v):
        return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)

    confirmed = {}
    for market in MARKETS:
        confirmed[market] = {r['date']: r['close'] for r in snapshots.get(market, {}).get('rows', [])
                             if r.get('confirmed') is True and _positive(r.get('close')) and r['date'] <= end.isoformat()}
    points = []
    for day in sessions:
        capture = captured.get(day, {})
        overview = (archived.get(day) or {}).get('market') or {}
        markets = overview.get('markets') if overview.get('asOf') == day else {}
        point = {'date': day, 'score': capture.get('score'), 'markets': {}}
        above = ((markets or {}).get('all') or {}).get('aboveMA') or {}
        point['aboveMA'] = {str(window): (above.get(str(window)) or above.get(window) or {}).get('pct') for window in WINDOWS}
        for market in MARKETS:
            close = confirmed[market].get(day)
            prior = confirmed[market].get(_previous_session(date.fromisoformat(day)).isoformat())
            b = ((capture.get('breadth') or {}).get('byMarket') or {}).get(market) or {}
            n, up = b.get('total'), b.get('up')
            supply = investor[market].get(day, {})
            point['markets'][market] = {
                'close': close, 'dailyChangePct': round(100 * (close / prior - 1), 4) if close is not None and prior else None,
                'upRatio': round(100 * up / n, 2) if finite(n) and n > 0 and finite(up) and 0 <= up <= n else None,
                'breadthSample': n if finite(n) and n > 0 else None,
                'medianChangePct': ((markets or {}).get(market) or {}).get('medianChangePct'),
                'foreignNet': supply.get('foreignNet') if finite(supply.get('foreignNet')) else None,
                'institutionNet': supply.get('institutionNet') if finite(supply.get('institutionNet')) else None,
            }
        points.append(point)
    summaries, briefing = {}, []
    labels = {'KOSPI': '코스피', 'KOSDAQ': '코스닥'}
    for market in MARKETS:
        valid = [p for p in points if p['markets'][market]['close'] is not None]
        first, last = (valid[0], valid[-1]) if valid else (None, None)
        base = first['markets'][market]['close'] if first else None
        for point in points:
            value = point['markets'][market]['close']
            point['markets'][market]['indexed'] = round(100 * value / base, 4) if base and value is not None else None
        change = round(100 * (last['markets'][market]['close'] / base - 1), 2) if base and len(valid) >= 2 else None
        summaries[market] = {'baseDate': first['date'] if first else None, 'lastDate': last['date'] if last else None,
                             'startClose': base, 'lastClose': last['markets'][market]['close'] if last else None,
                             'periodChangePct': change, 'observations': len(valid)}
        peak = max(valid, key=lambda p: p['markets'][market]['close']) if valid else None
        drawdown = round(100 * (last['markets'][market]['close'] / peak['markets'][market]['close'] - 1), 2) if len(valid) >= 2 else None
        summaries[market].update(peakDate=peak['date'] if peak else None,
                                 peakClose=peak['markets'][market]['close'] if peak else None, drawdownFromPeakPct=drawdown)
        if change is not None:
            briefing.append({'kind': 'index', 'text': f"{labels[market]}는 {first['date'][5:]} 종가부터 {last['date'][5:]} 종가까지 {change:+.2f}% 변했습니다."})
        if drawdown is not None and drawdown < 0:
            briefing.append({'kind': 'pullback', 'text': f"{labels[market]}는 기간 최고 종가를 기록한 {peak['date'][5:]} 대비 {last['date'][5:]} 종가가 {drawdown:+.2f}% 낮습니다."})
        daily = [p for p in points if p['markets'][market]['dailyChangePct'] is not None]
        if daily:
            shock = max(daily, key=lambda p: abs(p['markets'][market]['dailyChangePct']))
            briefing.append({'kind': 'turn', 'text': f"{labels[market]}의 확인된 기록 중 가장 큰 하루 변동은 {shock['date'][5:]} {shock['markets'][market]['dailyChangePct']:+.2f}%입니다."})
        breadth = [p for p in points if p['markets'][market]['upRatio'] is not None]
        if len(breadth) >= 2:
            a, b = breadth[0], breadth[-1]
            av, bv = a['markets'][market]['upRatio'], b['markets'][market]['upRatio']
            briefing.append({'kind': 'breadth', 'text': f"{labels[market]} 상승 종목 비율은 {a['date'][5:]} {av:.1f}%에서 {b['date'][5:]} {bv:.1f}%로 {bv-av:+.1f}%p 변했습니다."})
        flows = [p['markets'][market]['foreignNet'] for p in points]
        if flows and all(v is not None for v in flows):
            total = math.fsum(flows)
            briefing.append({'kind': 'flow', 'text': f"이 기간 {labels[market]} 외국인 일별 순매수 합계는 {total:+,.0f}억원입니다."})
        for a, b in zip(points, points[1:]):
            av, bv = a['markets'][market]['foreignNet'], b['markets'][market]['foreignNet']
            if av is not None and bv is not None and av * bv < 0:
                briefing.append({'kind': 'flow-turn', 'text': f"{b['date'][5:]} {labels[market]} 외국인 수급은 직전 거래일 대비 {'순매수' if bv > 0 else '순매도'}로 전환했습니다({bv:+,.0f}억원)."})
    observed = [p['date'] for p in points if any(p['markets'][m]['close'] is not None for m in MARKETS)]
    return {'startDate': start.isoformat(), 'endDate': end.isoformat(), 'calendarDays': len(dates),
            'tradingDays': len(sessions), 'observedSessions': len(observed), 'lastConfirmedDate': observed[-1] if observed else None,
            'points': points, 'summary': summaries, 'briefing': briefing,
            'startOverview': archived.get(start.isoformat()),
            'source': {'index': 'KIS 저장 확정 종가', 'breadth': 'KIS 시장 폭 저장 스냅샷', 'investor': '저장 투자자별 일별 순매수·억원', 'score': '저장 구성값을 같은 시장 방향 산식으로 재계산'},
            'note': '저장된 확정 종가와 실제 관측만 표시합니다. 장중 현재가·휴장일·결측값을 채우지 않으며, 과거의 당시 전망과 기간 회고를 구분합니다.'}


def historical_sections(conn, day):
    """Exact-date saved values only. Never uses today's cache or fills gaps."""
    basis = day.isoformat()
    def query(sql, args=()):
        try:
            return conn.execute(sql, args).fetchall()
        except sqlite3.OperationalError as error:
            if 'no such table:' not in str(error):
                raise
            return []
    def finite(value):
        return isinstance(value, (int,float)) and not isinstance(value,bool) and math.isfinite(value)
    def chart(symbol, label, unit):
        rows=query('SELECT close FROM future_chart WHERE symbol=? AND date IN (?,?) ORDER BY CASE WHEN date=? THEN 0 ELSE 1 END LIMIT 1',(symbol,day.strftime('%Y%m%d'),basis,day.strftime('%Y%m%d')))
        value=rows[0][0] if rows and finite(rows[0][0]) else None
        return dict(label=label,value=value,unit=unit,date=basis,source='해당 시장 기준일 저장 일봉 종가')
    glance=[chart('KOSPI','코스피','pt'),chart('KOSDAQ','코스닥','pt'),chart('USDKRW','원/달러','원')]
    commodities=[chart('WTI','WTI 원유','달러/배럴'),chart('BRENT','브렌트유','달러/배럴'),chart('GOLD','금 선물','달러/온스')]
    crypto=[chart('BTC','비트코인','원'),chart('ETH','이더리움','원'),chart('USDT','테더','원')]
    sentiment=[chart('VIX','VIX',''),chart('KTB3Y','국고채 3년','%'),chart('US10Y','미국채 10년','%')]
    for market,label in [('KOSPI','코스피'),('KOSDAQ','코스닥')]:
        rows=query('SELECT frgn_amt,orgn_amt,ind_amt FROM investor_trend_daily WHERE market=? AND date=?',(market,day.strftime('%Y%m%d')))
        for i,actor in enumerate(['외국인','기관','개인']):
            value=rows[0][i] if rows and finite(rows[0][i]) else None
            sentiment.append(dict(label=label+' '+actor+' 순매수',value=value,unit='억원',date=basis,source='저장 일별 수급'))
    ranks=[];classification=None
    # Keep the labels that were actually recorded; never rename old memberships.
    for table,version in [('market_temp_familiar_v3_industry_rank','familiar-v3'),('market_temp_familiar_v2_industry_rank','familiar-v2'),('market_temp_familiar_v1_industry_rank','familiar-v1'),('market_temp_business_industry_rank','사업분야 구분'),('market_temp_krics_industry_rank','KRICS'),('market_temp_industry_rank','기존 테마')]:
        rows=query('SELECT rank,industry FROM '+table+' WHERE date=? ORDER BY rank LIMIT 10',(basis,))
        if rows:
            ranks=[dict(rank=r[0],industry=r[1]) for r in rows];classification=version;break
    return dict(date=basis,glance=glance,commodities=commodities,crypto=crypto,sentiment=sentiment,
                sectorRanks=ranks,sectorClassification=classification,
                note='선택일 저장 자료만 표시합니다. 해외·가상자산 일봉은 해당 시장의 기준일 종가이며 국내 장중 같은 시각의 값이 아닙니다. 미저장 값과 거래량·거래대금 원금은 복원하지 않습니다.')
