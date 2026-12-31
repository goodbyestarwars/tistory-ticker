"""Bounded, DB-only morphology selection for the public web scanner.
Legacy patterns, signal reviews, hits, tracks and order feeds are untouched.
Selected rows are also kept as observation tracks under their own
`pattern:shape:<group>` keys so the menus can be judged by later highs.
"""
import json
import math
from pathlib import Path
import subprocess
import tempfile
from datetime import datetime, timezone
import db_schema
import daily_scan_cache
import exit_plan
import earn_signal
import pattern_detect as pd

VERSION = 'shape-selection-v1'
GROUPS = ('liveFlow', 'trendBreakout', 'bottomFormation', 'pullbackRebreak', 'longTermQuality', 'leaderPullback',
          'sideBreakout', 'upMarketLeader', 'oversoldRebound', 'maRebreak', 'sectorRebound', 'sectorTurn', 'fanLeader', 'bottomTurn', 'surgePullback', 'convergeTurn', 'summitRest', 'channelBreakout')
# 2026-11-20 독립 메뉴 leaderPullback(주도주 조용한 눌림)은 추가 키다. 이전 스냅샷에 없으면 빈 목록으로 채워 다른 메뉴를 막지 않는다.
# 2026-12-02 sideBreakout(역배열 끝 옆배열 장대 돌파)·upMarketLeader(상승장 강한 종목)도 추가 키다.
# 2026-12-12 oversoldRebound(낙폭과대 반등, 단타 관찰)도 추가 키다.
# 2026-12-13 maRebreak(눌림·재돌파 단순형, 중장기 관찰)도 추가 키다. 기존 pullbackRebreak는 그대로 계산한다.
# 2026-12-23 sectorRebound(업종 급락 반등, 단타)·sectorTurn(급락 전환, 스윙)·fanLeader(부챗살 주도주, 중장기)도 추가 키다.
# 2026-12-29 surgePullback(급등 후 20일선 눌림, 중장기)도 추가 키다. 사용자 지시로 PAPER_KEYS(모의 기록)와 매도 추적에는 넣지 않는다.
# 2026-12-26 bottomTurn(바닥 반전, 스윙, 자동매매 탭)도 추가 키다.
# 2026-12-29 convergeTurn(바닥 수렴 전환, 중장기)도 추가 키다. 모의 기록·매도 추적에는 넣지 않는다.
# 2026-12-31 summitRest(정상 앞 숨고르기, 중장기)도 추가 키다. 거래가 붙은 날(summitRest)과 대기(summitRestWait)를 다른 추적 키로 쌓고, 매도 추적은 앞의 것만 집계한다.
# 2027-01-01 channelBreakout(하락 채널 돌파, 스윙)도 추가 키다. 돌파한 날만 추적하고, 하루 수십 종목인 대기(channelBreakoutWait)는 쌓지 않는다.
OPTIONAL_GROUPS = ('leaderPullback', 'sideBreakout', 'upMarketLeader', 'oversoldRebound', 'maRebreak',
                   'sectorRebound', 'sectorTurn', 'fanLeader', 'bottomTurn', 'surgePullback', 'convergeTurn', 'summitRest', 'channelBreakout')
TRACK_PREFIX = 'pattern:shape:'
BENCHMARKS = ('KOSPI', 'KOSDAQ')
EDGE_PREFIX = 'pattern:edge:'
EDGE_KEYS = ('surgeNextDay', 'gapVolumeClose', 'rsHighResidual', 'quietLeaderPullback', 'timeLagAccumulation',
             'revSideBreakout', 'upMarketLeader', 'oversoldRebound', 'maRebreak', 'sectorRebound', 'sectorTurn', 'fanLeader', 'bottomTurn', 'surgePullback', 'convergeTurn', 'summitRest', 'summitRestWait', 'channelBreakout')
