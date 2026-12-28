# -*- coding: utf-8 -*-
"""기간 에너지 법칙: 하락 채널·바닥 평평한 수렴의 기간별 돌파 성과. 5년 일봉, 판정은 전날까지의 봉, 다음 날 시가 매수. 연구 전용."""
import os,json,sys,numpy as np,pandas as pd
from multiprocessing import Pool
from numba import njit
P=os.path.expanduser('~/lab5y/'); MK=json.load(open(P+'market.json')); CAP=json.load(open(P+'cap_20261224.json'))['data']; NS=np.array([20,30,45,60,90,120,180,250])
@njit(cache=True)
def line(y,a,b,k,sg):
    # y[a:b]에서 k봉 좌우 꼭짓점 회귀선. sg=1 고점, -1 저점. 기울기, 시작값, 꼭짓점 수
    n=0; sx=sy=sxx=sxy=0.
    for i in range(a+k,b-k):
        v=y[i]*sg; ok=True
        for j in range(1,k+1):
            if y[i-j]*sg>v or y[i+j]*sg>v: ok=False; break
        if ok: x=i-a; n+=1; sx+=x; sy+=y[i]; sxx+=x*x; sxy+=x*y[i]
    d=n*sxx-sx*sx
    if n<2 or d<=0: return 0.,0.,0
    m=(n*sxy-sx*sy)/d; return m,(sy-m*sx)/n,n
