# -*- coding: utf-8 -*-
"""지표 하나하나의 10분위별 청산 성과(같은 날 평균 대비 초과). 모든 지표 × 대표 청산 3종 × 3기간. 연구 전용.
사용: python edge_daily_single.py <패널> <d1> <샤드> <샤드수>"""
import json, sys, time
import numpy as np
src, d1, sh, ns = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
M = np.load(src + '/panel_meta.npz'); date, didx, tv = M['date'], M['didx'], M['tv20']
nm = json.load(open(d1 + '/names.json')); R = np.load(d1 + '/R.npy', mmap_mode='r')
na = json.load(open(src + '/panel_names.json'))
XA, XB = np.load(src + '/panel_X.npy', mmap_mode='r'), np.load(d1 + '/X2.npy', mmap_mode='r')
base = tv >= 1e9
per = np.where(date < 20230701, 0, np.where(date < 20250101, 1, 2))
D = didx.max() + 1
out = []
ys = {}
for ex in ('D_S5_T20', 'W_S5_T20', 'L_S8_TR20'):
    r = np.asarray(R[:, nm['exits'].index(ex)], dtype=np.float64)
    ok = base & ~np.isnan(r)
    mu = np.bincount(didx[ok], r[ok], D) / np.maximum(np.bincount(didx[ok], minlength=D), 1)
    ys[ex] = (ok, r - mu[didx], r)
allf = [(n, 'A', i) for i, n in enumerate(na) if not n.startswith('mkt_')] + [(n, 'B', i) for i, n in enumerate(nm['x2'])]
for n, w, i in allf[sh::ns]:
    x = np.asarray((XA if w == 'A' else XB)[:, i])
    fin = np.isfinite(x) & base
    if fin.sum() < 50000:
        continue
    qs = np.quantile(x[fin & (per == 0)] if (fin & (per == 0)).sum() > 20000 else x[fin], np.arange(.1, 1, .1))
    b = np.searchsorted(qs, x, side='right')
    for ex, (ok, y, r) in ys.items():
        k = ok & fin
        for q in (0, 1, 8, 9):
            z = k & (b == q)
            v = [(float(y[z & (per == p)].mean() * 100), float(r[z & (per == p)].mean() * 100), int((z & (per == p)).sum())) if (z & (per == p)).sum() > 1500 else (0., 0., 0) for p in range(3)]
            out.append((ex, n, q, v))
json.dump(out, open(d1 + '/single_%d.json' % sh, 'w'))
