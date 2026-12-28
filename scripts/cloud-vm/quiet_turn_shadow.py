# -*- coding: utf-8 -*-
"""횡보 뒤 추세가 바뀌는 순간, 거래량이 붙기 전 매수 모의 기록 (2026-12-28 시작, 주문·자동매매 연결 없음).

밤 검색(shape_scan)이 끝난 직후 한 번 돈다. 저장된 일봉과 KOSPI 종가만 읽어 외부 호출·상시 프로세스가 없다.
일봉 묶음·단위 변경 판정·저장은 기준봉 기록(bar_reclaim_shadow)의 것을 쓴다. 손절이 없고 보유 기간 세 가지를 함께 재며
비교 묶음도 달라 매물대 기록(supply_return_shadow)과 파일을 나눴다.

규칙(RULE_VERSION, 기록 도중 바꾸지 않는다 - 바꾸려면 새 버전으로 따로 쌓는다). 모두 그날 종가까지의 값만 쓴다:
- 횡보: 직전 60거래일(그날 제외) 고가 최고/저가 최저 +30% 이내, 전날 종가가 60거래일 전 종가의 ±12% 이내.
- 급증 없음: 직전 20거래일에 거래량이 그 앞 20일 평균의 3배↑이면서 종가 +5%↑인 날이 없다.
- 덜 빠짐: 최근 20거래일 중 KOSPI가 -0.5% 이하로 내린 날만 합친 종목 등락이 KOSPI 등락의 0배 이상 0.6배 미만.
- 추세 전환: 직전 10일 저점이 그 앞 10일 저점보다 높고, 종가가 직전 10일 고점을 처음 넘은 날(전날은 넘지 않음).
- quiet(붙기 전): 위를 모두 만족하고 그날 거래량이 직전 20일 평균의 0.7배 미만. surge(붙은 날): 같은 자리에서 3배 이상.
- 비교군(peers): 신호가 난 날 횡보·급증 없음·덜 빠짐만 맞은 모든 종목. 전환과 거래량의 효과를 자리 효과와 나눠 본다.
- 대상: 보통주, 20일 평균 거래대금 1억↑, 일봉 230개↑.
- 매수: 다음 날 시가(신호 종가 +15% 이상이면 매수 없음). 매도: 손절·익절 없이 20·60·120거래일째 종가를 각각 잰다.
끝난 기록과 이미 정해진 기간 성적은 다시 계산하지 않는다. 결측은 0으로 채우지 않는다.
사용: python quiet_turn_shadow.py [--out 파일] [--since YYYY-MM-DD]   (운영 파일은 시작일부터만 쌓는다)
"""
import argparse
import bisect
import json
import os
import sys
from datetime import datetime

from bar_reclaim_shadow import CALENDAR_CODE, COST_PCT, KST, LATE_DAYS, MIN_SAMPLE, Series, clean_bars
from pattern_tracker import load_bars
from snapshot_io import atomic_json

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_FILE = os.path.join(HERE, 'quiet_turn_shadow.json')
RULE_VERSION = 'quiet-turn-v1'
START_DATE = '2026-12-28'
WARMUP = 230
BOX_DAYS, BOX_WIDTH, BOX_DRIFT = 60, 0.30, 0.12
TURN_DAYS = 10
SURGE_VOLUME, SURGE_RISE, SURGE_DAYS = 3, 0.05, 20
QUIET_VOLUME = 0.7
INDEX_DAYS, INDEX_DROP, FALL_RATIO = 20, -0.005, 0.6
MIN_AVG_AMOUNT = 1e8
MAX_GAP_UP = 0.15
VOLUME_WAIT = 10
HORIZONS = (20, 60, 120)
FINAL = ('closed', 'missed', 'excluded')
SIGNAL_FIELDS = ('group', 'code', 'name', 'signalDate', 'signalClose', 'volumeRatio', 'fallRatio', 'boxWidthPct')
# 규칙을 고른 과거 자료의 성적(5년, 앞=2024-03까지, 뒤=2024-04~2026-11-09). 15만여 개 결과를 비교하다 찾았으므로 검증된 값이 아니다. 새 기록과 합치지 않는다.
RESEARCH = {'costPct': COST_PCT,
            'quiet': {'count': [138, 182], 'avg20Pct': [0.1, 1.9], 'avg60Pct': [0.8, 6.2], 'avg120Pct': [3.4, 9.1]},
            'surge': {'count': [696, 693], 'avg20Pct': [-0.8, 1.4], 'avg60Pct': [-0.8, 1.6], 'avg120Pct': [-3.0, -2.0]},
            'note': '60일 성적은 많이 오른 5종목을 빼면 -0.5/+2.8%. 중간값 -0.4/+0.7%'}


