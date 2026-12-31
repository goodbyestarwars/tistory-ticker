# A~Z 조합 연구(2026-12-31). 결과: docs/stock-search/studies/AZ_COMBO_STUDY_2026-12-31.md
from wf import *
from wf2 import cool,ev,report,code
import itertools
w=np.load('wf.npz'); sc=w['sc']; x=pd.read_pickle('wf5.pkl'); ix=x.t.values
print('=== 글자 하나를 더했을 때 변화(%p, 시장조건 없음, 매도=20일저점 이탈/고점-20)'); pos={int(m):i for i,m in enumerate(masks)}
P=[slice(0,10),slice(10,19),slice(19,24),slice(24,27)]; n=np.stack([N[:,p].sum(1) for p in P],1); e=9; mean=np.stack([S[:,p,e].sum(1) for p in P],1)/np.maximum(n,1)*100
tab=[]
for LL in range(26):
    D=[]
    for k in (1,2):
        for c in itertools.combinations([i for i in range(26) if i!=LL],k):
            a=pos[sum(1<<i for i in c)]; b=pos[sum(1<<i for i in c)|1<<LL]
            if (n[b]>=60).all(): D.append(mean[b]-mean[a])
    D=np.array(D); tab.append([names[LL],len(D)]+list(np.median(D,0).round(1))+[(np.median(D,0)>0).sum()])
print(pd.DataFrame(tab,columns=['글자','비교수','00-09','10-18','19-23','24-26','플러스기간']).sort_values('플러스기간',ascending=False).to_string())
print('=== 매도 비교(합의5)'); 
for k in range(10):
    r=R[ix,k]; p=x.per.values; print(EX[k],'평균',round(r.mean()*100,2),[round(r[p==q].mean()*100,1) for q in ('A00-09','B10-18','C19-23','D24-26')],'승률',round((r>0).mean()*100),'손익비',round(r[r>0].mean()/-r[r<=0].mean(),2))
hh=np.array([H[t+1:min(t+61,end[t])].max()/O[t+1]-1 for t in ix]); ll=np.array([L[t+1:min(t+61,end[t])].min()/O[t+1]-1 for t in ix]); print('60일 안 고가 도달',{g:round((hh>=g/100).mean()*100) for g in (5,10,20,30,50)},'60일 최고 중간',round(np.median(hh)*100,1),'최저 중간',round(np.median(ll)*100,1))
rr=np.random.default_rng(5).choice(np.flatnonzero(d.ok.values&(sc==0)&np.isin(dt,dt[ix])&~np.isnan(R[:,0])),8000); h0=np.array([H[t+1:min(t+61,end[t])].max()/O[t+1]-1 for t in rr]); print('아무종목 도달',{g:round((h0>=g/100).mean()*100) for g in (5,10,20,30,50)})
print('비용0.7%',round((x.ret.mean()-.0035)*100,2)); kk=d.kup.values[ix]; print('코스피 위/아래',x.ret[kk==1].mean()*100,(kk==1).sum(),x.ret[kk==0].mean()*100,(kk==0).sum())
for s in (10,20):
    o=[]
    for sd in range(12):
        c,k,_=account(x,sc+np.random.default_rng(sd).random(len(d))*.5,s); o.append((c.iloc[-1],(c/c.cummax()-1).min()*100))
    o=np.array(o); print(s,'칸 12회 최종배수',np.sort(o[:,0]).round(2),'낙폭',np.sort(o[:,1]).round(0),'코스피',k.iloc[-1]/k.iloc[0],(k/k.cummax()-1).min())
print('=== 단순한 후보(2018까지 상위에서 반복된 것) 전 기간 일별'); 
b=d.ok.values&~np.isnan(R[:,0])&(dt<=20260911)&(dt>=20000101); ltr={a[0]:i for i,a in enumerate(names)}
for c in ('CN','CNY','CMN','CMNY','CNPY','MNTY','TWZ','CIOQ','AN','ANY','ACNY','BCN','ABN'):
    m=sum(1<<ltr[z] for z in c); 
    for g in (0,1<<26):
        i=cool(np.flatnonzero(b&((MM&(m|g))==(m|g)))); y=ev(i); q=y.groupby('per').ret.agg(['size','mean']); r=y.ret; print(c+('+시장' if g else ''),len(y),'전체',round(r.mean()*100,2),(q['mean']*100).round(1).tolist(),'승률',round((r>0).mean()*100),'손익비',round(r[r>0].mean()/-r[r<=0].mean(),2),'상위5%뺀',round(r.sort_values().iloc[:-len(r)//20].mean()*100,2),flush=True)
ch,e=select(2027); print('=== 2027용 규칙',EX[e],[lab(masks[c]) for c in ch]); fr=[sum(masks[c]>>i&1 for c in ch) for i in range(26)]; print(sorted(zip(fr,names),reverse=True)[:14],'시장',sum(masks[c]>>26&1 for c in ch)); np.save('rules27.npy',masks[ch])
