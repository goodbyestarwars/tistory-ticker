# -*- coding: utf-8 -*-
"""주가는 조용한데 외국인·기관이 모으는 종목을 재료 전에 사면? 같은 날·비슷한 거래대금·똑같이 조용한 종목과 비교. 연구 전용, 2027-01-02."""
import sys, numpy as np, pandas as pd
X = pd.read_pickle(sys.argv[1]); X = X[(X.d >= 20210701) & (X.amt20 >= 10) & (X.c >= 1000)]
r = X.groupby('code').r
X['q'] = pd.qcut(X.groupby('d').amt20.rank(pct=True), 5, labels=False)
CUT = 20240101; res = []
def ev(nm, m, base):
    a = X[m]; 
    if len(a) < 300: return
    B = X[base].groupby(['d', 'q'])[['R20', 'R60', 'H20']].mean(); j = a[['d', 'q']].join(B, on=['d', 'q']); z = dict(nm=nm, n=len(a), stocks=a.code.nunique(), days=a.d.nunique())
    for h in ('R20', 'R60'):
        for t, s in (('앞', a.d < CUT), ('뒤', a.d >= CUT)):
            y = pd.DataFrame({'d': a.d[s], 'v': a[h][s] - .0035, 'x': a[h][s] - j[h][s]}).dropna().groupby('d').mean(); z[h + t] = y.v.mean() * 100; z[h + t + '차'] = y.x.mean() * 100
    z['이김20'] = (a.R20 > .0035).mean() * 100; z['고가15%'] = (a.H20 >= .15).mean() * 100; z['비교고가'] = (j.H20).mean() * 100; z['내고가'] = a.H20.mean() * 100; res.append(z)
print('전체', len(X), 'R20 %.2f R60 %.2f 고가15%% %.1f' % (X.R20.mean() * 100, X.R60.mean() * 100, (X.H20 >= .15).mean() * 100))
for n in (10, 20, 40, 60):
    for w in (.05, .10):
        quiet = (X['g%d' % n].abs() <= w) & (X.mx20 <= .08)
        for who, lb in (('s', '외+기'), ('i', '기관'), ('f', '외국인')):
            v = X['%s%d' % (who, n)]; 
            for th in (.03, .06, .10): ev('%s %d일 %d%%↑ 등락±%d' % (lb, n, th * 100, w * 100), quiet & (v >= th), quiet)
            if who == 's': ev('%s %d일 %d%%↑ ±%d 거래마름' % (lb, n, 5, w * 100), quiet & (v >= .05) & (X.vq <= .7), quiet); ev('%s %d일 5%%↑ ±%d 고점10%%안' % (lb, n, w * 100), quiet & (v >= .05) & (X.hi250 >= -.1), quiet & (X.hi250 >= -.1)); ev('%s %d일 판(-5%%↓) ±%d' % (lb, n, w * 100), quiet & (v <= -.05), quiet)
R = pd.DataFrame(res); pd.set_option('display.width', 260, 'display.max_columns', 40, 'display.max_rows', 200)
R['min20'] = R[['R20앞', 'R20뒤']].min(axis=1); R['min60'] = R[['R60앞', 'R60뒤']].min(axis=1)
print(len(R), '조합, 20일 두 기간 모두 +2%↑:', int((R.min20 >= 2).sum()), ' 60일 두 기간 +2%↑:', int((R.min60 >= 2).sum()), ' 비교군보다 두 기간 모두 나음(20/60일):', int(((R['R20앞차'] > 0) & (R['R20뒤차'] > 0)).sum()), int(((R['R60앞차'] > 0) & (R['R60뒤차'] > 0)).sum()))
print(R.sort_values('min60', ascending=False).head(14).round(2).to_string()); print(R[R.nm.str.contains('20일') & R.nm.str.contains('±5')].round(2).to_string())
R.to_pickle('quiet.pkl')
