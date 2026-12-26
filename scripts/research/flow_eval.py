import numpy as np,pandas as pd
D=pd.read_pickle('flow_tr.pkl'); X=[c[2:] for c in D.columns if c.startswith('r_')]; tr=(D.d<20240101).values
NM=dict(upturn='상방변곡',uptrend_resume='상승재개',uptrend='상승지속',up_forming='상승형성',pullback='상승중조정',range='횡보',compression='수렴',bottoming='바닥형성',topping='고점횡보',range_rebound='횡보중반등',mixed='혼조',rebound='하락중반등',downtrend='하락지속',down_forming='하락형성',downturn='하방변곡')
def st(r):
    r=r[np.isfinite(r)]; w=r[r>0]; l=r[r<=0]; return len(r),(len(w)/max(len(r),1))*100,(w.mean()/-l.mean() if len(w) and len(l) else np.nan),r.mean()*100
def show(n,m,x):
    r=D['r_'+x].values; a=st(r[m&tr]); b=st(r[m&~tr]); dd=D.ed.values; day=lambda k:pd.Series(r[k]).groupby(dd[k]).mean().mean()*100
    print('%-34s %-9s'%(n,x),'앞 n%d 승%.0f 손익비%.1f 평균%+.2f(일%+.2f)'%(*a,day(m&tr)),'| 뒤 n%d 승%.0f 손익비%.1f 평균%+.2f(일%+.2f)'%(*b,day(m&~tr)),'보유%.0f'%np.nanmean(D['n_'+x].values[m]))
al=np.ones(len(D),bool); print('== 아무 변화나'); [show('전체',al,x) for x in X]
print('== 도착 흐름별(대표 매도 3개)')
for k in NM: [show(NM[k],(D.to==k).values,x) for x in ('8_tr25','8_ma60','5_tr15')]
F={'없음':al,'큰흐름 상승':(D.big==1).values,'큰흐름 하락':(D.big==-1).values,'큰흐름 횡보':(D.big==2).values,'거래량2배':(D.vr>=2).values,'거래량 1배↓':(D.vr<1).values,'거래대금 100억↑':(D.amt>=1e10).values,'120고점 -10%안':(D.dhi>-.1).values,'120고점 -40%↓':(D.dhi<-.4).values,'변동 작음':(D.atr<.035).values,'변동 큼':(D.atr>.06).values,'앞흐름 10일↑':(D.len>=10).values,'앞흐름 20일↑':(D.len>=20).values}
names=list(F); RM=D[['r_'+x for x in X]].values; FM=np.array([F[n] for n in names]); TO=D.to.values; FR=D.frm.values
def work(p):
    f,t=p; ix=np.where((TO==t)&((FR==f) if f else True))[0]; out=[]
    for sub,k in ((ix[tr[ix]],0),(ix[~tr[ix]],1)):
        r=RM[sub]; g=FM[:,sub]; W=np.where(r>0,r,0); Ls=np.where(r<=0,r,0); w=(r>0).astype(float); res={}
        for i in range(len(names)):
            for j in range(i,len(names)):
                if i==0 and j: continue
                m=g[i]&g[j]; n=m.sum()
                if n<(100,60)[k]: continue
                nw=w[m].sum(0); res[i,j]=(n,r[m].mean(0)*100,nw/n*100,(W[m].sum(0)/np.maximum(nw,1))/np.maximum(-Ls[m].sum(0)/np.maximum(n-nw,1),1e-9),nw)
        out.append(res)
    return [(f,t,names[q[0]],names[q[1]],x,u[0],v[0],u[1][e],v[1][e],u[3][e],v[3][e],u[2][e],v[2][e]) for q,u in out[0].items() if q in out[1] for v in [out[1][q]] for e,x in enumerate(X) if min(u[4][e],v[4][e])>=5]
from multiprocessing import Pool
with Pool(4) as P: rows=[r for a in P.imap_unordered(work,[(None,t) for t in NM]+[(a,b) for a in NM for b in NM if a!=b]) for r in a]
R=pd.DataFrame(rows,columns='f t a b x na nb ya yb pa pb wa wb'.split()); R.to_pickle('flow_rank.pkl')
print('== 조합',len(R),'전체 뒤 평균 %.2f'%R.yb.mean())
for th in (2,3,5):
    q=R[R.ya>=th]; print('앞 %d%%↑'%th,len(q),'뒤 평균 %.2f'%q.yb.mean(),'뒤도 %d%%↑ %.0f%%'%(th,(q.yb>=th).mean()*100),'뒤 플러스 %.0f%%'%((q.yb>0).mean()*100))
q=R[(R.ya>=2)&(R.yb>=2)].copy(); q['mn']=q[['ya','yb']].min(axis=1); seen={}; k=0
for r in q.sort_values('mn',ascending=False).itertuples():
    key=(r.f,r.t,r.a)
    if key in seen: continue
    seen[key]=1; k+=1; print((NM.get(r.f,'아무')+'→'+NM[r.t]),r.a,r.b,r.x,'앞 %.1f(%d,승%.0f,비%.1f) 뒤 %.1f(%d,승%.0f,비%.1f)'%(r.ya,r.na,r.wa,r.pa,r.yb,r.nb,r.wb,r.pb))
    if k==25: break