def index_drops(closes, x):
    """calendar x일까지 최근 INDEX_DAYS거래일 중 KOSPI가 내린 날 [(전날 자리, 그날 자리, 등락)]. 종가가 하나라도 비면 None."""
    if x < INDEX_DAYS or any(not closes[k] for k in range(x - INDEX_DAYS, x + 1)):
        return None
    moves = [(k - 1, k, closes[k] / closes[k - 1] - 1) for k in range(x - INDEX_DAYS + 1, x + 1)]
    return [m for m in moves if m[2] <= INDEX_DROP]


def fall_ratio(s, calendar, drops):
    """지수가 내린 날만 합친 종목 등락 / 지수 등락. 내린 날이 없으면 None. 거래가 없던 날은 직전 종가를 쓴다."""
    if not drops:
        return None
    total = 0.0
    for before, day, _ in drops:
        a, b = (bisect.bisect_right(s.date, calendar[k]) - 1 for k in (before, day))
        if a < 0:
            return None
        total += s.c[b] / s.c[a] - 1
    return total / sum(m[2] for m in drops)


def surged(s, k):
    return s.v[k] >= SURGE_VOLUME * s.avg('v', k - 1, 20) and s.c[k] >= s.c[k - 1] * (1 + SURGE_RISE)


def in_place(s, x, calendar, drops):
    """횡보·급증 없음·덜 빠짐이면 (횡보 폭, 덜 빠진 비율), 아니면 None."""
    if x < WARMUP or s.avg('amount', x, 20) < MIN_AVG_AMOUNT or s.jumped(x - WARMUP + 1, x):
        return None
    width = max(s.h[x - BOX_DAYS:x]) / min(s.l[x - BOX_DAYS:x]) - 1
    if width > BOX_WIDTH or abs(s.c[x - 1] / s.c[x - 1 - BOX_DAYS] - 1) > BOX_DRIFT:
        return None
    if any(surged(s, k) for k in range(x - SURGE_DAYS, x)):
        return None
    ratio = fall_ratio(s, calendar, drops)
    return (width, ratio) if ratio is not None and 0 <= ratio < FALL_RATIO else None


def turned(s, x):
    """저점을 높인 뒤 직전 10일 고점을 처음 넘은 날."""
    n = TURN_DAYS
    return (s.c[x] > max(s.h[x - n:x]) and s.c[x - 1] <= max(s.h[x - 1 - n:x - 1])
            and min(s.l[x - n:x]) > min(s.l[x - 2 * n:x - n]))


def signal_at(s, x, place):
    """in_place를 통과한 날의 신호. 거래량이 0.7~3배면 어느 쪽도 아니다."""
    average = s.avg('v', x - 1, 20)
    if not average or not turned(s, x):
        return None
    ratio = s.v[x] / average
    group = 'quiet' if ratio < QUIET_VOLUME else 'surge' if ratio >= SURGE_VOLUME else None
    return group and dict(group=group, signalDate=s.date[x], signalClose=s.c[x], volumeRatio=round(ratio, 2),
                          fallRatio=round(place[1], 2), boxWidthPct=round(place[0] * 100, 1))


def settle(s, signal_date):
    """신호 하나의 지금까지 결과(비용 전). returns에는 기간이 다 지난 것만 들어간다."""
    i = bisect.bisect_left(s.date, signal_date)
    if i >= len(s) or s.date[i] != signal_date:
        return None  # 결측을 결과로 바꾸지 않는다
    if i + 1 >= len(s):
        return dict(status='waiting')
    last = min(len(s) - 1, i + HORIZONS[-1])
    entry = s.o[i + 1]
    if s.jumped(i + 1, last):
        return dict(status='excluded', reason='가격 단위 변경 의심')
    if entry >= s.c[i] * (1 + MAX_GAP_UP):
        return dict(status='missed', reason='시가 급등')
    returns = {str(n): round((s.c[i + n] / entry - 1) * 100, 3) for n in HORIZONS if i + n < len(s)}
    came = None
    if i >= 20:
        base = s.avg('v', i - 1, 20)
        came = next((j - i for j in range(i + 1, min(last, i + VOLUME_WAIT) + 1)
                     if s.v[j] >= SURGE_VOLUME * base and s.c[j] >= s.c[j - 1] * (1 + SURGE_RISE)), None)
    return dict(status='closed' if i + HORIZONS[-1] < len(s) else 'open', entryDate=s.date[i + 1], entryPrice=entry, days=last - i,
                highPct=round((max(s.h[i + 1:last + 1]) / entry - 1) * 100, 2), lowPct=round((min(s.l[i + 1:last + 1]) / entry - 1) * 100, 2),
                volumeCameDay=came, lastDate=s.date[last], lastPrice=s.c[last], grossPct=round((s.c[last] / entry - 1) * 100, 3), returns=returns)


