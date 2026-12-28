# -*- coding: utf-8 -*-
"""바닥 수렴 전환: '지키던 바닥 이탈' 매도 대 현재 매도(-8%, +15% 뒤 고점-12%). 같은 매수 자리 짝 비교. 다음 날 시가 매수, 비용 0.35%, 최대 120일. 연구 전용."""
import os,json,numpy as np,pandas as pd
from multiprocessing import Pool
from numba import njit
from period_energy import scan,NS,P,CAP
CO=.35; CUT=20240401
NM=['현재(-8%·고점-12%)','바닥 장중 이탈','바닥 종가 이탈','바닥 종가-1%','바닥 종가-3%','바닥 종가+고점-12%','바닥 장중+고점-12%','따라 올리는 바닥(저점5)','따라 올리는 바닥(저점3)','따라 올리는 바닥(저점10)','바닥, +15%뒤 20일 저가','바닥, +15%뒤 20일선','바닥, +15%뒤 60일선','바닥+고점-15%','바닥+고점-20%','-8%만(이익 규칙 없음)','고점-12%만(손절 없음)']
@njit(cache=True)
def ex(o,h,l,c,m20,m60,i,fl,H=120):
    b=o[i+1]; R=np.full(17,np.nan); D=np.full(17,np.nan); W=np.full(17,np.nan)
    for k in range(17):
        F=fl*(.99 if k==3 else .97 if k==4 else 1.); pk=b; arm=False; kk=5 if k==7 else 3 if k==8 else 10 if k==9 else 0; r=np.nan; e=i+H; hard=b*.92 if k in (0,15) else (F if k in (1,6) else 0.); tr=.88 if k in (0,5,6,16) else .85 if k==13 else .80 if k==14 else 0.
        for t in range(i+1,i+1+H):
            if hard>0 and l[t]<=hard: r=min(o[t],hard)/b-1; e=t; break
            pk=max(pk,h[t])
            if pk>=b*1.15:
                arm=True
                if tr>0: hard=max(hard,pk*tr)
            if kk>0 and t-kk>=i+1-kk:      # 양옆 kk봉보다 낮은 저점이 확인되면 바닥을 그 저점으로 올림
                q=t-kk; ok=True
                for j in range(1,kk+1):
                    if l[q-j]<l[q] or l[q+j]<l[q]: ok=False; break
                if ok: F=max(F,l[q])
            bad=False
            if k not in (0,1,6,15,16): bad=c[t]<F
            if arm and k==10: bad=bad or c[t]<l[t-20:t].min()
            if arm and k==11: bad=bad or c[t]<m20[t]
            if arm and k==12: bad=bad or c[t]<m60[t]
            if bad: r=o[t+1]/b-1; e=t+1; break
        if np.isnan(r): r=c[i+H]/b-1
        R[k]=r; D[k]=e-i; W[k]=l[i+1:e+1].min()/b-1
    return R,D,W
def ft(k):
    a=np.array([[float(y or 0) for y in x[:6]] for x in json.load(open(P+'cache/%s.json'%k))['px']])
    if len(a)<200: return []
    a=a[(a[:,1]>0)&(a[:,3]>0)&(a[:,5]>0)]; d,o,h,l,c,v=a.T.copy(); N=len(c)
    if N<200: return []
    S=pd.Series; y=np.log(c); amt=S(c*v).rolling(20).mean().values/1e8; vr=v/np.r_[np.nan,S(v).rolling(20).mean().values[:-1]]; cap=CAP.get(k,np.nan)*c/c[-1]; m20=S(c).rolling(20).mean().values; m60=S(c).rolling(60).mean().values
    def sl(n): w=np.arange(n)-(n-1)/2; return np.r_[np.full(n-1,np.nan),np.convolve(y,(w/(w*w).sum())[::-1],'valid')]
    A,B=sl(10),sl(20); E={}
    for q in scan(np.log(h),np.log(l),y,NS):
        if q[2]==2 and q[3]==0: E[q[0]]=q     # 같은 날 여러 길이면 가장 긴 것
    out=[]; last=-99
    for i in sorted(E):
        q=E[i]
        if not(45<=q[1]<=60 and A[i]>0 and A[i-1]<=0 and B[i-10]<0 and vr[i]<1.5 and amt[i]>=5 and c[i]>=1000 and abs(c[i]/c[i-1]-1)<.31): continue
        if i+122>=N: continue
        f=np.exp(q[8]); R,D,W=ex(o,h,l,c,m20,m60,i,f); out.append((k,int(d[i]),i,cap[i],amt[i],q[1],f/o[i+1]-1,*R,*D,*W))
    return out
def one(x):
    k=[]; p=None; q=0
    for j,c,i in zip(x.index,x.code,x.i):
        if c!=p or i-q>=20: k.append(j); p,q=c,i
    return x.loc[k]
if __name__=='__main__':
    ks=[f[:-5] for f in os.listdir(P+'cache') if f.endswith('.json')]
    with Pool(3) as p: Q=[z for x in p.imap_unordered(ft,ks,chunksize=20) for z in x]
    n=range(17); X=pd.DataFrame(Q,columns=['code','d','i','cap','amt','n','gap']+['r%d'%j for j in n]+['d%d'%j for j in n]+['w%d'%j for j in n]).sort_values(['code','i']).reset_index(drop=True)
    K=pd.DataFrame(json.load(open(P+'kospi_naver.json'))['rows']); K['d']=K.date.astype(str).str.replace('-','').astype(int); K=K.sort_values('d').drop_duplicates('d'); K['up']=K.close.astype(float)>K.close.astype(float).rolling(60).mean(); X=X.merge(K[['d','up']],on='d',how='left'); X.to_pickle('fx.pkl')
    G=(X.cap>=3000)&(X.amt>=10); rng=np.random.default_rng(1)
    for t,m in (('검색기 자리(시장 위·시총3천억·10억)',G&(X.up==True)),('관문 넓힘(시장 위·5억)',X.up==True),('시장 아래·관문',G&(X.up==False)),('관문 없음·시장 전체',X.i>0)):
        x=one(X[m]); a=x.d<CUT; mo=(x.d//100).values; u=np.unique(mo); ix={z:np.where(mo==z)[0] for z in u}
        print('\n##',t,len(x),'(앞 %d 뒤 %d)'%(a.sum(),(~a).sum()),'매수가에서 바닥까지: 가운데 %.1f%% (10~90%%: %.1f ~ %.1f)'%(x.gap.median()*100,*(x.gap.quantile([.1,.9])*100)))
        BS=[np.concatenate([ix[z] for z in rng.choice(u,len(u))]) for _ in range(1000)]
        for j in n:
            v=x['r%d'%j].values*100-CO; s=np.sort(v); df=v-(x.r0.values*100-CO); b=np.quantile([df[z].mean() for z in BS],[.05,.95])
            print('%-24s 앞 %+5.1f 뒤 %+5.1f 전체 %+5.1f 이김 %2.0f%% 이길때 %+5.1f 질때 %+5.1f 가운데 %+5.1f 10건뺌 %+5.1f 최악 %+5.0f 보유 %3.0f일 보유중최저 %+5.1f | 현재와 차 %+.1f (%+.1f~%+.1f)'%(NM[j],v[a].mean(),v[~a].mean(),v.mean(),(v>0).mean()*100,v[v>0].mean(),v[v<=0].mean(),np.median(v),s[:-10].mean(),s[0],x['d%d'%j].mean(),x['w%d'%j].mean()*100,df.mean(),*b))
