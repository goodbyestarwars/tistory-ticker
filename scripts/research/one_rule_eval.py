# -*- coding: utf-8 -*-
"""단 하나의 기준: 미리 고정한 기본 규칙 + 부분 빼 보기 + 정의 바꿔 보기. 비용 0.35%. 연구 전용."""
import numpy as np,pandas as pd
CO=.35; CUT=20240401; M=pd.read_pickle('one.pkl'); M=M[M.amt>=10]
def one(x,gap=20):
    x=x.sort_values(['code','i']); k=[]; p=None; q=0
    for j,c,i in zip(x.index,x.code,x.i):
        if c!=p or i-q>=gap: k.append(j); p,q=c,i
    return x.loc[k]
def row(t,m,e='x20'):
    x=one(M[m]).dropna(subset=[e]); a,b=x[x.d<CUT],x[x.d>=CUT]
    if min(len(a),len(b))<15: print('%-34s 적음 %d/%d'%(t,len(a),len(b))); return x
    f=lambda w:w[e].mean()*100-CO; dm=lambda w:w.groupby('d')[e].mean().mean()*100-CO; z=lambda w:(w[e]-w['b_'+e]).mean()*100; v=np.sort(x[e].values)*100-CO
    print('%-34s %5d/%5d 건평균 %+.1f/%+.1f 날짜평균 %+.1f/%+.1f 비교군차 %+.1f/%+.1f 이김 %.0f%% 이길때 %+.1f 질때 %+.1f 상위5%%뺌 %+.1f'%(t,len(a),len(b),f(a),f(b),dm(a),dm(b),z(a),z(b),(v>0).mean()*100,v[v>0].mean(),v[v<=0].mean(),v[:-max(1,len(v)//20)].mean())); return x
MKT=M.k60.fillna(False).astype(bool); SEC=M.q_r20>=2/3; REST=M.w60<=.30; QUIET=(M.vr<1.5)&(M.burst==0); TURN=(M.a10>0)&(M.a10p<=0)&(M.p10<=0)
if __name__=='__main__':
    ALL=MKT&SEC&REST&QUIET&TURN
    pd.set_option("display.width",250)
    print('## 기본 규칙과 부분 빼 보기'); X=row('전체(미리 고정)',ALL)
    row('시장 흐름 뺌',SEC&REST&QUIET&TURN); row('업종 흐름 뺌',MKT&REST&QUIET&TURN); row('쉼 뺌',MKT&SEC&QUIET&TURN); row('조용 뺌',MKT&SEC&REST&TURN); row('방향 전환 뺌',MKT&SEC&REST&QUIET); row('흐름 둘 다 뺌',REST&QUIET&TURN); row('흐름만(시장+업종)',MKT&SEC); row('아무 종목 아무 날',M.d>0)
    print('## 흐름 네 칸(나머지는 같음)'); C=REST&QUIET&TURN
    for a,x in (('시장 위',MKT),('시장 아래',~MKT)):
        for b,y in (('업종 상위',M.q_r20>=2/3),('업종 중간',M.q_r20.between(1/3,2/3)),('업종 하위',M.q_r20<1/3)): row('%s·%s'%(a,b),x&y&C)
    print('## 매도 바꿔 보기')
    for e,t in (('x20','20일선 이탈'),('x60','60일선 이탈'),('xs','20일 기울기 꺾임'),('xt','+15%뒤 고점-12%'),('xl','10일 저점 손절+20일선')): row(t,ALL,e)
    print('## 시장 정의'); B=SEC&C
    for t,x in (('코스피>20일선',M.k20==True),('코스피 20일 기울기+',M.ks>0),('60일선 위+기울기+',MKT&(M.ks>0)),('당일 급락(-1표준편차) 아님',M.kd>-1),('60일선 위+당일 급락 아님',MKT&(M.kd>-1))): row(t,x&B)
    print('## 업종 정의'); B=MKT&C
    for t,x in (('업종 60일 상위 1/3',M.q_r60>=2/3),('업종 10일 각도 상위 1/3',M.q_a10>=2/3),('업종 60일선 위 비율 60%↑',M.s_u60>=.6),('업종 20일 상위 10%',M.q_r20>=.9),('업종 60일 조용·20일 상위(새로 도는)',(M.q_r60<.5)&(M.q_r20>=2/3)),('업종 당일 +1%↑',M.s_chg>=.01)): row(t,x&B)
    print('## 쉼 정의'); B=MKT&SEC&QUIET&TURN
    for t,x in (('60일 폭 20%',M.w60<=.2),('120일 폭 40%',M.w120<=.4),('변동 줄어듦(20/120<.8)',M.sq<.8),('60일 폭 30% + 고점 -20% 안',REST&(M.hi>-.2)),('60일 폭 30% + 고점 -30% 아래',REST&(M.hi<-.3))): row(t,x&B)
    print('## 해마다(전체)'); print(X.assign(y=X.d//10000).groupby('y').x20.agg(['size','mean']).assign(mean=lambda z:z['mean']*100-CO).round(1).T.to_string()); print('보유일 가운데',X.days.median(),'하루 신호 수',X.groupby('d').size().describe()[['mean','max']].round(1).tolist())
