"""조건검색 2차 매수 연구: 조건 1~2개 조합을 앞·뒤 기간으로 비교. 연구 전용."""
import os, sys, itertools, json, numpy as np, pandas as pd
D = pd.read_pickle('cond2.pkl'); M = pd.read_pickle('cond2_mkt.pkl'); C = .0035
F = list(D.columns[3:24]); X = list(D.columns[24:87])
mm = D.t//100*60 + D.t%100 - 540; g = (mm//5*5).clip(5, 390); D['g'] = [900+a if a < 60 else (9+a//60)*100+a%60 for a in g]
D = D.merge(M, on=['d', 'g'], how='left'); D['rel'] = D.chg - D.mkt; D['wait'] = mm.values - (D.cap//100*60 + D.cap%100 - 540)
sig = M[M.g == 1530].set_index('d').mkt.rolling(20).std().shift(); D['z'] = D.mkt/D.d.map(sig)
crash = (D.z < -1); print('급락일 자리 제외', crash.mean().round(3)); D = D[~crash].reset_index(drop=True)
F += ['rel', 'wait', 'z', 'mkt']; D['nth'] = D.sort_values(['d', 't']).groupby(['d', 'ent']).cumcount(); F += ['nth']
R = D[X].values - C; tr = (D.d < 20260701).values; ds = D.d.values
print('앞', len(np.unique(ds[tr])), '일 뒤', len(np.unique(ds[~tr])), '일')
E = ['바로', '첫 눌림 뒤 재상승', '평균가 지지', '좁은 횡보 돌파', '저점 상승 3회', '장 끝(15:10)']
for e in range(6):
    k = (D.ent == e).values; a = R[k & tr].mean(0); b = R[k & ~tr].mean(0); j = a.argmax()
    q = lambda n: X.index(n); s = ' '.join('%s %.2f/%.2f(승%.0f)' % (n, a[q(n)]*100, b[q(n)]*100, (R[k][:, q(n)] > 0).mean()*100) for n in ('0.03/0.03/0', '0.03/None/2', 'None/0.05/2', 'None/None/0', 'None/None/1'))
    print(E[e], k.sum(), s, '| 앞기간 최고', X[j], '%.2f → %.2f' % (a[j]*100, b[j]*100))
# 조건: 앞기간 5분위 경계로 위/아래 1개, 그리고 2개·3개 조합
conds = []
for f in F:
    v = D[f].values.astype(float); q = np.nanpercentile(v[tr], [10, 20, 40, 60, 80, 90])
    for c in np.unique(q): conds += [(f, '>', c, v > c), (f, '<', c, v < c)]
print('조건', len(conds)); cm = np.array([c[3] for c in conds])
def dayw(mask, r):   # 하루 단위 평균(한 날 쏠림 방지)
    return pd.Series(r[mask]).groupby(ds[mask]).mean().mean()
tot = 0; best = []
for e in range(6):
    k = (D.ent == e).values
    for per in (1,):
        A = (cm[:, k & tr]).astype(np.float32); B = (cm[:, k & ~tr]).astype(np.float32); Ra = R[k & tr].astype(np.float32); Rb = R[k & ~tr].astype(np.float32)
        Na = A@A.T; Nb = B@B.T; iu = np.triu_indices(len(conds)); ok = (Na[iu] >= 150); I, J = iu[0][ok], iu[1][ok]
        for x in range(len(X)):
            Sa = (A*Ra[:, x])@A.T; Sb = (B*Rb[:, x])@B.T; ma = Sa[I, J]/Na[I, J]; mb = Sb[I, J]/np.maximum(Nb[I, J], 1); tot += len(I)
            w = np.where(ma >= .015)[0]; best += [(e, x, I[y], J[y], ma[y], mb[y], Na[I[y], J[y]], Nb[I[y], J[y]]) for y in w]
B = pd.DataFrame(best, columns=['e', 'x', 'i', 'j', 'a', 'b', 'na', 'nb']); print('비교', tot, '앞 +1.5%↑', len(B))
for th in (.015, .02, .03):
    q = B[(B.a >= th) & (B.nb >= 50)]; print('앞 >=%.1f%%' % (th*100), len(q), '뒤 평균 %.2f%%' % (q.b.mean()*100), '뒤도 같은 기준 이상 %.1f%%' % ((q.b >= th).mean()*100), '뒤 플러스 %.0f%%' % ((q.b > 0).mean()*100))
nm = lambda c: '%s%s%.3g' % conds[c][:3]; B['mn'] = B[['a', 'b']].min(axis=1); t = B[B.nb >= 80].sort_values('mn', ascending=False); seen = set(); n = 0
for r in t.itertuples():
    key = (r.e, conds[r.i][0], conds[r.j][0])
    if key in seen: continue
    seen.add(key); m = cm[r.i] & cm[r.j] & (D.ent == r.e).values; rr = R[:, r.x]
    mo = pd.Series(rr[m]*100).groupby(ds[m]//100).mean().round(1).tolist()
    print(E[r.e], X[r.x], nm(r.i), nm(r.j), '앞 %.2f(%d) 뒤 %.2f(%d)' % (r.a*100, r.na, r.b*100, r.nb), '하루평균 %.2f/%.2f' % (dayw(m & tr, rr)*100, dayw(m & ~tr, rr)*100), '승 %.0f' % ((rr[m] > 0).mean()*100), mo); n += 1
    if n == 14: break
