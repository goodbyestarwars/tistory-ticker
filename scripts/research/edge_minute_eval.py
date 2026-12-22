# -*- coding: utf-8 -*-
"""아침 거래량 폭발 사건: 종류·시각별 기본 성과와 조건 조합(깊이 1~3) 탐색. 비용 0.35% 차감. 연구 전용."""
import sys, glob, itertools
import numpy as np
sys.path.insert(0, '.')
from edge_minute_build import GRID
d = sys.argv[1]
Z = [np.load(f) for f in sorted(glob.glob(d + '/ev_*.npz'))]
F = np.concatenate([z['F'] for z in Z]); R = np.concatenate([z['R'] for z in Z]) - 0.0035; dt = np.concatenate([z['date'] for z in Z])
gn = ['%dd S%d %s' % (D, S * 100, ('T%d' % (T * 100)) if T else ('TR%d' % (X * 100) if X else 'END')) for S, T, X, D in GRID]
FN = ['kind', 'day', 'min', 'px', 'cum/prev', 'gap', 'ret_open', 'ret_prev', 'hi_dist', 'vwap_dist', 'v5rel', 'upvol', 'range', 'tv', 'mom5', 'prev_ret', 'pv/20', 'cum/20', 'first', 'tv20']
per = np.where(dt < 20260501, 0, np.where(dt < 20260901, 1, 2))
liq = F[:, 19] >= 10
print('사건', len(F), '거래일', len(np.unique(dt)), dt.min(), dt.max())
kn = {0: '전일 30%', 1: '전일 50%', 2: '전일 100%', 3: '전일 200%', 4: '전일 300%', 10: '15분고가돌파', 11: '급등후VWAP눌림'}
for k in (0, 1, 2, 3, 4, 10, 11):
    for nmn, lo, hi in (('~10분', 0, 10), ('10~30분', 10, 30), ('30~120분', 30, 120), ('120분~', 120, 400)):
        s = liq & (F[:, 0] == k) & (F[:, 2] >= lo) & (F[:, 2] < hi)
        if s.sum() < 100: continue
        m = np.nanmean(R[s], 0); b = np.argsort(-m)[:2]
        print('%-10s %-8s n=%5d' % (kn[k], nmn, s.sum()), ' || '.join('%s: %.2f%% [%s] 승%.0f%%' % (gn[g], m[g] * 100, '/'.join('%.2f' % (np.nanmean(R[s & (per == p), g]) * 100) for p in range(3)), np.nanmean(R[s, g] > 0) * 100) for g in b))
