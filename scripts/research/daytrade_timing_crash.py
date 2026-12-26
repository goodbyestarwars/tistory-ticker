# -*- coding: utf-8 -*-
"""업종 급락 반등(sectorRebound)의 매수·매도 타이밍 540가지와 10칸 계좌. 고르기 2021~24, 확인 2025~26, 미사용 한 달 2026-11-19~12-22. 비용 0.35%. 연구 전용.
사용: python daytrade_timing_crash.py <패널> <d1> [<새 패널> <새 d1> <새 캐시>]"""
import sys
import numpy as np
import daytrade_timing_matrix as D
def sig(src, d1, *a, **k):
    import json
    L = D.Lab(src, d1, tvmin=3e9); g = L.g; w = json.load(open('/home/ubuntu/lab5y/wics.json')); ind = np.array([(w.get(c) or {}).get('industry') or '기타' for c in L.codes]); u, ii = np.unique(ind, return_inverse=True)
    key = L.didx.astype(np.int64) * len(u) + ii[L.sid]; m = (g('sec_r5') <= -.10) & (g('rsi14') <= 36.25) & (ind != '기타')[L.sid] & (np.bincount(key)[key] >= 5)
    L, K, P = D.load(src, d1, *a, **k); z = m[K]; K, P = K[z], P[z]
    R = D.sim(P, np.array([e[1] for e in D.ENT]), np.array([float(e[2]) for e in D.ENT]), np.array(D.EX, float)) - D.COST; return L, K, P, R
lab = lambda j: '%s / 손절%d%% 익절%s %d일' % (D.ENT[j // 45][0], D.EX[j % 45][0] * 100, '%d%%' % (D.EX[j % 45][1] * 100) if D.EX[j % 45][1] else '없음', D.EX[j % 45][2])
def account(L, K, r, h, N=10, order=None):
    """하루 신호 중 위 매물대 적은 순으로 빈 칸만큼 매수. 보유는 만기까지 칸을 쓴다고 본다(보수적)."""
    o = np.lexsort((order, L.didx[K])); free = np.full(N, -1); eq = 1.; pk = 1.; dd = 0; n = 0; w = 0; res = []
    held = {}; day = L.didx[K]
    for d in np.unique(day):
        ix = [i for i in o[day[o] == d] if held.get(L.sid[K[i]], -1) < d]; s = np.where(free < d)[0]; take = [i for i in ix[:len(s)] if not np.isnan(r[i])]  # 체결 안 된 주문도 그날 칸을 차지한다
        if not take: continue
        for q, i in zip(s, take): free[q] = d + h; held[L.sid[K[i]]] = d + h
        eq *= 1 + sum(r[i] for i in take) / N; pk = max(pk, eq); dd = min(dd, eq / pk - 1); res += [r[i] for i in take]
    x = np.array(res); return eq, dd, len(x), x.mean() * 100, (x > 0).mean() * 100
L, K, P, R = sig(*sys.argv[1:3]); y = L.yr[K]; day = L.didx[K]; T = y <= 2024; c = D.calm(L.date[K]); print('신호', len(K), '신호일', len(np.unique(day)), '평상시에 나온 신호 %.0f%%' % (c.mean() * 100))
a = np.nanmean(R[T], 0); b = np.nanmean(R[~T], 0); n = (~np.isnan(R[T])).sum(0); ov = np.nan_to_num(np.asarray(L.g('ovh20')[K], float), nan=9)
new = sig(sys.argv[3], sys.argv[4], sys.argv[5], 20261119) if len(sys.argv) > 5 else None
def line(j):
    r = R[:, j]; h = D.EX[j % 45][2]; zz = np.array([account(L, K, r, h, order=np.random.default_rng(q).random(len(K))) for q in range(12)]); z = account(L, K, r, h, order=ov); f = new[3][:, j] if new else np.array([np.nan]); v = r[~np.isnan(r)]
    print('%-40s 채움%3.0f%% 고르기%+.2f 확인%+.2f 승%2.0f%% 이김%+.1f/짐%.1f | 연 %s | 평상시%+.2f(%d) | 새 한 달%+.2f(%d) | 10칸 %.2f배 낙폭%.0f%% %d건 %+.2f%% 승%.0f%% | 무작위순 %.2f배(%.2f~%.2f) %+.2f%%' % (lab(j), 100 * len(v) / len(r), a[j] * 100, b[j] * 100, (v > 0).mean() * 100, v[v > 0].mean() * 100, v[v <= 0].mean() * 100, ' '.join('%+.1f' % (np.nanmean(r[y == q]) * 100) for q in np.unique(y)), np.nanmean(r[c]) * 100, (~np.isnan(r[c])).sum(), np.nanmean(f) * 100 if (~np.isnan(f)).any() else 0, (~np.isnan(f)).sum(), z[0], z[1] * 100, *z[2:], np.median(zz[:, 0]), zz[:, 0].min(), zz[:, 0].max(), np.median(zz[:, 3])))
print('현재 규칙'); line(D.EX.index((.08, .20, 3)))
for j in (D.ENT.index(('-4% 지정가', 2, .04)) * 45 + D.EX.index((.08, .20, 3)), D.EX.index((.08, 0, 3)), D.EX.index((.05, .10, 3)), D.EX.index((.03, .03, 1))): line(j)
print('매수 시점별로 고르기 기간에 가장 좋았던 매도')
for e in range(12): q = np.where(n[e * 45:(e + 1) * 45] >= 150, a[e * 45:(e + 1) * 45], -1); line(e * 45 + int(q.argmax()))
