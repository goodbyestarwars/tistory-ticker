# 9Pay ab70 신호 진입·매도 타점 모의 (연구 전용, 2026-12-11). outcome 스냅숏(약 5분)으로 경로 근사.
import json, sys, itertools, collections, datetime as dt
KST = dt.timezone(dt.timedelta(hours=9))
sig, path = {}, collections.defaultdict(list)
for f in sys.argv[1:]:
    for l in open(f, encoding='utf-8'):
        r = json.loads(l)
        if r.get('type') == 'signal':
            sig[r['signalId']] = r
        elif r.get('type') == 'outcome':
            path[(r['code'], round(r['signalAt'], 3))].append(r)
rows = []
for sid, s in sig.items():
    p = sorted(path.get((s['code'], round(s['signalAt'], 3)), []), key=lambda x: x['at'])
    p = [x for x in p if dt.datetime.fromtimestamp(x['at'], KST).date() == dt.datetime.fromtimestamp(s['signalAt'], KST).date()]
    if len(p) < 3:
        continue
    weak = (s.get('marketDay') or {}).get('weakDay')
    # 각 구간: (이전 mfe→새 mfe, 이전 mae→새 mae, 마지막가) 순서 근사
    seq, pm, pn = [], 0.0, 0.0
    for x in p:
        seq.append((pm, x['mfePct'], pn, x['maePct'], (x['lastPrice'] / s['signalPrice'] - 1) * 100))
        pm, pn = x['mfePct'], x['maePct']
    rows.append((sid, s['name'], weak, seq))
COST = 0.7
def sim(seq, stop, take, trail, dip):
    # dip: 신호가 대비 dip% 내려올 때 진입(0=신호가). 진입 뒤 경로는 신호가 기준 값을 진입가 기준으로 환산.
    entered, base = dip == 0, 0.0 if dip == 0 else -dip
    if not entered:
        for k, (_, _, _, mae, _) in enumerate(seq):
            if mae <= -dip:
                entered, seq = True, seq[k + 1:]
                break
        if not entered:
            return None
    conv = lambda v: ((1 + v / 100) / (1 + base / 100) - 1) * 100
    peak = 0.0
    for m0, m1, n0, n1, last in seq:
        hi, lo, last = conv(m1), conv(n1), conv(last)
        if n1 < n0 and lo <= -stop:
            return -stop - COST
        if take and m1 > m0 and hi >= take:
            return take - COST
        peak = max(peak, hi if m1 > m0 else peak)
        if trail and peak >= trail and last <= peak - trail:
            return last - COST
    return last - COST
grid = list(itertools.product((0, 1, 2), (2, 3, 5), (None, 3, 5, 8), (None, 2, 3)))
for weak_ok in (True, False):
    use = [r for r in rows if weak_ok or not r[2]]
    out = []
    for dip, stop, take, trail in grid:
        res = [x for x in (sim(r[3], stop, take, trail, dip) for r in use) if x is not None]
        if len(res) >= 15:
            out.append((sum(res) / len(res), len(res), sum(1 for x in res if x > 0) / len(res) * 100, dip, stop, take, trail))
    out.sort(key=lambda t: t[0], reverse=True)
    print('== 약세일 포함' if weak_ok else '== 약세일 제외', '신호', len(use))
    for a, n, w, dip, stop, take, trail in out[:8]:
        print('진입 -%d%% 손절 -%d%% 익절 %s 추적 %s | n%d 승률%.0f%% 평균%+.2f%%' % (dip, stop, take, trail, n, w, a))
    base = [x for x in (sim(r[3], 99, None, None, 0) for r in use) if x is not None]
    print('  기준(신호가 매수·종가 매도) n%d 평균%+.2f%%' % (len(base), sum(base) / len(base)))
