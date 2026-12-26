# -*- coding: utf-8 -*-
"""저점 상승·수렴 모양 + 거래량 + 외국인·기관 수급으로 하루 1종목 고르기(5년 일봉). 연구 전용.
모양: 변동폭(ATR) 배수로 꺾임을 잡는 지그재그. 그날까지 확정된 고점·저점만 사용. 봉 수 고정 없음.
매수: 다음 날 시가. 같은 날 손절·익절이 겹치면 손절 우선. 비용 0.35%.
사용: python shape_one_study.py"""
import glob, json, os, itertools, numpy as np
from multiprocessing import Pool
from numba import njit
EX=[(.025,.04,5),(.025,0,10),(.05,.05,5),(.10,.05,10),(.10,.08,10),(.20,.08,20),(.20,.12,20),(0,.08,20),(0,0,20)]
G=np.array(EX,float)
@njit(cache=True)
def feats(o,h,l,c,v,am,K):
    n=len(c); F=np.full((n,8),np.nan); pt=np.zeros(n,np.int64); pv=np.zeros(n); pk=np.zeros(n,np.int64); m=0
    d=0; hi=h[0]; hj=0; lo=l[0]; lj=0; atr=h[0]-l[0]
    for i in range(1,n):
        tr=max(h[i]-l[i],abs(h[i]-c[i-1]),abs(l[i]-c[i-1])); atr+=(tr-atr)/14
        if d>=0:
            if h[i]>=hi: hi=h[i]; hj=i
            elif hi-c[i]>K*atr: pt[m]=hj;pv[m]=hi;pk[m]=1;m+=1;d=-1;lo=l[i];lj=i
        if d<=0:
            if l[i]<=lo: lo=l[i]; lj=i
            elif c[i]-lo>K*atr and (d==-1 or m==0): pt[m]=lj;pv[m]=lo;pk[m]=0;m+=1;d=1;hi=h[i];hj=i
        if m<4: continue
        H=[-1,-1];LW=[-1,-1]; a=0;b=0
        for q in range(m-1,-1,-1):
            if pk[q]==1 and a<2: H[a]=q;a+=1
            if pk[q]==0 and b<2: LW[b]=q;b+=1
            if a==2 and b==2: break
        if a<2 or b<2: continue
        h2,h1,l2,l1=H[0],H[1],LW[0],LW[1]
        if pt[h2]==pt[h1] or pt[l2]==pt[l1]: continue
        sh=(pv[h2]-pv[h1])/(pt[h2]-pt[h1]); sl=(pv[l2]-pv[l1])/(pt[l2]-pt[l1])
        up=pv[h2]+sh*(i-pt[h2]); dn=pv[l2]+sl*(i-pt[l2]); st=min(pt[h1],pt[l1])
        u0=pv[h1]+sh*(st-pt[h1]); d0=pv[l1]+sl*(st-pt[l1]); up_=pv[h2]+sh*(i-1-pt[h2])
        if up<=0 or dn<=0 or up_<=0: continue
        F[i,0]=pv[l2]/pv[l1]-1; F[i,1]=pv[h2]/pv[h1]-1; F[i,2]=(up-dn)/max(u0-d0,1e-9); F[i,3]=c[i]/up-1; F[i,4]=c[i-1]/up_-1; F[i,5]=c[i]/dn-1; F[i,6]=i-st; F[i,7]=l[i]/pv[l2]-1
    return F
@njit(cache=True)
def sim(o,h,l,c,i,G):
    R=np.empty(len(G)); e=o[i]
    for g in range(len(G)):
        T,S,N=G[g,0],G[g,1],int(G[g,2]); r=np.nan
        for j in range(i,i+N):
            if S>0 and l[j]<=e*(1-S): r=(min(o[j],e*(1-S)) if j>i else e*(1-S))/e-1; break
            if T>0 and h[j]>=e*(1+T): r=(max(o[j],e*(1+T)) if j>i else e*(1+T))/e-1; break
        if np.isnan(r): r=c[i+N-1]/e-1
        R[g]=r-.0035
    return R
def one(f):
    D=json.load(open(f)); p=np.array([r[:6] for r in D['px'] if r[5] and min(r[1:5])>0],float); out=[]
    if len(p)<150: return out
    d,o,h,l,c,v=p.T; fl=dict(D.get('flow') or []); w=np.array([sum(fl[str(int(x))][:2]) if str(int(x)) in fl else np.nan for x in d])
    r=np.append(0,c[1:]/c[:-1]-1); cv=np.append(0,np.cumsum(c*v)); vv=np.append(0,np.cumsum(v)); cs=np.append(0,np.cumsum(c)); code=int(os.path.basename(f)[:-5]) if os.path.basename(f)[:-5].isdigit() else -1
    F=feats(o,h,l,c,v,v,2.5)
    for i in range(121,len(p)-21):
        x=F[i]; a=(cv[i+1]-cv[i-19])/20
        if not np.isfinite(x[0]) or a<2e9 or c[i]<1000 or x[0]<=0: continue
        if np.abs(r[i-20:i+21]).max()>.31 or o[i+1]/c[i]-1>.2: continue
        vr=v[i]/max((vv[i]-vv[i-20])/20,1)
        if not(-.06<x[3]<.25 or -.02<x[5]<.05): continue
        out.append([d[i],code,*x,vr,w[i]/v[i],np.nansum(w[i-4:i+1])/v[i-4:i+1].sum(),r[i],a/1e8,c[i]/((cs[i+1]-cs[i-19])/20)-1,c[i]/((cs[i+1]-cs[i-119])/120)-1,c[i]/h[i-59:i+1].max()-1,o[i+1]/c[i]-1,(c[i]-l[i])/max(h[i]-l[i],1e-9),*sim(o,h,l,c,i+1,G)])
    return out
