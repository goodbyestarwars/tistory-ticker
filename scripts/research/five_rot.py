# -*- coding: utf-8 -*-
"""③ 순환매 저녁 눌림 390건 재계산: 저녁 자료 없던 후보 보충, 갭·일정·장세·체결 물량. 연구 전용."""
import json,numpy as np,pandas as pd
from multiprocessing import Pool
D='/var/lib/minute_lab/data/'; Q=pd.read_pickle('../revacc/rot_sub.pkl'); A=pd.read_pickle('../revacc/cb_min.pkl')[['code','d','e','chg','amt']]; A['d']=A.d.astype(int); Q=Q.merge(A,on=['code','d'],how='left'); J={}
want=set(zip(Q.code,Q.d)); F=pd.read_pickle('../revacc/cb_path.pkl'); F=F[F.w==.03]
for x in open('/var/lib/minute_lab/cb_nxt.jsonl'):
    try: j=json.loads(x)
    except ValueError: continue
    if (j['c'],int(j['d'])) in want and j['r']: J[(j['c'],int(j['d']))]=np.array(j['r'],float)
def ex(o,h,l,c,b,naive=False):
    pk=b; 
    for k in range(len(o)):
        s=max(b*.93,pk*.93) if pk>=b*1.1 else b*.93
        if l[k]<=s: return (s if naive else min(o[k],s))/b-1,k
        pk=max(pk,h[k])
    return c[-1]/b-1,len(o)-1
def one(k):
    try: x=pd.read_csv(D+k+'.csv.gz')
    except FileNotFoundError: return []
    x=x[(x.close>0)&(x.open>0)].drop_duplicates(['date','time']).sort_values(['date','time']); g=x[(x.time>=900)&(x.time<=1530)]; d=g.date.values.astype(int); o,h,l,c=[g[q].values.astype(float) for q in('open','high','low','close')]; u,s=np.unique(d,return_index=True); n=np.r_[s[1:],len(d)]; P={int(v):i for i,v in enumerate(u)}; R=[]
    for r in Q[Q.code==k].itertuples():
        z=dict(code=k,d=r.d,rank=r.rank,sec=r.sec,e=r.e,src='',fill=np.nan); R.append(z); w=J.get((k,r.d))
        if w is not None: E=w[(w[:,0]==r.d)&(w[:,1]>=1540)][:,1:7]; z['src']='nxt'
        else:
            y=x[(x.date==r.d)&(x.time>=1540)]; E=y[['time','open','high','low','close','volume']].values.astype(float); z['src']='csv' if len(E) else 'none'
        if not len(E) or r.d not in P or r.e!=r.e: continue
        z['nbar']=len(E); p=r.e*.97; f=np.flatnonzero(E[:,3]<p); z['fill']=float(len(f)>0); z['low']=E[:,3].min()/r.e-1
        if not len(f): continue
        z['under']=(E[f,4]*E[f,5]).sum()/1e8; i=P[r.d]
        if i+1>=len(u): continue
        m=min(i+5,len(u)-1); a,b=s[i+1],n[m]; z['nd']=m-i; z['ndays']=[int(v) for v in u[i+1:m+1]]
        for t,kk in(('T',False),('N',True)):
            v,q=ex(o[a:b],h[a:b],l[a:b],c[a:b],p,kk); z['r'+t]=v; z['x'+t]=int(d[a+q]); z['hd']=int(np.searchsorted(u,d[a+q])-i)
        z['o1']=o[a]/p-1; z['l5']=l[a:b].min()/p-1
    return R
