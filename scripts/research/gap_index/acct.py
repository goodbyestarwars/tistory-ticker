# 틈 지수 연구(2026-12-31). 실행 순서와 결과: docs/stock-search/studies/GAP_INDEX_STUDY_2026-12-31.md
from port import *
X=pd.read_parquet('feat.parquet',columns=['1년고점거리','60바닥거리']); gapx=(-X['1년고점거리']+X['60바닥거리']).values
e=pd.read_pickle('e120.pkl'); e=e[(e.dt>=20000101)]; e['S']=e.Slow; e['g']=gapx[e.t]
K=dict(arm=.2,tr=.2); N={}
F=e[(e.hLow==1)&(e.g<=.35)&(e.kup==1)]; x=trades(F,**K); x.to_pickle('xf.pkl')
for s in (10,20):
    cv=account(x,-np.nan_to_num(gapx,nan=9),s); N[s]=cv; print(f'결합형 틈≤35 {s}칸\n',summ(*cv))
o=[]
for sd in range(8):
    cv=account(x,np.random.default_rng(sd).random(len(d)),20); o.append((round(cv[0].iloc[-1],2),round((cv[0]/cv[0].cummax()-1).min()*100)))
print('무작위 순위 20칸(최종배수,MDD)',o)
# 모양 없이 틈만: 같은날 같은 틈, 같은 손절폭
ev=set(e.t); pm=(gapx<=.35)&d.ok.values&(d.kup.values==1)&d.f20.notna().values&(dt<=20260911); pi=np.flatnonzero(pm); pi=pi[~np.isin(pi,list(ev))]; gp=pd.Series(pi).groupby(dt[pi]).apply(np.array).to_dict(); rng=np.random.default_rng(1); T=[];S_=[]
for t,S in zip(F.t,F.S):
    q=gp.get(dt[t]); 
    if q is None: continue
    for z in rng.choice(q,min(5,len(q)),replace=False): T.append(z);S_.append(C[z]*S/C[t])
c=trades(pd.DataFrame({'t':T,'S':S_}),**K); print('틈만(모양 없음)\n',stats(c).to_string()); m=c.groupby('dt').ret.mean(); y=x.assign(ret=x.ret-x.dt.map(m)).dropna(); print('모양이 더한 몫\n',stats(y)[['건수','평균','하한','상한']].to_string())
# 지지 깨진 쪽
print('지지 깨짐(손절선=눌림저점)\n',stats(trades(e[(e.hLow==0)&(e.g<=.35)&(e.kup==1)].assign(S=lambda q:C[q.t]*np.median(F.S.values/C[F.t.values])),**K)).to_string()); print('지지 지킴 같은 손절폭\n',stats(trades(F.assign(S=C[F.t]*np.median(F.S.values/C[F.t.values])),**K)).to_string())
print('손절폭 중간',1-np.median(F.S.values/C[F.t.values])); x['y']=x.dt//10000; print((x.groupby('y').ret.agg(['size','mean'])*[1,100]).round(1).T.to_string())
pd.DataFrame({'a':N[20][0],'k':N[20][1]}).to_pickle('eq.pkl')
# 수치 민감도(틈 상한 x 손절/익절) 최소 기간평균
for th in (.3,.35,.4):
  for ar,tr in ((.15,.12),(.2,.2),(None,0),(.3,.25)):
    q=trades(e[(e.hLow==1)&(e.g<=th)&(e.kup==1)],arm=ar,tr=tr).groupby('per').ret.mean()*100; print(th,ar,tr,q.round(1).to_dict())
