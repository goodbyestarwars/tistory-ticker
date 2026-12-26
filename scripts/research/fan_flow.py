"""부챗살 신호를 차트 흐름으로 거르면 나아지는지. 2023년 4월 하한가 8종목 제외. 연구 전용. 사용: <패널> <d1> <flow_*.txt 폴더>"""
import sys,numpy as np
A=sys.argv; s=open('fan_leader_account.py',encoding='utf-8').read(); exec(s[:s.index("print('기간'")])
SG={'004690','003380','016710','003100','004360','032190','017390','030210'}; FL={}
for w in range(4):
    for l in open('%s/flow_%d.txt'%(A[3],w)):
        p=l.split(); FL[p[0]]=dict(x.split(':') for x in p[1:])
f=np.array([FL.get(L.codes[L.sid[k]],{}).get(str(int(L.date[k])),'없음') for k in q]); ok=np.array([L.codes[L.sid[k]] not in SG for k in q]); y=L.date[q]; R=(r[q]-.007)*100
for k in sorted(set(f),key=lambda k:-(f==k).sum()):
    m1=(f==k)&ok&(y<20240101); m2=(f==k)&ok&(y>=20240101)
    if m1.sum()+m2.sum()>=60: print('%-15s 앞 %d %+.2f%% 승%.0f | 뒤 %d %+.2f%% 승%.0f'%(k,m1.sum(),R[m1].mean(),(R[m1]>0).mean()*100,m2.sum(),R[m2].mean(),(R[m2]>0).mean()*100))
w=R[ok&(R>0)]; z=R[ok&(R<=0)]; print('전체 승 %.0f%% 이길때 %+.1f 질때 %.1f 손익비 %.1f'%(len(w)/ok.sum()*100,w.mean(),z.mean(),-w.mean()/z.mean()))
bad={int(k) for k,o in zip(q,ok) if not o}
def ac(n,keep):
    sk=bad|{int(k) for k,v in zip(q,f) if not keep(v)}; line(n,*run(10,.007,'rank',skip=sk)); print('   무작위',np.round([run(10,.007,'rand',i,skip=sk)[0][-1] for i in range(5)],2))
ac('8종목만 뺌',lambda v:True); ac('상승지속만',lambda v:v=='uptrend'); ac('상승지속·재개·형성',lambda v:v in('uptrend','uptrend_resume','up_forming')); ac('고점횡보·혼조 제외',lambda v:v not in('topping','mixed','range','compression'))
eq,tr=run(10,.007,'rank',skip=bad); x=np.array([t[0] for t in tr]); print('계좌 매매 손익비 %.1f'%(x[x>0].mean()/-x[x<=0].mean()),'이길때 %+.1f 질때 %.1f'%(x[x>0].mean()*100,x[x<=0].mean()*100))