if __name__=='__main__':
    with Pool(3) as p: R=pd.DataFrame([z for y in p.imap_unordered(one,sorted(set(Q.code))) for z in y])
    R.to_pickle('rot5.pkl'); print('후보',len(R),R.src.value_counts().to_dict(),'체결',(R.fill==1).sum(),'판정 불가',R.fill.isna().sum()); f=R[(R.src=='csv')]; print('보충한 후보',len(f),'체결',f.fill.sum()); print(f[f.fill==1][['code','d','rT','nd']])
    X=R[(R.fill==1)&R.rT.notna()].copy(); from five_lib import UP,ci; X['up']=X.d.map(UP); full=X[X.nd==5]; J1=R[R.fill.notna()]; print('저녁 거래가 있어 판정된 후보',len(J1),'체결률 %.0f%%'%(J1.fill.mean()*100),'9-14 이후',(J1.d>=20260914).sum(),'체결률 %.0f%%'%(J1[J1.d>=20260914].fill.mean()*100))
    X['up']=X.d.map(UP); 
    def rep(t,x,c='rT',co=.35):
        if len(x)<2: print(t,len(x)); return
        v=x[c].values*100-co; s=np.sort(v); w=x.assign(v=v).groupby('d').v.mean(); wk=pd.to_datetime(x.d.astype(str)).dt.strftime('%G%V').astype(int).values
        print('%-28s %3d건 %2d일 건평균 %+.2f %s 날평균 %+.2f 가운데 %+.1f 이김 %.0f%% 최악 %+.1f 상위3뺌 %+.2f 상위5뺌 %+.2f'%(t,len(v),x.d.nunique(),v.mean(),ci(v,wk),w.mean(),np.median(v),(v>0).mean()*100,s[0],s[:-3].mean(),s[:-5].mean() if len(s)>6 else np.nan))
    rep('기존 41건 재현(nxt)',full[full.src=='nxt']); rep('보충 포함, 5일 채움',full); rep('비용 0.7',full,co=.7); rep('비용 0.7+매수 1호가 불리',full,co=.95); rep('손절값에 정확히(비현실)',full,'rN'); rep('다음 날 시가',full,'o1')
    g=full[full.rT<full.rN-1e-6]; print('갭으로 선보다 낮게 판 것',len(g),'평균 %.1f%%p 최악 %.1f%%p'%(((g.rT-g.rN).mean()*100) if len(g) else 0,((g.rT-g.rN).min()*100) if len(g) else 0)); print('-7%% 손절 %d건'%(full.rT<=-.069).sum())
    for n,m in(('앞(~6/16)',full.d<20260617),('뒤(6/17~)',full.d>=20260617),('코스피 60일선 위',full.up==True),('코스피 60일선 아래',full.up==False),('업종 1등',full['rank']==1),('9/14 이후',full.d>=20260914),('지정가 아래 거래 1억↑',full.under>=1),('지정가 아래 거래 1억 미만',full.under<1)): rep(n,full[m])
    print('지정가 아래 거래대금(억) 하위10/25/50%%',full.under.quantile([.1,.25,.5]).round(2).tolist())
    # 일정: 보유 창에 3일 넘는 휴장(주말 제외)이 끼는가. 넓은 표본은 강한 종목 저녁 -3% 전체
    ad=np.array(sorted(A.d.unique())); dt=pd.to_datetime(pd.Series(ad).astype(str)); gap=dt.diff().dt.days.values; idx={v:i for i,v in enumerate(ad)}
    def hol(d,k=5):
        i=idx[d]; q=gap[i+1:i+1+k]; w=[(dt[j].dayofweek,gap[j]) for j in range(i+1,min(len(ad),i+1+k))]; return any((g>3) or (g>1 and wd!=0) for wd,g in w)
    def big(d,k=5): i=idx[d]; return bool((gap[i+1:i+1+k]>=5).any())
    for nm,x,c in(('③',full,'rT'),('강한 종목 저녁 -3% 전체',F.dropna(subset=['T7']),'T7')):
        x=x[x.d.isin(idx)]; h=x.d.map(hol).astype(bool); b=x.d.map(big).astype(bool); rep(nm+' 휴장 낌',x[h],c); rep(nm+' 휴장 안 낌',x[~h],c); rep(nm+' 5일↑ 연휴 낌',x[b],c)
    y=full.sort_values('rT'); print(y[['code','d','rank','sec','src','under','rT','xT','hd']].round(3).to_string())
