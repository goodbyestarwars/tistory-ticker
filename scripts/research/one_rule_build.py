# -*- coding: utf-8 -*-
"""단 하나의 기준 검증 자료: 흐름(시장·업종)·쉼·조용·방향 전환·매도 5가지. 5년 일봉, 다음 날 시가 매수. 연구 전용."""
import os,json,numpy as np,pandas as pd
from multiprocessing import Pool
from numba import njit
P=os.path.expanduser('~/lab5y/'); MK=json.load(open(P+'market.json')); CAP=json.load(open(P+'cap_20261224.json'))['data']; IND=json.load(open('ind.json',encoding='utf-8'))
def slope(y,n):
    w=np.arange(n)-(n-1)/2; k=(w/(w*w).sum())[::-1]; return np.r_[np.full(n-1,np.nan),np.convolve(y,k,'valid')]
@njit(cache=True)
def ex(o,h,l,c,m20,m60,s20,lo10,N=120):
    # 0: 20일선 이탈 1: 60일선 이탈 2: 20일 기울기 꺾임 3: +15% 뒤 고점-12% 4: 직전10일 저점 손절+20일선. 0~3은 -8% 손절 함께. 이탈 판정은 한 번이라도 선 위에 선 뒤부터
    n=len(c); R=np.full((n,5),np.nan); D=np.full(n,np.nan)
    for i in range(80,n-1):
        b=o[i+1]
        for k in range(5):
            st=b*.92 if k<4 else min(lo10[i],b*.99); pk=b; on=False; r=np.nan
            for t in range(i+1,min(n,i+1+N)):
                if l[t]<=st: r=min(o[t],st)/b-1; break
                pk=max(pk,h[t])
                if k==3:
                    if pk>=b*1.15: st=max(st,pk*.88)
                else:
                    bad=(c[t]<m60[t]) if k==1 else (s20[t]<0 if k==2 else c[t]<m20[t])
                    if not bad: on=True
                    elif on:
                        if t+1<n: r=o[t+1]/b-1
                        break
                if t==i+N: r=c[t]/b-1
            R[i,k]=r
            if k==0 and r==r: D[i]=t-i
    return R,D
def ft(k):
    a=np.array([[float(y or 0) for y in x[:6]] for x in json.load(open(P+'cache/%s.json'%k))['px']])
    if len(a)<200: return None
    a=a[(a[:,1]>0)&(a[:,3]>0)&(a[:,5]>0)]; d,o,h,l,c,v=a.T.copy()
    if len(c)<200: return None
    S=pd.Series; sh=lambda x,j=1:np.r_[np.full(j,np.nan),x[:-j]]; y=np.log(c); s=S(np.r_[0,np.diff(y)]).rolling(60).std().values; v20=sh(S(v).rolling(20).mean().values); m20=S(c).rolling(20).mean().values; m60=S(c).rolling(60).mean().values
    s10=slope(y,10); s20=slope(y,20); z={'d':d.astype(int),'i':np.arange(len(c)),'a10':s10/s,'a10p':sh(s10)/s,'p10':sh(s20,10)/s,'a20':s20/s}
    z['chg']=c/sh(c)-1; z['r20']=c/sh(c,20)-1; z['r60']=c/sh(c,60)-1; z['vr']=v/v20; z['w60']=sh(S(c).rolling(60).max().values/S(c).rolling(60).min().values-1); z['w120']=sh(S(c).rolling(120).max().values/S(c).rolling(120).min().values-1)
    z['v5']=S(v).rolling(5).mean().values/S(v).rolling(60).mean().values; z['sq']=S(np.diff(y,prepend=y[0])).rolling(20).std().values/S(np.diff(y,prepend=y[0])).rolling(120).std().values
    z['burst']=sh(S(((v>=3*v20)&(np.abs(z['chg'])>=.05)).astype(float)).rolling(20).max().values); z['s']=s; z['amt']=S(c*v).rolling(20).mean().values/1e8; z['hi']=c/S(h).rolling(250,min_periods=120).max().values-1; z['u60']=(c>m60)*1.
    R,D=ex(o,h,l,c,m20,m60,s20,S(l).rolling(10).min().values)
    for j,n in enumerate(('x20','x60','xs','xt','xl')): z[n]=R[:,j]
    z['days']=D; z['px']=c; Z=pd.DataFrame(z); Z['cap']=CAP.get(k,np.nan)*c/c[-1]; f=[x for x in Z if Z[x].dtype=='float64']; Z[f]=Z[f].astype('float32'); Z['code']=k; Z['mk']=MK.get(k,'?'); Z['ind']=IND.get(k,''); return Z[(Z.d>=20210301)]
if __name__=='__main__':
    ks=[f[:-5] for f in os.listdir(P+'cache') if f.endswith('.json')]
    with Pool(3) as p: M=pd.concat([x for x in p.imap_unordered(ft,ks,chunksize=20) if x is not None],ignore_index=True)
    # 업종 흐름: 자기 자신은 뺀 평균(같은 업종 5종목 이상)
    for n in ('r20','r60','a10','u60','chg'):
        w=M[n].clip(-.5,1) if n[0]=='r' else M[n]; g=w.groupby([M.d,M.ind]); a=g.transform('sum'); k=g.transform('count'); M['s_'+n]=((a-w)/(k-1)).where((k>=5)&(M.ind!='')).astype('float32')
    for n in ('s_r20','s_r60','s_a10'): M['q'+n[1:]]=M.groupby('d')[n].rank(pct=True).astype('float32')
    K=pd.DataFrame(json.load(open(P+'kospi_naver.json'))['rows']); K['d']=K.date.astype(str).str.replace('-','').astype(int); K=K.sort_values('d').drop_duplicates('d'); c=K.close.astype(float); K['k60']=c>c.rolling(60).mean(); K['k20']=c>c.rolling(20).mean(); K['ks']=slope(np.log(c.values),20); r=c.pct_change(); K['kd']=r/r.rolling(60).std()
    M=M.merge(K[['d','k60','k20','ks','kd']],on='d',how='left')
    M=M[(M.amt>=5)&(M.px>=1000)&M.s.gt(.005)&(M.chg.abs()<.31)].dropna(subset=['cap','w60']).reset_index(drop=True)
    for n,c in (('cb','cap'),('sb','s')): M[n]=M.groupby(['d','mk'])[c].rank(pct=True).mul(2.999).astype('int8')
    g=M.groupby(['d','mk','cb','sb'])
    for n in ('x20','x60','xs','xt','xl'): M['b_'+n]=g[n].transform('mean').astype('float32')
    M.to_pickle('one.pkl'); print(len(M),M.code.nunique(),M.d.min(),M.d.max(),M.k60.isna().sum(),M.s_r20.isna().mean())
