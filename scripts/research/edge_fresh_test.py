# -*- coding: utf-8 -*-
"""미사용 한 달(2026-11-19~12-22) 최종 시험 1회. 신호 다음 거래일 시가 진입, 아직 안 끝난 매매는 12-22 종가로 평가. 비용 0.25%. 연구 전용.
사용: python edge_fresh_test.py <fresh 패널> <fresh d1> <fresh 캐시>"""
import json, sys
import numpy as np
from edge_concepts_lib import Lab
src, d1, C = sys.argv[1:4]; L = Lab(src, d1); g = L.g; A = int(sys.argv[4]) if len(sys.argv) > 4 else 20261118
px = {}
def P(c):
    if c not in px: a = json.load(open('%s/%s.json' % (C, c)))['px']; px[c] = (np.array([int(r[0]) for r in a]), np.array([r[1:5] for r in a], float))
    return px[c]
def sim(c, d, S, T, TR, H):
    D, X = P(c); i = int(np.searchsorted(D, d)) + 1
    if i >= len(D): return None
    e = X[i, 0]; st = e * (1 - S); pk = e; hi = 0.
    for j in range(i, min(i + H, len(D))):
        o, h, l, cl = X[j]
        if j > i and o <= st: return o / e - 1, j - i, 1, hi
        if l <= st: return st / e - 1, j - i, 1, hi
        hi = max(hi, h / e - 1)
        if T and h >= e * (1 + T): return max(T, o / e - 1), j - i, 1, hi
        pk = max(pk, h)
        if TR: st = max(st, pk * (1 - TR))
    return X[min(i + H, len(D)) - 1, 3] / e - 1, min(i + H, len(D)) - 1 - i, int(i + H <= len(D)), hi
def run(n, m, *a):
    ix = np.where(m & L.base & (L.date >= A))[0]; end = {}; R = []
    for k in ix:
        c = L.codes[L.sid[k]]
        if L.date[k] <= end.get(c, 0): continue
        r = sim(c, int(L.date[k]), *a)
        if r is None: continue
        D = P(c)[0]; end[c] = D[min(int(np.searchsorted(D, L.date[k])) + 1 + r[1], len(D) - 1)]; R.append((r[0] - .0025, r[2], r[3], int(L.date[k]), L.names.get(c, c)))
    if not R: print('%-26s 신호 없음' % n); return
    w = np.array([r[0] for r in R]); print('%-26s n=%4d 일수%2d 평균%6.2f%% 승%3.0f%% +%.1f/%.1f 끝난 매매%3.0f%% 손절전 최고고가 평균%5.1f%% 중앙%5.1f%%' % (n, len(w), len({r[3] for r in R}), w.mean() * 100, (w > 0).mean() * 100, w[w > 0].mean() * 100 if (w > 0).any() else 0, w[w <= 0].mean() * 100 if (w <= 0).any() else 0, np.mean([r[1] for r in R]) * 100, np.mean([r[2] for r in R]) * 100, np.median([r[2] for r in R]) * 100)); return R
if __name__ == '__main__':
    print('종목', len(L.codes), '기간', L.date[L.date >= A].min(), L.date.max(), '행', (L.base & (L.date >= A)).sum())
    one = np.ones(len(L.date), bool); fan = (g('ma224_ang20') >= 2.5) & (g('ma_tangle') >= .4) & (g('bb_hug_up') >= 3) & (g('bb_pctb') >= .8)
    ov = (g('rsi14') <= 36.25) & (g('ret5') <= -.1277); sp = (g('sec_r5') <= -.08) & (g('rsi14') <= 36.25)
    for t, a in (('L S8 TR20', (.08, 0, .2, 60)), ('L S5 만기', (.05, 0, 0, 60))): print('##', t); run('아무 종목', one, *a); print(run('부챗살 주도주', fan, *a))
    for t, a in (('W S8 T20', (.08, .2, 0, 10)), ('W S5 T20', (.05, .2, 0, 10)), ('D S8 T20', (.08, .2, 0, 3))): print('##', t); run('아무 종목', one, *a); run('낙폭과대', ov, *a); run('업종 동반 급락', sp, *a); run('낙폭과대&업종동반', ov & (g('vs_sec5') > -.05), *a)