# 2026-12-24 사용자 지시("모의기록 쌓아"): 새 검색기 4개는 신호를 빠짐없이 쌓는다. 화면 목록은 60건에서 잘리고, 추적기는 같은 종목이
# 추적 중(최대 20일)이면 건너뛰어 3일짜리 매매가 끝난 뒤의 재신호가 빠졌다. 보유 중 재신호는 exit_plan.summarize가 매매로 세지 않는다.
PAPER_KEYS = ('oversoldRebound', 'sectorRebound', 'sectorTurn', 'fanLeader', 'bottomTurn')
# 2026-11-20 관찰 전용: 주도주 조용한 눌림 중 최근 분기 실적 개선(earn_signal EARN) 종목만 따로 쌓는다(연구 'QLP & EARN').
EARN_TRACK = 'quietLeaderPullbackEarn'


def tag_earn(buckets, funds, basis):
    """주도주 조용한 눌림 행에 patternDetail.earn을 붙인다. 표시·선정·주문에는 쓰지 않는다."""
    try:
        table = earn_signal.earn_table(funds, basis)
    except Exception:
        return dict(version='earn-v1', status='error')
    tagged = 0
    for bucket in buckets:
        for items in (bucket or {}).values():
            for r in items or []:
                d = r.get('patternDetail') or {}
                if any((t or {}).get('key') == 'quietLeaderPullback' for t in d.get('edgeSignals') or []):
                    d['earn'] = dict(table.get(r.get('code')) or {'improved': None}, version='earn-v1', observationOnly=True)
                    tagged += 1
    return dict(version='earn-v1', status='ok', ranked=len(table), tagged=tagged, pctCut=earn_signal.EARN_PCT)


def record_tracks(snapshot, conn=None):
    """Reuse pattern_tracker for observation-only follow-up of each selected row.

    Separate scanner keys keep legacy tracker statistics unchanged; existing open
    tracks and same-day reruns are left as they are (record_new is idempotent).
    """
    import pattern_tracker
    own = conn is None
    conn = conn or db_schema.get_conn()
    try:
        # Track every shape candidate (before the relative-strength filter) so the
        # filter itself can be judged later from patternDetail.myWay.
        groups = snapshot.get('observed') or snapshot.get('groups') or {}
        prefix = 'pattern:shape-v2:' if snapshot.get('strategyVersion') == 'chart-first-v2' else TRACK_PREFIX
        out = {key: pattern_tracker.record_new(conn, snapshot['dataDate'], prefix + key,
                                               [r for r in groups.get(key) or [] if not (r.get('patternDetail') or {}).get('edgeOnly')
                                                and not (r.get('patternDetail') or {}).get('promotedEdge')])
               for key in GROUPS}
        # Research tags (edge-v1) get their own scanner keys so menu statistics stay unchanged.
        for edge in EDGE_KEYS:
            rows, seen = [], set()
            paper = (snapshot.get('paper') or {}).get(edge) if edge in PAPER_KEYS else None
            if paper is not None:
                out[EDGE_PREFIX + edge] = pattern_tracker.record_new(conn, snapshot['dataDate'], EDGE_PREFIX + edge, paper, repeat=True)
                continue
            for key in GROUPS:
                # 승격된 연구 태그(promotedEdge)는 공개 groups에 있으므로 함께 읽어 같은 연구 키로 추적한다.
                for r in (groups.get(key) or []) + (snapshot.get('groups', {}).get(key) or []) + (snapshot.get('research', {}).get(key) or []):
                    tags = (r.get('patternDetail') or {}).get('edgeSignals') or []
                    if r.get('code') not in seen and any(t.get('key') == edge for t in tags):
                        seen.add(r.get('code')); rows.append(r)
            out[EDGE_PREFIX + edge] = pattern_tracker.record_new(conn, snapshot['dataDate'], EDGE_PREFIX + edge, rows)
            if edge == 'quietLeaderPullback':
                earn_rows = [r for r in rows if ((r.get('patternDetail') or {}).get('earn') or {}).get('improved') is True]
                out[EDGE_PREFIX + EARN_TRACK] = pattern_tracker.record_new(conn, snapshot['dataDate'], EDGE_PREFIX + EARN_TRACK, earn_rows)
        return out
    finally:
        if own:
            conn.close()


