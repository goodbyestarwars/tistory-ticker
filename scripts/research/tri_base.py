"""같은 날 아무 종목을 같은 목표폭·손절폭으로 샀을 때와 비교 + 10칸 계좌. 연구 전용."""
import json,numpy as np,pandas as pd,os; from tri_build import *
D=pd.read_pickle('tri_D.pkl'); r=np.load('tri_r.npy',mmap_mode='r'); b=np.load('tri_b.npy',mmap_mode='r'); ix={e:i for i,e in enumerate(EX)}
q=np.where((D.q==CF.index((60,.04,2))).values)[0]; S=D.iloc[q]; rng=np.random.default_rng(1); PX={}
for c in D.code.unique():
    a=np.array([[float(z or 0) for z in x[:6]] for x in json.load(open(H+c+'.json'))['px']]); PX[c]=a
C=sorted(PX); am={}
for c in C:
    a=PX[c]; am[c]=(a[:,0].astype(int),sma(a[:,4]*a[:,5],20))
KE=[(0.,0.,0,60),(0.,.03,0,60),(0.,.06,0,60),(0.,9.,0,60),(.06,.06,0,20)]; EK=np.array(KE); Y=[]
for t in S.itertuples():
    for _ in range(20):
        c=C[rng.integers(len(C))]; d,m=am[c]; i=np.searchsorted(d,t.d)
        if i<len(d)-62 and d[i]==t.d and m[i]>=1e9 and PX[c][i,4]>=1000 and np.abs(np.diff(PX[c][i-3:i+62,4])/PX[c][i-3:i+61,4]).max()<.305: break
    else: Y.append([np.nan]*len(KE)); continue
    a=PX[c]; E=a[i+1,1]; y,_=exits(a[:,1],a[:,2],a[:,3],a[:,4],np.array([i]),np.array([E*(1+t.room)]),np.array([E*(1-t.dep)]),EK); Y.append(y[0]-COST)
Y=np.array(Y); T=(S.d<20240101).values
for j,e in enumerate(KE):
    x=np.asarray(r[q,ix[e]]); g=np.isfinite(x)&np.isfinite(Y[:,j]); print(e,'이 모양 앞%+.2f 뒤%+.2f | 아무 종목 앞%+.2f 뒤%+.2f'%tuple(100*z.mean() for z in (x[g&T],x[g&~T],Y[g&T,j],Y[g&~T,j])))
days=np.unique(np.concatenate([am[c][0] for c in C[:50]])); days=days[days>=20210101]
def acct(sel,e,seed,N=10):
    z=S.assign(rr=np.asarray(r[q,ix[e]]),nb=np.asarray(b[q,ix[e]]))[sel].dropna(subset=['rr']); rg=np.random.default_rng(seed); by={k:v for k,v in z.assign(o=rg.random(len(z))).sort_values('o').groupby('ed')}; cash=1.;pos={};eq=[];n=0
    for d in days:
        val=cash+sum(p[0]*p[3] for p in pos.values())
        for t in (by[d].itertuples() if d in by else ()):
            if len(pos)>=N: break
            if t.code in pos: continue
            w=min(cash,val/N)
            if w<=1e-6: break
            dd=am[t.code][0]; i=np.searchsorted(dd,t.ed); cash-=w; n+=1; pos[t.code]=[w,dd[min(i+int(t.nb),len(dd)-1)],t.rr,1.,PX[t.code][i,1]]
        for c in [c for c,p in pos.items() if p[1]<=d]: p=pos.pop(c); cash+=p[0]*(1+p[2])
        for c,p in pos.items(): p[3]=PX[c][np.searchsorted(am[c][0],d,'right')-1,4]/p[4]
        eq.append(cash+sum(p[0]*p[3] for p in pos.values()))
    e=np.array(eq); return e[-1],(e/np.maximum.accumulate(e)-1).min()*100,n
for nm,sel in (('전체',np.ones(len(S),bool)),('100억↑·60일선 위',((S.amt>=1e10)&S.up60).values)):
    for e in KE:
        o=[acct(sel,e,s) for s in range(4)]; print('10칸',nm,e,'%.2f~%.2f배 낙폭%.0f%% 매매%d'%(min(x[0] for x in o),max(x[0] for x in o),np.mean([x[1] for x in o]),o[0][2]))
