# -*- coding: utf-8 -*-
"""바닥 지표 전수 비교 2단계. single: 조건 하나씩 x 매도 28. triple <all|calm|shuffle>: 조건 1~3개 모든 조합 x 매도 8.
하루에 신호가 몰려도 10건까지만 비중을 준다(10칸 계좌와 맞춤). 고르기 2021~2024, 확인 2025~2026. shuffle은 같은 날 안에서 결과를 뒤섞은 우연 기준선. 연구 전용."""
import sys, time
import numpy as np
from numba import njit, prange, set_num_threads
from bottom_all_build import EX, en
t0 = time.time(); z = np.load('bottom_all.npz'); X, R, L, D, FN, Q = z['X'], z['R'], z['L'], z['D'], list(z['FN']), z['Q']; di = np.searchsorted(z['days'], D); B = z['Bm'][di]; mode = sys.argv[1]
P3 = np.where(D < 20230101, 0, np.where(D < 20250101, 1, 2)).astype(np.int64)
@njit
def capm(ix, R, di, P3, per):     # 날짜별 평균 x min(건수,10) 가중평균, 기간별
    S = np.zeros((per, R.shape[1])); W = np.zeros((per, R.shape[1])); nd = np.zeros(per); a = 0
    while a < len(ix):
        b = a
        while b < len(ix) and di[ix[b]] == di[ix[a]]: b += 1
        p = P3[ix[a]]; nd[p] += 1
        for g in range(R.shape[1]):
            s = 0.; c = 0
            for j in range(a, b):
                x = R[ix[j], g]
                if x == x: s += x; c += 1
            if c: w = min(c, 10); S[p, g] += s / c * w; W[p, g] += w
        a = b
    return S, W, nd
def summ(ix, R_, g):
    S, W, nd = capm(ix, R_[:, [g]], di, P3, 3); S, W = S[:, 0], W[:, 0]; return (S[0] + S[1]) / max(W[0] + W[1], 1) * 100, S[2] / max(W[2], 1) * 100, nd
def yr(ix, g): S, W, _ = capm(ix, R[:, [g]], di, P3 * 0, 1); return S[0, 0] / max(W[0, 0], 1) * 100
def line(name, m, g):
    ix = np.where(m & ~np.isnan(R[:, g]))[0]; a, b, nd = summ(ix, R, g); c, d, _ = summ(ix, R - B, g); y = D[ix] // 10000; ys = ' '.join('%+.1f' % yr(ix[y == q], g) if (y == q).any() else '·' for q in range(2021, 2027))
    l = L[ix]; return '%-60s %-20s %6d건 %4d/%3d일 | 고르기 %+.1f 확인 %+.1f 승%.0f%% | 같은날 대비 %+.1f/%+.1f | %s | 바닥3%% %2.0f%% 추가하락 %.0f%% +10먼저 %.0f%%' % (name, en[g], len(ix), nd[0] + nd[1], nd[2], a, b, (R[ix, g] > 0).mean() * 100, c, d, ys, (l[:, 0] > -.03).mean() * 100, np.median(l[:, 0]) * 100, l[:, 2].mean() * 100)
calm = X[:, FN.index('시장|평상시')]
if mode == 'single':
    gs = [EX.index(e) for e in ((.08, .2, 20), (0, 0, 20))]
    for nm, base in (('모든 날', np.ones(len(D), bool)), ('평상시', calm)):
        print('\n[%s] 전체 후보' % nm)
        for g in gs: print(line('(많이 내려온 종목 아무거나)', base, g))
        rows = []
        for j, n in enumerate(FN):
            m = base & X[:, j]; ix = np.where(m)[0]
            if len(ix) < 200: continue
            l = L[ix]; S, W, nd = capm(ix, R, di, P3, 3); T = (S[0] + S[1]) / np.maximum(W[0] + W[1], 1) * 100; V = S[2] / np.maximum(W[2], 1) * 100; g = int(T.argmax()); a, b, _ = summ(ix, R - B, gs[1])
            hz = [capm(ix, np.ascontiguousarray((L[:, [2]] if q else (L[:, [0]] > -.03)).astype(np.float32)), di, P3 * 0, 1) for q in (0, 1)]; hz = [x[0][0, 0] / x[1][0, 0] * 100 for x in hz]
            rows.append((V[gs[1]] + T[gs[1]], '%-26s %6d건 %4d일 | 20일보유 %+.1f/%+.1f 대비 %+.1f/%+.1f | -8+20 %+.1f/%+.1f | 최선 %s %+.1f/%+.1f | 매도28 플러스 %d/%d | 바닥3%% %.0f%% +10먼저 %.0f%%' % (n, len(ix), nd.sum(), T[gs[1]], V[gs[1]], a, b, T[gs[0]], V[gs[0]], en[g], T[g], V[g], (T > 0).sum(), (V > 0).sum(), hz[0], hz[1])))
        for r in sorted(rows, reverse=True): print(r[1])
    print(round(time.time() - t0), '초'); sys.exit()
