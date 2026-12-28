# -*- coding: utf-8 -*-
"""운영 모듈(theme_rotation_scan.select)을 과거 날짜에 그대로 돌려 연구 결과와 대조한다. 지난 날 값은 운영 일봉 DB(읽기 전용), 당일 값은 15:30까지의 1분봉이다.
사용: python theme_rotation_replay.py <운영 DB> <cloud-vm 폴더> <업종 json> [이름]. 연구 전용."""
import json,sqlite3,sys,numpy as np,pandas as pd
sys.path.insert(0,sys.argv[2]); import theme_rotation_scan as T
CO=.35; CUT=20260617; SUB=json.load(open(sys.argv[3],encoding='utf-8')); c=sqlite3.connect('file:%s?mode=ro'%sys.argv[1],uri=True)
A=pd.read_pickle('cb_min.pkl')[['code','d','e','chg','amt','pos','hi250']]; A['d']=A.d.astype(int); G={d:g.set_index('code') for d,g in A.groupby('d')}
D=pd.read_sql("select code,date,close,volume,high,low from daily_prices where date>='2025-10-15'",c); D['d']=D.date.str.replace('-','').astype(int); D=D[D.code.str.endswith('0')&(D.volume>0)&(D.close>0)]
n=D.groupby('d').code.size(); days=sorted(n[n>=1000].index); D=D[D.d.isin(days)]; P=D.pivot(index='d',columns='code',values='close'); V=(D.assign(v=D.close*D.volume)).pivot(index='d',columns='code',values='v').fillna(0); C=list(P.columns); R=P.values/np.roll(P.values,1,0)-1; R[0]=np.nan; R[np.abs(R)>.31]=np.nan; out=[]; ses=0
for i,d in enumerate(days):
    if i<21 or d not in G: continue
    ses+=1; val=V.values[i-20:i].mean(0); u=np.argsort(-val,kind='stable')[:T.UNIVERSE]; codes=[C[j] for j in u]; past=[{C[j]:R[k,j] for j in u if R[k,j]==R[k,j]} for k in range(i-20,i)]; g=G[d]; rows={}
    for j in u:
        k=C[j]
        if k in g.index:
            r=g.loc[k]; rows[k]=dict(chg=float(r.chg),amount=float(r.amt)*1e8,price=1+float(r.hi250),high=1+float(r.hi250),low=0,high250=1.0); rows[k]['low']=0; rows[k]['pos']=float(r.pos)
        elif R[i,j]==R[i,j]: rows[k]=dict(chg=float(R[i,j]),amount=0,price=1,high=1,low=0,high250=None)
    # 고가 쪽 마감 판정은 1분봉 pos를 쓰도록 가격 자리를 맞춘다
    for r in rows.values():
        if 'pos' in r: p=r.pop('pos'); r['low']=0.0; r['high']=r['price']/max(p,1e-6) if p<=T.CLOSE_POS else r['price']
    picks,th,m=T.select(rows,past,SUB); out+= [dict(code=p['code'],d=d,rank=p['rank'],sec=p['sector'],ages=th[p['sector']]['lastStrongDaysAgo']) for p in picks]
Q=pd.DataFrame(out); print(sys.argv[4:],'거래일',ses,'후보',len(Q),'후보 있는 날',Q.d.nunique(),'하루 중간',Q.groupby('d').size().median(),'최대',Q.groupby('d').size().max())
F=pd.read_pickle('cb_path.pkl'); F=F[F.w==.03]; X=Q.merge(F,on=['code','d']); O=F.merge(Q[['code','d']],on=['code','d'],how='left',indicator=True)
def rep(t,x):
    if len(x)<5: print(t,len(x)); return
    s='%-16s 체결%3d 날%3d'%(t,len(x),x.d.nunique())
    for k,nm in (('o1','시가'),('T7','규칙')):
        v=x.groupby('d')[k].mean()*100-CO; w=x[k].dropna()*100-CO; s+=' | %s 날평균 %+.2f(앞%+.2f 뒤%+.2f) 건평균 %+.2f 이김 %.0f%% 상위3건뺌 %+.2f'%(nm,v.mean(),v[v.index<CUT].mean(),v[v.index>=CUT].mean(),w.mean(),(w>0).mean()*100,w.sort_values()[:-3].mean())
    print(s)
rep('전체',X); rep('업종 1등',X[X['rank']==1]); rep('업종 1~2등',X[X['rank']<=2]); rep('나머지(안 뽑힘)',O[O._merge=='left_only']); Q.to_pickle('rot_%s.pkl'%(sys.argv[4] if len(sys.argv)>4 else 'x'))
