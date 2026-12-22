# -*- coding: utf-8 -*-
"""실제 운용처럼 채점: 하루 최대 k종목 신규, 같은 종목 보유 중 재매수 금지, 최대 보유 종목수 제한, 비용 0.25%. 독립 매매 기준 승률·손익비·자산곡선·MDD.
사용: python edge_portfolio.py <패널> <d1> <청산접두> <모형청산>"""
import json, sys, glob
import numpy as np
src, d1, pre, ex = sys.argv[1:5]
M = np.load(src + '/panel_meta.npz'); date, didx, tv, sid = M['date'], M['didx'], M['tv20'], M['sid']
nm = json.load(open(d1 + '/names.json')); na = json.load(open(src + '/panel_names.json'))
R, B, F = (np.load(d1 + '/%s.npy' % k, mmap_mode='r') for k in 'RBF')
X = np.load(src + '/panel_X.npy', mmap_mode='r')
Z = [np.load(f) for f in sorted(glob.glob(d1 + '/p2_%s_*.npz' % ex))]
rows = np.concatenate([z['rows'] for z in Z]); p = np.concatenate([z['p'] for z in Z]); thr = np.concatenate([np.repeat(z['thr'][None], len(z['rows']), 0) for z in Z])
br = np.asarray(X[rows, na.index('mkt_breadth60')]); m20 = np.asarray(X[rows, na.index('mkt_ret20')])
gates = {'관문없음': np.ones(len(rows), bool), '60일선위종목≥40%': br >= .40, '20일시장≥0': m20 >= 0}
def run(k, exi, newmax, slots, rnd=None):
    r = np.asarray(R[rows, exi], float) - .0025; b = np.asarray(B[rows, exi], int); q = np.where(k & ~np.isnan(r))[0]
    key = p[q] if rnd is None else rnd.random(len(q)); q = q[np.lexsort((-key, didx[rows[q]]))]
    hold = {}; T = []; day = None
    for i in q:
        d = didx[rows[i]]
        if d != day:
            day = d; n = 0
            for s in [s for s, e in hold.items() if e < d]: del hold[s]
        s = sid[rows[i]]
        if n >= newmax or len(hold) >= slots or s in hold: continue
        hold[s] = d + b[i]; n += 1; T.append(i)
    return np.array(T, int), r, b
exs = [i for i, e in enumerate(nm['exits']) if e.startswith(pre)]
slots = {'D_': 10, 'W_': 10, 'L_': 10}[pre]
rng = np.random.default_rng(5)
for gn, g in gates.items():
    for ti, tn in ((2, '상위2%'), (3, '상위1%'), (4, '상위0.5%')):
        k = g & (p >= thr[:, ti]); L = []
        for e in exs:
            T, r, b = run(k, e, 3, slots)
            if len(T) < 40: continue
            w = r[T]; Y = date[rows[T]] // 10000; eq = np.cumsum(np.bincount(didx[rows[T]] + b[T] - didx.min(), w / slots, didx.max() - didx.min() + 62)); dd = (eq - np.maximum.accumulate(eq)).min()
            L.append((w.mean(), '%-10s n=%4d 평균 %.2f%% 승 %.0f%% 이익/손실 %.1f/%.1f PF %.2f 보유 %.0f일 | %s | 연합 %.0f%% MDD %.0f%%' % (nm['exits'][e], len(T), w.mean() * 100, (w > 0).mean() * 100, w[w > 0].mean() * 100, w[w <= 0].mean() * 100, w[w > 0].sum() / -w[w <= 0].sum(), b[T].mean(), ' '.join('%d:%.1f(%d)' % (z, w[Y == z].mean() * 100 if (Y == z).any() else 0, (Y == z).sum()) for z in range(2022, 2027)), eq[-1] * 100, dd * 100)))
        L.sort(key=lambda z: -z[0]); print('##', gn, tn)
        for _, s in L[:5]: print('  ', s)
e = nm['exits'].index(ex); v = []
for _ in range(20):
    T, r, b = run(gates['관문없음'], e, 3, slots, rng); v.append(r[T].mean() * 100)
print('무작위 20회(같은 청산 %s): 평균 %.2f%% 범위 %.2f~%.2f' % (ex, np.mean(v), min(v), max(v)))
