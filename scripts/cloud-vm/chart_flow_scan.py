"""Chart-flow exploration only. DB input, existing chart engine, atomic cache.

Legacy swing assessments, candidates, snapshots and order feeds are never changed.
The separate worker is necessary because the old MA-based swing model cannot
express a confirmed low/high/retest sequence; auto-wave owns that calculation.
"""
import json
import re
from pathlib import Path
import sqlite3
import subprocess
import tempfile
from datetime import datetime, timezone, timedelta

import daily_scan_cache
import db_schema
import index_daily_history
import pattern_detect
import scan_inputs
import swing_model
from market_calendar import is_kr_trading_day

VERSION = 'chart-flow-v2'
FLOW_KEYS = ('upturn', 'uptrend_resume', 'uptrend', 'compression', 'downturn', 'downtrend', 'range_rebound',
             'rebound', 'pullback', 'bottoming', 'topping', 'range', 'mixed', 'up_forming', 'down_forming')
DATA_KEYS = ('inactive', 'short_history', 'data_stale', 'data_error')
KEYS = FLOW_KEYS + DATA_KEYS


MA_ALIGN_PERIODS = (5, 20, 60, 112, 224)


def ma_align(daily):
    """5·20·60(·112·224)일 종가 평균이 어디까지 차례로 놓였는지 본다(종목분석 이동평균선 필터 전용).
    숫자는 차례가 끊기지 않고 이어진 가장 긴 평균(up60·up112·up224, down도 같음), 나머지는 'mixed'.
    봉이 모자란 긴 평균은 판정하지 않고, 60봉이 안 되거나 종가가 빠지면 None(자료 부족)이다."""
    closes = [row.get('close') for row in daily[-MA_ALIGN_PERIODS[-1]:]]
    if len(closes) < 60 or not all(closes):
        return None
    averages = [sum(closes[-n:]) / n for n in MA_ALIGN_PERIODS if len(closes) >= n]
    gaps = [short - long for short, long in zip(averages, averages[1:])]
    for name, sign in (('up', 1), ('down', -1)):
        if all(gap * sign > 0 for gap in gaps[:2]):
            depth = 2
            while depth < len(gaps) and gaps[depth] * sign > 0:
                depth += 1
            return name + str(MA_ALIGN_PERIODS[depth])
    return 'mixed'


def ma224_touch(daily):
    """전날 종가는 224일선 아래, 마지막 날 고가는 224일선 이상이면 종가 위치로 'below'/'above', 아니면 'none'.
    선은 각 날의 종가 224개 평균. 225봉이 안 되거나 값이 빠지면 None(자료 부족)이다."""
    rows = daily[-225:]
    closes, high = [row.get('close') for row in rows], rows[-1].get('high') if rows else None
    if len(rows) < 225 or not all(closes) or not high:
        return None
    before, line = sum(closes[:-1]) / 224, sum(closes[1:]) / 224
    if closes[-2] >= before or high < line:
        return 'none'
    return 'above' if closes[-1] >= line else 'below'


def cloud_position(daily):
    """마지막 종가가 일목 구름의 'above'/'in'/'below' 중 어디인지. 구름을 못 구하면 None. 계산은 pattern_detect와 같다."""
    rows = daily[-100:]
    if not rows or not rows[-1].get('close') or not all(r.get('high') and r.get('low') for r in rows):
        return None
    cloud = pattern_detect.ichimoku_cloud_at(rows, len(rows) - 1)
    if not cloud:
        return None
    close = rows[-1]['close']
    return 'above' if close > cloud['top'] else 'below' if close < cloud['bottom'] else 'in'


