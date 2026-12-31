from wf import *
from wf2 import cool
T=pd.read_pickle('T.pkl'); T=T[~T.index.duplicated()]
ma=lambda c,n=60:(T[c]>T[c].rolling(n).mean())
G={'조건없음':pd.Series(True,index=T.index),'코스피60일선':ma('코스피'),'두종목뺀60일선':ma('두종목뺀'),'동일가중60일선':ma('동일가중'),'60일선위종목50%↑':T['60일선위비율']>50,'코스피+동일가중':ma('코스피')&ma('동일가중')}
ltr={a[0]:i for i,a in enumerate(names)}; cap=d.Marcap.values; b=d.ok.values&~np.isnan(R[:,0])&(dt<=20260911)&(cap>=3e11); l20=d.l20.values
ev=lambda ix:trades(pd.DataFrame({'t':ix,'S':l20[ix]}),arm=.2,tr=.2)
W=[('2000~09',0,20100101),('2010~18',20100101,20190101),('2019~24',20190101,20250101),('급등 25.1~26.6.22',20250101,20260623),('급락뒤 26.6.23~9.11',20260623,20270101)]
def row(x):
    o=[]
    for n,a,z in W:
        r=x[(x.dt>=a)&(x.dt<z)].ret*100; o.append(f'{r.mean():+.1f}({len(r)})' if len(r) else '-')
    p=x[x.dt<20250101].ret*100; o+= [f'{p.mean():+.2f}({len(p)})',f'{p.sort_values().iloc[:-max(1,len(p)//20)].mean():+.2f}',f'{(p>0).mean()*100:.0f}%',f'{p[p>0].mean()/-p[p<=0].mean():.2f}']; return o
al=np.flatnonzero(b); rng=np.random.default_rng(0); by=pd.Series(al).groupby(dt[al]).apply(np.array).to_dict()
for c in ('CNPY','CNY'):
    m=sum(1<<ltr[z] for z in c); base=np.flatnonzero(b&((M&m)==m)); tab={}
    for g,s in G.items():
        ix=cool(base[s.reindex(dt[base]).fillna(False).values.astype(bool)]); x=ev(ix); tab[g]=row(x)
        if g=='코스피60일선':
            ct=np.concatenate([rng.choice(by[z],3) for z in dt[ix]]); cm=ev(ct).groupby('dt').ret.mean(); tab['  같은날 아무종목 대비']=row(x.assign(ret=x.ret-x.dt.map(cm)).dropna())
    print('\n',c,'시총3천억+'); print(pd.DataFrame(tab,index=[w[0] for w in W]+['2024까지만','상위5%뺀','승률','손익비']).T.to_string())
f=T[(T.index>=20250101)]; print('코스피는 60일선 위인데 동일가중은 아래인 날', ((ma('코스피')&~ma('동일가중'))[T.index>=20250101]).sum(),'/',len(f),' 과거비율',((ma('코스피')&~ma('동일가중'))[T.index<20250101]).mean())
# 매년 다시뽑기 결과도 2024까지만
w=pd.read_pickle('wf5.pkl'); print('매년다시뽑기',row(w))
# 5년 화면용(2021~2024)
x=ev(cool(np.flatnonzero(b&((M&sum(1<<ltr[z] for z in 'CNPY'))==sum(1<<ltr[z] for z in 'CNPY'))&(d.kup.values==1)&(dt>=20210101)))); 
for n,a,z in (('21~24',20210101,20250101),('25~',20250101,20270101)):
    r=x[(x.dt>=a)&(x.dt<z)].ret*100; print(n,len(r),r.mean().round(2),(r>0).mean().round(3), r.sort_values().iloc[:-10].mean().round(2))
print('=== 화면 수치')
m=sum(1<<ltr[z] for z in 'CNPY'); bs=np.flatnonzero(b&((M&m)==m)&(dt>=20210101))
for up in (1,0):
    x=ev(cool(bs[d.kup.values[bs]==up]))
    for n,a,z in (('21~24',20210101,20250101),('25~26',20250101,20270101)):
        r=x[(x.dt>=a)&(x.dt<z)].ret*100; print('위' if up else '아래',n,len(r),round(r.mean(),2),'승',round((r>0).mean()*100,1),'이길때',round(r[r>0].mean(),1),'질때',round(r[r<=0].mean(),1),'최악',round(r.min(),1),'상위10뺀',round(r.sort_values().iloc[:-10].mean(),2),'상위5%뺀',round(r.sort_values().iloc[:-max(1,len(r)//20)].mean(),2))
x=ev(cool(np.flatnonzero(b&((M&m)==m)&(d.kup.values==1)&(dt>=20100101)&(dt<20250101)))); r=x.ret*100; print('2010~24',len(r),r.mean(),(r>0).mean(),r[r>0].mean()/-r[r<=0].mean())
ms=[v.values for _,v in r.groupby(x.dt//100)]; q=np.random.default_rng(0); print('구간',np.percentile([np.concatenate([ms[i] for i in q.integers(0,len(ms),len(ms))]).mean() for _ in range(1000)],[2.5,97.5]))
