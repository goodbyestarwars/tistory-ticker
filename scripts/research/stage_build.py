"""주가 4단계 이론 + 영업이익 증가율: 박스(1단계) 돌파 뒤 정배열 첫 눌림 매수. 연구 전용.
그날까지의 봉과 이미 제출된 분기 보고서만 사용, 다음 날 시가 매수, 같은 봉은 손절 먼저, 비용 0.35%."""
import json,os,re,glob,numpy as np,pandas as pd
from numba import njit
from multiprocessing import Pool
B5=os.path.expanduser('~/lab5y/'); H=B5+'cache/'; COST=.0035
SG={'004690','003380','016710','003100','004360','032190','017390','030210'}
CF=[(W,rg) for W in (60,120,200) for rg in (.25,.40,.60)]
# 손절%, 최고가 대비 하락%, 이평 이탈(0 없음,1=60일,2=150일,3=박스 윗선 -5% 종가 이탈), 최대 보유
EX=[(.08,9,0,60),(.08,9,0,120),(.08,.15,0,120),(.08,.20,0,60),(.08,.20,0,250),(.08,.30,0,250),(.12,.25,0,250),(.08,9,1,250),(.12,9,1,250),(.12,9,2,250),(.20,9,2,250),(9,9,2,250),(9,9,0,60),(9,9,0,120),(9,9,3,120),(9,.25,3,250)]; EA=np.array(EX)
sma=lambda x,k:pd.Series(x).rolling(k).mean().values
@njit(cache=True)
def sig(o,h,l,c,v,m20,m60,m150,W,rg):
    n=len(c); out=[]; i=max(W,150)+30
    while i<n-1:
        hi=0.; lo=1e18
        for k in range(i-W,i): hi=max(hi,h[k]); lo=min(lo,l[k])
        flat=abs(m150[i-1]/m150[i-1-30]-1)<=.05
        if not(c[i]>hi and hi/lo-1<=rg and flat): i+=1; continue
        out.append((0,i,hi,lo,i)); top=h[i]; j=i+1; e=0
        while j<min(n-1,i+60):
            if c[j]<hi*.93: break
            top=max(top,h[j]); low=1e18
            for k in range(max(i+1,j-2),j+1): low=min(low,l[k])
            if top>=hi*1.03 and low<=top*.93 and c[j]>c[j-1] and c[j]>o[j] and c[j]>=hi*.97:
                if m20[j]>m60[j] and m60[j]>m150[j]: out.append((1,j,hi,lo,i))
                else: out.append((2,j,hi,lo,i))
                e=1; break
            j+=1
        i=max(j,i+1)+5
    return out
@njit(cache=True)
def exits(o,h,l,c,m60,m150,s,HI,EA):
    n=len(c); r=np.full((len(s),len(EA)),np.nan,np.float32); b=np.zeros((len(s),len(EA)),np.int16)
    for a in range(len(s)):
        e=s[a]+1
        if e>=n: continue
        E=o[e]
        for x in range(len(EA)):
            sl,tr,ma,T=EA[x]; pk=E; p=E; done=False; j=e
            while j<min(n,e+int(T)):
                S=max(E*(1-sl) if sl<9 else 0.,pk*(1-tr) if tr<9 else 0.)
                if l[j]<=S: p=min(o[j],S); done=True; break
                pk=max(pk,h[j]); p=c[j]
                if (ma==1 and c[j]<m60[j]) or (ma==2 and c[j]<m150[j]) or (ma==3 and c[j]<HI[a]*.95): done=True; break
                j+=1
            if not done:
                if e+int(T)>n: continue
                j=e+int(T)-1
            r[a,x]=p/E-1; b[a,x]=j-e
    return r,b
