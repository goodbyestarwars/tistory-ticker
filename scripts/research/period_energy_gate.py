# -*- coding: utf-8 -*-
"""수렴 2~3달 각도 전환: 검색기 관문(시총·거래대금·가격), KOSPI 60일선별 성적. 연구 전용."""
import numpy as np,pandas as pd,contextlib,io,json,os
with contextlib.redirect_stdout(io.StringIO()): exec(open('period_energy_eval.py',encoding='utf-8').read())
X=E[(E.brk==0)&(E.kind==2)&(E.a10>0)&(E.a10p<=0)&(E.p10<0)&(E.vr<1.5)&E.n.between(45,60)].copy()
print('시총 단위 분위',X.cap.quantile([.1,.5,.9]).round(0).tolist(),'거래대금(억)',X.amt.quantile([.1,.5,.9]).round(0).tolist())
import glob
def r(t,x):
    x=one(x).dropna(subset=['tr']); a,b=x[x.d<CUT],x[x.d>=CUT]
    if len(x)<10: print(t,'적음',len(x)); return x
    v=x.tr.sort_values()*100-CO; f=lambda w:'%+.1f'%(w.tr.mean()*100-CO) if len(w) else '-'
    w=v[v>0]; l=v[v<=0]
    print('%-30s %d/%d 앞 %s 뒤 %s 전체 %+.1f 이김 %.0f%% 이길때 %+.1f 질때 %+.1f 가운데 %+.1f 상위5건뺌 %+.1f 10건뺌 %+.1f 비교군차 %+.1f'%(t,len(a),len(b),f(a),f(b),v.mean(),(v>0).mean()*100,w.mean(),l.mean(),v.median(),v[:-5].mean(),v[:-10].mean(),(x.tr-x.b_tr).mean()*100)); return x
r('연구 기준(5억)',X)
for am in (10,20,30): r('거래대금 %d억'%am,X[X.amt>=am])
u=1e8 if X.cap.median()>1e8 else 1
for cp in (1000,3000): r('시총 %d억'%cp,X[X.cap/u>=cp])
G=X[(X.amt>=30)&(X.cap/u>=3000)]; g=r('관문 전부',G)
print(g.groupby(g.d//10000).tr.agg(['size','mean']).round(3).T.to_string()); g[['code','d','n','tr']].to_csv('ct_gate.csv',index=False)
print('--- 시총 3000억 고정')
for am in (5,10,15,20): g=r('  거래대금 %d억'%am,X[(X.amt>=am)&(X.cap>=3000)])
K=json.load(open(P+'kospi.json')) if 'P' in globals() else json.load(open(os.path.expanduser('~/lab5y/kospi.json')))
print(type(K),str(K)[:200])
