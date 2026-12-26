# -*- coding: utf-8 -*-
"""daytrade_timing_matrix.py의 540가지 타이밍에 지표 조건(단일 → 2개 조합)을 전부 대입한다. 고르기 2021~24, 확인 2025~26. 연구 전용."""
import sys, time, json
import numpy as np
import daytrade_timing_matrix as D
t0 = time.time(); L = D.Lab(sys.argv[1], sys.argv[2], tvmin=3e9); K = np.load('dt_K.npy'); R = np.load('dt_R.npy') - D.COST; F = (~np.isnan(R)); R = np.nan_to_num(R).astype(np.float32); F = F.astype(np.float32)
y = L.yr[K]; Y = np.arange(2021, 2027); day = L.didx[K]; tr = y <= 2024; print('준비', int(time.time() - t0), flush=True)
names = L.na + L.x2; Q = (.03, .05, .1, .2, .8, .9, .95, .97)
def stat(M):
    """M: 행 x 조건(float32) → 연도별 합·건수 (6, 조건, 540)."""
    S = np.zeros((6, M.shape[1], 540), np.float32); C = S.copy()
    for a, yy in enumerate(Y):
        r = np.where(y == yy)[0]
        if len(r): m = M[r].T; S[a] = m @ R[r]; C[a] = m @ F[r]
    return S, C
cond = []; SS = []; CC = []; vals = {}
def flush(buf):
    s, c = stat(np.stack(buf, 1).astype(np.float32)); SS.append(s); CC.append(c); buf.clear()
buf = []
for n in names:
    v = np.nan_to_num(np.asarray(L.g(n)[K], np.float32), nan=np.nan); f = np.isfinite(v)
    if f[tr].sum() < 50000: continue
    q = np.quantile(v[tr & f], Q); seen = set()
    for p, t in zip(Q, q):
        lo = p < .5; m = f & ((v <= t) if lo else (v >= t))
        if (lo, float(t)) in seen or not 1000 < m[tr].sum() < .5 * tr.sum(): continue
        seen.add((lo, float(t))); cond.append((n, '<=' if lo else '>=', float(t))); buf.append(m)
        if len(buf) == 128: flush(buf)
if buf: flush(buf)
S = np.concatenate(SS, 1); C = np.concatenate(CC, 1); print('단일 조건', len(cond), int(time.time() - t0), '초', flush=True)
def summ(S, C):
    s, c = S[:4].sum(0), C[:4].sum(0); return s / np.maximum(c, 1), c, S[4:].sum(0) / np.maximum(C[4:].sum(0), 1), C[4:].sum(0), (S[:4] / np.maximum(C[:4], 1)).min(0)
def lab(j): return '%s / 손절%d%% 익절%s %d일' % (D.ENT[j // 45][0], D.EX[j % 45][0] * 100, '%d%%' % (D.EX[j % 45][1] * 100) if D.EX[j % 45][1] else '없음', D.EX[j % 45][2])
def report(tag, S, C, cn, minn):
    a, n, b, nb, mn = summ(S, C); ok = (n >= minn) & (nb >= 60)
    print('\n[%s] 검사 %d가지' % (tag, ok.sum()))
    for th in (.005, .01, .015, .02):
        z = ok & (a >= th) & (mn > 0); print('  고르기 기간 평균 %.1f%%↑·4년 모두 플러스: %6d가지 → 확인 기간 평균 %+.2f%%, 플러스 %2.0f%%, 2%%↑ %2.0f%%' % (th * 100, z.sum(), b[z].mean() * 100 if z.any() else 0, 100 * (b[z] > 0).mean() if z.any() else 0, 100 * (b[z] >= .02).mean() if z.any() else 0))
    for e in range(12):
        z = ok[:, e * 45:(e + 1) * 45] & (mn[:, e * 45:(e + 1) * 45] > 0); q = np.where(z, a[:, e * 45:(e + 1) * 45], -1)
        for f in np.argsort(-q, None)[:1]:
            i, j = np.unravel_index(f, q.shape); j += e * 45
            print('  %-46s | 21~24 %+.2f%% %d건 | 25~26 %+.2f%% %d건 | %s' % (lab(j), a[i, j] * 100, n[i, j], b[i, j] * 100, nb[i, j], cn(i)))
    return a, n, b, nb, mn, ok
nm = lambda i: '%s%s%.4g' % cond[i]
a, n, b, nb, mn, ok = report('단일', S, C, nm, 300)
# 2개 조합: 단일에서 고르기 기간 성적이 좋았던 조건 90개(지표별 최대 2개)를 서로 곱한다.
real = [e for e in range(540) if D.ENT[e // 45][1] not in (3, 5)]; sc = np.where(ok & (mn > -.005), a, -1)[:, real].max(1); pick = []; cnt = {}
for i in np.argsort(-sc):
    if cnt.get(cond[i][0], 0) < 2: pick.append(int(i)); cnt[cond[i][0]] = cnt.get(cond[i][0], 0) + 1
    if len(pick) == 90: break
def mask(i):
    v = np.asarray(L.g(cond[i][0])[K], np.float32); return (v <= cond[i][2]) if cond[i][1] == '<=' else (v >= cond[i][2])
MM = np.stack([mask(i) for i in pick], 1); pairs = [(p, q) for p in range(90) for q in range(p) if cond[pick[p]][0] != cond[pick[q]][0]]; pairs = [(p, q) for p, q in pairs if (MM[tr, p] & MM[tr, q]).sum() >= 300]
SS, CC = [], []
for z in range(0, len(pairs), 128): s, c = stat(np.stack([MM[:, p] & MM[:, q] for p, q in pairs[z:z + 128]], 1).astype(np.float32)); SS.append(s); CC.append(c)
S2, C2 = np.concatenate(SS, 1), np.concatenate(CC, 1); print('조합', len(pairs), int(time.time() - t0), '초')
pn = lambda i: nm(pick[pairs[i][0]]) + ' & ' + nm(pick[pairs[i][1]])
A2 = report('2개 조합', S2, C2, pn, 200)
a, n, b, nb, mn, ok = A2; z = ok & (a >= .012) & (mn > 0); o = np.argsort(-np.where(z, a, -1), None)[:4000]; out = []; used = {}
for f in o:
    i, j = np.unravel_index(f, a.shape)
    if not z[i, j]: break
    if used.get(i, 0) >= 1: continue
    used[i] = 1; out.append(dict(c=[cond[pick[pairs[i][0]]], cond[pick[pairs[i][1]]]], j=int(j), tr=float(a[i, j]), te=float(b[i, j])))
json.dump(out, open('dt_pick.json', 'w')); print('저장', len(out), int(time.time() - t0), '초')