if __name__=='__main__':
    fs=glob.glob(os.path.expanduser('~/lab5y/cache/*.json')); one(fs[0])
    with Pool(4) as P: X=np.array([x for y in P.imap_unordered(one,fs,16) for x in y])
    N='date code lowup highup width upd upd1 lowd span lowhold vr flow1 flow5 chg amt d20 d120 hi60 gap pos'.split(); f={k:X[:,i] for i,k in enumerate(N)}; R=X[:,len(N):]; A=f['date']<20240101
    print(len(X),f['date'].min(),f['date'].max())
    con=(f['width']<.6)&(f['highup']<=.02); brk=(f['upd']>0)&(f['upd1']<=0); vol=f['vr']>=2; fl=f['flow1']>0
    P={'저점상승 전체':np.ones(len(X),bool),'수렴':con,'수렴 상단 돌파':con&brk,'+거래량2배':con&brk&vol,'+거래량2배+수급':con&brk&vol&fl,'+거래량3배+수급+5일수급':con&brk&(f['vr']>=3)&fl&(f['flow5']>0),
     '수렴 하단 지지(E자리)+양봉':con&(f['lowd']<.05)&(f['lowd']>-.02)&(f['chg']>0),'E자리+거래량1.5배+수급':con&(f['lowd']<.05)&(f['lowd']>-.02)&(f['chg']>0)&(f['vr']>=1.5)&fl,
     '고점·저점 함께 상승 돌파+거래량+수급':(f['highup']>.02)&brk&vol&fl,'저점상승 돌파+거래량+수급':brk&vol&fl,'돌파+거래량+수급+120일선 위':con&brk&vol&fl&(f['d120']>0)}
    nm=['%g/-%g/%d일'%(t*100,s*100,n) for t,s,n in EX]
    def rep(i): 
        q=[]
        for g in range(len(EX)):
            a,b=R[i[A[i]],g],R[i[~A[i]],g]; q.append('%s %.1f(%d)|%.1f(%d)'%(nm[g],a.mean()*100,(a>0).mean()*100,b.mean()*100,(b>0).mean()*100) if min(len(a),len(b))>9 else '-')
        return '  '.join(q)
    print('평균%(승률) 2021~23 | 2024~26')
    for k,m in P.items(): i=np.where(m)[0]; print('\n[%s] n=%d'%(k,len(i))); print(rep(i))
    print('\n#### 하루 1종목'); sc={'거래량':f['vr'],'당일수급':f['flow1'],'5일수급':f['flow5'],'거래대금':f['amt'],'60일고점근접':f['hi60'],'가장좁은수렴':-f['width'],'긴수렴':f['span'],'종가위치':f['pos'],'저점상승폭':f['lowup'],'거래량x수급':f['vr']*np.nan_to_num(f['flow1'])}
    res=[]
    for k,m in P.items():
        for s,z in sc.items():
            i=np.where(m)[0]; i=i[np.lexsort((-np.nan_to_num(z[i],nan=-9),f['date'][i]))]; _,u=np.unique(f['date'][i],return_index=True); i=i[u]
            for g in range(len(EX)):
                a,b=R[i[A[i]],g],R[i[~A[i]],g]
                if min(len(a),len(b))>=30: res.append((a.mean()*100,b.mean()*100,(a>0).mean()*100,(b>0).mean()*100,len(i),k,s,nm[g],i,g))
    res.sort(key=lambda x:-x[0]); print('조합',len(res),'둘다 +2%% 이상 %d, 둘다 플러스 %d'%(sum(x[0]>=2 and x[1]>=2 for x in res),sum(x[0]>0 and x[1]>0 for x in res)))
    print('앞기간 상위 15');
    for x in res[:15]: print('%.2f|%.2f 승률%d|%d n%d %s / %s / %s'%x[:8])
    print('두 기간 최소값 상위 10')
    for x in sorted(res,key=lambda x:-min(x[0],x[1]))[:10]:
        y=f['date'][x[8]]//10000; print('%.2f|%.2f 승률%d|%d n%d %s / %s / %s'%x[:8],' '.join('%d:%.1f'%(q,R[x[8][y==q],x[9]].mean()*100) for q in np.unique(y)),'상위5%%제외 %.2f'%(np.sort(R[x[8],x[9]])[:int(len(x[8])*.95)].mean()*100))