def keep(row, result):
    """새 결과로 갱신하되 신호 값·이미 정해진 기간 성적·거래량이 붙은 날은 그대로 둔다."""
    if not result:
        return dict(row, note='일봉 확인 필요')
    out = dict({f: row[f] for f in SIGNAL_FIELDS if f in row}, **result)
    if 'returns' in out:
        out['returns'].update(row.get('returns') or {})
        if row.get('volumeCameDay') is not None:
            out['volumeCameDay'] = row['volumeCameDay']
    return out


def update_peer(peer, date, results, matured):
    """비교군 평균. 달력으로 기간이 지나면 한 번 정하고, 세 기간이 다 정해지면 종목 목록을 버린다."""
    for n in HORIZONS:
        key = str(n)
        if key in peer['avgPct'] or not matured(date, n):
            continue
        done = [r['returns'][key] for r in (results.get((c, date)) for c in peer['codes']) if r and key in r.get('returns', {})]
        if done:
            peer['avgPct'][key], peer['used'][key] = round(sum(done) / len(done), 3), len(done)
    if len(peer['avgPct']) == len(HORIZONS):
        peer['codes'] = []


def summarize(rows, peers):
    """묶음별·보유 기간별 비용 뒤 성적. 그 기간이 다 지난 신호만 쓴다."""
    out = {}
    for group in ('quiet', 'surge'):
        mine = [r for r in rows if r['group'] == group]
        item = dict({k: sum(r['status'] == k for r in mine) for k in ('waiting', 'open') + FINAL}, signals=len(mine), horizons={})
        for n in HORIZONS:
            key = str(n)
            done = [r for r in mine if key in (r.get('returns') or {})]
            h = item['horizons'][key] = dict(mature=len(done), enough=len(done) >= MIN_SAMPLE)
            if not done:
                continue
            net = sorted(r['returns'][key] - COST_PCT for r in done)
            half = len(net) // 2
            h.update(avgPct=round(sum(net) / len(net), 2), winPct=round(sum(x > 0 for x in net) / len(net) * 100, 1),
                     medianPct=round(net[half] if len(net) % 2 else (net[half - 1] + net[half]) / 2, 2))
            pair = [(r['returns'][key], peers.get(r['signalDate'], {}).get('avgPct', {}).get(key)) for r in done]
            pair = [(a, b) for a, b in pair if b is not None]
            if pair:
                h.update(peerPct=round(sum(b for _, b in pair) / len(pair) - COST_PCT, 2),
                         diffPct=round(sum(a - b for a, b in pair) / len(pair), 2))
        out[group] = item
    return out


def load_store(path):
    try:
        with open(path, encoding='utf-8') as f:
            data = json.load(f)
    except FileNotFoundError:
        return [], {}
    if data.get('ruleVersion') != RULE_VERSION:
        raise ValueError('다른 규칙 버전의 기록 파일')  # 덮어쓰지 않는다
    return data['records'], data['peers']


