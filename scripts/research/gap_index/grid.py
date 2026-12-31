# A~Z 조합 연구(2026-12-31). 결과: docs/stock-search/studies/AZ_COMBO_STUDY_2026-12-31.md
import numpy as np,pandas as pd,numba as nb,json,itertools,time
d=pd.read_parquet('panel.parquet',columns=['dt','kup','ok']); z=np.load('az.npz'); M,R=z['M'],z['R']; names,EX=json.load(open('az.json'))
dt=d.dt.values; u=d.ok.values&~np.isnan(R[:,0])&(dt>=20000101)&(dt<=20260911)
days=np.unique(dt[u])[::5]; s=u&np.isin(dt,days); m=M[s]|((d.kup.values[s]==1).astype(np.int64)<<26); r=R[s]; yr=(dt[s]//10000-2000).astype(np.int64)
mo=((dt[s]//10000-2000)*12+(dt[s]//100%100)-1).astype(np.int64)
C=[c for k in (1,2,3,4) for c in itertools.combinations(range(26),k)]; masks=np.array([sum(1<<i for i in c)|g for c in C for g in (0,1<<26)],np.int64)
print(len(masks),'조건 x 10 매도 =',len(masks)*10,'표본',s.sum())
o=np.argsort(mo,kind='stable'); m,r,yr,mo=m[o],r[o],yr[o],mo[o]
@nb.njit(parallel=True,fastmath=True)
def run(masks,m,r,yr,mo):
    K=len(masks);N=np.zeros((K,27),np.int32);S=np.zeros((K,27,10),np.float32);W=np.zeros((K,4,10,3),np.float32);T=np.zeros((K,2,10,2),np.float32);NM=np.zeros((K,2),np.int32)
    for c in nb.prange(K):
        q=masks[c]; ms=np.zeros(10);mn=0;cm=-1
        s1=np.zeros((2,10));s2=np.zeros((2,10))
        for i in range(len(m)+1):
            if i==len(m) or (m[i]&q)==q:
                k=mo[i] if i<len(m) else -9
                if k!=cm:
                    if mn>=3:
                        g=0 if cm<19*12 else 1; NM[c,g]+=1
                        for e in range(10): v=ms[e]/mn; s1[g,e]+=v; s2[g,e]+=v*v
                    ms[:]=0;mn=0;cm=k
                if i==len(m): break
                y=yr[i];N[c,y]+=1;mn+=1;p=0 if y<10 else 1 if y<19 else 2 if y<24 else 3
                for e in range(10):
                    v=r[i,e]; S[c,y,e]+=v; ms[e]+=v
                    if v>0: W[c,p,e,0]+=1;W[c,p,e,1]+=v
                    else: W[c,p,e,2]+=v
        for g in range(2):
            n=NM[c,g]
            if n>12:
                for e in range(10):
                    a=s1[g,e]/n; T[c,g,e,0]=a; T[c,g,e,1]=a/np.sqrt(max(s2[g,e]/n-a*a,1e-12)/n)
    return N,S,W,T,NM
t=time.time(); N,S,W,T,NM=run(masks,m,r,yr,mo); print('초',time.time()-t); np.savez('grid.npz',masks=masks,N=N,S=S,W=W,T=T,NM=NM)
