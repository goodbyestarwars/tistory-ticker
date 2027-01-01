# -*- coding: utf-8 -*-
"""잠정실적 발표에 크게 오르고 기관이 산 종목을 다음 날 시가에 사서 기관이 팔 때까지. 연구 전용, 2027-01-02. 비용 0.35%."""
import sys, json, numpy as np, pandas as pd
X = pd.read_pickle(sys.argv[1]); X = X[(X.d >= 20210401) & (X.v > 0)].reset_index(drop=True)
K = pd.DataFrame(json.load(open('/home/ubuntu/lab5y/kospi.json'))['rows']); dc = [c for c in K.columns if 'd' in c.lower() and c not in ('close',)][0]; K['d'] = K[dc].astype(str).str.replace('-', '').astype(int); K = K.sort_values('d'); K['up'] = K.close > K.close.rolling(60).mean(); up = X.d.map(K.set_index('d').up).fillna(False).values.astype(bool)
C = X.code.values; r = X.r.values.astype(float); o, h, l, c, v, i, f = [X[k].values.astype(float) for k in 'ohlcvif']; d = X.d.values; N = len(X); last = np.r_[C[1:] != C[:-1], True]; end = np.where(last)[0][np.searchsorted(np.where(last)[0], np.arange(N))]
ma20 = pd.Series(c).rolling(20).mean().values; liq = X.amt20.values >= 10; ev = X.ev.values
def trig(mask, g):
    out = []; seen = {}
    for t in np.where(mask)[0]:
        for q in (t, t + 1):
            if q < N and C[q] == C[t] and g <= r[q] < .29:
                if q - seen.get(C[q], -99) >= 20: out.append(q); seen[C[q]] = q
                break
    return np.array([q for q in out if liq[q] and q + 1 <= end[q]])
def run(t, how, cap=60):
    R = np.full(len(t), np.nan)
    for n, q in enumerate(t):
        a = q + 1; e = o[a]; z = end[q]
        if e / c[q] - 1 > .28: continue
        if isinstance(how, int):
            if a + how - 1 <= z: R[n] = c[a + how - 1] / e - 1
            continue
        if a + cap > z: continue
        x = None
        for k in range(a, a + cap):
            s = (how == 'inst1' and i[k] < 0) or (how == 'inst2' and i[k] < 0 and i[k - 1] < 0) or (how == 'inst5' and k >= a + 4 and i[k - 4:k + 1].sum() < 0) or (how == 'ma20' and c[k] < ma20[k]) or (how == 'low' and c[k] < l[q])
            if s: x = o[k + 1]; break
        R[n] = (x if x else c[a + cap - 1]) / e - 1
    return R - .0035
H = [5, 20, 60, 'inst1', 'inst2', 'inst5', 'ma20', 'low']
def show(nm, t):
    line = ['%-34s %4d건' % (nm, len(t))]
    for hw in H:
        R = run(t, hw); ok = ~np.isnan(R); A = ok & (d[t] < 20240101); B = ok & (d[t] >= 20240101)
        if ok.sum() < 20: line.append('%s -' % hw); continue
        S = np.sort(R[ok]); line.append('%s %+.1f/%+.1f(이김%2.0f,상위5%%빼면%+.1f)' % (hw, R[A].mean() * 100, R[B].mean() * 100, (S > 0).mean() * 100, S[:int(len(S) * .95)].mean() * 100))
    print(' | '.join(line))
print('앞 2021-04~2023 / 뒤 2024~2026-08')
E = (ev & 2) > 0; W = np.convolve(ev > 0, np.ones(5), 'same') > 0; rng = np.random.default_rng(3)
for g in (.05, .07, .10, .15):
    t = trig(E, g); ib = i[t] > 0; big = i[t] / v[t] >= .05; fb = f[t] > 0
    show('실적 +%d%%' % (g * 100), t); show('  기관 산 날', t[ib]); show('  기관 5%%↑ 삼', t[big]); show('  기관+외국인 삼', t[ib & fb]); show('  기관 판 날', t[~ib]); show('  기관 산 날+코스피60일선위', t[ib & up[t]])
    n = trig((~W) & (r >= g) & (d <= 20260831), g); n = np.sort(rng.choice(n, min(len(n), 4000), replace=False)); show('  (비교)공시 없이+기관 산 날', n[i[n] > 0])
