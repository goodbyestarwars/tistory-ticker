"""15분봉 후보를 하루 최대 매수 수를 둔 10칸 계좌로(보유 5일, 칸당 1/10 고정). 연구 전용."""
import json,os,numpy as np,pandas as pd
y=pd.read_pickle('tri_m15.pkl'); K=json.load(open(os.path.expanduser('~/lab5y/kospi_naver.json'))); K=K.get('rows',K) if isinstance(K,dict) else K; k={int(str(r['date']).replace('-','')):r['close'] for r in K}; ds=sorted(k); ch={d:(k[d]/k[p]-1)*100 for p,d in zip(ds,ds[1:])}
g=y.groupby('d').x.agg(['size','sum','mean']).sort_values('sum',ascending=False).head(6)
for d,t in g.iterrows(): print('많이 번 날',int(d),'매수',int(t['size']),'평균 %+.1f%%'%(t['mean']*100),'코스피 당일 %+.1f%%'%ch.get(int(d),np.nan))
c=y.d.map(ch); 
for n,m in (('지수 -2%↓인 날',c<=-2),('그 밖의 날',c>-2)): z=y[m]; w=z.x[z.x>0]; l=z.x[z.x<=0]; print(n,'건',len(z),'날',z.d.nunique(),'평균 %+.2f%% 승%.0f 비%.2f 날짜평균 %+.2f%%'%(z.x.mean()*100,(z.x>0).mean()*100,w.mean()/-l.mean(),z.groupby('d').x.mean().mean()*100))
O=[]
for s in range(20):
    z=y.sample(frac=1,random_state=s).sort_values('d',kind='stable'); cash=1.; pos=[]; mn=pk=1.; n=0
    for d,q in z.groupby('d'):
        for p in [p for p in pos if p[1]<d]: cash+=p[0]*(1+p[2]); pos.remove(p)
        val=cash+sum(p[0] for p in pos)
        for t in q.itertuples():
            if len(pos)>=10 or t.code in {p[3] for p in pos}: continue
            w=min(cash,val/10); cash-=w; pos.append((w,t.xd,t.x,t.code)); n+=1
        pk=max(pk,val); mn=min(mn,val/pk)
    O.append((cash+sum(p[0]*(1+p[2]) for p in pos),mn-1,n))
O=np.array(O); print('10칸 계좌 1년 %.2f~%.2f 가운데 %.2f배 낙폭 %.0f%% 매매 %.0f'%(O[:,0].min(),O[:,0].max(),np.median(O[:,0]),np.median(O[:,1])*100,O[:,2].mean()))
a=[d for d in ds if d>=20251205]; print('같은 기간 코스피 %.2f배'%(k[a[-1]]/k[a[0]]),a[-1])
