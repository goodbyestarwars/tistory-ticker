# 틈 지수 연구(2026-12-31). 실행 순서와 결과: docs/stock-search/studies/GAP_INDEX_STUDY_2026-12-31.md
from port import *
X=pd.read_parquet('feat.parquet',columns=['1년고점거리','60바닥거리']).reindex(Y.index); Y['a']=-X['1년고점거리']; Y['b']=X['60바닥거리']; Y['p']=Y.p; Y['f60']=pd.read_parquet('score.parquet',columns=['f60']).f60; Y['f20']=pd.read_parquet('score.parquet',columns=['f20']).f20
g=Y.groupby(['p',pd.cut(Y.a,[-1,.1,.2,.3,.5,1]),pd.cut(Y.b,[-1,.1,.2,.4,9])],observed=True); r=(g.f60.mean()*100-.35).round(1).unstack(); print('60일 평균수익 (행:1년고점 아래거리, 열:60일바닥 위거리)\n',r.to_string()); print((g.size()/len(Y)*100).groupby(level=[1,2],observed=True).sum().unstack().round(1))
Y['합']=Y.a+Y.b
q=pd.cut(Y.합,[-1,.15,.25,.35,.5,.7,1,9]); t=Y.groupby(['p',q],observed=True)
print('합(가격 두 개를 더한 값) 60일평균'); print((t.f60.mean()*100-.35).round(1).unstack().to_string()); print('손해비율'); print((t.f60.apply(lambda s:(s<0).mean())*100).round(0).unstack().to_string())
print('비교군차이'); print(((Y.f60-Y.b_f60).groupby([Y.p,q],observed=True).mean()*100).round(1).unstack().to_string()); print('비중',(q.value_counts(normalize=True,sort=False)*100).round(1).to_dict())
z=Y.groupby([Y.dt//10000,q],observed=True).f60.mean().unstack()*100; a,b=z.iloc[:,0],z.iloc[:,-1]; print('연도별 가장낮은칸-가장높은칸 이긴 해',(a>b).sum(),'/',len(z)); print(pd.DataFrame({'≤15':a,'>100':b,'25~35':z.iloc[:,2]}).round(1).T.to_string())
# 결합형을 합 기준으로
e=pd.read_pickle('e120.pkl'); e=e[(e.dt>=20000101)]; e['S']=e.Slow; e['합']=Y.합.reindex(e.t).values
for k in (.25,.35,.5): 
    for ku in (0,1): print('합≤',k,'시장위' if ku else '무관','\n',stats(trades(e[(e.hLow==1)&(e.합<=k)&(e.kup>=ku)],arm=.2,tr=.2)).to_string())
print('합>0.7 시장위\n',stats(trades(e[(e.hLow==1)&(e.합>.7)&(e.kup==1)],arm=.2,tr=.2)).to_string())
