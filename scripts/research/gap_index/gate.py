from wf import *
from wf2 import cool,report
ltr={a[0]:i for i,a in enumerate(names)}; cap=d.Marcap.values; amt=pd.read_parquet('panel.parquet',columns=['amt20']).amt20.values; ku=d.kup.values==1
b=d.ok.values&~np.isnan(R[:,0])&(dt<=20260911); l20=d.l20.values
def ev(ix): return trades(pd.DataFrame({'t':ix,'S':l20[ix]}),arm=.2,tr=.2)
for y0 in (20000101,20210101):
  for c in ('CNPY','CNY'):
    m=sum(1<<ltr[z] for z in c)
    for up in (True,False):
        ix=cool(np.flatnonzero(b&(dt>=y0)&((M&m)==m)&(cap>=3e11)&(amt>=1e9)&(ku==up))); ix=ix[np.argsort(dt[ix],kind='stable')]
        x=ev(ix); print(y0,c,'위' if up else '아래',len(x)); print(stats(x).to_string()); r=x.ret.sort_values(); print('상위10건뺀',round(r.iloc[:-10].mean()*100,2),'최악',round(r.min()*100,1),'손익비',round(r[r>0].mean()/-r[r<=0].mean(),2)); 
        a=x[(x.dt<20240401)].ret.mean()*100; bb=x[x.dt>=20240401].ret.mean()*100; print('2024-04 전/후',round(a,2),(x.dt<20240401).sum(),round(bb,2),(x.dt>=20240401).sum())
f=b&(cap>=3e11)&(amt>=1e9)&(dt>=20210101); 
for c in ('CNPY','CNY'):
    m=sum(1<<ltr[z] for z in c); n=pd.Series(dt[f&((M&m)==m)]).value_counts().reindex(np.unique(dt[f]),fill_value=0); print(c,'하루 종목수 중간/90%/최대',n.median(),n.quantile(.9),n.max())
