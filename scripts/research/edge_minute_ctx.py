# -*- coding: utf-8 -*-
"""아침 거래량 폭발 × 전날 차트 맥락 × 장중 시장 상태 × 당일 모양. 앞 기간(~2026-06)에서 고르고 뒤 기간(7~11월)에서 확인. 비용 0.35%. 연구 전용."""
import sys, glob, json, itertools
import numpy as np
from edge_minute_build import GRID
src, d1, m1 = sys.argv[1:4]
Z = [np.load(f) for f in sorted(glob.glob(m1 + '/ev_*.npz'))]
J = np.load(m1 + '/joined.npz'); idx, pr, MS = J['idx'], J['pr'], J['MS']
F = np.concatenate([z['F'] for z in Z])[idx]; R = np.concatenate([z['R'] for z in Z])[idx] - .0035; dt = np.concatenate([z['date'] for z in Z])[idx]
code = np.concatenate([z['code'] for z in Z])[idx]
nm = json.load(open(d1 + '/names.json')); na = json.load(open(src + '/panel_names.json')); XA, XB = np.load(src + '/panel_X.npy', mmap_mode='r'), np.load(d1 + '/X2.npy', mmap_mode='r')
earn = json.load(open('/home/ubuntu/lab5y/earn.json')); st = np.array([bool(earn.get(c)) and c.endswith('0') for c in code])
def g(n): return np.asarray(XA[:, na.index(n)] if n in na else XB[:, nm['x2'].index(n)])[pr]
gn = ['%dd S%d %s' % (D, S * 100, ('T%d' % (T * 100)) if T else ('TR%d' % (X * 100) if X else 'END')) for S, T, X, D in GRID]
K = {'30%': F[:, 0] == 0, '50%': F[:, 0] == 1, '100%': F[:, 0] == 2, '200%+': (F[:, 0] == 3) | (F[:, 0] == 4), '15분고가돌파': F[:, 0] == 10, '급등후VWAP눌림': F[:, 0] == 11}
T = {'~10분': F[:, 2] < 10, '10~30분': (F[:, 2] >= 10) & (F[:, 2] < 30), '30~90분': (F[:, 2] >= 30) & (F[:, 2] < 90), '90분~': F[:, 2] >= 90}
A = np.ones(len(F), bool)
C = {'전날맥락없음': A, '224상승': g('ma224_ang20') >= 2.48, '매물대없음': g('ovh20') <= .05, '전날조용(거래량↓)': g('v_v1') <= .8, '거래량말라붙음': g('v5_60') <= .5, '낙폭과대': (g('rsi14') <= 36.25) | (g('ret5') <= -.12), '신고가권': g('dd250') >= -.08, '바닥전환(대칭)': (g('sym_time') >= .5) & (g('sym_time') <= 1.5) & (g('dd120') <= -.2)}
S = {'시장무관': A, '시장상승중': (MS[:, 0] > 0) & (MS[:, 1] > 0), '시장약세': MS[:, 0] < -.005}
P = {'모양무관': A, '갭3%미만·등락3~10%': (F[:, 5] < .03) & (F[:, 7] >= .03) & (F[:, 7] < .10), '갭5%+': F[:, 5] >= .05, '고점부근·VWAP위': (F[:, 8] >= -.01) & (F[:, 9] > 0), '고점-3%눌림': (F[:, 8] <= -.03), '등락10%+': F[:, 7] >= .10}
per = np.where(dt < 20260401, 0, np.where(dt < 20260701, 1, np.where(dt < 20260915, 2, 3))); out = []; n = 0
for (k, a), (t, b), (c, d), (s, e), (p, f) in itertools.product(*[x.items() for x in (K, T, C, S, P)]):
    m = a & b & d & e & f & st
    if m.sum() < 150: continue
    q = np.where(m)[0]; pq = per[q]; nn = np.bincount(pq, minlength=4)
    if nn.min() < 25: continue
    M_ = np.stack([np.nanmean(R[q[pq == i]], 0) for i in range(4)]); n += len(gn)
    j = np.argmax(M_[:2].min(0)); out.append((M_[:2, j].min(), '%s %s | %s | %s | %s | %s' % (k, t, c, s, p, gn[j]), nn, M_[:, j], len(np.unique(dt[q])), np.nanmean(R[q, j] > 0)))
out.sort(key=lambda z: -z[0]); print('검사 조합', n, '맥락조합', len(out))
top = out[:60]; v = np.array([o[3] for o in top]) * 100
print('앞 기간 상위 60개 → 기간별 평균', np.round(v.mean(0), 2), '뒤 두 기간 모두 플러스 %.0f%%' % ((v[:, 2:] > 0).all(1).mean() * 100))
for o in out[:14]: print('%s n=%s 일수%d 승%.0f%% %s' % (o[1], '/'.join(map(str, o[2])), o[4], o[5] * 100, np.round(o[3] * 100, 2)))
print('-- 네 기간 모두 플러스(최저 순)')
for o in sorted(out, key=lambda z: -z[3].min())[:14]: print('%s n=%s 일수%d 승%.0f%% %s' % (o[1], '/'.join(map(str, o[2])), o[4], o[5] * 100, np.round(o[3] * 100, 2)))
