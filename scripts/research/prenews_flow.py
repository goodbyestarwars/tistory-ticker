# -*- coding: utf-8 -*-
"""재료가 나온 날 앞뒤로 누가 사고파나. 숫자는 기간 순매수÷기간 거래량(%). 연구 전용, 2027-01-02."""
import sys, numpy as np, pandas as pd
X = pd.read_pickle(sys.argv[1]); X = X[(X.d >= 20210401) & (X.v > 0)].reset_index(drop=True)
C = X.code.values; W = [('-20~-6', -20, -6), ('-5~-1', -5, -1), ('당일', 0, 0), ('+1', 1, 1), ('+2~+5', 2, 5), ('+6~+20', 6, 20)]
pos = np.arange(len(X)); r = X.r.values.astype(float); F = {k: np.r_[0, np.nancumsum(X[k].values)] for k in 'fipv'}; c = X.c.values.astype(float); o = X.o.values.astype(float)
ok = np.zeros(len(X), bool); ok[20:-21] = (C[:-41] == C[41:])
amt = X.amt20.values >= 10; r1 = np.r_[r[1:], 0]
def show(nm, t):
    t = t[ok[t] & amt[t]]
    print('\n## %s: %d건 (종목 %d), 당일 등락 평균 %+.1f%%' % (nm, len(t), len(set(C[t])), r[t].mean() * 100))
    for k, n in (('f', '외국인'), ('i', '기관'), ('p', '개인')):
        out = []
        for w, a, b in W:
            q = (F[k][t + b + 1] - F[k][t + a]) / np.maximum(F['v'][t + b + 1] - F['v'][t + a], 1) * 100; out.append('%s %+.2f(산 비율 %2.0f%%)' % (w, q.mean(), (q > 0).mean() * 100))
        print(n, ' | '.join(out))
    e = o[t + 1]; print('주가: 앞 20일 %+.1f%%, 다음날 시가 매수 뒤 5일 %+.2f%% / 20일 %+.2f%% (중간 %+.2f%%)' % ((c[t - 1] / c[t - 20] - 1).mean() * 100, (c[t + 5] / e - 1).mean() * 100, (c[t + 20] / e - 1).mean() * 100, np.median(c[t + 20] / e - 1) * 100))
    fi = (F['f'][t + 1] - F['f'][t]) + (F['i'][t + 1] - F['i'][t]); R = c[t + 20] / e - 1; print('  당일 외국인+기관 판 경우 %.0f%%: 이후 20일 %+.2f%% / 산 경우 %+.2f%%' % ((fi < 0).mean() * 100, R[fi < 0].mean() * 100, R[fi > 0].mean() * 100))
ev = X.ev.values; rng = np.random.default_rng(1)
show('아무 날', rng.choice(pos, 60000, replace=False))
for nm, m in (('공급계약', 1), ('잠정실적', 2)):
    t = np.where(ev & m)[0]; t = t[t < len(X) - 30]; show(nm + ' 전체', t)
    # 공시가 장 마감 뒤일 수 있어 공시일과 다음 날 중 크게 오른 날을 기준일로
    best = np.where(r1[t] > r[t], t + 1, t); g = np.maximum(r[t], r1[t]); show(nm + ' 중 +7% 이상 오른 날', best[g >= .07]); show(nm + ' 중 +15% 이상 오른 날', best[g >= .15])
near = np.convolve(ev > 0, np.ones(5), 'same') > 0
t = np.where((r >= .07) & ~near)[0]; show('공시 없이 +7% 이상 오른 날', rng.choice(t, min(len(t), 20000), replace=False))
