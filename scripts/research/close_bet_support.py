# -*- coding: utf-8 -*-
"""사용자 그림(지수 하락에도 지지선 유지 / 깨도 1~2봉 안 종가 회복 + 테마 동반)을 애프터장 종가 -q% 지정가 매수(cb_dip.pkl)에 붙여 본다. 연구 전용.
지지선은 신호일 6~25거래일 전 저가 최저(미리 정해진 선). 비용 0.35%는 cb_dip 값에 이미 빠져 있음."""
import json,os,numpy as np,pandas as pd
CUT=20260617; D='/var/lib/minute_lab/data/'
X=pd.read_pickle('cb_dip.pkl'); C=X[(X.ctl==0)&(X.mkt>-.015)&(X.chg<.285)].copy()
A=pd.read_pickle('cb_min.pkl')[['code','d','chg','ind']]; A['d']=A.d.astype(int)
A['mkt']=A.groupby('d').chg.transform('mean'); g=A.groupby(['d','ind']).chg
A['sec']=g.transform('mean')-A.mkt; A['secn']=g.transform('size'); A['secup']=A.groupby(['d','ind']).chg.transform(lambda s:(s>=.05).sum())
P=os.path.expanduser('~/lab5y/'); K={int(str(r['date']).replace('-','')):float(r['close']) for r in json.load(open(P+'kospi_naver.json'))['rows']}
K.update({int(a):b for a,b in json.load(open(os.path.expanduser('~/research/kospi_ext.json'))).items()}); K=pd.Series(K).sort_index(); KR=K.pct_change()
def daily(code):
    x=pd.read_csv(D+code+'.csv.gz'); x=x[(x.close>0)&(x.time>=900)&(x.time<=1530)]
    return x.groupby('date').agg(o=('open','first'),h=('high','max'),l=('low','min'),c=('close','last')).sort_index()
F={}
for code in sorted(set(C.code)):
    try: b=daily(code)
    except FileNotFoundError: continue
    idx=list(b.index.astype(int))
    for d in set(C[C.code==code].d):
        if d not in idx: continue
        i=idx.index(d)
        if i<25: continue
        S=b.l.iloc[i-25:i-5].min(); w=b.iloc[i-5:i+1]
        below=(w.c<S).astype(int).values
        run=0;mx=0
        for v in below[:-1]: run=run+1 if v else 0; mx=max(mx,run)
        held=bool(w.l.min()>=S*0.99)
        recov=bool(below[:-1].any() and below[-1]==0 and mx<=2 and below[-2:-1].sum()<=2)
        days=[int(t) for t in w.index]; kr=[KR.get(t,np.nan) for t in days]
        drop=bool(np.nanmin(kr)<=-.015) if len(kr) else False
        F[(code,d)]=dict(held=held,recov=recov,kdrop=drop,dist=b.c.iloc[i]/S-1)
Fd=pd.DataFrame([dict(code=k[0],d=k[1],**v) for k,v in F.items()])
C=C.merge(Fd,on=['code','d'],how='left').merge(A[['code','d','sec','secn','secup']],on=['code','d'],how='left')
C['has']=C.held.notna()
for k in ('held','recov','kdrop'): C[k]=C[k].fillna(False).astype(bool)
C['theme']=(C.sec>=.02)&(C.secn>=3)&(C.secup>=2)
C['pat']=C.kdrop&(C.held|C.recov)
def rep(t,g,col='9시 시가'):
    if len(g)<5: print('  %-34s %3d건'%(t,len(g))); return
    f=g.d<CUT; dm=g.groupby('d')[col].mean(); y=np.sort(g[col].values)
    print('  %-34s %3d건 %3d일 앞 %+5.2f(%2d) 뒤 %+5.2f(%2d) 날평균 %+5.2f 이김 %2.0f%% 상위3뺌 %+5.2f'%(t,len(g),g.d.nunique(),g[col][f].mean() if f.any() else np.nan,f.sum(),g[col][~f].mean() if (~f).any() else np.nan,(~f).sum(),dm.mean(),(y>0).mean()*100,y[:-3].mean() if len(y)>5 else np.nan))
print('특징 붙은 후보',C.has.sum(),'/',len(C))
for q in (.03,.04,.05):
    g=C[(C.q==q)&C.has]; print('\n### 저녁 종가 -%d%% 지정가, 다음 날 9시 시가 매도'%(q*100))
    rep('기존 후보 전체',g); rep('지지선 안 깸(최근 6봉)',g[g.held]); rep('깼다가 1~2봉 안 종가 회복',g[g.recov]); rep('지지 유지 or 회복',g[g.held|g.recov]); rep('지지 깨진 채',g[~(g.held|g.recov)])
    rep('최근 6일 안 코스피 -1.5%% 하루',g[g.kdrop]); rep('그림: 지수 하락 + 지지 유지/회복',g[g.pat]); rep('그림 + 테마 동반',g[g.pat&g.theme]); rep('테마 동반(업종 +2%%p, 3종목↑)',g[g.theme]); rep('지지 유지/회복 + 테마',g[(g.held|g.recov)&g.theme])
    rep('그림, 10시 +5/-5',g[g.pat],'+5/-5 10시')
g=C[(C.q==.05)&C.pat]; print(g[['code','d','chg','held','recov','theme','9시 시가']].round(3).to_string())
