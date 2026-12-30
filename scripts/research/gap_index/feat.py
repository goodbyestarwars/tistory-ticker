# 틈 지수 연구(2026-12-31). 실행 순서와 결과: docs/stock-search/studies/GAP_INDEX_STUDY_2026-12-31.md
import pandas as pd,numpy as np
d=pd.read_parquet('panel.parquet'); g=lambda s:s.groupby(d.Code,sort=False)
roll=lambda s,n,fn='mean':getattr(g(s).rolling(n,min_periods=int(n*.8)),fn)().reset_index(level=0,drop=True)
O,H,L,C,V=d.O,d.H,d.L,d.C,d.V; pc=g(C).shift(); rg=(H-L).replace(0,np.nan)
r=np.log(C/pc); on=np.log(O/pc); it=np.log(C/O)
F={}
F['낮힘20']=roll(it,20,'sum'); F['낮힘60']=roll(it,60,'sum'); F['밤힘20']=roll(on,20,'sum'); F['밤힘60']=roll(on,60,'sum')
F['최대급등20']=roll(r,20,'max'); F['최대급락20']=roll(r,20,'min')
F['변동폭']=d.atrp; F['조용함10/60']=roll((H-L)/C,10)/roll((H-L)/C,60)
F['윗꼬리20']=roll((H-np.maximum(O,C))/rg,20); F['아랫꼬리20']=roll((np.minimum(O,C)-L)/rg,20); F['종가위치20']=roll((C-L)/rg,20)
p20=g(d.l20).shift(); F['바닥되찾기60']=roll(((L<p20)&(C>=p20)).astype(float),60,'sum'); F['바닥깨짐60']=roll((C<p20).astype(float),60,'sum')
F['거래량방향20']=roll(V*np.sign(r).fillna(0),20,'sum')/roll(V,20,'sum'); F['거래마름5/60']=roll(V,5)/roll(V,60)
F['회전20']=d.amt20/d.Marcap
F['수익5']=C/g(C).shift(5)-1; F['수익20']=C/g(C).shift(20)-1; F['수익120']=g(C).shift(20)/g(C).shift(120)-1
F['1년고점거리']=C/d.h250-1; F['20일선거리']=C/d.m20-1; F['60일선거리']=C/d.m60-1; F['224일선거리']=C/d.m224-1
F['60일선기울기']=d.m60/g(d.m60).shift(20)-1; F['224일선기울기']=d.m224/g(d.m224).shift(20)-1
F['정배열']=(d.m20>d.m60)*1.+(d.m60>d.m112)+(d.m112>d.m224)
top=np.maximum(d.sa,d.sb);bot=np.minimum(d.sa,d.sb); F['구름위치']=np.where(C>top,1.,np.where(C<bot,-1.,0)); F['구름거리']=C/top-1; F['구름두께']=(top-bot)/C
F['바닥거리']=C/d.l20-1; l60=roll(L,60,'min'); F['60바닥거리']=C/l60-1
b=(V>=3*d.v20p)&(((H-np.maximum(O,C))/rg>=.4)|(C>=pc*1.07)); F['매집봉60']=roll(b.astype(float),60,'sum')
F['길이효율60']=(np.log(C/g(C).shift(60)))/roll(r.abs(),60,'sum')
idxr=np.log(d.idx/g(d.idx).shift()); F['하락일버팀60']=roll((r-idxr).where(idxr<-.005),60,'mean') if False else g((r-idxr).where(idxr<-.005)).rolling(60,min_periods=8).mean().reset_index(level=0,drop=True)
X=pd.DataFrame({k:np.asarray(v,dtype='float32') for k,v in F.items()},index=d.index).replace([np.inf,-np.inf],np.nan); X.to_parquet('feat.parquet')
u=d.ok&d.f20.notna()&(d.dt<=20260911)
days=np.sort(d.dt[u].unique())[::5]; m=u&d.dt.isin(days); Y=d[m]; Z=X[m]; k=Y.dt*10+Y.mk
y=np.select([Y.dt<2010e4,Y.dt<2019e4,Y.dt<2024e4],['A','B','C'],'D'); res=[]
ry={c:(Y[c]-Y['b_'+c]).groupby(k).rank(pct=True) for c in('f20','f60')}
for c in Z:
    x=Z[c].groupby(k).rank(pct=True); row={'재료':c}
    for h in ry:
        t=pd.DataFrame({'x':x,'y':ry[h],'k':k,'p':y}).dropna(); ic=t.groupby(['p','k'])[['x','y']].corr().iloc[0::2,1].droplevel(2)
        for p,v in ic.groupby('p'): row[f'{h}_{p}']=v.mean()*100
        row[h+'_tB']=ic['B'].mean()/ic['B'].std()*len(ic['B'])**.5
    res.append(row)
res=pd.DataFrame(res).set_index('재료').round(1); res.to_pickle('ic.pkl'); print(res.sort_values('f60_B').to_string())