@njit(cache=True)
def scan(h,l,c,NS):
    N=len(c); O=[]
    for i in range(60,N-1):
        for q in range(len(NS)):
            n=NS[q]; a=i-n
            if a<20: continue
            k=max(2,min(6,n//15)); mu,bu,nu=line(h,a,i,k,1); ml,bl,nl=line(l,a,i,k,-1)
            if nu<2 or nl<2: continue
            up=bu+mu*n; lo=bl+ml*n; w0=bu-bl; w1=up-lo
            if w0<.05 or w1<=0: continue
            # 선 안에 머문 비율, 위아래 왕복 수
            out=0; sw=0; st=0
            for j in range(a,i):
                x=j-a; U=bu+mu*x; L=bl+ml*x; W=max(U-L,1e-6)
                if c[j]>U+.02 or c[j]<L-.02: out+=1
                p=(c[j]-L)/W
                if p>=.7 and st!=1: sw+=1; st=1
                elif p<=.3 and st!=-1: sw+=1; st=-1
            if out>n*.06 or sw<4: continue
            du=mu*n; dl=ml*n; kind=0
            if du<-.08 and dl<-.06 and .65<=w1/w0<=1.5: kind=1        # 나란한 하락 채널
            elif du<-.06 and abs(dl)<=.04 and w1/w0<=.6: kind=2        # 바닥 평평+윗선 하락 수렴
            elif abs(du)<=.05 and abs(dl)<=.05 and w0<=.35 and .6<=w1/w0<=1.6: kind=3   # 횡보 상자
            if not kind: continue
            y=c[i-1]; Uy=bu+mu*(n-1)
            if y<=Uy and c[i]>up+.005: O.append((i,n,kind,1,du,w0,w1,sw,lo,up,bu))
            elif c[i]<=up and c[i]>=up-.03 and c[i]>(up+lo)/2: O.append((i,n,kind,0,du,w0,w1,sw,lo,up,bu))
    return O
@njit(cache=True)
def res(o,h,l,c,i,lo,up,top):
    n=len(c); b=o[i+1]; R=np.full(12,np.nan)
    for z,t in ((0,20),(1,60),(2,120)):
        if i+t<n: R[z]=h[i+1:i+t+1].max()/b-1; R[3+z]=l[i+1:i+t+1].min()/b-1; R[6+z]=c[i+t]/b-1
    if i+121<n:
        st=max(lo*.99,b*.8); 
        # 9: 아랫선 손절/채널 시작 높이 목표, 10: 돌파선 재이탈(-3%) 종가 손절+고점 15%추적, 11: -8% 손절+15% 뒤 고점-12%
        for t in range(i+1,i+121):
            if l[t]<=st: R[9]=min(o[t],st)/b-1; break
            if top>b and h[t]>=top: R[9]=max(o[t],top)/b-1; break
        else: R[9]=c[i+120]/b-1
        pk=b
        for t in range(i+1,i+121):
            pk=max(pk,h[t])
            if c[t]<up*.97 or c[t]<pk*.85: R[10]=o[t+1]/b-1; break
        else: R[10]=c[i+120]/b-1
        s=b*.92; pk=b
        for t in range(i+1,i+121):
            if l[t]<=s: R[11]=min(o[t],s)/b-1; break
            pk=max(pk,h[t])
            if pk>=b*1.15: s=max(s,pk*.88)
        else: R[11]=c[i+120]/b-1
    return R
Y=['h20','h60','h120','l20','l60','l120','c20','c60','c120','tgt','back','tr']
def ft(k):
    a=np.array([[float(y or 0) for y in x[:6]] for x in json.load(open(P+'cache/%s.json'%k))['px']])
    if len(a)<150: return None
    a=a[(a[:,1]>0)&(a[:,3]>0)&(a[:,5]>0)]; d,o,h,l,c,v=a.T.copy(); N=len(c)
    if N<150: return None
    s=pd.Series(np.r_[0,np.diff(np.log(c))]).rolling(60).std().values; amt=pd.Series(c*v).rolling(20).mean().values/1e8; vr=v/np.r_[np.nan,pd.Series(v).rolling(20).mean().values[:-1]]; cap=CAP.get(k,np.nan)
    lc=np.log(c)
    def slope(n):
        w=np.arange(n)-(n-1)/2; return np.r_[np.full(n-1,np.nan),np.convolve(lc,(w/(w*w).sum())[::-1],'valid')]/s
    S10,S20=slope(10),slope(20)
    A=pd.DataFrame([np.r_[i,res(o,h,l,c,i,c[i]*.85,c[i],c[i]*1.2)] for i in range(60,N-1)],columns=['i']+Y); A['i']=A.i.astype(int); ix=A.i.values
    A['d']=d[ix].astype(int); A['s']=s[ix]; A['amt']=amt[ix]; A['cap']=cap*c[ix]/c[-1]; A['chg']=c[ix]/c[ix-1]-1; A['vr']=vr[ix]; A['a10']=S10[ix]; A['a10p']=S10[ix-1]; A['p10']=S20[np.maximum(ix-10,0)]; A=A[(A.amt>=5)&(A.s>.005)&(A.chg.abs()<.31)]; A['code']=k; A['mk']=MK.get(k,'?'); f=[x for x in A if A[x].dtype=='float64']; A[f]=A[f].astype('float32')
    E=scan(np.log(h),np.log(l),np.log(c),NS)
    if not E: return A,None
    E=pd.DataFrame(E,columns=['i','n','kind','brk','du','w0','w1','sw','lo','up','top']); R=np.array([res(o,h,l,c,int(r.i),np.exp(r.lo),np.exp(r.up),np.exp(r.top)) for r in E.itertuples()]); 
    for j in (9,10): E['e_'+Y[j]]=R[:,j]
    E['code']=k; return A,E
if __name__=='__main__':
    ks=[f[:-5] for f in os.listdir(P+'cache') if f.endswith('.json')]
    if len(sys.argv)>1: ks=ks[:int(sys.argv[1])]
    with Pool(3) as p: Q=[x for x in p.imap_unordered(ft,ks,chunksize=20) if x is not None]
    A=pd.concat([x[0] for x in Q],ignore_index=True); E=pd.concat([x[1] for x in Q if x[1] is not None],ignore_index=True)
    A=A.dropna(subset=['cap']); A['cb']=A.groupby(['d','mk']).cap.rank(pct=True).mul(2.999).astype('int8'); A['sb']=A.groupby(['d','mk']).s.rank(pct=True).mul(2.999).astype('int8'); g=A.groupby(['d','mk','cb','sb'])
    B=g[Y].transform('mean'); 
    for y in Y: A['b_'+y]=B[y]
    A['b_u']=(A.h60>=.3).where(A.h60.notna()).astype('float32').groupby([A.d,A.mk,A.cb,A.sb]).transform('mean')
    E=E.merge(A,on=['code','i']); E.to_pickle('pe.pkl'); print(len(A),len(E)); print(E.groupby(['kind','brk','n']).size().unstack().to_string())
