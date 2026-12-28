# -*- coding: utf-8 -*-
"""바닥 평평 수렴 2~3달+방향 전환에 시장·업종 흐름을 더한 성적. 연구 전용."""
import os; from one_rule_eval import *
E=pd.read_pickle('pe.pkl'); E=E[(E.brk==0)&(E.kind==2)&(E.a10>0)&(E.a10p<=0)&(E.p10<0)&(E.vr<1.5)&E.n.between(45,60)].drop_duplicates(['code','d'])[['code','d']]
J=set(zip(E.code,E.d.astype(int))); H=pd.Series([(a,b) in J for a,b in zip(M.code,M.d)],index=M.index)&(M.cap>=3000); print('겹친 신호',H.sum())
for e in('xt','xs','x60'):
    print('##',e)
    for t,x in (('수렴만',H),('시장 위',H&MKT),('시장 위·업종20 상위',H&MKT&(M.q_r20>=2/3)),('시장 위·업종20 중하위',H&MKT&(M.q_r20<2/3)),('시장 위·업종60 상위',H&MKT&(M.q_r60>=2/3)),('시장 위·업종60 상위 절반',H&MKT&(M.q_r60>=.5)),('시장 위·업종60 하위 절반',H&MKT&(M.q_r60<.5)),('시장 아래·업종60 상위 절반',H&~MKT&(M.q_r60>=.5)),('시장 아래·업종60 하위 절반',H&~MKT&(M.q_r60<.5))): row(t,x,e)