# 2026-11-20 사용자 지시("확실하면 남기고 아니면 모니터링 및 수정 대상"): 모든 검색기의 기존 추적 기록(pattern_tracks)을
# 60일선 매도(exit-v2)·20일선 매도(exit-v1) 실제 결과로 매일 집계한다(전체 / KOSPI 60일선 위인 날만). 읽기 전용, 선정·화면·주문 불변.
# 다시 쓸 기준은 docs/SCANNER_MONITORING_2026-11-20.md.
MONITOR_KEYS = tuple('pattern:shape-v2:' + g for g in ('liveFlow', 'trendBreakout', 'bottomFormation', 'pullbackRebreak', 'longTermQuality')) + tuple(
    'pattern:' + k for k in ('pullback', 'doubleBottom', 'invHeadShoulders', 'maCloudBreakout', 'risingLows', 'shortTermMaBreakout',
                             'boxRangeLow', 'firstPullbackBreakout', 'longTermQuality', 'accumulationBar')) + tuple(
    EDGE_PREFIX + k for k in ('quietLeaderPullback', 'rsHighResidual', 'surgeNextDay', 'gapVolumeClose', 'timeLagAccumulation',
                              'revSideBreakout', 'upMarketLeader'))


def kospi_up_dates(conn):
    """저장된 KOSPI 확정 종가가 60일 평균 위인 날짜 집합(YYYY-MM-DD). 새 호출 없음."""
    rows = []
    for r in db_schema.load_future_chart_since(conn, 'KOSPI', ''):
        d = str(r.get('date', '')).replace('-', '')
        c = r.get('close')
        if len(d) == 8 and isinstance(c, (int, float)) and math.isfinite(c) and c > 0:
            rows.append((d[:4] + '-' + d[4:6] + '-' + d[6:], float(c)))
    rows.sort()
    return {rows[i][0] for i in range(59, len(rows)) if rows[i][1] > sum(c for _, c in rows[i - 59:i + 1]) / 60}


def entry_ok_dates(conn):
    """매수일(다음 거래일)이 당일 지수 하락일(market-day-v1)이 아닌 포착일 집합(YYYY-MM-DD). 새 호출 없음."""
    import market_day
    rows = []
    for r in db_schema.load_future_chart_since(conn, 'KOSPI', ''):
        d = str(r.get('date', '')).replace('-', '')
        c = r.get('close')
        if len(d) == 8 and isinstance(c, (int, float)) and math.isfinite(c) and c > 0:
            rows.append((d[:4] + '-' + d[4:6] + '-' + d[6:], float(c)))
    rows.sort()
    return market_day.entry_ok_signal_dates(rows)


def monitor_summary(conn):
    try:
        up = kospi_up_dates(conn)
    except Exception:
        up = None
    try:
        calm = entry_ok_dates(conn)
    except Exception:
        calm = None
    out = {}
    for key in MONITOR_KEYS:
        try:
            item = {'all': exit_plan.track_summary(conn, key)}
            if up is not None:
                item['kospiAbove60'] = exit_plan.track_summary(conn, key, date_ok=up.__contains__)
            if calm is not None:
                item['entryDayOk'] = exit_plan.track_summary(conn, key, date_ok=calm.__contains__)
            out[key] = item
        except Exception as error:
            out[key] = {'status': 'error', 'error': type(error).__name__}
    return dict(version='scanner-monitor-v1', observationOnly=True, kospiAbove60Known=up is not None,
                entryDayOkKnown=calm is not None, entryDayRule='market-day-v1', scanners=out)


def load_benchmarks(conn, basis):
    """Stored KOSPI/KOSDAQ daily closes (same source as signal_review); no provider call.

    An index without the basis-day close is left out so the worker reports the
    relative-strength check as missing instead of judging against stale data.
    """
    out = {}
    for symbol in BENCHMARKS:
        rows = []
        for r in db_schema.load_future_chart_since(conn, symbol, ''):
            d = str(r.get('date', '')).replace('-', '')
            c = r.get('close')
            if len(d) == 8 and isinstance(c, (int, float)) and math.isfinite(c) and c > 0:
                rows.append(dict(date=d[:4] + '-' + d[4:6] + '-' + d[6:], close=float(c)))
        rows.sort(key=lambda r: r['date'])
        if rows and rows[-1]['date'] == basis:
            out[symbol] = rows[-260:]  # 120-day beta for edgeSignalsOf needs 141 aligned closes
    return out if len(out) == len(BENCHMARKS) else {}


