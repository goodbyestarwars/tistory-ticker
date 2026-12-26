# -*- coding: utf-8 -*-
"""아침 단타(9시 초 매수, +2.5% 안팎 익절, 며칠 보유) 검증 1단계: 1분봉에서 매수 시점별 특징과 청산 도달 시각을 뽑는다. 연구 전용.
매수: 9:03/9:10/9:23 까지의 자료만 보고 다음 분봉 시가. 같은 분봉에 손절·익절이 겹치면 손절 우선.
사용: python morning_leader_build.py <out.npz>"""
import json, os, sys
import numpy as np, pandas as pd
from multiprocessing import Pool
from numba import njit
D='/var/lib/minute_lab/data/'; L=os.path.expanduser('~/lab5y/cache/')
SNAP=(3,10,23); T=np.array([.025,.04,.06,.10,.15]); S=np.array([.02,.03,.05,.08,.12]); N=np.array([1,2,3,5,10])
F='code date snap entry chg gap fromopen volx cv20 prevchg prevvr burst10 burstago d5 d20 d60 d120 d224 p20 p60 p120 hi20 hi60 amt20 dayhi prevlow e_lowday'.split()
@njit(cache=True)
def walk(o,h,l,c,s,e,j0,day,T,S,N,plow):
    en=o[j0]; nT=len(T); nS=len(S); nN=len(N)
    R=np.full((nT+1,nS+2,nN),np.nan); W=np.full(nN,np.nan)
    if day+N[-1]>len(s): lastd=len(s)-1
    else: lastd=day+N[-1]-1
    ti=np.full(nT,1<<60); si=np.full(nS+1,1<<60); tr=np.zeros(nT); sr=np.zeros(nS+1); mn=en; k=0; pl=plow
    for d in range(day,lastd+1):
        for j in range(j0 if d==day else s[d],e[d]):
            for a in range(nS):
                if si[a]==1<<60 and l[j]<=en*(1-S[a]): si[a]=j; sr[a]=(min(o[j],en*(1-S[a])) if j>j0 else en*(1-S[a]))/en-1
            if si[nS]==1<<60 and l[j]<pl: si[nS]=j; sr[nS]=(min(o[j],pl) if j>j0 else pl)/en-1
            for a in range(nT):
                if ti[a]==1<<60 and h[j]>=en*(1+T[a]): ti[a]=j; tr[a]=(max(o[j],en*(1+T[a])) if j>j0 else en*(1+T[a]))/en-1
            if l[j]<mn: mn=l[j]
        while k<nN and d==day+N[k]-1:
            x=c[e[d]-1]/en-1; W[k]=mn/en-1
            for a in range(nT+1):
                for b in range(nS+2):
                    tt=ti[a] if a<nT else 1<<60; ss=si[b] if b<=nS else 1<<60
                    if ss<=tt and ss<1<<60: R[a,b,k]=sr[b]
                    elif tt<1<<60: R[a,b,k]=tr[a]
                    else: R[a,b,k]=x
            k+=1
    return R,W
def one(code):
    try:
        x=pd.read_csv(D+code+'.csv.gz',dtype={'time':str}); t=x.time.astype(int); t=t//100*60+t%100-540
        x=x[(t>=0)&(t<=390)&(x.close>0)&(x.open>0)]; t=t[x.index].values; dt=x.date.astype(int).values
        k=np.lexsort((t,dt)); dt,t=dt[k],t[k]; o,h,l,c,v=(x[q].values[k].astype(float) for q in ('open','high','low','close','volume'))
        ud,s=np.unique(dt,return_index=True); e=np.append(s[1:],len(dt))
        dc=c[e-1]; do=o[s]; dh=np.maximum.reduceat(h,s); dl=np.minimum.reduceat(l,s); dv=np.add.reduceat(v,s)
        px=[r for r in json.load(open(L+code+'.json'))['px'] if r[4]>0]; pd_=np.array([int(r[0]) for r in px]); pc=np.array([r[4] for r in px],float)
        m=dict(zip(pd_,pc)); i0=np.where(pd_<ud[0])[0]; sc=dc[0]/m[ud[0]] if ud[0] in m else 1.
        C=np.concatenate([pc[i0]*sc,dc]); off=len(i0); cs=np.concatenate([[0],np.cumsum(C)])
    except Exception: return None
    cum=np.zeros((len(ud),3))
    for d in range(len(ud)):
        for a,q in enumerate(SNAP): cum[d,a]=v[s[d]:e[d]][t[s[d]:e[d]]<=q].sum()
    X=[];Y=[];Z=[]
    r=np.append(0,dc[1:]/dc[:-1]-1); og=np.append(0,do[1:]/dc[:-1]-1)
    for d in range(21,len(ud)):
        amt=(dc[d-20:d]*dv[d-20:d]).mean()/1e8
        if amt<10 or dc[d-1]<1000 or t[s[d]]>1 or np.abs(r[d-20:d]).max()>.31 or abs(og[d])>.31: continue
        f=min(d+10,len(ud)); 
        if np.abs(og[d:f]).max()>.31: continue
        g=off+d
        ma=[(cs[g]-cs[g-n+1])if g>=n else np.nan for n in (5,20,60,120,224)]
        for a,q in enumerate(SNAP):
            j=s[d]+np.searchsorted(t[s[d]:e[d]],q,side='right')
            if j>=e[d] or t[j]>q+3: continue
            P=c[j-1]; en=o[j]; pcl=dc[d-1]
            if en/pcl>1.27: continue
            M=[(b+P)/n for b,n in zip(ma,(5,20,60,120,224))]
            Pm=[(cs[g]-cs[g-n])/n if g>=n else np.nan for n in (20,60,120)]
            b=r[d-10:d]; av=cum[d-20:d,a].mean()
            X.append([int(code) if code.isdigit() else -1,ud[d],q,en,P/pcl-1,do[d]/pcl-1,P/do[d]-1,cum[d,a]/max(av,1),cum[d,a]/dv[d-20:d].mean(),r[d-1],dv[d-1]/max(dv[max(d-21,0):d-1].mean(),1),b.max(),10-b.argmax()]+[P/z-1 for z in M]+[pcl/z-1 for z in Pm]+[P/dh[d-20:d].max()-1,P/dh[max(d-60,0):d].max()-1,amt,P/h[s[d]:j].max()-1,dl[d-1]/P-1,l[s[d]:j].min()/P-1])
            R,W=walk(o,h,l,c,s,e,j,d,T,S,N,dl[d-1]); Y.append(R.astype('f4')); Z.append(W.astype('f4'))
    return (np.array(X),np.array(Y),np.array(Z)) if X else None
if __name__=='__main__':
    walk(np.ones(9),np.ones(9),np.ones(9),np.ones(9),np.array([0]),np.array([9]),0,0,T,S,N,.5)
    with Pool(4) as p: q=[z for z in p.imap(one,sorted(f[:-7] for f in os.listdir(D) if f.endswith('.gz')),8) if z]
    np.savez(sys.argv[1],X=np.concatenate([z[0] for z in q]),R=np.concatenate([z[1] for z in q]),W=np.concatenate([z[2] for z in q]),F=F,T=T,S=S,N=N); print(sum(len(z[0]) for z in q),len(q))
