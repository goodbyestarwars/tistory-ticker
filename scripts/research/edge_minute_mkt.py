# -*- coding: utf-8 -*-
"""분봉 종목들로 만든 장중 시장 상태(날짜×분): 전일 종가 대비 평균 등락, 시가 대비 평균 등락, 상승 종목 비율. 연구 전용."""
import os, sys
import numpy as np
from edge_minute_build import load, DATA
out, sh, ns = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
acc = {}
for f in sorted(os.listdir(DATA))[sh::ns]:
    ud, st, en, t, A = load(os.path.join(DATA, f))
    C, O = A[3], A[0]
    for d in range(1, len(ud)):
        a, b = st[d], en[d]
        g = np.full(391, np.nan); g[t[a:b]] = C[a:b]
        i = np.maximum.accumulate(np.where(np.isnan(g), 0, np.arange(391))); g = g[i]
        pc = C[st[d] - 1]
        r = np.clip(g / pc - 1, -.31, .31); ro = np.clip(g / O[a] - 1, -.31, .31)
        z = acc.setdefault(int(ud[d]), np.zeros((4, 391)))
        ok = ~np.isnan(r)
        z[0, ok] += r[ok]; z[1, ok] += ro[ok]; z[2, ok] += r[ok] > 0; z[3, ok] += 1
ds = sorted(acc)
np.savez(out + '/mkt_%d.npz' % sh, d=np.array(ds), z=np.stack([acc[d] for d in ds]))