# 바닥 수렴 전환·정상 앞 숨고르기·하락 채널 돌파는 거래가 마르는 자리라 20일 평균 거래대금 10억원부터 본다. 다른 검색기와 순위 계산은 30억원 그대로다.
CONVERGE_MIN_VALUE = 1_000_000_000


def eligible(stock, rows, basis, min_value=pd.MIN_AVG_TRADING_VALUE_20D):
    if not rows or len(rows) < 24 or rows[-1].get('date') != basis or pd.is_excluded_stock(stock, rows):
        return False
    dates = [r.get('date', '') for r in rows]
    if not all(dates) or dates != sorted(set(dates)):
        return False
    try:
        for r in rows:
            if any(isinstance(r[k], bool) or not isinstance(r[k], (int, float)) or not math.isfinite(r[k])
                   for k in ('open', 'high', 'low', 'close', 'volume')):
                return False
            if not (0 < r['low'] <= min(r['open'], r['close']) <= max(r['open'], r['close']) <= r['high']) or r['volume'] < 0:
                return False
        cap = float(stock.get('market_cap_eok') or 0)
        value = sum(r['close'] * r['volume'] for r in rows[-20:]) / 20
        return math.isfinite(cap) and cap >= pd.COMMON_MARKET_CAP_MIN_EOK and value >= min_value
    except (KeyError, TypeError, ValueError):
        return False


HISTORY_BARS = 320  # 224일선의 20봉 전 값·최근 250봉 매물대에 필요한 길이. 기존 검색기가 쓰는 224봉 입력은 그대로 둔다.


def add_sector_return(table, industry, rows, basis):
    """업종별 5봉 등락률 합계에 한 종목을 더한다(연구와 같은 범위: 20일 평균 거래대금 5억원·종가 1,000원 이상)."""
    if not industry or industry == '미분류' or len(rows) < 24 or rows[-1].get('date') != basis:
        return
    try:
        close, before = float(rows[-1]['close']), float(rows[-6]['close'])
        value = sum(float(r['close']) * float(r['volume']) for r in rows[-20:]) / 20
    except (KeyError, TypeError, ValueError):
        return
    if not (close >= 1000 and before > 0 and value >= 5e8 and float(rows[-1]['volume']) > 0):
        return
    item = table.setdefault(industry, [0.0, 0])
    item[0] += close / before - 1
    item[1] += 1


def sector_returns(table):
    return {k: dict(ret5Pct=v[0] / v[1] * 100, count=v[1]) for k, v in table.items() if v[1]}


