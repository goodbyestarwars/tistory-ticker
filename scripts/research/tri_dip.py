"""상승 삼각형 (1) 일봉: 높아진 저점 근처 지정가 매수 (2) 15·30분봉 같은 모양 (3) 같은 날 아무 종목 비교. 연구 전용."""
import os,sys,glob,numpy as np,pandas as pd,json,re
from numba import njit
from multiprocessing import Pool
from tri_build import detect,COST,H,sma
@njit(cache=True)
def run(o,h,l,c,s,R,L,X,wait,bpd,day):
    # X: (매수 여유 b, -1=다음 봉 시가 / 윗선 u / 저점 d / 보유봉 T). 지정가는 체결 봉에서 손절만, 윗선 매도는 다음 봉부터
    n=len(c); r=np.full((len(s),len(X)),np.nan,np.float32); q=np.zeros((len(s),len(X)),np.int32); eb=np.zeros((len(s),len(X)),np.int32)
    for a in range(len(s)):
        for x in range(len(X)):
            b,u,d,T=X[x]; tp=R[a]*(1+u); sl=L[a]*(1-d) if d<9 else 0.; e=-1; E=0.
            if b<0: e=s[a]+1; E=o[e]
            else:
                lim=L[a]*(1+b)
                for j in range(s[a]+1,min(n,s[a]+1+wait)):
                    if h[j]>=R[a]: break
                    if l[j]<lim: e=j; E=min(o[j],lim); break
            if e<0 or E>=tp*.995 or E<=sl or e+T>n: continue
            for j in range(e,e+int(T)):
                if l[j]<=sl: p=min(o[j],sl) if j>e else sl; break
                if h[j]>=tp and (j>e or b<0): p=max(o[j],tp) if j>e else tp; break
                p=c[j]
                if T<=bpd and (j+1>=n or day[j+1]!=day[e]): break
            r[a,x]=p/E-1; q[a,x]=j-e; eb[a,x]=e
    return r,q,eb
UB=(-.03,-.01,0.,.03,.06); DB=(0.,.03,.06,.10,9.)
XD=np.array([(b,u,d,t) for b in (0.,.02,.05) for u in UB for d in DB for t in (5,20,60)])
def XM(k): return np.array([(b,u,d,t*k) for b in (-1.,0.,.005,.01) for u in (-.01,-.003,0.,.005,.015) for d in (0.,.005,.01,.02,.04,9.) for t in (1,5,20)])
CD=[(20,.04,2),(20,.07,2),(40,.04,2),(40,.04,3),(60,.04,2),(60,.04,3),(120,.04,3)]; CM=[(26,.01,2),(26,.02,2),(52,.01,2),(52,.02,2),(52,.02,3),(130,.02,3)]
def day(p):
    px=json.load(open(p)).get('px') or []
    if len(px)<200: return []
    a=np.array([[float(z or 0) for z in r[:6]] for r in px]); d=a[:,0].astype(int); o,h,l,c,v=a[:,1:].T
    if (a[:,1:5]<=0).any(): return []
    amt=sma(c*v,20); bad=np.r_[False,np.abs(c[1:]/c[:-1]-1)>.305]; out=[]
    for q,(W,t,nl) in enumerate(CD):
        z=[x for x in detect(h,l,c,W,t,nl) if d[x[0]]>=20210101 and amt[x[0]]>=1e9 and c[x[0]]>=1000 and not bad[max(0,x[0]-W):x[0]+66].any()]
        if z: s,R,L=np.array([x[0] for x in z]),np.array([x[1] for x in z]),np.array([x[2] for x in z]); r,b,e=run(o,h,l,c,s,R,L,XD,5,0,d); out.append((np.full(len(s),q),d[s],R/L-1,r-COST))
    return out
