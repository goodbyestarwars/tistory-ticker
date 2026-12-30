# 틈 지수 연구(2026-12-31). 실행 순서와 결과: docs/stock-search/studies/GAP_INDEX_STUDY_2026-12-31.md
from port import *
X=pd.read_parquet('feat.parquet',columns=['1년고점거리','60바닥거리']); gapx=(-X['1년고점거리']+X['60바닥거리']).values
e=pd.read_pickle('e120.pkl'); e=e[(e.dt>=20000101)]; e['g']=gapx[e.t]; E0=e[(e.g<=.35)&(e.kup==1)]
w=.901; k=dict(arm=.2,tr=.2); a=trades(E0[E0.hLow==1].assign(S=lambda q:C[q.t]*w),**k); b=trades(E0[E0.hLow==0].assign(S=lambda q:C[q.t]*w),**k)
ms=np.unique(np.r_[a.dt//100,b.dt//100]); ga={m:v.values for m,v in a.ret.groupby(a.dt//100)}; gb={m:v.values for m,v in b.ret.groupby(b.dt//100)}; r=np.random.default_rng(0); z=[]
for _ in range(2000):
    s=r.choice(ms,len(ms)); z.append(np.concatenate([ga[m] for m in s if m in ga]).mean()-np.concatenate([gb[m] for m in s if m in gb]).mean())
print('지킴-깨짐',(a.ret.mean()-b.ret.mean())*100,np.percentile(z,[2.5,97.5])*100)
f=pd.read_parquet('score.parquet',columns=['f60']).f60; G=pd.Series(gapx,index=d.index).reindex(Y.index); yy=Y.dt//10000
lo=f[G<=.35].groupby(yy).mean(); hi=f[G>.7].groupby(yy).mean(); print('≤35가 >70을 이긴 해',(lo>hi).sum(),len(lo.dropna())); dd=(lo-hi)*100; print(dd.round(1).to_dict())
v=(f[G<=.35].groupby(Y.dt//100).mean()-f[G>.7].groupby(Y.dt//100).mean()).dropna()*100; bl=v.values; n=len(bl); q=[np.concatenate([bl[i:i+6] for i in r.integers(0,n-6,n//6)]).mean() for _ in range(2000)]; print('달평균 차이',v.mean(),np.percentile(q,[2.5,97.5]),len(v))
x=pd.read_pickle('xf.pkl'); print('비용0.7%',(x.ret.mean()-.0035)*100, '손익비',x.ret[x.ret>0].mean()/-x.ret[x.ret<=0].mean(),'>70 비중 G',(G>.7).mean(),len(G),G.isna().sum())