GS = [EX.index(e) for e in ((.05, .1, 10), (.08, .2, 20), (0, 0, 10), (0, 0, 20), (.08, 0, 20), (0, -1, 20), (.15, 0, 60), (0, 0, 60))]
use = np.ones(len(D), bool) if mode == 'all' else calm; rows = np.where(use)[0]; Xs, Rs, ds, ps = X[rows], np.ascontiguousarray(R[rows][:, GS]), di[rows], P3[rows]
if mode == 'shuffle':
    rng = np.random.default_rng(7); o = np.lexsort((rng.random(len(rows)), ds)); Rs = Rs[o]     # ds가 이미 날짜순이라 같은 날 안에서만 섞인다
names = [n for n in FN if not (mode != 'all' and n == '시장|평상시')]; Xs = np.asfortranarray(Xs[:, [FN.index(n) for n in names]]); K = len(names); XT = np.ascontiguousarray(Xs.T)
trip = [(a, b) for a in range(K) for b in range(a, K)]; trip = np.array(trip); rng = np.random.default_rng(1); trip = trip[rng.permutation(len(trip))]
@njit(parallel=True)
def scan(XT, R, ds, ps, trip, K, G):
    n = len(trip); T = np.full((n, K, G), np.nan, np.float32); Mi = T.copy(); V = T.copy(); Nd = np.zeros((n, K, 2), np.int32)
    for q in prange(n):
        a, b = trip[q]; ix = np.where(XT[a] & XT[b])[0]
        if len(ix) < 150: continue
        for c in range(b, K):
            jx = ix[XT[c][ix]]
            if len(jx) < 150: continue
            S, W, nd = capm(jx, R, ds, ps, 3)
            if nd[0] + nd[1] < 80 or nd[2] < 40 or min(nd[0], nd[1]) < 25: continue
            Nd[q, c, 0] = nd[0] + nd[1]; Nd[q, c, 1] = nd[2]
            for g in range(G): x, y = S[0, g] / max(W[0, g], 1), S[1, g] / max(W[1, g], 1); T[q, c, g] = (S[0, g] + S[1, g]) / max(W[0, g] + W[1, g], 1); Mi[q, c, g] = min(x, y); V[q, c, g] = S[2, g] / max(W[2, g], 1)
    return T, Mi, V, Nd
T, Mi, V, Nd = scan(XT, Rs, ds, ps, trip, K, len(GS)); ok = ~np.isnan(T[:, :, 0]); print('\n[%s] 행 %d, 조합 %d x 매도 %d = %d가지, %d초' % (mode, len(rows), ok.sum(), len(GS), ok.sum() * len(GS), time.time() - t0))
f = ~np.isnan(T); print('  고르기 최고 %+.1f%%, 확인 플러스 비율 전체 %.0f%%, 고르기·확인 상관 %.2f' % (np.nanmax(T) * 100, (V[f] > 0).mean() * 100, np.corrcoef(T[f], V[f])[0, 1]))
for th in (0, .01, .02, .03, .04, .05):
    m = f & (T >= th) & (Mi > 0); mm = f & (T >= th) & (Mi >= th / 2) & (V >= .02); print('  고르기 %+.0f%%↑ 앞뒤 플러스 %8d가지 → 확인 평균 %+.2f%%, 플러스 %.0f%%, +2%%↑ %.0f%%' % (th * 100, m.sum(), V[m].mean() * 100 if m.any() else 0, (V[m] > 0).mean() * 100 if m.any() else 0, (V[m] >= .02).mean() * 100 if m.any() else 0))
if mode == 'shuffle': sys.exit()
def top(score, k, tag):
    print('\n [%s]' % tag); used = []; out = []; s = np.where(f, score, -9)
    for w in np.argsort(-s, None)[:200000]:
        q, c, g = np.unravel_index(w, s.shape); key = sorted({int(trip[q][0]), int(trip[q][1]), int(c)})
        if s[q, c, g] <= 0: break
        if any(len(set(key) & set(u)) >= 2 for u in used) or sum(key[0] in u for u in used) > 3: continue
        used.append(key); nm = [names[i] for i in key]; m = use.copy()
        for i in nm: m &= X[:, FN.index(i)]
        print('  ' + line(' + '.join(nm), m, GS[g])); out.append(nm)
        if len(used) >= k: break
top(Mi, 15, '고르기 기간만 보고 뽑은 상위(앞뒤 중 낮은 쪽 기준)'); top(np.minimum(Mi, V), 15, '세 기간 모두 좋은 상위(확인 기간까지 보고 고름 = 부풀려짐)')
print('\n [조건별: 이 조건이 들어간 조합의 평균]'); Z = []
for i in range(K):
    m = np.zeros(ok.shape, bool); m[(trip[:, 0] == i) | (trip[:, 1] == i)] = True; m[:, i] = True; m &= ok
    if m.any(): Z.append((np.nanmean(np.minimum(T[m], 9)[:, 3]) * 100 + np.nanmean(V[m][:, 3]) * 100, '%s %+.1f/%+.1f' % (names[i], np.nanmean(T[m][:, 3]) * 100, np.nanmean(V[m][:, 3]) * 100)))
Z.sort(reverse=True); print('  좋은 쪽: ' + ', '.join(x[1] for x in Z[:18])); print('  나쁜 쪽: ' + ', '.join(x[1] for x in Z[-14:])); print(round(time.time() - t0), '초')
