# -*- coding: utf-8 -*-
"""바닥 반전(bottom-turn-v1) 운영 기준 재계산: 거래대금 30억↑ + 당시 추정 시총 3,000억↑. 다음 날 시가 매수. 연구 전용.
시총은 현재 시총 x (당시 종가 / 마지막 종가) 추정이다(증자·감자 미반영). python bottom_turn_eval.py <market_cap_cache.json> <신호 파일...>"""
import glob, json, sys
import numpy as np
B = '/home/ubuntu/lab5y/'; C = .0035
caps = json.load(open(sys.argv[1])); caps = caps.get('data') or caps; NM = json.load(open(B + 'universe.json'))
kp = json.load(open(B + 'kospi_naver.json'))['rows']; kd = [str(r['date']).replace('-', '') for r in kp]; kc = np.array([float(r['close']) for r in kp]); kr = np.r_[0, kc[1:] / kc[:-1] - 1]; KI = {d: i for i, d in enumerate(kd)}
def calm(d):
    i = KI.get(d)
    if i is None or i < 25: return True
    s = kr[i - 20:i].std(); return kr[i] > -s and kc[i] / kc[i - 5] - 1 > -s * 5 ** .5
PX = {}; S = []
for f in sys.argv[2:]:
    for x in open(f):
        s = json.loads(x); q = s['code']
        if not q.endswith('0') or '스팩' in NM.get(q, '') or '리츠' in NM.get(q, '') or q not in NM: continue
        if q not in PX: p = json.load(open(B + 'cache/%s.json' % q))['px']; PX[q] = ([str(r[0]) for r in p], np.array([r[1:5] for r in p], float))
        a = PX[q][1]; i = s['i']; seg = a[max(1, i - 60):i + 1, 3] / a[max(0, i - 61):i, 3] if i > 60 else np.ones(1)
        if i + 1 >= len(a) or a[i + 1, 0] <= 0 or a[i + 1, 0] >= a[i, 3] * 1.29 or (np.abs(seg - 1) > .305).any(): continue
        s['cap'] = (caps.get(q) or 0) * a[i, 3] / a[-1, 3]; s['calm'] = calm(s['date']); S.append(s)
S.sort(key=lambda s: (s['date'], s['code']))
def sim(s, stop, take, days, ma):
    """stop/take 0=없음. ma: 전일 20일선에 고가가 닿으면 매도. 자료 끝까지 보유 일수가 안 차면 None."""
    a = PX[s['code']][1]; i = s['i']; e = a[i + 1, 0]
    for j in range(i + 1, min(i + 1 + days, len(a))):
        o, h, l, c = a[j]
        if j > i + 1 and o > 0 and abs(o / a[j - 1, 3] - 1) > .305: return None
        if stop and o > 0 and o <= e * (1 - stop): return o / e - 1 - C, j
        if stop and l > 0 and l <= e * (1 - stop): return -stop - C, j
        t = e * (1 + take) if take else 1e18
        if ma: t = min(t, max(a[j - 20:j, 3].mean(), e * 1.005))
        if h >= t: return max(t, o) / e - 1 - C, j
    return (a[i + days, 3] / e - 1 - C, i + days) if i + days < len(a) else None
def run(sel, rule):
    last = {}; T = []
    for s in sel:
        r = sim(s, *rule)
        if r is None or s['i'] < last.get(s['code'], -1): continue
        last[s['code']] = r[1]; T.append((s, r[0], r[1]))
    return T
def acct(sel, rule, order, slots=10):
    by = {}
    for s in sel:
        r = sim(s, *rule)
        if r: by.setdefault(s['date'], []).append((s, r))
    cash = 1.; hold = []; eq = []; n = []; days = sorted({d for d in PX['005930'][0]} if '005930' in PX else set(kd))
    for d in days:
        keep = []
        for s, r, inv in hold:
            D = PX[s['code']][0]
            if D[r[1]] <= d: cash += inv * (1 + r[0]); n.append(r[0])
            else: keep.append((s, r, inv))
        hold = keep; val = cash
        for s, r, inv in hold:
            D, a = PX[s['code']]; j = int(np.searchsorted(D, d, 'right')) - 1; val += inv * (a[j, 3] / a[s['i'] + 1, 0] if j > s['i'] else 1)
        eq.append(val); used = {s['code'] for s, _, _ in hold}
        for s, r in sorted(by.get(d, []), key=lambda x: order(x[0])):
            if len(hold) >= slots or s['code'] in used or cash < val / slots / 2: continue
            inv = min(val / slots, cash); cash -= inv; hold.append((s, r, inv)); used.add(s['code'])
    eq = np.array(eq); return eq[-1], (eq / np.maximum.accumulate(eq) - 1).min() * 100, len(n), np.mean(n) * 100 if n else 0
def line(name, sel, rule):
    T = run(sel, rule)
    if len(T) < 5: return '%s %d건' % (name, len(T))
    r = np.array([x[1] for x in T]) * 100; y = np.array([int(x[0]['date'][:4]) for x in T]); rng = np.random.default_rng(1)
    A = np.array([acct(sel, rule, lambda s, w=dict((id(s), rng.random()) for s in sel): w[id(s)]) for _ in range(12)])
    f = lambda m: r[m].mean() if m.any() else float('nan')
    return '%-26s %3d건 %2d일 | 평균 %+.1f (21~24 %+.1f / 25~26 %+.1f) 승%.0f%% 중앙 %+.1f 최악 %.0f | 계좌 %.2f배(%.2f~%.2f) 낙폭 %.0f%% %d건 1회 %+.1f | %s' % (name, len(r), len({x[0]['date'] for x in T}), r.mean(), f(y < 2025), f(y >= 2025), (r > 0).mean() * 100, np.median(r), r.min(), np.median(A[:, 0]), A[:, 0].min(), A[:, 0].max(), np.median(A[:, 1]), np.median(A[:, 2]), np.median(A[:, 3]), ' '.join('%d:%+.0f(%d)' % (q % 100, f(y == q), (y == q).sum()) for q in range(2021, 2027) if (y == q).any()))
if __name__ == '__main__':
    big = [s for s in S if s['cap'] >= 3000]; print('신호', len(S), '시총 3000억↑', len(big), '시총 모름', sum(1 for s in S if not s['cap']))
    H = (0, 0, 10, 0)
    for n, sel in (('30억↑ 전체', S), ('+시총 3000억↑', big), ('+시총 1000억↑', [s for s in S if s['cap'] >= 1000]), ('3000억↑ 급락일', [s for s in big if not s['calm']]), ('3000억↑ 평상시', [s for s in big if s['calm']])): print(line(n, sel, H))
    print('--- 시총 3000억↑ 매도 규칙')
    for st in (0, .1, .15, .2, .25):
        for tk, ma in ((0, 0), (.15, 0), (.2, 0), (.3, 0), (0, 1)):
            for d in (10, 20): print(line('손절%d 익절%s %d일' % (st * 100, '20일선' if ma else '%d' % (tk * 100), d), big, (st, tk, d, ma)))
    from collections import Counter; print(sorted(Counter(s['date'] for s in big).items(), key=lambda x: -x[1])[:12])
    T = run(big, H); m = {}
    for s, r, _ in T: m.setdefault(s['date'][:6], []).append(r * 100)
    print({k: (round(np.mean(v), 1), len(v)) for k, v in sorted(m.items())})
