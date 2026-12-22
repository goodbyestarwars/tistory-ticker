# -*- coding: utf-8 -*-
"""분봉 후보의 미사용 기간(2026-11-20~12-22) 확인. 맥락은 복원 일봉 패널(fresh)의 전 거래일 값. 앞 기간 수치는 full4 결합본에서 같은 정의로 다시 계산. 연구 전용.
사용: python edge_minute_fresh.py <m1> <fresh 패널> <fresh d1>"""
import sys, glob, json
import numpy as np
from edge_minute_build import GRID
m1, src, d1 = sys.argv[1:4]
Z = [np.load(f) for f in sorted(glob.glob(m1 + '/ev_*.npz'))]; F = np.concatenate([z['F'] for z in Z]); R = np.concatenate([z['R'] for z in Z]) - .0035; dt = np.concatenate([z['date'] for z in Z]); code = np.concatenate([z['code'] for z in Z])
Q = [np.load(f) for f in sorted(glob.glob(m1 + '/mkt_*.npz'))]; print({k: Q[0][k].shape for k in Q[0].files}, len(F))
M = np.load(src + '/panel_meta.npz'); na = json.load(open(src + '/panel_names.json')); nm = json.load(open(d1 + '/names.json')); cs = {str(c): i for i, c in enumerate(M['codes'])}
ud = np.unique(M['date']); key = M['sid'].astype(np.int64) * 100000000 + M['date']; o = np.argsort(key); ks = key[o]
XA, XB = np.load(src + '/panel_X.npy', mmap_mode='r'), np.load(d1 + '/X2.npy', mmap_mode='r'); earn = json.load(open('/home/ubuntu/lab5y/earn.json'))
prev = ud[np.maximum(np.searchsorted(ud, dt) - 1, 0)]; sd = np.array([cs.get(c, -1) for c in code]); k = sd.astype(np.int64) * 100000000 + prev; p = np.searchsorted(ks, k); p[p >= len(ks)] = 0
ok = (sd >= 0) & (ks[p] == k) & np.array([bool(earn.get(c)) and c.endswith('0') for c in code]); row = o[p]
def g(n):
    v = np.full(len(F), np.nan); a = np.asarray(XA[:, na.index(n)] if n in na else XB[:, nm['x2'].index(n)]); v[ok] = a[row[ok]]; return v
gn = ['%dd S%d %s' % (D, S * 100, ('T%d' % (T * 100)) if T else ('TR%d' % (X * 100) if X else 'END')) for S, T, X, D in GRID]
quiet, tri, ovh = g('v_v1'), g('ma224_ang20'), g('ovh20'); per = [(20251201, 20260331), (20260401, 20260630), (20260701, 20260914), (20260915, 20261118), (20261119, 20261231)]
PB, V5 = F[:, 0] == 11, F[:, 0] == 1; e10 = F[:, 2] < 10; e30 = F[:, 2] < 30; mid = (F[:, 2] >= 30) & (F[:, 2] < 90)
C = {'급등후VWAP눌림 ~10분·전날조용·+10%': PB & e10 & (quiet <= .8) & (F[:, 7] >= .10), '  전날조용 조건 뺌': PB & e10 & (F[:, 7] >= .10), '  조용<=1.0': PB & e10 & (quiet <= 1.) & (F[:, 7] >= .10), '  조용<=0.6': PB & e10 & (quiet <= .6) & (F[:, 7] >= .10), '  +7%': PB & e10 & (quiet <= .8) & (F[:, 7] >= .07), '  +13%': PB & e10 & (quiet <= .8) & (F[:, 7] >= .13), '  ~30분': PB & e30 & (quiet <= .8) & (F[:, 7] >= .10), '  ~30분 +7%': PB & e30 & (quiet <= .8) & (F[:, 7] >= .07), '  누적>=전일1배': PB & e30 & (F[:, 4] >= 1) & (F[:, 7] >= .10), '  누적>=전일1배·조용': PB & e30 & (F[:, 4] >= 1) & (quiet <= .8) & (F[:, 7] >= .07), '  224상승': PB & e30 & (tri > 1) & (quiet <= .8) & (F[:, 7] >= .07), '  매물대없음': PB & e30 & (ovh <= .05) & (quiet <= .8) & (F[:, 7] >= .07), '50% 30~90분·전날조용·갭5%': V5 & mid & (quiet <= .8) & (F[:, 5] >= .05), '50% 30~90분·매물대없음·고점부근': V5 & mid & (ovh <= .05) & (F[:, 8] >= -.01) & (F[:, 9] > 0)}
for ex in ('3d S5 T20', '3d S5 END', '3d S3 T20', '1d S5 T20', '1d S3 END'):
    j = gn.index(ex); print('##', ex)
    for n, m in C.items():
        m = m & ok & ~np.isnan(R[:, j]); w = R[m, j]
        if len(w) < 30: print('%-34s 표본 %d' % (n, len(w))); continue
        z = [R[m & (dt >= a) & (dt <= b), j] for a, b in per]; dm = np.array([R[m & (dt == d), j].mean() for d in np.unique(dt[m])])
        print('%-34s n=%5d 평균%6.2f 승%2.0f PF%.2f | %s || 미사용 n=%d %.2f%% 승%.0f || 일평균 %.2f t%.1f' % (n, len(w), w.mean() * 100, (w > 0).mean() * 100, w[w > 0].sum() / -w[w <= 0].sum(), ' '.join('%5.2f' % (x.mean() * 100) if len(x) > 4 else '  -  ' for x in z[:4]), len(z[4]), z[4].mean() * 100 if len(z[4]) else 0, (z[4] > 0).mean() * 100 if len(z[4]) else 0, dm.mean() * 100, dm.mean() / dm.std() * len(dm) ** .5))