# 2026-12-31 '보는 시각' 필터. 매수 조건이 아니며 값이 모자라면 모두 None(자료 부족)이다.
def chase_position(daily):
    """종가가 20일선에서 ATR14의 몇 배 떨어졌는지: below(-1 미만)/near(1까지)/far(2까지)/over."""
    rows = daily[-20:]
    if len(rows) < 20 or not all(r.get('close') and r.get('high') and r.get('low') for r in rows):
        return None
    atr = pattern_detect.compute_atr(rows)
    if not atr:
        return None
    gap = (rows[-1]['close'] - sum(r['close'] for r in rows) / 20) / atr
    return 'below' if gap < -1 else 'near' if gap <= 1 else 'far' if gap <= 2 else 'over'


def year_position(daily):
    """최근 250봉 고가의 10% 안이면 high, 저가의 20% 안이면 low, 나머지는 mid."""
    rows = daily[-250:]
    if len(rows) < 250 or not all(r.get('close') and r.get('high') and r.get('low') for r in rows):
        return None
    close = rows[-1]['close']
    if close >= max(r['high'] for r in rows) * .9:
        return 'high'
    return 'low' if close <= min(r['low'] for r in rows) * 1.2 else 'mid'


def close_position(daily):
    """마지막 봉의 고가~저가에서 종가 자리. 고가와 저가가 같으면 판정하지 않는다."""
    row = daily[-1] if daily else {}
    high, low, close = row.get('high'), row.get('low'), row.get('close')
    if not high or not low or not close or high <= low:
        return None
    place = (close - low) / (high - low)
    return 'upper' if place >= .7 else 'lower' if place <= .3 else 'mid'


def index_changes(market, basis):
    """소속 지수의 최근 20거래일 등락률 {날짜: (전일, 등락률)}. 기준일 봉이 없으면 빈 값."""
    rows = [r for r in index_daily_history.peek(market).get('rows') or [] if r.get('date') and r['date'] <= basis and r.get('close')]
    if len(rows) < 21 or rows[-1]['date'] != basis:
        return {}
    rows = rows[-21:]
    return {b['date']: (a['date'], b['close'] / a['close'] - 1) for a, b in zip(rows, rows[1:])}


def index_hold(daily, changes):
    """지수가 내린 날의 종목 등락률 합 / 지수 등락률 합. 내린 날이 3일 미만이거나 날짜가 빠지면 None."""
    down = {day: pair for day, pair in changes.items() if pair[1] < 0}
    closes = {r['date']: r.get('close') for r in daily[-30:]}
    if len(down) < 3 or not all(closes.get(day) and closes.get(before) for day, (before, _) in down.items()):
        return None
    ratio = sum(closes[day] / closes[before] - 1 for day, (before, _) in down.items()) / sum(change for _, change in down.values())
    return 'held' if ratio <= .6 else 'same' if ratio <= 1.3 else 'weak'


def flow_buyers(rows, daily):
    """최근 5거래일 외국인·기관 순매수 합의 부호. 일봉과 5일 날짜가 모두 맞을 때만 판정한다(rows는 최신순)."""
    days = [r['date'] for r in daily[-5:]][::-1]
    if len(days) < 5 or [r.get('date') for r in rows[:5]] != days:
        return None
    if any(r.get(k) is None for r in rows[:5] for k in ('foreign_net', 'inst_net')):
        return None
    foreign, inst = (sum(r[k] for r in rows[:5]) > 0 for k in ('foreign_net', 'inst_net'))
    return 'both' if foreign and inst else 'foreign' if foreign else 'inst' if inst else 'none'


def load_markets(repo):
    """종목 코드 → KOSPI/KOSDAQ. 저장소의 업종 지도(data/krics-map.js)를 읽는다."""
    try:
        text = (repo / 'data' / 'krics-map.js').read_text(encoding='utf-8')
    except OSError:
        return {}
    return dict(re.findall(r'"([0-9A-Za-z]{6})":\{[^{}]*?"market":"(KOSPI|KOSDAQ)"', text))


# 칸을 옮길지 정하는 데 앞선 10거래일의 판정이 더 필요하다(js/auto-wave.js SETTLE_LOOK).
SETTLE_LOOK = 10


