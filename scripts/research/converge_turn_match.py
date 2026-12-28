# -*- coding: utf-8 -*-
"""연구식과 검색기 함수 대조 + 검색기 관문 최종 성적(KOSPI 60일선 구분). 연구 전용."""
import pandas as pd,numpy as np,json,os,contextlib,io,sys
with contextlib.redirect_stdout(io.StringIO()): exec(open('period_energy_gate.py',encoding='utf-8').read())
J=pd.read_csv('/dev/shm/ct_js.csv',names=['code','d','n'],dtype={'code':str}); CAPX=json.load(open(os.path.expanduser('~/lab5y/cap_20261224.json')))['data']
Z=X[X.amt>=10]; a=set(zip(Z.code,Z.d,Z.n)); b=set(zip(J.code,J.d,J.n)); print('연구',len(a),'검색기',len(b),'같음',len(a&b)); print('연구만',sorted(a-b)[:12],'검색기만',sorted(b-a)[:12])
F=Z[(Z.cap>=3000)&np.array([(c,d,n) in b for c,d,n in zip(Z.code,Z.d,Z.n)])]; print('관문 뒤',len(F)); g=r('최종',F)
def kc(p):
    v=json.load(open(os.path.expanduser('~/lab5y/'+p))); v=v['rows'] if isinstance(v,dict) else v
    return pd.Series({int(str(q['date'] if isinstance(q,dict) else q[0]).replace('-','')):float(q['close'] if isinstance(q,dict) else q[4]) for q in v})
s=pd.concat([kc('kospi_naver.json'),kc('kospi.json')]); s=s[~s.index.duplicated()].sort_index(); up=(s>s.rolling(60).mean()); print('KOSPI',s.index[0],s.index[-1])
r('KOSPI 60일선 위',F[F.d.map(up)==True]); r('KOSPI 60일선 아래',F[F.d.map(up)==False])
y=g.groupby(g.d//10000).tr.agg(['size','mean']); y['mean']=y['mean']*100-.35; print(y.round(1).T.to_string()); print('최근 신호',J[J.d>=20261001].merge(Z[['code','d','cap','amt']],how='left').tail(15).to_string())

for c,d,n in sorted(b-a):
    q=[x for x in json.load(open(os.path.expanduser('~/lab5y/cache/%s.json'%c)))['px'] if float(x[1] or 0)>0 and float(x[3] or 0)>0 and float(x[5] or 0)>0]; i=[int(x[0]) for x in q].index(d); print(c,d,'봉번호',i,'시총자료',CAPX.get(c),'당일 %.1f%%'%((float(q[i][4])/float(q[i-1][4])-1)*100))
