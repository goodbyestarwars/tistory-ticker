"""고점은 막히고 저점은 높아지는 모양(상승 삼각형): 윗선 근처 매도, 저점 아래 여유를 둔 손절. 연구 전용.
그날까지 확정된 고점·저점(좌우 3봉)만 쓰고 다음 날 시가 매수. 같은 봉에서는 손절 먼저."""
import json,os,re,glob,itertools,numpy as np,pandas as pd
from numba import njit
from multiprocessing import Pool
H=os.path.expanduser('~/lab5y/cache/'); COST=.0035
CF=[(W,t,n) for W in (20,40,60,120) for t in (.02,.04,.07) for n in (2,3)]            # 기간, 윗선 오차, 높아진 저점 수
UB=[-.03,-.01,0.,.03,.06]; DB=[0.,.03,.06,.10,9.]; MODE=[0,1]; TM=[1,5,20,60]           # 윗선 여유, 저점 여유(9=손절 없음), 장중/종가 손절, 보유
EX=[(u,d,m,t) for u in UB for d in DB for m in MODE for t in TM if not(d==9. and m==1)]; EA=np.array(EX)
@njit(cache=True)
def detect(h,l,c,W,tol,nl):
    n=len(c); out=[]; last=-99; prev=False
    for i in range(W+5,n-1):
        R=0.; 
        for j in range(i-W,i-2):
            if h[j]>R: R=h[j]
        ok=False; L=0.; f=-1; cnt=0; lp=-9
        for j in range(i-W+3,i-2):
            if h[j]>=R*(1-tol):
                p=True
                for k in range(j-3,j+4):
                    if h[k]>h[j]: p=False
                if p and j-lp>=5:
                    cnt+=1; lp=j
                    if f<0: f=j
        if cnt>=2 and c[i]<R:
            pv=1e18; m=0; good=True; k0=-1
            for j in range(max(f-W//4,i-W),i-2):
                if j<3: continue
                p=True
                for k in range(j-3,j+4):
                    if l[k]<l[j]: p=False
                if p:
                    if m and l[j]<=pv*1.005: m=0
                    m+=1; pv=l[j]; k0=j
            if m>=nl:
                L=pv; mn=1e18
                for k in range(k0,i+1): mn=min(mn,l[k])
                ok= mn>=L*.98 and c[i]>L and max(h[i],h[i-1],h[i-2])<=R*1.01
        if ok and (not prev or i-last>=10): out.append((i,R,L,cnt)); last=i
        prev=ok
    return out
@njit(cache=True)
def exits(o,h,l,c,s,R,L,EA):
    n=len(c); r=np.full((len(s),len(EA)),np.nan,np.float32); b=np.zeros((len(s),len(EA)),np.int16)
    for a in range(len(s)):
        e=s[a]+1; E=o[e]
        for x in range(len(EA)):
            u,d,m,T=EA[x]; tp=R[a]*(1+u); sl=L[a]*(1-d) if d<9 else 0.
            if E>=tp*.995 or E<=sl: continue
            if e+int(T)>n: continue
            for j in range(e,e+int(T)):
                if m==0 and l[j]<=sl: p=min(o[j],sl); break
                if h[j]>=tp: p=max(o[j],tp); break
                p=c[j]
                if m==1 and c[j]<=sl: break
            r[a,x]=p/E-1; b[a,x]=j-e
    return r,b
sma=lambda x,k:pd.Series(x).rolling(k).mean().values
def one(p):
    px=json.load(open(p)).get('px') or []
    if len(px)<200: return []
    a=np.array([[float(z or 0) for z in r[:6]] for r in px]); d=a[:,0].astype(int); o,h,l,c,v=a[:,1:].T
    if (a[:,1:5]<=0).any(): return []
    amt=sma(c*v,20); bad=np.r_[False,np.abs(c[1:]/c[:-1]-1)>.305]; m60=sma(c,60); m224=sma(c,224); v5=sma(v,5)/sma(v,20)
    tr=np.maximum(h-l,np.maximum(abs(h-np.r_[c[0],c[:-1]]),abs(l-np.r_[c[0],c[:-1]]))); atr=sma(tr,14)/c; out=[]
    for q,(W,t,nl) in enumerate(CF):
        z=[x for x in detect(h,l,c,W,t,nl) if d[x[0]]>=20210101 and amt[x[0]]>=1e9 and c[x[0]]>=1000 and v[x[0]+1]>0 and o[x[0]+1]<c[x[0]]*1.28 and not bad[max(0,x[0]-W):x[0]+62].any()]
        if not z: continue
        s=np.array([x[0] for x in z]); R=np.array([x[1] for x in z]); L=np.array([x[2] for x in z]); r,b=exits(o,h,l,c,s,R,L,EA)
        out.append((pd.DataFrame(dict(code=os.path.basename(p)[:-5],q=q,d=d[s],ed=d[s+1],E=o[s+1],R=R,L=L,touch=[x[3] for x in z],room=R/o[s+1]-1,dep=1-L/o[s+1],pos=(o[s+1]-L)/(R-L),amt=amt[s],vr=v5[s],atr=atr[s],up60=c[s]>m60[s],up224=c[s]>m224[s])),r-COST,b))
    return out
if __name__=='__main__':
    u=json.load(open(os.path.expanduser('~/lab5y/universe.json'))); B=re.compile(r'^(KODEX|TIGER|TIME |MIDAS|TIMEFOLIO|ACE |RISE|SOL |KBSTAR|ARIRANG|PLUS |HANARO|KOSEF|KIWOOM |1Q |KoAct)|ETN|ETF|액티브|인버스|레버리지|스팩')
    SG={'004690','003380','016710','003100','004360','032190','017390','030210'}
    F=[p for p in sorted(glob.glob(H+'*.json')) if (k:=os.path.basename(p)[:-5]).endswith('0') and not B.search(u.get(k,'')) and k not in SG]
    one(F[0])
    with Pool(4) as P: Z=[y for x in P.imap_unordered(one,F,8) for y in x]
    D=pd.concat([z[0] for z in Z],ignore_index=True); r=np.concatenate([z[1] for z in Z]); b=np.concatenate([z[2] for z in Z]); D.to_pickle('tri_D.pkl'); np.save('tri_r.npy',r); np.save('tri_b.npy',b)
    print('종목',len(F),'신호',len(D),D.d.min(),D.d.max(),'매도방식',len(EX)); print(D.groupby('q').size().rename(index=lambda q:CF[q]).to_dict())
