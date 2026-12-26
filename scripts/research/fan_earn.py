"""부챗살 신호를 영업이익 상태로 나눠 보기(2023년 4월 하한가 8종목 제외). 연구 전용."""
import sys,numpy as np; sys.path.insert(0,'/home/ubuntu/odori')
s=open('fan_leader_account.py',encoding='utf-8').read(); exec(s[:s.index("print('기간'")]); from stage_build import grow,SG
EN=json.load(open('/home/ubuntu/lab5y/earn.json')); GC={}
def gg(k):
    c=L.codes[L.sid[k]]
    if c not in GC: a=np.array(sorted({int(x) for x in L.date[L.sid==L.sid[k]]})); GC[c]=(a,grow(EN.get(c),a))
    a,z=GC[c]; return z[np.searchsorted(a,int(L.date[k]))]
Q=np.array([gg(k) for k in q]); R=(r[q]-.007)*100; ok=np.array([L.codes[L.sid[k]] not in SG for k in q]); tt=L.date[q]<20240101
def st(x): w=x[x>0]; l=x[x<=0]; return 'n%d 승%.0f 비%.1f %+.2f%%'%(len(x),len(w)/len(x)*100,w.mean()/-l.mean(),x.mean())
g,g1,op=Q[:,0],Q[:,1],Q[:,3]; M={'전체':np.ones(len(q),bool),'이익 증가':g>0,'이익 가속':(g>0)&(g>g1),'이익 증가·둔화':(g>0)&(g<=g1),'이익 감소':g<=0,'20%↑ 증가':g>=.2,'흑자':op>0,'흑자+증가':(op>0)&(g>0),'실적 없음':np.isnan(g)}
for n,m in M.items():
    if (m&ok&tt).sum()>20: print(n,st(R[m&ok&tt]),'|',st(R[m&ok&~tt]))
bad={int(k) for k,o in zip(q,ok) if not o}
for n in ('전체','이익 증가','이익 가속','20%↑ 증가','흑자','흑자+증가','이익 감소'):
    sk=bad|{int(k) for k,v in zip(q,M[n]) if not v}; line(n,*run(10,.007,'rank',skip=sk)); print('   무작위',np.round([run(10,.007,'rand',i,skip=sk)[0][-1] for i in range(6)],2))
