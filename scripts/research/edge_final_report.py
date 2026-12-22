# -*- coding: utf-8 -*-
"""확정 3종 최종표: 5년 독립매매·시기 분할·손절 전 최고 고가 도달률(기준선 대비)·미사용 한 달·최근 후보. 비용 0.25%. 연구 전용.
사용: python edge_final_report.py <full4> <d1> <fresh 패널> <fresh d1> <fresh 캐시>"""
import json, sys
import numpy as np
from edge_concepts_lib import Lab
A = sys.argv; w = json.load(open('/home/ubuntu/lab5y/wics.json'))
def masks(L):
    g = L.g; ind = np.array([(w.get(c) or {}).get('industry') or '기타' for c in L.codes]); u, ii = np.unique(ind, return_inverse=True); key = L.didx.astype(np.int64) * len(u) + ii[L.sid]; k = (ind != '기타')[L.sid] & (np.bincount(key)[key] >= 5)
    P = k & (g('sec_r5') <= -.10) & (g('rsi14') <= 36.25)
    return {'단타': (P, 'D_S8_T20', 'S8_H3'), '스윙': (P & (g('ovh20') <= .12), 'W_S8_T20', 'S8_H10'), '중장기': ((g('ma224_ang20') >= 2.5) & (g('ma_tangle') >= .4) & (g('bb_hug_up') >= 3) & (g('bb_pctb') >= .8), 'L_S8_TR20', 'S8_H60')}
L = Lab(A[1], A[2], tvmin=3e9); print('mfe', L.mfe); one = np.ones(len(L.date), bool)
for n, (m, ex, mf) in masks(L).items():
    if mf not in L.mfe: mf = [q for q in L.mfe if q.startswith('S8')][-1]
    f = np.asarray(L.F[:, L.mfe.index(mf)], float)
    for t, q in (('기준선', one), (n, m)):
        ix, r = L.trades(q, ex); a = r[ix]; z = f[ix]; z = z[~np.isnan(z)]; e = L.yr[ix] <= 2024
        print('%-5s %-10s n=%6d 종목%4d 평균 %5.2f 승%2.0f +%.1f/%.1f PF%.2f 21~24 %.2f 25~26 %.2f | %s | 손절전 최고고가 평균 %.1f%% +5%%:%2.0f +10%%:%2.0f +20%%:%2.0f +30%%:%2.0f' % (t, ex, len(ix), len(np.unique(L.sid[ix])), a.mean() * 100, (a > 0).mean() * 100, a[a > 0].mean() * 100, a[a <= 0].mean() * 100, a[a > 0].sum() / -a[a <= 0].sum(), a[e].mean() * 100, a[~e].mean() * 100, ' '.join('%5.2f' % (a[L.yr[ix] == y].mean() * 100) for y in range(2021, 2027)), z.mean() * 100, *[(z >= v).mean() * 100 for v in (.05, .1, .2, .3)]))
sys.argv = A[:1] + A[3:6]; import edge_fresh_test as T
G = T.L; G.base = (G.tv >= 3e9) & G.stock[G.sid]; one = np.ones(len(G.date), bool); print('== 미사용 11/19~12/22')
for (n, (m, ex, mf)), a in zip(masks(G).items(), ((.08, .2, 0, 3), (.08, .2, 0, 10), (.08, 0, .2, 60))):
    T.run(n + ' 기준선', one, *a); R = T.run(n, m, *a)
    if R: ds = sorted({r[3] for r in R}); print('   신호일', ds, '날짜별 평균', [round(float(np.mean([r[0] for r in R if r[3] == d]) * 100), 1) for d in ds])
    q = np.where(m & G.base & (G.date >= 20261214))[0]; print('   최근 후보', [(int(G.date[k]), G.names.get(G.codes[G.sid[k]])) for k in q[-12:]])