def minu(a):
    p,k=a; M=pd.read_csv(p); dd=M['date'].astype(int).values; tm=M['time'].astype(int).values
    o,h,l,c,v=[M[x].abs().values.astype(float) for x in ('open','high','low','close','volume')]
    w=(tm>=900)&(tm<=1530); dd,tm,o,h,l,c,v=[z[w] for z in (dd,tm,o,h,l,c,v)]; ix=np.lexsort((tm,dd)); dd,tm,o,h,l,c,v=[z[ix] for z in (dd,tm,o,h,l,c,v)]
    key=dd.astype(np.int64)*1000+((tm//100-9)*60+tm%100)//k; st=np.flatnonzero(np.r_[True,key[1:]!=key[:-1]]); en=np.r_[st[1:],len(key)]-1
    O,H1,L1,C=o[st],np.maximum.reduceat(h,st),np.minimum.reduceat(l,st),c[en]; V=np.add.reduceat(v*c,st); dy=dd[st]; b=391//k+1; am=sma(V,b*5)*b; bad=np.r_[False,np.abs(C[1:]/C[:-1]-1)>.305]; X=XM(b); out=[]
    for q,(W,t,nl) in enumerate(CM):
        z=[x for x in detect(H1,L1,C,W,t,nl) if am[x[0]]>=3e9 and C[x[0]]>=1000 and x[1]/x[2]-1>=.02 and not bad[max(0,x[0]-W):x[0]+21*b].any()]
        if z: s,R,L=np.array([x[0] for x in z]),np.array([x[1] for x in z]),np.array([x[2] for x in z]); r,bb,e=run(O,H1,L1,C,s,R,L,X,b,b,dy); out.append((np.full(len(s),q),dy[s],R/L-1,r-COST))
    return out
def rep(n,Z,X,CF,cut,mn):
    q=np.concatenate([z[0] for z in Z]); d=np.concatenate([z[1] for z in Z]); w=np.concatenate([z[2] for z in Z]); r=np.concatenate([z[3] for z in Z]); T=d<cut; rows=[]; print('==',n,'신호',len(q),d.min(),d.max())
    WB=[('전체',0,9),('좁은 폭<8%',0,.08),('폭 8~15%',.08,.15),('넓은 폭 15%↑',.15,9)]
    for i in range(len(CF)):
        for nm,lo,hi in WB:
            for x in range(len(X)):
                y=r[(q==i)&(w>=lo)&(w<hi),x]; t=T[(q==i)&(w>=lo)&(w<hi)]; o=[]
                for s in (t,~t):
                    z=y[s]; z=z[np.isfinite(z)]; a=z[z>0]; b=z[z<=0]; o+= [len(z),z.mean()*100 if len(z) else np.nan,len(a)/max(len(z),1)*100,a.mean()/-b.mean() if len(a) and len(b) else np.nan]
                if o[0]>=mn and o[4]>=mn: rows.append((CF[i],nm,tuple(X[x]),*o))
    Q=pd.DataFrame(rows,columns='c w x na ya wa pa nb yb wb pb'.split()); print('조합',len(Q),'앞 평균 %.2f 뒤 평균 %.2f'%(Q.ya.mean(),Q.yb.mean()),'양쪽 플러스 %d, 양쪽 +1%%↑ %d, 양쪽 +2%%↑ %d'%(((Q.ya>0)&(Q.yb>0)).sum(),((Q.ya>1)&(Q.yb>1)).sum(),((Q.ya>2)&(Q.yb>2)).sum()))
    for b in sorted(set(X[:,0])): z=Q[Q.x.map(lambda t:t[0]==b)]; print('  매수',b,'앞 %.2f 뒤 %.2f'%(z.ya.mean(),z.yb.mean()))
    for t in sorted(set(X[:,3])): z=Q[Q.x.map(lambda y:y[3]==t)]; print('  보유',t,'앞 %.2f 뒤 %.2f'%(z.ya.mean(),z.yb.mean()))
    Q['m']=Q[['ya','yb']].min(axis=1)
    for k in ('ya','m'):
        print(' 상위',k)
        for z in Q.sort_values(k,ascending=False).drop_duplicates(['c','w']).head(7).itertuples(): print('  ',z.c,z.w,[round(float(v),3) for v in z.x],'앞 %+.2f(%d,승%.0f,비%.2f) 뒤 %+.2f(%d,승%.0f,비%.2f)'%(z.ya,z.na,z.wa,z.pa,z.yb,z.nb,z.wb,z.pb))
if __name__=='__main__':
    if sys.argv[1]=='day':
        u=json.load(open(os.path.expanduser('~/lab5y/universe.json'))); B=re.compile(r'^(KODEX|TIGER|TIME |MIDAS|TIMEFOLIO|ACE |RISE|SOL |KBSTAR|ARIRANG|PLUS |HANARO|KOSEF|KIWOOM |1Q |KoAct)|ETN|ETF|액티브|인버스|레버리지|스팩'); SG={'004690','003380','016710','003100','004360','032190','017390','030210'}
        F=[p for p in sorted(glob.glob(H+'*.json')) if (k:=os.path.basename(p)[:-5]).endswith('0') and not B.search(u.get(k,'')) and k not in SG]; day(F[0])
        with Pool(2) as P: Z=[y for x in P.imap_unordered(day,F,8) for y in x]
        rep('일봉 저점 근처 지정가',Z,XD,CD,20240101,100)
    else:
        k=int(sys.argv[1]); F=[(p,k) for p in sorted(glob.glob('/var/lib/minute_lab/data/*.csv.gz'))]; minu(F[0])
        with Pool(2) as P: Z=[y for x in P.imap_unordered(minu,F,8) for y in x]
        rep('%d분봉'%k,Z,XM(391//k+1),CM,20260701,150)
