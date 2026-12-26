# -*- coding: utf-8 -*-
"""남은 후보(저점 상승이 가장 오래 이어진 1종목) 흔들어 보기: 꺾임 기준·보유 중복 제외·거래량/수급 추가·10칸 계좌."""
import shape_one_study as S, numpy as np, glob, os, inspect
from multiprocessing import Pool
def run(a):
    f,K=a; src=S.feats
    g=S.__dict__['feats']; S.feats=lambda o,h,l,c,v,am,_:g(o,h,l,c,v,am,K)
    try: return S.one(f)
    finally: S.feats=src
fs=glob.glob(os.path.expanduser('~/lab5y/cache/*.json')); S.one(fs[0])
for K in (2.,2.5,3.,3.5):
    with Pool(4) as P: X=np.array([x for y in P.imap_unordered(run,[(f,K) for f in fs],16) for x in y])
    d,code,span,vr,fl=X[:,0],X[:,1],X[:,8],X[:,10],X[:,11]; R=X[:,20:]; days=np.unique(d); pos={x:i for i,x in enumerate(days)}
    for nm,m in (('모양만',span>0),('+거래량1.5배',vr>=1.5),('+거래량1.5배+수급',(vr>=1.5)&(fl>0)),('+거래량2배+수급+양봉',(vr>=2)&(fl>0)&(X[:,13]>0))):
        i=np.where(m)[0]; i=i[np.lexsort((-span[i],d[i]))]; last={}; seen=set(); pick=[]
        for j in i:
            if d[j] in seen: continue
            p=pos[d[j]]
            if p-last.get(code[j],-99)<20: continue
            last[code[j]]=p; seen.add(d[j]); pick.append(j)
        pick=np.array(pick); r=R[pick,6]; y=d[pick]//10000; A=y<2024
        # 10칸: 빈 칸이 있을 때만, 20거래일 점유로 단순화
        slots=[-1]*10; eq=1.
        for j,x in zip(pick,r):
            p=pos[d[j]]; k=[q for q in range(10) if slots[q]<=p]
            if k: slots[k[0]]=p+20; eq*=1+x/10
        print('K%.1f %s n%d | %.2f / %.2f 승률%d/%d |'%(K,nm,len(pick),r[A].mean()*100,r[~A].mean()*100,(r[A]>0).mean()*100,(r[~A]>0).mean()*100),' '.join('%d:%.1f'%(q,r[y==q].mean()*100) for q in np.unique(y)),'| 10칸 약 %.2f배'%eq,'종목수',len(set(code[pick])))