def refresh(conn, basis, names, etfs, out=OUT_FILE, since=START_DATE, late_days=LATE_DAYS):
    """basis(YYYY-MM-DD) 확정 일봉까지 신호를 더하고 진행 중인 기록을 갱신한다. DB는 읽기만 한다."""
    import pattern_detect
    from db_schema import load_future_chart_since
    calendar = [b['date'] for b in load_bars(conn, CALENDAR_CODE, upto=basis)]
    if not calendar or calendar[-1] != basis:
        raise RuntimeError('기준 일봉이 아직 없음')
    rows, peers = load_store(out)
    follow = {}
    for r in rows:
        if r['status'] not in FINAL:
            follow.setdefault(r['code'], set()).add(r['signalDate'])
    for date, peer in peers.items():
        for code in peer['codes']:
            follow.setdefault(code, set()).add(date)
    index = {str(r['date']).replace('-', ''): r['close'] for r in load_future_chart_since(conn, 'KOSPI', '')}
    closes = [index.get(d.replace('-', '')) for d in calendar]
    # 지수 종가가 비어 있으면 그날은 판정하지 않고 다음 밤에 따라잡는다.
    recent = {k: index_drops(closes, k) for k in range(max(0, len(calendar) - late_days), len(calendar)) if calendar[k] >= since}
    pending = [calendar[k] for k, drops in recent.items() if drops is None]
    known = {(r['code'], r['signalDate']) for r in rows}
    found, place, results, loaded, current = [], {}, {}, 0, 0
    for code, in conn.execute('SELECT DISTINCT code FROM daily_prices ORDER BY code').fetchall():
        code, name = str(code), names.get(str(code))
        common = bool(name) and len(code) == 6 and code.isdigit() and code[5] == '0' \
            and not pattern_detect.is_excluded_stock(dict(name=name, is_etf=name in etfs), None)
        if not common and code not in follow:
            continue
        s = Series(clean_bars(load_bars(conn, code, upto=basis)))
        if not len(s):
            continue
        dates = set(follow.get(code, ()))
        if common:
            loaded += 1
            current += s.date[-1] == basis
            for k, drops in recent.items():
                d = calendar[k]
                x = bisect.bisect_left(s.date, d)
                if not drops or x >= len(s) or s.date[x] != d:
                    continue
                spot = in_place(s, x, calendar, drops)
                if spot:
                    place.setdefault(d, []).append(code)
                    dates.add(d)
                    hit = signal_at(s, x, spot)
                    if hit and (code, d) not in known:
                        found.append(dict(hit, code=code, name=name, status='waiting'))
        for d in dates:
            results[code, d] = settle(s, d)
    if not loaded or current < loaded / 2:
        raise RuntimeError('일봉 최신일 부족: %d/%d' % (current, loaded))
    rows += found
    for r in found:
        if r['signalDate'] not in peers:  # 신호 날 한 번 정하면 바꾸지 않는다
            codes = place[r['signalDate']]
            peers[r['signalDate']] = dict(count=len(codes), codes=codes, avgPct={}, used={})
    rows = [r if r['status'] in FINAL else keep(r, results.get((r['code'], r['signalDate']))) for r in rows]
    spot_of = {d: k for k, d in enumerate(calendar)}
    for date, peer in peers.items():
        if peer['codes']:
            update_peer(peer, date, results, lambda d, n: d in spot_of and spot_of[d] + n < len(calendar))
    rows.sort(key=lambda r: (r['signalDate'], r['group'], r['code']))
    summary = summarize(rows, peers)
    atomic_json(out, dict(status='ok', ruleVersion=RULE_VERSION, orderAuthorized=False, startDate=since, dataDate=basis,
                          updatedAt=datetime.now(KST).isoformat(timespec='seconds'),
                          coverage=dict(loaded=loaded, current=current, inPlace=len(place.get(basis, [])), pendingDates=pending),
                          rules=dict(entry='nextOpen', stopPct=None, targetPct=None, holdDays=list(HORIZONS), costPct=COST_PCT, minSample=MIN_SAMPLE),
                          research=RESEARCH, summary=summary, records=rows, peers=peers))
    return summary


def get_payload(path=OUT_FILE, limit=200):
    """비교 종목은 목록 대신 신호마다 평균과 개수만 준다."""
    try:
        with open(path, encoding='utf-8') as f:
            data = json.load(f)
    except (OSError, ValueError):
        return dict(status='missing', ruleVersion=RULE_VERSION, orderAuthorized=False, startDate=START_DATE, records=[])
    peers = data.pop('peers', {})
    data['records'] = data['records'][-limit:][::-1]
    for r in data['records']:
        peer = peers.get(r['signalDate'], {})
        r.update(peerCount=peer.get('count', 0), peerReturns=peer.get('avgPct', {}))
    return data


def main(argv=None):
    import db_schema
    import rescan_patterns
    p = argparse.ArgumentParser()
    p.add_argument('--out', default=OUT_FILE)
    p.add_argument('--since', default=START_DATE)
    a = p.parse_args(argv)
    if os.path.abspath(a.out) == OUT_FILE and a.since != START_DATE:
        p.error('운영 기록은 %s부터만 쌓는다' % START_DATE)
    names, etfs = rescan_patterns.load_universe_metadata()
    conn = db_schema.get_conn()
    try:
        basis = load_bars(conn, CALENDAR_CODE)[-1]['date']
        summary = refresh(conn, basis, names, etfs, a.out, a.since)
    finally:
        conn.close()
    print(basis, RULE_VERSION, json.dumps(summary, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
