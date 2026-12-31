# 하락 채널 돌파 일품(몸통 절반 이상이 윗선 위) 구간별 성적. channel_breakout_eval.py(ev.py로 복사)·exit_plan.py와 같은 폴더에서 실행한다.
import sys,os; sys.path.insert(0,os.getcwd())
import exit_plan as E
from ev import *
RU=E.CHANNEL_RULES['exit-cb1']
for z in G:
    a=bars(z['code'])[1]; o,c=a[z['i'],0],a[z['i'],3]; z['share']=(c-max(o,z['topPrice']))/(c-o); z['low']=a[z['i'],2]/z['topPrice']-1
def run(Z):
    O=[]
    for z in cool(Z):
        D,a=bars(z['code']); i=z['i']
        if i+1>=len(a) or a[i+1,0]>=a[i,3]*1.29: continue
        w=a[i+1:i+22]; pc=a[i:i+21][:len(w),3]
        if (abs(w[1:,0]/pc[1:]-1)>.305).any(): continue
        x=E.simulate([dict(date='',open=a[t,0],high=a[t,1],low=a[t,2],close=a[t,3]) for t in range(i-12,min(len(a),i+23))],12,RU)
        if x['status']=='closed': O.append((int(z['d']),(x['ret']+E.COST-COST)*100,z))
    return O
def p(t,O): st(t,[o[1] for o in O],[o[0] for o in O])
s=np.array([z['share'] for z in G]); print('신호',len(G),'몸통 절반↑ %.0f%%'%((s>=.5).mean()*100),'저가가 선 -1% 안인데 절반 미만',sum(1 for z in G if z['low']>=-.01 and z['share']<.5))
p('전체',run(G)); p('절반 미만',run([z for z in G if z['share']<.5]))
O=run([z for z in G if z['share']>=.5]); p('절반 이상',O)
for t,f in (('2021~24.3',lambda o:o[0]<20240401),('2024.4~26',lambda o:o[0]>=20240401),('60일선 위',lambda o:up(o[2])),('60일선 아래',lambda o:not up(o[2]))): p(t,[o for o in O if f(o)])
p('몸통 전부(저가 선 -1%)',run([z for z in G if z['low']>=-.01])); p('75%↑',run([z for z in G if z['share']>=.75]))
m=np.array([o[1] for o in O]); print('이길때 %.1f 질때 %.1f 최악 %.0f'%(m[m>0].mean(),m[m<=0].mean(),m.min()))
hi=[bars(z['code'])[1][z['i']+1:z['i']+21,1].max()/bars(z['code'])[1][z['i']+1,0]-1 for z in cool([z for z in G if z['share']>=.5]) if z['i']+21<=len(bars(z['code'])[1])]
print('20일 안 +10%% 닿음 %.0f%%'%(np.mean(np.array(hi)>=.1)*100))
rng=np.random.default_rng(1); by={}
for f in H:
    k=f[:6]; D,a=bars(k); am=pd.Series(a[:,3]*a[:,4]).rolling(20).mean().values/1e8; cp=(CAP.get(k) or 0)*a[:,3]/a[-1,3]
    for i in np.flatnonzero((am>=10)&(cp>=3000)): by.setdefault(int(D[i]),[]).append((k,i))
dif=[];ho=[];ds=[]
for o in O:
    P=by.get(o[0],[]); u=[]
    for j in rng.choice(len(P),min(30,len(P)),replace=False):
        k,i=P[j]; a=bars(k)[1]
        if i<13 or i+1>=len(a) or a[i+1,0]>=a[i,3]*1.29: continue
        w=a[i+1:i+22]
        if (abs(w[1:,0]/a[i+1:i+1+len(w)-1,3]-1)>.305).any(): continue
        x=E.simulate([dict(date='',open=a[t,0],high=a[t,1],low=a[t,2],close=a[t,3]) for t in range(i-12,min(len(a),i+23))],12,RU)
        if x['status']=='closed': u.append((x['ret']+E.COST-COST)*100)
    if u: dif.append(o[1]-np.mean(u)); ho.append(np.mean(u)); ds.append(o[0])
print('같은 날 아무 종목 %.2f'%np.mean(ho)); st('차이',dif,ds)
