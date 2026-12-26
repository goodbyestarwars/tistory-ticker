# -*- coding: utf-8 -*-
"""아침 단타 검증(5년 일봉): 갭 2~3% 시가 매수, +2.5% 익절, 10일 보유. 시가 뒤 고가·저가만 쓰고 같은 날 겹치면 손절 우선. 비용 0.35%."""
import glob, json, os, numpy as np
from multiprocessing import Pool
def one(f):
    p=np.array([r[:6] for r in json.load(open(f))['px'] if r[5] and r[1]>0 and r[4]>0],float); out=[]
    if len(p)<150: return out
    d,o,h,l,c,v=p.T; r=np.append(0,c[1:]/c[:-1]-1); cs=np.append(0,np.cumsum(c)); a=np.append(0,np.cumsum(c*v))
    for i in range(121,len(p)-10):
        g=o[i]/c[i-1]-1
        if c[i-1]<1000 or (a[i]-a[i-20])/20<1e9 or np.abs(r[i-10:i+10]).max()>.31: continue
        G=.02<=g<=.03; like=G and o[i]>(cs[i]-cs[i-20])/20 and r[i-10:i].max()>=.07; br=g>=.02 and c[i-1]<(cs[i]-cs[i-120])/120<o[i]
        if not(G or br): continue
        res=[]
        for S in (9,.05,.08):
            x=None
            for j in range(i,i+10):
                if l[j]<=o[i]*(1-S): x=(min(o[j],o[i]*(1-S)))/o[i]-1; break
                if h[j]>=o[i]*1.025: x=max(o[j]/o[i]-1,.025) if j>i else .025; break
            res.append((c[i+9]/o[i]-1 if x is None else x)-.0035)
        out.append((d[i]//10000,G,like,br,*res))
    return out
if __name__=='__main__':
    with Pool(4) as P: X=np.array([x for y in P.imap_unordered(one,glob.glob(os.path.expanduser('~/lab5y/cache/*.json')),16) for x in y])
    for n,k in (('갭2~3%',1),('갭2~3+20일선위+최근급등',2),('120일선 갭돌파',3)):
        for y in (0,2021,2022,2023,2024,2025,2026):
            m=(X[:,k]>0)&((X[:,0]==y)|(y==0)); q=X[m]
            print(n,y or '전체',len(q),' / '.join('%s 승률%.1f 평균%.2f'%(s,(q[:,4+a]>0).mean()*100,q[:,4+a].mean()*100) for a,s in enumerate(('손절없음','-5%','-8%'))))
