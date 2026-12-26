"""15분봉에서 남은 자리 정밀 확인: 이웃 값, 월별, 쏠림, 비교군, 계좌, 체결 여유. 연구 전용."""
import glob,numpy as np,pandas as pd,os,sys; from tri_dip import *
K=15;BP=391//K+1
U=[0.,.015,.03,.05]; X=np.array([(b,u,d,t*BP) for b in (-1.,0.,.005) for u in U for d in (.02,.04,.07,.10,9.) for t in (1,3,5,10)]); BASE=(.005,.015,9.,5*BP)
def bars(p):
    M=pd.read_csv(p); dd=M['date'].astype(int).values; tm=M['time'].astype(int).values; o,h,l,c,v=[M[x].abs().values.astype(float) for x in ('open','high','low','close','volume')]
    w=(tm>=900)&(tm<=1530); dd,tm,o,h,l,c,v=[z[w] for z in (dd,tm,o,h,l,c,v)]; ix=np.lexsort((tm,dd)); dd,tm,o,h,l,c,v=[z[ix] for z in (dd,tm,o,h,l,c,v)]
    key=dd.astype(np.int64)*1000+((tm//100-9)*60+tm%100)//K; st=np.flatnonzero(np.r_[True,key[1:]!=key[:-1]]); en=np.r_[st[1:],len(key)]-1; V=np.add.reduceat(v*c,st)
    return o[st],np.maximum.reduceat(h,st),np.minimum.reduceat(l,st),c[en],V,dd[st],tm[st]
def f(p):
    o,h,l,c,V,dy,tm=bars(p); am=sma(V,BP*5)*BP; bad=np.r_[False,np.abs(c[1:]/c[:-1]-1)>.305]; out=[]; code=os.path.basename(p)[:6]
    for q,(W,t) in enumerate([(52,.01),(52,.02),(39,.015),(65,.015),(78,.02)]):
        z=[x for x in detect(h,l,c,W,t,2) if am[x[0]]>=3e9 and c[x[0]]>=1000 and x[1]/x[2]-1>=.10 and not bad[max(0,x[0]-W):x[0]+11*BP].any()]
        if not z: continue
        s,R,L=[np.array([x[i] for x in z]) for i in range(3)]; r,b,e=run(o,h,l,c,s,R,L,X,BP,BP,dy)
        out.append(('T',code,q,dy[s],tm[s],R/L-1,am[s],r-COST,b,e,dy[np.minimum(e+b,len(dy)-1)],dy[e],c[s]/c[np.maximum(s-BP*5,0)]-1))
    # 비교군: 같은 종목군에서 최근 52봉 폭 15%↑인 아무 때나(하루 1번), 최근 저점+0.5% 지정가와 같은 매도
    hh=pd.Series(h).rolling(52).max().values; ll=pd.Series(l).rolling(52).min().values; rg=np.random.default_rng(int(code[:5]) if code[:5].isdigit() else 0); ok=np.where((hh/ll-1>=.15)&(am>=3e9)&(c>=1000)&(np.arange(len(c))<len(c)-11*BP))[0]
    if len(ok):
        s=np.array([rg.choice(g) for g in pd.Series(ok).groupby(dy[ok]).apply(np.array)]); s=s[[not bad[max(0,i-52):i+11*BP].any() for i in s]]
        if len(s):
            lo=pd.Series(l).rolling(13).min().values[s]; x1=np.array([BASE,(-1.,.015,9.,5*BP)]); r,b,e=run(o,h,l,c,s,hh[s],lo,x1,BP,BP,dy); out.append(('C',code,-1,dy[s],tm[s],hh[s]/lo-1,am[s],r-COST,b,e,dy[e],dy[e],c[s]))
    return out
def st(x): x=x[np.isfinite(x)]; a=x[x>0]; b=x[x<=0]; return 'n%d 승%.0f 비%.2f 평균%+.2f 중간%+.2f'%(len(x),len(a)/max(1,len(x))*100,a.mean()/-b.mean() if len(a) and len(b) else np.nan,x.mean()*100,np.median(x)*100) if len(x) else 'n0'
if __name__=='__main__':
    F=sorted(glob.glob('/var/lib/minute_lab/data/*.csv.gz')); f(F[0])
    with Pool(4) as P: Z=[y for x in P.imap_unordered(f,F,8) for y in x]
    ix={tuple(np.round(x,4)):i for i,x in enumerate(X)}; bx=ix[tuple(np.round(BASE,4))]
    T=[z for z in Z if z[0]=='T']; g=lambda i:np.concatenate([z[i] for z in T]); D=pd.DataFrame(dict(code=np.concatenate([[z[1]]*len(z[3]) for z in T]),q=np.concatenate([[z[2]]*len(z[3]) for z in T]),d=g(3),tm=g(4),w=g(5),amt=g(6),up=g(12))); r=g(7); b=g(8); xd=g(10); ed=g(11)
    cut=20260701; A=(D.q==0)&(D.w>=.15)
    print('== 기준',st(r[A&(D.d<cut),bx]),'|',st(r[A&(D.d>=cut),bx])); C=[z for z in Z if z[0]=='C']; cr=np.concatenate([z[7] for z in C]); cd=np.concatenate([z[3] for z in C])
    for j,n in enumerate(('저점+0.5% 지정가','다음 봉 시가')): print('비교군(크게 흔들린 종목 아무 때나)',n,st(cr[cd<cut,j]),'|',st(cr[cd>=cut,j]))
    print('== 월별'); m=D.d//100; print({int(k):st(r[A&(m==k),bx]) for k in sorted(m[A].unique())})
    print('== 기간·오차 이웃'); [print(n,[st(r[(D.q==q)&(D.w>=.15)&s,bx]) for s in (D.d<cut,D.d>=cut)]) for q,n in enumerate(('52봉1%','52봉2%','39봉','65봉','78봉'))]
    print('== 폭'); [print(lo,[st(r[(D.q==1)&(D.w>=lo)&(D.w<hi)&s,bx]) for s in (D.d<cut,D.d>=cut)]) for lo,hi in ((.10,.12),(.12,.15),(.15,.20),(.20,.30),(.30,9))]
    print('== 매도 이웃(52봉2%, 폭15%↑)'); B=(D.q==1)&(D.w>=.15)
    for x in X:
        if x[0]==.005 and (x[3] in(5*BP,) or (x[1]==.015 and x[2] in(.04,9.))): i=ix[tuple(np.round(x,4))]; print([float(x[0]),float(x[1]),float(x[2]),int(x[3]/BP)],st(r[B&(D.d<cut),i]),'|',st(r[B&(D.d>=cut),i]))
    y=pd.DataFrame(dict(code=D.code,d=ed[:,bx],x=r[:,bx],xd=xd[:,bx],w=D.w))[B].dropna().drop_duplicates(['code','d']); gd=y.groupby('d').x.agg(['size','mean','sum']); print('== 중복 뺌',st(y.x.values),'매수일',len(gd),'날짜평균 %.2f'%(gd['mean'].mean()*100),'종목',y.code.nunique()); print('많이 산 날',gd.sort_values('size').tail(6).round(3).to_dict('index')); s=gd['sum'].sort_values(ascending=False); print('상위 5일 뺌',st(y[~y.d.isin(s.index[:5])].x.values),'상위 10건 뺌',st(np.sort(y.x.values)[:-10])); y.to_pickle('tri_m15.pkl')