def big_labels(daily, today):
    """오늘부터 10거래일 전까지 그날의 큰 흐름 이름. 60·120·224일선만 쓰므로 224봉이면 전체로 계산한 값과 같다."""
    closes = [row['close'] for row in daily if row.get('close')]
    labels = [today]
    for back in range(1, SETTLE_LOOK + 1):
        key = swing_model._classify_wave_key(closes[:-back][-240:], 60, 120, long_period=224)
        labels.append(swing_model.WAVE_LABELS.get(key))
    return labels


def refresh():
    original = json.loads(Path(daily_scan_cache.OUTPUT_FILE).read_text(encoding='utf-8'))
    basis = original.get('dataDate')
    if not basis:
        raise ValueError('Missing scan basis; preserve snapshot')
    now = datetime.now(timezone(timedelta(hours=9)))
    completed = now if now.hour >= 20 else now - timedelta(days=1)
    while not is_kr_trading_day(completed):
        completed -= timedelta(days=1)
    if basis != completed.date().isoformat():
        raise ValueError('Daily basis is not the latest completed trading day')
    # Reuse the other web scanners' public static stock dictionary loader.
    import rescan_patterns
    names, etf_names = rescan_patterns.load_universe_metadata()
    # 화면의 '잡주 제거' 판정용 시가총액(억원). 모르는 종목은 None으로 두고 지어내지 않는다.
    caps = rescan_patterns.load_market_cap_cache()
    old = original.get('swingScan') or {}
    existing = {r['code']: r for rows in (old.get('flowGroups') or {}).values() for r in rows}
    coverage = dict(etfExcluded=0, universe=0, current=0, stale=0, invalid=0, unresolved=0, classified=0, dataOnly=0, assigned=0)
    groups = {k: [] for k in KEYS}
    # Read-only connection: this observation scan cannot migrate/write the DB.
    conn = sqlite3.connect('file:' + str(Path(db_schema.DB_FILE).resolve()) + '?mode=ro', uri=True)
    quotes = {}
    here = Path(__file__).resolve().parent
    repo = here if (here / 'scripts' / 'cloud-vm').is_dir() else here.parent.parent
    markets = load_markets(repo)
    changes = {market: index_changes(market, basis) for market in ('KOSPI', 'KOSDAQ')}
    has_flow = bool(conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='investor_flow_daily'").fetchone())
    try:
        with tempfile.TemporaryDirectory(prefix='ninepay-chart-flow-') as tmp:
            incoming = Path(tmp) / 'daily.jsonl'
            with incoming.open('w', encoding='utf-8') as stream:
                for code, in conn.execute('SELECT DISTINCT code FROM daily_prices ORDER BY code'):
                    # 2026-12-23 사용자 지시: ETF·ETN은 차트 흐름 탐색에서 뺀다(금리·채권형이 '상승 추세'로 섞였다).
                    name = names.get(code, code)
                    if name in etf_names or ' ETN' in name or name.endswith('ETN') or 'ETN(' in name:
                        coverage['etfExcluded'] += 1
                        continue
                    coverage['universe'] += 1
                    stored = db_schema.load_daily_prices(conn, code)
                    daily = stored[-160:]
                    if not daily or daily[-1]['date'] != basis:
                        coverage['stale'] += 1
                    else:
                        coverage['current'] += 1
                    valid = bool(daily) and scan_inputs.valid_rows(daily, daily[-1]['date'], ('open', 'high', 'low', 'close', 'volume'))
                    if not valid:
                        coverage['invalid'] += 1
                    last = daily[-1] if valid else {}
                    previous = daily[-2]['close'] if valid and len(daily) > 1 else None
                    fresh = valid and daily[-1]['date'] == basis
                    quotes[code] = dict(existing.get(code) or {}, code=code, name=names.get(code, code),
                                        marketCapEok=caps.get(code),
                                        maAlign=ma_align(stored) if fresh else None,
                                        ma224Touch=ma224_touch(stored) if fresh else None,
                                        cloudPos=cloud_position(stored) if fresh else None,
                                        chasePos=chase_position(stored) if fresh else None,
                                        yearPos=year_position(stored) if fresh else None,
                                        closePos=close_position(stored) if fresh else None,
                                        indexHold=index_hold(stored, changes.get(markets.get(code)) or {}) if fresh else None,
                                        flow5=flow_buyers(db_schema.load_investor_flow_daily(conn, code, 5), stored) if fresh and has_flow else None,
                                        price=last.get('close'), volume=last.get('volume'), asOf=last.get('date'),
                                        tradingValue=last['close'] * last['volume'] if valid else None,
                                        changeRate=(last['close'] / previous - 1) * 100 if previous else None,
                                        volumeAvg20=round(sum(r['volume'] for r in daily[-20:]) / len(daily[-20:])) if valid else None)
                    if valid and not all(quotes[code].get(k) for k in ('bigWave','midWave','smallWave')):
                        # Newly visible rows also have real legacy timeframe
                        # context. Read the full stored history; never mistake
                        # the 160-bar morphology window for missing long data.
                        waves = swing_model.classify_wave_structure(stored)
                        for field, layer in (('bigWave','big'),('midWave','mid'),('smallWave','small')):
                            quotes[code][field] = waves[layer]['label']
                    stream.write(json.dumps(dict(code=code, daily=stored[-160 - SETTLE_LOOK:] if valid else [], asOf=basis,
                                             big=big_labels(stored, quotes[code].get('bigWave')) if valid else [])) + '\n')
            if not coverage['universe']:
                raise ValueError('No stored daily input; preserve snapshot')
            runner = repo / 'scripts' / 'cloud-vm' / 'chart_flow_scan.js'
            result = subprocess.run(['node', str(runner), str(incoming)], capture_output=True,
                                    text=True, encoding='utf-8', timeout=300, check=True)
            results = json.loads(result.stdout)
            if len(results) != coverage['universe'] or len({r['code'] for r in results}) != len(results):
                raise ValueError('Incomplete chart-flow worker output')
    finally:
        conn.close()
    for result in results:
        flow, code = result['flow'], result['code']
        if flow.get('version') != VERSION or flow.get('key') not in KEYS:
            raise ValueError('Invalid chart-flow contract')
        row = quotes[code]
        if flow['key'] == 'data_error':
            row.update(price=None, volume=None, tradingValue=None, changeRate=None, volumeAvg20=None)
        # Legacy wave context may remain, but the visible signal/location MUST
        # describe the morphology that actually selected the menu.
        stage = {'structure_confirmed':'구조 확인', 'forming':'형성 중', 'observed':'현재 관찰', 'data':'자료 상태'}[flow['stage']]
        row.update(chartFlow=flow, signal={'label': flow['reasons'][0]}, currentLocation=flow['label'] + ' · ' + stage)
        groups[flow['key']].append(row)
        coverage['classified' if flow['key'] in FLOW_KEYS else 'dataOnly'] += 1
        coverage['assigned'] += 1
    if coverage['assigned'] != coverage['universe']:
        raise ValueError('Unassigned stock; preserve snapshot')
    meta = dict(version=VERSION, dataDate=basis, source='Kiwoom ka10081 adjusted / daily_prices',
                marketScope='KRX', scannedAt=datetime.now(timezone.utc).isoformat(),
                observationOnly=True, coverage=coverage)

    def apply(cache):
        if cache.get('dataDate') != basis or cache.get('generatedAt') != original.get('generatedAt'):
            raise ValueError('Daily snapshot changed; preserve newer result')
        scan = cache.setdefault('swingScan', {})
        scan['flowGroups'] = groups
        scan['flowAnalysis'] = meta
    daily_scan_cache.update(apply)
    return dict(meta, counts={k: len(v) for k, v in groups.items()})


if __name__ == '__main__':
    print(json.dumps(refresh(), ensure_ascii=False))
