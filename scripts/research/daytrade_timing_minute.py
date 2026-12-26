# -*- coding: utf-8 -*-
"""1분봉 단타 타이밍: 장중 사건 6종(전일 거래량 30/50/100/200%+ 돌파, 15분 고가 돌파, 급등 뒤 평균가 눌림) x 시간대 4 x 매도 42 x (장중 모양·전날 지표 단일/2개 조합).
평상시(전날 KOSPI와 그 순간 시장이 급락 아님)만. 고르기 2026-01~06, 확인 2026-07~11. 비용 0.35%. 연구 전용."""
import sys, glob, json, time
import numpy as np
import daytrade_timing_matrix as D
from edge_minute_build import GRID
t0 = time.time(); src, d1, m1 = sys.argv[1:4]; Z = [np.load(f) for f in sorted(glob.glob(m1 + '/ev_*.npz'))]; J = np.load(m1 + '/joined.npz'); idx, pr, MS = J['idx'], J['pr'], J['MS']
F = np.concatenate([z['F'] for z in Z])[idx]; R = np.concatenate([z['R'] for z in Z])[idx]; dt = np.concatenate([z['date'] for z in Z])[idx]; code = np.concatenate([z['code'] for z in Z])[idx]
L = D.Lab(src, d1, tvmin=0); st = L.stock[L.sid[pr]] & (L.tv[pr] >= 3e9) & D.calm(L.date[pr]) & (MS[:, 0] > -.02); print('사건', len(dt), '평상시', st.sum(), dt.min(), dt.max(), flush=True)
F, R, dt, pr, MS = F[st], R[st] - D.COST, dt[st], pr[st], MS[st]; Fi = (~np.isnan(R)).astype(np.float32); R = np.nan_to_num(R).astype(np.float32); tr = dt < 20260701; print('날짜 수: 고르기', len(np.unique(dt[tr])), '확인', len(np.unique(dt[~tr])), '| 사건', tr.sum(), (~tr).sum(), '| 전체 평균 3일 -5/+20: 고르기 %+.2f%% 확인 %+.2f%%' % tuple(100 * R[q, GRID.index((.05, .20, 0, 3))].sum() / Fi[q, GRID.index((.05, .20, 0, 3))].sum() for q in (tr, ~tr))); h = [dt < 20260401, tr & (dt >= 20260401), (dt >= 20260701) & (dt < 20260915), dt >= 20260915]
gn = ['%d일 손절%d%% %s' % (d, s * 100, '익절%d%%' % (t * 100) if t else '고점-%d%%' % (x * 100) if x else '만기') for s, t, x, d in GRID]
kind = {'전일거래량30%': F[:, 0] == 0, '50%': F[:, 0] == 1, '100%': F[:, 0] == 2, '200%+': (F[:, 0] == 3) | (F[:, 0] == 4), '15분고가돌파': F[:, 0] == 10, '급등후평균가눌림': F[:, 0] == 11}; mn = F[:, 2]; tm = {'~9:10': mn < 10, '~9:30': (mn >= 10) & (mn < 30), '~10:30': (mn >= 30) & (mn < 90), '10:30~': mn >= 90}
sl = [(a + ' ' + b, np.where(x & y)[0]) for a, x in kind.items() for b, y in tm.items()]; sl = [s for s in sl if len(s[1]) > 800]
fn = ['누적/전일', '갭', '시가대비', '등락', '고점대비', '평균가대비', '5분거래량비', '상승봉비중', '당일폭', '대금억', '5분수익', '전일등락', '전일/20일', '누적/20일', '첫봉', '20일대금']; V = {fn[i]: F[:, 4 + i] for i in range(16)}
for i, n in enumerate(['시장등락', '상승비율', '시장3', '시장대비', '시장10분', '전일시장']): V[n] = MS[:, i]
u, inv = np.unique(pr, return_inverse=True)
for n in L.na + L.x2: V[n] = np.asarray((L.XA[:, L.na.index(n)] if n in L.na else L.XB[:, L.x2.index(n)])[u])[inv]
cond, M = [], []
for n, v in V.items():
    f = np.isfinite(v)
    if f[tr].sum() < 20000: continue
    for p in (.1, .2, .8, .9):
        t = np.quantile(v[tr & f], p); m = f & ((v <= t) if p < .5 else (v >= t))
        if .02 < m.mean() < .4: cond.append('%s%s%.3g' % (n, '<=' if p < .5 else '>=', t)); M.append(m)
M = np.stack(M, 1); print('조건', len(cond), '사건x시간', len(sl), int(time.time() - t0), '초', flush=True)
def scan(ms, names, minn, tag):
    A = []; N = []
    for _, r in sl:
        s = []; c = []
        for q in h: z = r[q[r]]; m = ms[z].T.astype(np.float32); s.append(m @ R[z]); c.append(m @ Fi[z])
        A.append(s); N.append(c)
    A, N = np.array(A), np.array(N); a = A[:, :2].sum(1) / np.maximum(N[:, :2].sum(1), 1); b = A[:, 2:].sum(1) / np.maximum(N[:, 2:].sum(1), 1); n = N[:, :2].sum(1); nb = N[:, 2:].sum(1); q = (A[:, :2] / np.maximum(N[:, :2], 1)).min(1); ok = (n >= minn) & (nb >= minn * .5); print('\n[%s] 검사 %d가지' % (tag, ok.sum()))
    for th in (.005, .01, .02): z = ok & (a >= th) & (q > 0); print('  고르기 %.1f%%↑: %d가지 → 확인 평균 %+.2f%%, 플러스 %.0f%%, 2%%↑ %.1f%%' % (th * 100, z.sum(), b[z].mean() * 100 if z.any() else 0, (b[z] > 0).mean() * 100 if z.any() else 0, (b[z] >= .02).mean() * 100 if z.any() else 0))
    w = np.where(ok & (q > 0), a, -1); seen = set()
    for f in np.argsort(-w, None)[:4000]:
        i, j, g = np.unravel_index(f, w.shape)
        if (i, j) in seen or len(seen) > 9: continue
        seen.add((i, j)); print('  %-22s %-14s 고르기%+.2f%%(%d) 확인%+.2f%%(%d) %s' % (sl[i][0], gn[g], a[i, j, g] * 100, n[i, j, g], b[i, j, g] * 100, nb[i, j, g], names(j)))
    return w
w = scan(np.concatenate([np.ones((len(dt), 1), bool), M], 1), lambda j: (['조건 없음'] + cond)[j], 100, '단일'); sc = w[:, 1:].max(2); top = []
for j in np.argsort(-np.sort(sc, 0)[-6:].mean(0)):
    if len(top) < 70: top.append(int(j))
P = [(a, b) for i, a in enumerate(top) for b in top[:i] if cond[a].split('=')[0] != cond[b].split('=')[0]]; print('조합', len(P), int(time.time() - t0), '초', flush=True)
scan(np.stack([M[:, a] & M[:, b] for a, b in P], 1), lambda j: cond[P[j][0]] + ' & ' + cond[P[j][1]], 80, '2개 조합'); print(int(time.time() - t0), '초')