def refresh():
    # Independent observation cache; a failure cannot change legacy candidates.
    try:
        import chart_flow_scan
        chart_flow_scan.refresh()
    except Exception as error:
        import logging
        logging.getLogger('shape_scan').warning('chart-flow refresh failed; previous snapshot preserved: %s', type(error).__name__)
    import rescan_patterns
    with open(daily_scan_cache.OUTPUT_FILE, encoding='utf-8') as f:
        original = json.load(f)
    basis = original.get('dataDate') or str(original.get('generatedAt') or '')[:10]
    from datetime import timedelta
    from zoneinfo import ZoneInfo
    from market_calendar import is_kr_trading_day
    now = datetime.now(ZoneInfo('Asia/Seoul'))
    completed = now if now.hour >= 20 else now - timedelta(days=1)
    while not is_kr_trading_day(completed):
        completed -= timedelta(days=1)
    if basis != completed.date().isoformat():
        raise ValueError('Daily basis is not the latest completed trading day')
    names, etfs = rescan_patterns.load_universe_metadata()
    caps = rescan_patterns.load_market_cap_cache()
    funds = rescan_patterns.load_fundamentals_cache()
    try:
        # 2026-11-14 주도주 조용한 눌림 업종 중복 제한용 WICS 업종(기존 공용 정적 자산). 실패하면 업종 미확인으로 진행한다.
        import market_board
        wics = market_board.load_wics_map() or {}
    except Exception:
        wics = {}
    conn = db_schema.get_conn()
    coverage = dict(universe=0, eligible=0, skipped=0)
    here = Path(__file__).resolve().parent
    repo = here if (here / 'scripts' / 'cloud-vm').is_dir() else here.parent.parent
    runner = repo / 'scripts' / 'cloud-vm' / 'shape_scan.js'
    try:
        with tempfile.TemporaryDirectory(prefix='ninepay-shape-') as tmp:
            incoming = Path(tmp) / 'input.jsonl'
            thin_file = Path(tmp) / 'thin.jsonl'
            sector_table = {}
            with incoming.open('w', encoding='utf-8') as stream, thin_file.open('w', encoding='utf-8') as thin:
                for code, in conn.execute('SELECT DISTINCT code FROM daily_prices ORDER BY code'):
                    coverage['universe'] += 1
                    name = names.get(code)
                    stock = dict(code=code, name=name or code, is_etf=(name in etfs), market_cap_eok=caps.get(code))
                    history = db_schema.load_daily_prices(conn, code)[-HISTORY_BARS:]
                    daily = history[-224:]
                    industry = (wics.get(code) or {}).get('industry')
                    add_sector_return(sector_table, industry, daily, basis)
                    if not name or not eligible(stock, daily, basis):
                        coverage['skipped'] += 1
                        if name and eligible(stock, daily, basis, CONVERGE_MIN_VALUE):
                            thin.write(json.dumps(dict(code=code, name=name, daily=daily, older=history[:-224], industry=industry), ensure_ascii=False) + '\n')
                        continue
                    coverage['eligible'] += 1
                    probe = dict(price=daily[-1]['close'], longTermLiquidity=pd.long_term_liquidity(daily, stock['market_cap_eok']))
                    financial = pd.long_term_financial_check(probe, funds.get(code))
                    # 2026-11-14 시간차 매집: 기존 확정 수급 저장분(investor_flow_daily, 주 단위) 최근 70일만 읽는다. 새 호출 없음.
                    # 조회 실패·미보유는 빈 목록 → 매집 판정만 '미확인'으로 건너뛰고 모양 선정은 그대로 진행한다.
                    try:
                        flow = [[r['date'], r['foreign_net'] + r['inst_net']]
                                for r in db_schema.load_investor_flow_daily(conn, code, limit=70)
                                if isinstance(r.get('foreign_net'), (int, float)) and isinstance(r.get('inst_net'), (int, float))]
                    except Exception:
                        flow = []
                    stream.write(json.dumps(dict(code=code, name=name, daily=daily, older=history[:-224], flow=flow, industry=industry, financialScreen=financial, longTermLiquidity=probe['longTermLiquidity']), ensure_ascii=False) + '\n')
            if not coverage['eligible']:
                raise ValueError('No eligible current daily data; preserve prior snapshot')
            try:
                benchmarks = load_benchmarks(conn, basis)
            except Exception:
                benchmarks = {}
            bench_file = Path(tmp) / 'benchmarks.json'
            bench_file.write_text(json.dumps(benchmarks), encoding='utf-8')
            sector_file = Path(tmp) / 'sectors.json'
            sector_file.write_text(json.dumps(sector_returns(sector_table), ensure_ascii=False), encoding='utf-8')
            result = subprocess.run(['node', str(runner), str(incoming), str(bench_file), str(sector_file), str(thin_file)], capture_output=True,
                                    text=True, encoding='utf-8', timeout=300, check=True)
            worker = json.loads(result.stdout)
            groups = worker['groups']
            observed = worker.get('observed') or groups
            relative_strength = worker.get('relativeStrength') or dict(status='missing')
            edge_signals = worker.get('edgeSignals') or dict(version='edge-v1', status='missing')
            extended = worker.get('extended') or {key: [] for key in GROUPS}
            research = worker.get('research') or {key: [] for key in GROUPS}
            quiet = worker.get('quiet') or dict(version='quiet-v1', role='advisory', status='missing')
            earn = tag_earn((groups, observed, research), funds, basis)
            try:
                # 2026-11-20 매도 기준 추적: 기존 연구 태그 포착 기록을 읽어 exit-v1/v2를 따로 집계(읽기 전용).
                exit_tracking = {'quietLeaderPullback': exit_plan.track_summary(conn, EDGE_PREFIX + 'quietLeaderPullback'),
                                 EARN_TRACK: exit_plan.track_summary(conn, EDGE_PREFIX + EARN_TRACK),
                                 # 2026-12-02 역배열 끝 옆배열 돌파 매도 기준(exit-sb1) 실제 추적.
                                 'revSideBreakout': exit_plan.track_summary(conn, EDGE_PREFIX + 'revSideBreakout',
                                                                            rules=exit_plan.BREAKOUT_RULES, current='exit-sb2'),
                                 # 2026-12-12 낙폭과대 반등 매도 기준(exit-or1) 실제 추적.
                                 'oversoldRebound': exit_plan.track_summary(conn, EDGE_PREFIX + 'oversoldRebound',
                                                                            rules=exit_plan.OVERSOLD_RULES, current='exit-or1'),
                                 # 2026-12-13 눌림·재돌파(단순형) 매도 기준(exit-mr1) 실제 추적.
                                 'maRebreak': exit_plan.track_summary(conn, EDGE_PREFIX + 'maRebreak',
                                                                      rules=exit_plan.MAREBREAK_RULES, current='exit-mr1'),
                                 # 2026-12-26 바닥 반전 매도 기준(exit-bt1) 실제 추적.
                                 'bottomTurn': exit_plan.track_summary(conn, EDGE_PREFIX + 'bottomTurn',
                                                                       rules=exit_plan.BOTTOM_RULES, current='exit-bt1'),
                                 # 2026-12-31 정상 앞 숨고르기 매도 기준(exit-sm1) 실제 추적. 대기 종목은 세지 않는다.
                                 'summitRest': exit_plan.track_summary(conn, EDGE_PREFIX + 'summitRest',
                                                                       rules=exit_plan.SUMMIT_RULES, current='exit-sm1'),
                                 # 2027-01-01 하락 채널 돌파 매도 기준(exit-cb1) 실제 추적. 대기 종목은 세지 않는다.
                                 'channelBreakout': exit_plan.track_summary(conn, EDGE_PREFIX + 'channelBreakout',
                                                                            rules=exit_plan.CHANNEL_RULES, current='exit-cb1'),
                                 # 2026-12-23 3종 검색기 매도 기준 실제 추적(각자 자기 규칙 하나만 집계).
                                 **{key: exit_plan.track_summary(conn, EDGE_PREFIX + key, rules={rule: exit_plan.THREE_RULES[rule]}, current=rule)
                                    for key, rule in (('sectorRebound', 'exit-sr1'), ('sectorTurn', 'exit-st1'), ('fanLeader', 'exit-fl1'))}}
            except Exception as error:
                exit_tracking = {'quietLeaderPullback': dict(version='exit-tracking-v1', status='error', error=type(error).__name__)}
            try:
                monitor = monitor_summary(conn)
            except Exception as error:
                monitor = dict(version='scanner-monitor-v1', status='error', error=type(error).__name__)
    finally:
        conn.close()
    at = datetime.now(timezone.utc).isoformat()
    for bucket in (groups, observed, extended, research):
        for items in bucket.values():
            for item in items:
                item.update(scannedAt=at, lastObservedAt=at, dataAsOf=basis)
                item['patternDetail']['scanned_at'] = at
    snapshot = dict(version=VERSION, mode='observation', orderAuthorized=False, status='ok',
                    scannedAt=at, dataDate=basis, coverage=coverage, groups=groups,
                    relativeStrength=relative_strength, edgeSignals=edge_signals,
                    strategyVersion=worker.get('strategyVersion'), extended=extended, research=research, quiet=quiet,
                    exitTracking=exit_tracking, earn=earn, monitor=monitor)
    def apply(cache):
        if cache.get('dataDate') != original.get('dataDate') or cache.get('generatedAt') != original.get('generatedAt'):
            raise ValueError('Daily snapshot changed during shape scan')
        cache['shapeSelection'] = snapshot
    daily_scan_cache.update(apply)
    try:
        # Pre-filter candidates go only to the tracker, not to the cached public snapshot.
        record_tracks(dict(snapshot, observed=observed, paper=worker.get('paper')))
    except Exception as error:
        # Tracking is a follow-up record; never lose the published snapshot over it.
        import logging
        logging.getLogger('shape_scan').warning('shape track record failed: %s', type(error).__name__)
    try:
        # 2026-12-28 기준봉 되돌림 뒤 20일선 회복 모의 기록(주문 없음). 저장된 일봉만 읽고, 실패해도 검색 결과에는 영향이 없다.
        import bar_reclaim_shadow
        shadow_conn = db_schema.get_conn()
        try:
            bar_reclaim_shadow.refresh(shadow_conn, basis, names, etfs)
        finally:
            shadow_conn.close()
    except Exception as error:
        import logging
        logging.getLogger('shape_scan').warning('bar reclaim shadow failed: %s: %s', type(error).__name__, error)
    try:
        # 2026-12-28 매물대 강한 돌파 뒤 돌파선 되돌림 모의 기록(주문 없음). 앞 기록과 서로 영향을 주지 않는다.
        import supply_return_shadow
        shadow_conn = db_schema.get_conn()
        try:
            supply_return_shadow.refresh(shadow_conn, basis, names, etfs)
        finally:
            shadow_conn.close()
    except Exception as error:
        import logging
        logging.getLogger('shape_scan').warning('supply return shadow failed: %s: %s', type(error).__name__, error)
    try:
        # 2026-12-28 횡보 뒤 전환(거래량 붙기 전) 모의 기록(주문 없음). 앞 기록과 서로 영향을 주지 않는다.
        import quiet_turn_shadow
        shadow_conn = db_schema.get_conn()
        try:
            quiet_turn_shadow.refresh(shadow_conn, basis, names, etfs)
        finally:
            shadow_conn.close()
    except Exception as error:
        import logging
        logging.getLogger('shape_scan').warning('quiet turn shadow failed: %s: %s', type(error).__name__, error)
    return snapshot



