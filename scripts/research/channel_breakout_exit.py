# 하락 채널 돌파를 실제 매도 규칙(exit_plan.py exit-cb1)으로 다시 계산하고 같은 날 아무 종목과 비교한다. 연구 전용.
import sys,os; sys.path.insert(0,os.getcwd())
import exit_plan as E
from channel_breakout_eval import *
RU=E.CHANNEL_RULES['exit-cb1']; O=[]
for z in cool(G):
    D,a=bars(z['code']); i=z['i']
    if i+1>=len(a) or a[i+1,0]>=a[i,3]*1.29: continue
    w=a[i+1:i+22]; pc=a[i:i+21][:len(w),3]
    if (abs(w[1:,0]/pc[1:]-1)>.305).any(): continue
    B0=[dict(date=str(D[t]),open=a[t,0],high=a[t,1],low=a[t,2],close=a[t,3]) for t in range(i-12,min(len(a),i+23))]
    x=E.simulate(B0,12,RU)
    if x['status']=='closed': O.append((int(z['d']),(x['ret']+E.COST-COST)*100,x['reason'],x['days'],z))
print(pd.Series([o[2] for o in O]).value_counts().to_dict(),'평균 보유',np.mean([o[3] for o in O]))
def p(t,f):
    q=[o for o in O if f(o)]; st(t,[o[1] for o in q],[o[0] for o in q])
p('전체 exit-cb1',lambda o:1)
p('2021~24.3',lambda o:o[0]<20240401); p('2024.4~26',lambda o:o[0]>=20240401)
p('60일선 위',lambda o:up(o[4])); p('60일선 아래',lambda o:not up(o[4]))
for y in range(2021,2027): p(str(y),lambda o:o[0]//10000==y)
hi=[];dd=[]
for z,s,e,_ in A:
    a=bars(z['code'])[1]
    if s+20<=len(a): hi.append((a[s:s+20,1].max()/e-1)*100); dd.append(int(z['d']))
print('20일 안 최고가까지 평균 %.1f 가운데 %.1f, +10%% 닿음 %.0f%%'%(np.mean(hi),np.median(hi),np.mean(np.array(hi)>=10)*100))
rng=np.random.default_rng(1); by={}
for f in H:
    k=f[:6]; D,a=bars(k); am=pd.Series(a[:,3]*a[:,4]).rolling(20).mean().values/1e8; cp=(CAP.get(k) or 0)*a[:,3]/a[-1,3]
    for i in np.flatnonzero((am>=10)&(cp>=3000)): by.setdefault(int(D[i]),[]).append((k,i))
dif=[];ds=[];ho=[]
for o in O:
    P=by.get(o[0],[]); u=[]
    for j in rng.choice(len(P),min(20,len(P)),replace=False):
        k,i=P[j]; a=bars(k)[1]
        if i<13 or i+1>=len(a) or a[i+1,0]>=a[i,3]*1.29: continue
        w=a[i+1:i+22]
        if (abs(w[1:,0]/a[i+1:i+1+len(w)-1,3]-1)>.305).any(): continue
        x=E.simulate([dict(date='',open=a[t,0],high=a[t,1],low=a[t,2],close=a[t,3]) for t in range(i-12,min(len(a),i+23))],12,RU)
        if x['status']=='closed': u.append((x['ret']+E.COST-COST)*100)
    if u: dif.append(o[1]-np.mean(u)); ds.append(o[0]); ho.append(np.mean(u))
print('같은 날 아무 종목 평균 %.2f'%np.mean(ho)); st('차이',dif,ds)
