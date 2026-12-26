"""차트 흐름(15가지)과 흐름 변화 매수 × 손절 짧게·이익 길게 매도의 결과표. 다음 날 시가 매수, 비용 0.35%. 연구 전용."""
import json,os,sys,numpy as np,pandas as pd
from multiprocessing import Pool
H=os.path.expanduser('~/lab5y/cache/'); C=.0035
UPK={'upturn','uptrend_resume','uptrend','up_forming','pullback'}; DNK={'downtrend','down_forming','downturn','rebound'}
SL=(.05,.08,.12); TR=(.10,.15,.25); HOLD=250
# 매도: (손절, 추적폭|이평|흐름) - 추적은 고점 대비, 이평 이탈·하락 흐름은 종가 확인 뒤 다음 날 시가
EX=[(s,'tr%d'%(t*100)) for s in SL for t in TR]+[(s,m) for s in SL for m in ('ma20','ma60','flow')]+[(s,'r%d'%k) for s in SL for k in (2,3,5)]
def sma(x,n):
    r=np.full(len(x),np.nan); q=np.cumsum(np.r_[0,x]); r[n-1:]=(q[n:]-q[:-n])/n; return r
def exits(i,o,h,l,c,m20,m60,dn):
    e=o[i]; n=min(len(c)-1,i+HOLD); R=[]; hh=np.maximum.accumulate(np.r_[e,h[i:n]]); O=o[i:n+1]; L=l[i:n+1]; Hh=h[i:n+1]; Cc=c[i:n+1]
    fst=lambda m:int(m.argmax()) if m.any() else 10**9
    sf={s:fst(L<=e*(1-s)) for s in SL}
    def fill(k,px): return (min(O[k],px) if k else px)/e-1
    for s,x in EX:
        a=sf[s]; end=n-i
        if x[:2]=='tr': 
            t=int(x[2:])/100; st=hh*(1-t); b=fst((L<=st)&(st>e*(1-s))); px=st[b] if b<10**9 else 0; r=fill(b,px) if b<10**9 else None
        elif x[0]=='r': b=fst(Hh>=e*(1+s*int(x[1:]))); r=(max(O[b],e*(1+s*int(x[1:]))) if b else e*(1+s*int(x[1:])))/e-1 if b<10**9 else None
        else:
            m={'ma20':Cc<m20[i:n+1],'ma60':Cc<m60[i:n+1],'flow':dn[i:n+1]}[x]; b=fst(m)+1; r=O[b]/e-1 if b<=end else None; b=b if b<=end else 10**9
        if a<=b and a<10**9: R+= [fill(a,e*(1-s))-C,a]
        elif b<10**9: R+=[r-C,b]
        else: R+=[Cc[-1]/e-1-C,end]
    return R
def one(line):
    p=line.split(); code=p[0]; px=json.load(open(H+code+'.json'))['px']; a=np.array([r[1:6] for r in px],float); d=np.array([int(r[0]) for r in px]); o,h,l,c,v=a.T
    if (o<=0).any(): o=np.where(o<=0,c,o); h=np.maximum(h,c); l=np.where(l<=0,c,l)
    F=np.array(['']*len(d),dtype='U16'); ix={x:k for k,x in enumerate(d)}
    for q in p[1:]: x,k=q.split(':'); F[ix[int(x)]]=k
    m20,m60,m120,m224=(sma(c,n) for n in(20,60,120,224)); s120=np.r_[np.full(20,np.nan),m120[20:]/m120[:-20]-1]
    big=np.where(np.isnan(m224),0,np.where((c>=m224)&(m60>=m120)&(m120>=m224)&(s120>=-.002),1,np.where((c<=m224)&(m60<=m120)&(m120<=m224)&(s120<=.002),-1,2)))
    up=np.isin(F,['uptrend','uptrend_resume']); F=np.where(up&(big==-1),'rebound',np.where(up&(big==2),'range_rebound',F)); dn=np.isin(F,list(DNK))
    bad=np.abs(np.r_[0,c[1:]/c[:-1]-1])>.305; out=[]; amt=sma(c*v,20); vr=v/np.r_[np.nan,sma(v,20)[:-1]]
    for i in range(160,len(d)-2):
        if not F[i] or F[i]==F[i-1] or not F[i-1]: continue              # 흐름이 바뀐 날만 매수 후보
        if v[i+1]<=0 or o[i+1]>=c[i]*1.295 or bad[i+1:i+HOLD].any(): continue
        j=i-1
        while j>0 and F[j]==F[i-1]: j-=1
        out.append((code,d[i],F[i-1],F[i],i-1-j,big[i],amt[i],vr[i],c[i]/c[i-1]-1,c[i]/m20[i]-1,c[i]/m60[i]-1,c[i]/h[max(0,i-120):i+1].max()-1,(h[i-9:i+1]/l[i-9:i+1]-1).mean(),d[i+1],i+1,*exits(i+1,o,h,l,c,m20,m60,dn)))
    return out
if __name__=='__main__':
    os.nice(15); L=[x for w in range(4) for x in open('flow_%d.txt'%w)]
    with Pool(4) as P: R=[r for a in P.imap_unordered(one,L,16) for r in a]
    cols=['code','d','frm','to','len','big','amt','vr','chg','d20','d60','dhi','atr','ed','ei']; 
    for s,x in EX: cols+=['r_%d_%s'%(s*100,x),'n_%d_%s'%(s*100,x)]
    D=pd.DataFrame(R,columns=cols); D.to_pickle('flow_tr.pkl'); print(D.shape,D.d.min(),D.d.max()); print(D.to.value_counts().to_dict())
