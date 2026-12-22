# -*- coding: utf-8 -*-
"""진입 시점 비교: 같은 신호·같은 청산을 '신호일 종가 진입'으로 다시 채점(R_close.npy). 연구 전용."""
import sys, os, numpy as np
from numba import njit
import edge_daily_build as E

@njit(cache=True)
def sim_close(o, h, l, c, m5, m20, atr, ts, G):
    n = len(c); K = G.shape[0]
    R = np.full((len(ts), K), np.nan, dtype=np.float32)
    for a in range(len(ts)):
        t = ts[a]; e = c[t]
        if t + 1 >= n or (t > 0 and e / c[t - 1] - 1 >= 0.285):   # 상한가 마감은 매수 불가로 제외
            continue
        for k in range(K):
            S, T, X, M, H, ia = G[k, 0], G[k, 1], G[k, 2], int(G[k, 3]), int(G[k, 4]), G[k, 5]
            if t + H >= n: continue
            if ia > 0:
                u = atr[t] / c[t]; S, X = S * u, X * u
            stop = e * (1 - S); peak = e; r = np.nan; j = 1
            while j <= H:
                d = t + j
                if o[d] <= stop: r = o[d] / e - 1; break
                if T > 0 and o[d] >= e * (1 + T): r = o[d] / e - 1; break
                if l[d] <= stop: r = stop / e - 1; break
                if T > 0 and h[d] >= e * (1 + T): r = T; break
                if (M == 5 and c[d] < m5[d]) or (M == 20 and c[d] < m20[d]):
                    if j >= 2: r = c[d] / e - 1; break
                peak = max(peak, h[d])
                if X > 0: stop = max(stop, peak * (1 - X))
                j += 1
            if j > H: r = c[t + H] / e - 1
            R[a, k] = r
    return R

src, out = sys.argv[1], sys.argv[2]
M = np.load(src + '/panel_meta.npz'); sid, date, codes = M['sid'], M['date'], [str(c) for c in M['codes']]
order = np.lexsort((date, sid)); b = np.searchsorted(sid[order], np.arange(len(codes) + 1))
G = np.array([g[1:] for g in E.exit_grid()], dtype=np.float64)
R = np.full((len(sid), len(G)), np.nan, dtype=np.float32); ON = np.full(len(sid), np.nan, dtype=np.float32)
for s, code in enumerate(codes):
    rows = order[b[s]:b[s + 1]]
    if not len(rows): continue
    ds, a = E.load_raw(code); o, h, l, c, v = (np.ascontiguousarray(a[:, i]) for i in range(5))
    ts = np.searchsorted(ds, date[rows]); tr = np.maximum(h - l, np.maximum(np.abs(h - np.r_[c[0], c[:-1]]), np.abs(l - np.r_[c[0], c[:-1]])))
    atr = E.roll_mean(tr, 14); atr = np.where(np.isnan(atr) | (atr <= 0), .03 * c, atr)
    R[rows] = sim_close(o, h, l, c, E.roll_mean(c, 5), E.roll_mean(c, 20), atr, ts, G)
    k = ts + 1 < len(c); ON[rows[k]] = o[ts[k] + 1] / c[ts[k]] - 1
np.save(out + '/R_close.npy', R); np.save(out + '/ON.npy', ON)
nm = [g[0] for g in E.exit_grid()]; R0 = np.load(out + '/R.npy', mmap_mode='r'); y = date // 10000; q = M['tv20'] >= 1e9
print('밤사이 평균 %', [(Y, round(float(np.nanmean(ON[q & (y == Y)]) * 100), 2)) for Y in range(2021, 2027)])
for e in ('D_S5_T20', 'W_S5_T20', 'L_S8_TR20'):
    i = nm.index(e); print(e, '종가진입', round(float(np.nanmean(R[q, i])) * 100, 2), '시가진입', round(float(np.nanmean(R0[q][:, i])) * 100, 2))
