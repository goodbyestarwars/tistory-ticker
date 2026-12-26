"""흐름 규칙을 10칸 계좌로 확인: 연도별, 기준값 이웃, 흐름의 기여, 지수 비교. 연구 전용."""
import json,os,numpy as np,pandas as pd
from multiprocessing import Pool
H=os.path.expanduser('~/lab5y/cache/'); D=pd.read_pickle('flow_tr.pkl'); D['y']=D.ed//10000
K=json.load(open(os.path.expanduser('~/lab5y/kospi_naver.json'))); K=K.get('rows',K) if isinstance(K,dict) else K; K={int(str(r['date']).replace('-','')):r['close'] for r in K}
days=sorted(d for d in K if d>=20210528); di={d:i for i,d in enumerate(days)}
UP=['uptrend','uptrend_resume','up_forming']; A=D.atr<.035; B=D.big==1
V={'흐름 상승3종':B&A&D.to.isin(UP),'상승지속만':B&A&(D.to=='uptrend'),'상승형성만':B&A&(D.to=='up_forming'),'상승중조정':B&A&(D.to=='pullback'),'고점횡보':B&A&(D.to=='topping'),'흐름 무관':B&A,'상승 아닌 흐름':B&A&~D.to.isin(UP),
 '흔들림 무관':B&D.to.isin(UP),'큰흐름 무관':A&D.to.isin(UP),'흔들림<2.5%':B&(D.atr<.025)&D.to.isin(UP),'흔들림<3%':B&(D.atr<.03)&D.to.isin(UP),'흔들림<4%':B&(D.atr<.04)&D.to.isin(UP),'흔들림<5%':B&(D.atr<.05)&D.to.isin(UP),'100억↑':B&A&D.to.isin(UP)&(D.amt>=1e10),'30억↑':B&A&D.to.isin(UP)&(D.amt>=3e9)}
def px(code):
    p=json.load(open(H+code+'.json'))['px']; return code,(np.array([int(r[0]) for r in p]),np.array([r[1] for r in p],float),np.array([r[4] for r in p],float))
need=sorted(set(D.code[np.logical_or.reduce([V[k].values for k in V if k not in('흔들림 무관','큰흐름 무관')])]))
def sim(q,x,seed,P,slots=10,rank=None):
    rng=np.random.default_rng(seed); q=q.assign(z=rng.random(len(q)) if rank is None else -q[rank]).sort_values(['ed','z']); by={d:g for d,g in q.groupby('ed')}; cash=1.; pos={}; eq=[]; tr=[]
    for d in days:
        for c in [c for c,p in pos.items() if p[1]<=d]:
            p=pos.pop(c); cash+=p[0]*(1+p[2]); tr.append(p[2])
        val=cash
        for c,p in pos.items():
            a=P[c]; i=np.searchsorted(a[0],d,'right')-1; val+=p[0]*a[2][i]/p[3]
        if d in by:
            for r in by[d].itertuples():
                if len(pos)>=slots: break
                if r.code in pos: continue
                a=P[r.code]; i=np.searchsorted(a[0],r.ed); n=int(getattr(r,'nn')); s=min(cash,val/slots)
                if s<=1e-6: break
                j=min(i+n,len(a[0])-1); xd=a[0][j]
                if n==0: cash+=s*r.rr; tr.append(r.rr); continue
                cash-=s; pos[r.code]=(s,xd,r.rr,a[1][i])
        eq.append(cash+sum(p[0]*P[c][2][np.searchsorted(P[c][0],d,'right')-1]/p[3] for c,p in pos.items()))
    e=np.array(eq); yr=pd.Series(e,index=[d//10000 for d in days]).groupby(level=0).last(); yy=(yr/yr.shift(fill_value=1)-1)*100; t=np.array(tr)
    return e[-1],(e/np.maximum.accumulate(e)-1).min()*100,yy.round(0).astype(int).tolist(),len(t),(t>0).mean()*100,t.mean()*100,t[t>0].mean()/-t[t<=0].mean()
def job(a):
    k,x,rank=a; q=D[V[k]].copy(); q['rr']=q['r_'+x]; q['nn']=q['n_'+x]; P=PX
    return a,[sim(q,x,s,P,rank=rank) for s in ((0,) if rank else range(8))]
def main():
    global PX
    with Pool(4) as p: PX=dict(p.map(px,need,32))
    k=np.array([K[d] for d in days]); ky=pd.Series(k,index=[d//10000 for d in days]).groupby(level=0).last(); print('지수',round(k[-1]/k[0],2),'낙폭 %.0f'%((k/np.maximum.accumulate(k)-1).min()*100),((ky/ky.shift(fill_value=k[0])-1)*100).round(0).astype(int).tolist(),days[0],days[-1])
    J=[(v,'12_tr25',None) for v in V if v not in('흔들림 무관','큰흐름 무관')]+[('흐름 상승3종',x,None) for x in ('8_tr25','5_tr25','12_tr15','8_tr15','8_ma60','12_flow','8_r5','12_r5')]+[('흐름 상승3종','12_tr25',r) for r in ('amt','dhi','vr')]
    with Pool(4) as p: O=p.map(job,J,1)
    for (v,x,r),o in O:
        m=np.array([z[0] for z in o]); g=o[int(np.argsort(m)[len(m)//2])]; print('%-10s %-8s %-4s 계좌 %.2f배(%.2f~%.2f) 낙폭%.0f%% 연%s 매매%d 승%.0f%% 회당%+.1f%% 손익비%.1f'%(v,x,r or '무작위',g[0],m.min(),m.max(),g[1],g[2],g[3],g[4],g[5],g[6]))
    for v in V:
        q=D[V[v]]; y=q['r_12_tr25'].groupby(q.y).mean()*100; print('신호평균',v,len(q),(y.round(1)).tolist())
    q=D[V['흐름 상승3종']]; print(q.code.value_counts().head(8).to_dict(),'종목수',q.code.nunique()); t=q.sort_values('r_12_tr25',ascending=False).drop_duplicates('code'); print(t[['code','ed','r_12_tr25']].head(12).values.tolist())
if __name__=='__main__': main()
