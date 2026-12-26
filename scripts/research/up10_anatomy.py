# -*- coding: utf-8 -*-
"""하루 +10% 오른 종목의 정체: 하루 몇 개, 전날 모습, 시가에 이미 오른 몫, 시가/장중/종가 매수 뒤 결과, 전날 알 수 있는지. 연구 전용. 비용 0.35%."""
import glob, json, os, re, sys
import numpy as np
B = '/home/ubuntu/lab5y/'; nm = json.load(open(B + 'universe.json')); earn = json.load(open(B + 'earn.json')); C = .35; W = []
for f in glob.glob(B + 'cache/*.json'):
    c = os.path.basename(f)[:6]
    if not (earn.get(c) and c.endswith('0')) or re.search('스팩|리츠', nm.get(c, '')): continue
    p = json.load(open(f))['px']
    if len(p) < 90: continue
    d = np.array([int(r[0]) for r in p]); o, h, l, k, v = np.array([r[1:6] for r in p], float).T; n = len(d); tv = k * v / 1e8
    cs = lambda x, w: np.r_[np.full(w - 1, np.nan), np.convolve(x, np.ones(w) / w, 'valid')]
    r = np.r_[np.nan, k[1:] / k[:-1] - 1] * 100; t20 = cs(tv, 20); v20 = cs(v, 20); m20 = cs(k, 20); big = (np.nan_to_num(r) >= 10).astype(float); b20 = cs(big, 20) * 20; b5 = cs(big, 5) * 5
    h60 = np.array([h[max(0, i - 59):i + 1].max() for i in range(n)]); rg = cs((h - l) / k * 100, 20)
    i = np.arange(60, n - 3); j = i + 1; ok = (o[j] > 0) & (v[j] > 0) & (v[i] > 0) & (np.abs(k[j] / k[i] - 1) < .305) & (t20[i] >= 10); i = i[ok]; j = j[ok]
    W.append(np.c_[d[j], r[i], v[i] / v20[i], t20[i], k[i] / m20[i] * 100 - 100, k[i] / h60[i] * 100 - 100, b5[i], b20[i], rg[i], (o[j] / k[i] - 1) * 100, (h[j] / k[i] - 1) * 100, (l[j] / k[i] - 1) * 100, (k[j] / k[i] - 1) * 100, (o[j + 1] / k[j] - 1) * 100, (k[j + 2] / k[j] - 1) * 100, np.full(len(i), int(c))])
X = np.concatenate(W); dt, pr, vr, tv, dm, dh, b5, b20, rg, op, hi, lo, cl, no, n2, code = X.T; days = len(np.unique(dt)); U = cl >= 10; T = hi >= 10
print('종목일', len(X), '거래일', days, int(dt.min()), int(dt.max()), '(20일 평균 거래대금 10억 이상)')
print('하루 평균: 종가 +10%%↑ %.1f개, 장중 +10%% 닿음 %.1f개 → 종가까지 지킴 %.0f%% / 기본 확률 %.2f%%, %.2f%%' % (U.sum() / days, T.sum() / days, U[T].mean() * 100, U.mean() * 100, T.mean() * 100)); print('한 번이라도 나온 종목', len(np.unique(code[U])), '/', len(np.unique(code)))
print('해마다 하루 개수', {y: round(U[dt // 10000 == y].sum() / len(np.unique(dt[dt // 10000 == y])), 1) for y in range(2021, 2027)})
q = lambda m: '%5.1f%%' % (m[U].mean() * 100) + ' (전체 종목 %4.1f%%) → 다음날 +10%% 확률 %.1f%%' % (m.mean() * 100, U[m].mean() * 100)
print('\n[+10%% 종목의 전날 모습]'); G = {'전날 조용함(±3%)': abs(pr) < 3, '전날 +5%↑': pr >= 5, '전날 +10%↑': pr >= 10, '전날 하락 -3%↓': pr <= -3, '전날 거래량 평소 이하': vr <= 1, '전날 거래량 2배↑': vr >= 2, '최근 20일에 +10% 있었음': b20 >= 1, '최근 5일에 +10% 있었음': b5 >= 1, '20일에 3번↑': b20 >= 3, '60일 고점 -5% 안': dh >= -5, '60일 고점 -30% 아래': dh <= -30, '20일선 위': dm > 0, '하루 폭 7%↑': rg >= 7, '거래대금 1000억↑': tv >= 1000}
for a, m in G.items(): print('  %-22s %s' % (a, q(m)))
def rep(n, m, x):
    x = x[m & np.isfinite(x)] - C; print('  %-44s %6d건 평균 %+.2f%% 승 %.0f%%' % (n, len(x), x.mean(), (x > 0).mean() * 100))
print('\n[오른 몫] 종가 +10%%↑ 종목: 시가에 이미 평균 %+.1f%% (중앙 %+.1f%%), 종가 평균 %+.1f%%. 시가 +3%%↑ 출발 %.0f%%, 상한가 근처 출발 %.0f%%' % (op[U].mean(), np.median(op[U]), cl[U].mean(), (op[U] >= 3).mean() * 100, (op[U] >= 25).mean() * 100))
A = np.ones(len(X), bool); cap = op < 25; oc = ((1 + cl / 100) / (1 + op / 100) - 1) * 100
print('[사 보면]'); rep('결과를 알고 시가에 산 경우(불가능)', U & cap, oc)
for g in (3, 5, 10): rep('시가 +%d%%↑ 출발 전부 시가 매수→종가' % g, (op >= g) & cap, oc)
for g in (5, 7, 10, 15):
    m = (hi >= g) & cap; e = np.maximum(op, g); rep('+%d%% 닿을 때 매수→종가 (이후 +%d%%↑ 마감 %.0f%%)' % (g, g, (cl[m] >= g).mean() * 100), m, ((1 + cl / 100) / (1 + e / 100) - 1) * 100); rep('   같은 매수→다음날 시가', m, ((1 + cl / 100) * (1 + no / 100) / (1 + e / 100) - 1) * 100)
nl = U & (cl < 29); rep('+10%↑ 종가 매수→다음날 시가', nl, no); rep('+10%↑ 종가 매수→이틀 뒤 종가', nl, n2)
print('\n[전날 자료로 맞히기] 2021~24로 배우고 25~26에서 상위만'); from numpy.linalg import lstsq
from sklearn.ensemble import HistGradientBoostingClassifier as M
F = np.c_[pr, vr, np.log(tv), dm, dh, b5, b20, rg]; tr = dt < 20250101; te = ~tr; s = M(max_iter=150, learning_rate=.06, max_leaf_nodes=31, random_state=0).fit(F[tr], U[tr]).predict_proba(F[te])[:, 1]; Z = [x[te] for x in (dt, U, T, oc, cap, cl, lo)]; keep = []
for D in np.unique(Z[0]): i = np.where(Z[0] == D)[0]; keep.append(i[np.argsort(-s[i])[:10]])
i = np.concatenate(keep); print('  날마다 가능성 상위 10종목: +10%% 마감 %.1f%% (전체 %.1f%%), 장중 닿음 %.1f%%, 종가 -5%%↓ %.1f%% (전체 %.1f%%)' % (Z[1][i].mean() * 100, Z[1].mean() * 100, Z[2][i].mean() * 100, (Z[5][i] <= -5).mean() * 100, (Z[5] <= -5).mean() * 100)); x = Z[3][i][Z[4][i]] - C; print('  그 종목을 시가 매수→종가: 평균 %+.2f%% 승 %.0f%%' % (x.mean(), (x > 0).mean() * 100))