def grow(E,d):
    """날짜별 최근 분기 영업이익 증가율 g, 직전 분기 증가율 g1, 두 분기 전 g2, 상태, 제출 후 일수용 날짜"""
    n=len(d); g=np.full((n,4),np.nan)
    if not E: return g
    q=sorted({(x[1],{'11013':1,'11012':2,'11014':3,'11011':4}[x[2]]):x for x in E}.items()); R=[]
    for k,x in q:
        op,pr=x[6],x[7]; R.append((int(x[0]),np.nan if op is None or pr is None else (op-pr)/max(abs(pr),1.),op if op is not None else np.nan))
    for a in range(2,len(R)):
        i=np.searchsorted(d,R[a][0]+0,'right'); g[i:]=(R[a][1],R[a-1][1],R[a-2][1],R[a][2])   # 제출 다음 거래일부터
    return g
def one(a):
    p,E=a; px=json.load(open(p)).get('px') or []; code=os.path.basename(p)[:-5]
    if len(px)<260: return []
    A=np.array([[float(z or 0) for z in r[:6]] for r in px]); d=A[:,0].astype(int); o,h,l,c,v=A[:,1:].T
    if (A[:,1:5]<=0).any(): return []
    amt=sma(c*v,20); m20,m60,m150=sma(c,20),sma(c,60),sma(c,150); bad=np.r_[False,np.abs(c[1:]/c[:-1]-1)>.305]; vr=v/np.maximum(np.r_[np.nan,sma(v,20)[:-1]],1); g=grow(E,d); out=[]
    ok=lambda i: amt[i]>=1e9 and c[i]>=1000 and v[i+1]>0 and o[i+1]<c[i]*1.28 and not bad[max(0,i-60):i+252].any()
    def add(tag,q,Z):
        Z=[z for z in Z if ok(z[1])]
        if not Z: return
        s=np.array([z[1] for z in Z]); hi=np.array([z[2] for z in Z],float); r,b=exits(o,h,l,c,m60,m150,s,hi,EA); bk=np.array([z[4] for z in Z])
        out.append((pd.DataFrame(dict(code=code,q=q,kind=[z[0] if tag else 9 for z in Z],d=d[s],ed=d[s+1],E=o[s+1],hi=hi,wid=hi/np.array([z[3] for z in Z])-1,bvr=vr[bk],amt=amt[s],g=g[s,0],g1=g[s,1],g2=g[s,2],op=g[s,3])),r-COST,b))
    for q,(W,rg) in enumerate(CF): add(1,q,sig(o,h,l,c,v,m20,m60,m150,W,rg))
    # 단계별 전체 날짜(5일 간격)와 비교군
    sl=np.r_[np.full(30,np.nan),m150[30:]/m150[:-30]-1]; hh=pd.Series(h).rolling(60).max().values; ll=pd.Series(l).rolling(60).min().values; was=pd.Series(sl).shift(40).values
    rg=np.random.default_rng(int(re.sub(r'\D','',code) or 0)); s=np.arange(185+rg.integers(5),len(c)-1,5); Z=[]
    for i in s:
        st=2 if sl[i]>.04 and c[i]>m150[i] else 4 if sl[i]<-.04 and c[i]<m150[i] else 0
        if not st and abs(sl[i])<=.04 and hh[i]/ll[i]-1<=.4: st=3 if was[i]>.04 else 1 if was[i]<.02 else 0
        if ok(i): Z.append((st,i,c[i],ll[i],i))
    if Z: 
        n=len(out); add(1,99,Z)
    return out
if __name__=='__main__':
    EN=json.load(open(B5+'earn.json')); u=json.load(open(B5+'universe.json'))
    F=[(p,EN[k]) for p in sorted(glob.glob(H+'*.json')) if (k:=os.path.basename(p)[:-5]).endswith('0') and EN.get(k) and not re.search('스팩|리츠',u.get(k,''))]; one(F[0])
    with Pool(4) as P: Z=[y for x in P.imap_unordered(one,F,8) for y in x]
    D=pd.concat([z[0] for z in Z],ignore_index=True); D.to_pickle('st_D.pkl'); np.save('st_r.npy',np.concatenate([z[1] for z in Z])); np.save('st_b.npy',np.concatenate([z[2] for z in Z]))
    print('종목',len(F),len(D),D.d.min(),D.d.max()); print(D[D.q<99].groupby(['q','kind']).size().unstack().rename(index=lambda q:CF[q]).to_string()); print('실적 있는 비율 %.2f'%D.g.notna().mean())
