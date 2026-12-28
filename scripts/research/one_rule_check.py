# -*- coding: utf-8 -*-
"""단 하나의 기준 검산: 앞 기간에서 고른 조합이 뒤 기간에 통하는지, 달 단위 불확실성·쏠림. 연구 전용."""
import itertools; from one_rule_eval import *
SE={'업종없음':M.d>0,'20일상위':M.q_r20>=2/3,'60일상위':M.q_r60>=2/3,'둘다상위':(M.q_r20>=2/3)&(M.q_r60>=2/3),'각도상위':M.q_a10>=2/3,'새로도는':(M.q_r60<.5)&(M.q_r20>=2/3)}
MA={'시장없음':M.d>0,'60일선위':MKT,'위+기울기':MKT&(M.ks>0)}
RE={'폭30':M.w60<=.3,'폭40':M.w60<=.4,'변동줄음':M.sq<.8,'폭40+줄음':(M.w60<=.4)&(M.sq<.8)}
QU={'조용':QUIET,'아주조용':(M.vr<1)&(M.burst==0)}
R=[]
for (a,x),(b,y),(c,z),(q,w) in itertools.product(MA.items(),SE.items(),RE.items(),QU.items()):
    X=one(M[x&y&z&w&TURN])
    for e in('x20','x60','xs','xt','xl'):
        g=X.dropna(subset=[e]); f=g[g.d<CUT]; k=g[g.d>=CUT]
        if min(len(f),len(k))<60: continue
        h=lambda u:u.groupby('d')[e].mean().mean()*100-CO; R.append((a,b,c,q,e,len(f),len(k),h(f),h(k),(f[e]-f['b_'+e]).mean()*100,(k[e]-k['b_'+e]).mean()*100))
R=pd.DataFrame(R,columns='시장 업종 쉼 거래 매도 n1 n2 앞 뒤 차1 차2'.split()); print('조합',len(R),'둘 다 +2%↑',((R.앞>=2)&(R.뒤>=2)).sum(),'순위상관 앞-뒤 %.2f 비교군차 %.2f'%(R.앞.corr(R.뒤,method='spearman'),R.차1.corr(R.차2,method='spearman')))
T=R.sort_values('앞',ascending=False); print(T.head(12).round(1).to_string(index=False)); print('앞 상위 20개의 뒤 평균 %+.1f, 전체 뒤 평균 %+.1f'%(T.head(20).뒤.mean(),R.뒤.mean()))
for c in ('시장','업종','쉼','거래','매도'): print(R.groupby(c)[['앞','뒤','차1','차2']].mean().round(2).to_string())
def deep(t,m,e):
    x=one(M[m]).dropna(subset=[e]); v=x[e]*100-CO; mo=x.d//100; u=mo.unique(); G={k:g.values for k,g in v.groupby(mo)}; r=np.random.default_rng(1); b=[np.concatenate([G[k] for k in r.choice(u,len(u))]).mean() for _ in range(3000)]; s=np.sort(v.values)
    print('%s: %d건 %+.1f 달단위 90%%구간 %+.1f~%+.1f 가운데 %+.1f 10건뺌 %+.1f 20건뺌 %+.1f 상위 달 3개 뺌 %+.1f 해마다 %s'%(t,len(v),v.mean(),*np.quantile(b,[.05,.95]),np.median(s),s[:-10].mean(),s[:-20].mean(),v[~mo.isin(v.groupby(mo).sum().nlargest(3).index)].mean(),v.groupby(x.d//10000).mean().round(1).to_dict()))
C=REST&QUIET&TURN
deep('20일업종·기울기꺾임',MKT&SEC&C,'xs'); deep('60일업종·기울기꺾임',MKT&(M.q_r60>=2/3)&C,'xs'); deep('60일업종·60일선',MKT&(M.q_r60>=2/3)&C,'x60'); deep('업종 하위·기울기꺾임',MKT&(M.q_r60<1/3)&C,'xs'); deep('시장 아래·60일업종',~MKT&(M.q_r60>=2/3)&C,'xs')
