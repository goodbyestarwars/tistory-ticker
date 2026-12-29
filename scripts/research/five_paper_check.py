# -*- coding: utf-8 -*-
"""운영 모의 계좌(paper_account.advance)를 5년 부챗살 신호(시총 3,000억 관문)로 돌려 약세장 3칸 전후를 비교한다. 운영 파일·DB는 쓰지 않는다.
사용: python five_paper_check.py <cloud-vm 폴더>"""
import bisect,sys
from five_lib import *
sys.path.insert(0,sys.argv[1]); import paper_account as pa
iso=lambda d:'%s-%s-%s'%(str(d)[:4],str(d)[4:6],str(d)[6:]); X=pd.read_pickle('five.pkl'); X=X[X.s=='fan']; by={}; C={}
for r in X.sort_values('rank',ascending=False).itertuples(): by.setdefault(iso(r.d),[]).append(dict(code=r.code,name=NM[r.code],date=iso(r.d)))
def bo(k,d):
    if k not in C: D,a=bars(k); C[k]=([dict(date=iso(q),open=v[0],high=v[1],low=v[2],close=v[3],volume=1) for q,v in zip(D,a)],[iso(q) for q in D])
    b,i=C[k]; return b[:bisect.bisect_right(i,d)]
def run(j):
    key,w,lo,hi=j; cal=[iso(d) for d in DAYS if lo<=d<=hi]; cfg=dict(pa.ACCOUNTS[key],startDate=cal[0],weakSlots=w); s=pa.new_state(cfg); pa.advance(s,cfg,cal,lambda d:by.get(d,[]),bo,{iso(d):bool(v) for d,v in UP.items()}); return j,pa.summarize(s)
if __name__=='__main__':
    from multiprocessing import Pool
    J=[(k,w,lo,hi) for k in('fanLeader','fanLeaderMa20') for lo,hi in((20210104,20261118),(20210104,20240331),(20240401,20261118)) for w in(None,3)]
    with Pool(3) as p:
        for (k,w,lo,hi),s in p.imap(run,J): print(k,lo,hi,'약할 때',w or 10,'칸: %.2f배 낙폭 %.0f%% %d건 평균 %+.2f%% 승률 %.0f%% 연속손절 %d'%(s['value']/1e7,s['maxDrawdownPct'],s['closed'],s['avgPct'],s['winPct'],s['maxLossStreak']))
