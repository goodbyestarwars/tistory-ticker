"""ETF·우선주와 2023년 4월 하한가 사태 8종목을 뺀 재확인. 연구 전용."""
import json,os,re,sys,numpy as np,pandas as pd
import flow_account as F
from multiprocessing import Pool
D=F.D; N=json.load(open('names.json')); nm=D.code.map(N); stock=nm.notna()&~nm.fillna('').str.contains('스팩')&D.code.str.endswith('0')
SG={'004690','003380','016710','003100','004360','032190','017390','030210'}; ok=stock&~D.code.isin(SG); UP=F.UP
B,A=F.B,F.A; V={'ETF만 뺌':stock&B&A&D.to.isin(UP),'둘 다 뺌':ok&B&A&D.to.isin(UP),'둘 다 뺌·형성':ok&B&A&(D.to=='up_forming'),'둘 다 뺌·지속':ok&B&A&(D.to=='uptrend'),'흔들림<3%':ok&B&(D.atr<.03)&D.to.isin(UP),'흔들림<4%':ok&B&(D.atr<.04)&D.to.isin(UP),'30억↑':ok&B&A&D.to.isin(UP)&(D.amt>=3e9),'흐름무관':ok&B&A,'큰흐름상승만':ok&B}
def job(a):
    k,x,rank=a; q=D[V[k]]; 
    q=q.assign(rr=q['r_'+x],nn=q['n_'+x])[['code','ed','rr','nn','amt','dhi']]; return a,[F.sim(q,x,s,F.PX,rank=rank) for s in ((0,) if rank else range(5))]
if __name__=='__main__':
    need=sorted(set(D.code[V['흔들림<4%']|V['흐름무관']|V['ETF만 뺌']])); 
    with Pool(4) as p: F.PX=dict(p.map(F.px,need,32))
    J=[('ETF만 뺌','8_tr15',None),('ETF만 뺌','8_tr25',None)]+[('둘 다 뺌',x,None) for x in ('8_tr15','8_tr25','12_tr15','12_tr25','5_tr15','8_ma60','8_r3')]+[(k,'8_tr15',None) for k in ('둘 다 뺌·형성','둘 다 뺌·지속','흔들림<3%','흔들림<4%','30억↑','흐름무관')]+[('둘 다 뺌',x,'amt') for x in ('8_tr15','8_tr25','12_tr15')]
    if len(sys.argv)>1: J=J[int(sys.argv[1])::2]
    with Pool(2) as p: O=p.map(job,J,1)
    for (v,x,r),o in O:
        m=np.array([z[0] for z in o]); g=o[int(np.argsort(m)[len(m)//2])]; print('%-10s %-8s %-4s 계좌 %.2f배(%.2f~%.2f) 낙폭%.0f%% 연%s 매매%d 승%.0f%% 회당%+.1f%% 손익비%.1f'%(v,x,r or '무작위',g[0],m.min(),m.max(),g[1],g[2],g[3],g[4],g[5],g[6]))
    if sys.argv[1:]==['0']:
        for v in V: q=D[V[v]]; print('신호평균 8_tr15',v,len(q),(q['r_8_tr15'].groupby(q.y).mean()*100).round(1).tolist(),'| 12_tr25',(q['r_12_tr25'].groupby(q.y).mean()*100).round(1).tolist())