def public_snapshot(snapshot, now=None, basis=None):
    """Expose web observations only; recheck the existing financial expiry gate."""
    if not isinstance(snapshot, dict) or snapshot.get('version') != VERSION or snapshot.get('orderAuthorized') is not False or snapshot.get('mode') != 'observation':
        return None
    if basis is not None and snapshot.get('dataDate') != basis:
        return None
    try:
        evaluated = datetime.fromisoformat(snapshot['scannedAt'])
        age = ((now or datetime.now(timezone.utc)) - evaluated).total_seconds()
        if not 0 <= age <= 36 * 3600:
            return None
    except (KeyError, TypeError, ValueError):
        return None
    import copy
    out = copy.deepcopy(snapshot)
    for name in ('groups', 'extended', 'research'):
        if isinstance(out.get(name), dict):
            for key in OPTIONAL_GROUPS:
                out[name].setdefault(key, [])
    if not isinstance(out.get('groups'), dict) or any(not isinstance(out['groups'].get(k), list) for k in GROUPS):
        return None
    for name in ('extended', 'research'):
        if name in out and (not isinstance(out[name], dict) or any(not isinstance(out[name].get(k), list) for k in GROUPS)):
            return None
        if name in out:
            # A separate bucket must never bypass the long-term financial expiry gate.
            check = dict(version=1, excludedItems=[], reasonCounts={}, technical=len(out[name]['longTermQuality']))
            out[name]['longTermQuality'], _ = pd.validated_long_term_snapshot(
                {'patterns': {'longTermQuality': out[name]['longTermQuality']}, 'longTermFilter': check}, now=now)
    summary = dict(version=1, excludedItems=[], reasonCounts={}, technical=len(out['groups']['longTermQuality']))
    valid, _ = pd.validated_long_term_snapshot(
        {'patterns': {'longTermQuality': out['groups']['longTermQuality']}, 'longTermFilter': summary}, now=now)
    out['groups']['longTermQuality'] = valid
    return out

if __name__ == '__main__':
    result = refresh()
    print(json.dumps(dict(version=result['version'], coverage=result['coverage'],
                          counts={k: len(v) for k, v in result['groups'].items()})))
