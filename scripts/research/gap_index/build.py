# 틈 지수 연구(2026-12-31). 실행 순서와 결과: docs/stock-search/studies/GAP_INDEX_STUDY_2026-12-31.md
import pandas as pd,numpy as np,numba as nb,time
d=pd.read_parquet('raw.parquet')
g=d.groupby('Code',sort=False); p=g.Close.shift(); base=d.Close-d.Changes
r=(d.Close/base-1).where(p.notna(),0.).replace([np.inf,-np.inf],0).fillna(0.); r=r.where(r<=.31,0.).clip(lower=-.995)
d['r']=r; d['adj']=np.exp(np.log1p(r).groupby(d.Code,sort=False).cumsum())
# 시장지수(시총가중, 전일시총)
pm=g.Marcap.shift(); ix={}
for m in (0,1):
    k=(d.mk==m)&pm.notna(); w=pm[k]; ix[m]=(d.r[k]*w).groupby(d.Date[k]).sum()/w.groupby(d.Date[k]).sum()
idx=pd.DataFrame({m:(1+ix[m]).cumprod() for m in ix}); idx.to_parquet('idx.parquet')
up=(idx>idx.rolling(60).mean())
d['mup']=np.where(d.mk==0,d.Date.map(up[0]),d.Date.map(up[1])).astype(float)
d['kup']=d.Date.map(up[0]).astype(float); d['idx']=np.where(d.mk==0,d.Date.map(idx[0]),d.Date.map(idx[1])).astype(float)
d=d[(d.Volume>0)&(d.Open>0)&(d.Low>0)].reset_index(drop=True)
f=d.adj/d.Close
for a,b in zip('OHLC',['Open','High','Low','Close']): d[a]=(d[b]*f).astype(float)
d['H']=d[['O','H','L','C']].max(axis=1); d['L']=d[['O','H','L','C']].min(axis=1); d['V']=d.Volume/f
g=d.groupby('Code',sort=False)
pc=g.C.shift().fillna(d.C); tr=np.maximum(d.H,pc)-np.minimum(d.L,pc)
roll=lambda s,n,fn='mean',mp=None: getattr(s.groupby(d.Code,sort=False).rolling(n,min_periods=mp or n),fn)().reset_index(level=0,drop=True)
d['atr']=roll(tr,14); d['atrp']=d.atr/d.C
for n in (5,20,60,112,224): d[f'm{n}']=roll(d.C,n)
d['v20']=roll(d.V,20); d['v20p']=d.groupby('Code',sort=False).v20.shift(); d['amt20']=roll(d.Amount,20)
hh=lambda n:roll(d.H,n,'max'); ll=lambda n:roll(d.L,n,'min')
ten=(hh(9)+ll(9))/2; kij=(hh(26)+ll(26))/2; sa=(ten+kij)/2; sb=(hh(52)+ll(52))/2
d['sa']=sa.groupby(d.Code,sort=False).shift(25); d['sb']=sb.groupby(d.Code,sort=False).shift(25); d['kij']=kij
d['l20']=ll(20); d['h250']=roll(d.H,250,'max',120)
d['bar']=g.cumcount()
d['ok']=(d.amt20>=1e9)&(d.Close>=1000)&(d.bar>=130)
code=d.Code.astype('category').cat.codes.values; st=np.r_[0,np.flatnonzero(np.diff(code))+1,len(d)]
O,H,L,C=[d[x].values for x in 'OHLC']; C0=.0035
@nb.njit(parallel=True)
def fwd(st,O,H,L,C,l20):
    n=len(O); f20=np.full(n,np.nan);f60=np.full(n,np.nan);x3=np.full(n,np.nan);x1=np.full(n,np.nan)
    for s in nb.prange(len(st)-1):
        a,b=st[s],st[s+1]
        for t in range(a,b-1):
            e=O[t+1]
            if H[t+1]==L[t+1] and C[t+1]>C[t]*1.14: continue   # 상한가 잠김: 매수 불가
            f20[t]=C[min(t+20,b-1)]/e-1; f60[t]=C[min(t+60,b-1)]/e-1
            x3[t]=ex(O,H,L,C,t,b,e*.92,1,.15,.12,120); x1[t]=ex(O,H,L,C,t,b,l20[t],0,.15,.12,120)
    return f20,f60,x3,x1
@nb.njit
def ex(O,H,L,C,t,b,S,intr,arm,tr,mx):
    # S:손절선 intr=1 장중 터치,0 종가이탈->다음날 시가. arm 이상 오르면 고점-tr
    e=O[t+1]; pk=e; last=min(t+mx,b-1)
    for u in range(t+1,last+1):
        if intr and L[u]<=S: return min(O[u],S)/e-1
        if pk>=e*(1+arm):
            q=pk*(1-tr)
            if L[u]<=q: return min(O[u],q)/e-1
        if (not intr) and C[u]<S: return (O[u+1] if u+1<b else C[u])/e-1
        if H[u]>pk: pk=H[u]
    return C[last]/e-1
t0=time.time(); d['f20'],d['f60'],d['x3'],d['x1']=fwd(st,O,H,L,C,d.l20.values); print(time.time()-t0)
d['dt']=d.Date.dt.year*10000+d.Date.dt.month*100+d.Date.dt.day
# 비교군
u=d[d.ok&d.f20.notna()].copy(); k=['dt','mk']
u['sz']=(u.groupby(k).Marcap.rank(pct=True)*2.9999).astype(int); u['vt']=(u.groupby(k).atrp.rank(pct=True)*2.9999).astype(int)
gb=u.groupby(k+['sz','vt'])
for c in ('f20','f60','x3','x1'): d.loc[u.index,'b_'+c]=gb[c].transform('mean')
print('유니버스',len(u),u.Code.nunique()); 
per=lambda y:np.select([y<=2009,y<=2018,y<=2023],['A00-09','B10-18','C19-23'],'D24-26')
u['per']=per(u.Date.dt.year); print(u.groupby('per')[['f20','f60','x3','x1']].mean()*100)
d.drop(columns=['Changes','ChangesRatio','Volume','adj','r']).to_parquet('panel.parquet'); np.save('st.npy',st)
