# 하락 채널 돌파(channel-breakout-v1) 5년 성적. 연구 전용. sig_*.jsonl은 channel_breakout_replay.js 결과.
import json,os,sys,glob,numpy as np,pandas as pd
os.chdir(os.path.expanduser('~/research/five')); sys.path.insert(0,'.')
from five_lib import bars,K,UP,CAP,st
COST=.0035; S=[json.loads(x) for f in sorted(glob.glob(os.path.expanduser('~/research/chbrk/sig_*.jsonl'))) for x in open(f)]
H=np.array(sorted(os.listdir('bars')))
def sim(k,i,e,s,floor,hold,arm=None,tr=None,stop=None):
    """s=매수 봉, e=매수가. floor는 종가 이탈 뒤 다음 날 시가 매도."""
    D,a=bars(k); o,h,l,c=a[:,0],a[:,1],a[:,2],a[:,3]; n=len(c); pk=e
    for t in range(s,min(n,s+hold)):
        if t>s and abs(o[t]/c[t-1]-1)>.305: return None
        if stop and t>s and l[t]<=e*(1-stop): return min(o[t],e*(1-stop))/e-1-COST
        if arm and t>s and pk>=e*(1+arm) and l[t]<=pk*(1-tr): return min(o[t],pk*(1-tr))/e-1-COST
        if floor and c[t]<floor: return (o[t+1]/e-1-COST) if t+1<n else None
        pk=max(pk,h[t])
    return c[s+hold-1]/e-1-COST if s+hold-1<n else None
def cap(k,i): a=bars(k)[1]; return (CAP.get(k) or 0)*a[i,3]/a[-1,3]
W=[z for z in S if z['state']=='wait' and z['amt']>=10 and cap(z['code'],z['i'])>=3000]; G=[z for z in S if z['state']=='signal' and z['amt']>=10 and cap(z['code'],z['i'])>=3000]
days=len({z['d'] for z in S}); w=pd.DataFrame(W); print('날수',days,'신호',len(G),'대기/일 15%% 이내 %.1f, 10%% %.1f, 7%% %.1f'%(len(w)/days,(w.toTriggerPct<=10).sum()/days,(w.toTriggerPct<=7).sum()/days), '하루 최대 10%%: %d'%w[w.toTriggerPct<=10].groupby('d').size().max())
def cool(Z,gap=20):
    last={};o=[]
    for z in sorted(Z,key=lambda z:(z['code'],z['i'])):
        if z['i']-last.get(z['code'],-999)>=gap: o.append(z); last[z['code']]=z['i']
    return o
A=[]
for z in cool(G):
    D,a=bars(z['code']); i=z['i']
    if i+1<len(a) and a[i+1,0]<a[i,3]*1.29: A.append((z,i+1,a[i+1,0],a[i,2]))
B=[]
for z in W:
    D,a=bars(z['code']); i=z['i']+1
    if i<len(a) and z['toTriggerPct']<=10 and a[i,1]>=z['triggerPrice'] and a[i,0]<z['ceilingPrice'] and abs(a[i,0]/a[i-1,3]-1)<.29: B.append((dict(z,i=i,d=str(D[i])),i,max(a[i,0],z['triggerPrice']),None))
x=cool([dict(z,_e=e) for z,s,e,_ in B]); B=[(z,z['i'],z['_e'],None) for z in x]
R={'다진 저점 이탈, 60일':dict(f='b',hold=60),'다진 저점 이탈, 120일':dict(f='b',hold=120),'다진 저점, +20% 뒤 고점-20%, 120일':dict(f='b',hold=120,arm=.2,tr=.2),'다진 저점, +15% 뒤 고점-12%, 120일':dict(f='b',hold=120,arm=.15,tr=.12),'돌파봉 저가 이탈, 60일':dict(f='c',hold=60),'채널 윗선 이탈, 60일':dict(f='u',hold=60),'5일 보유':dict(hold=5),'10일 보유':dict(hold=10),'20일 보유':dict(hold=20),'60일 보유':dict(hold=60)}
def go(T,r,flt=lambda z:True):
    v=[];d=[]
    for z,s,e,cl in T:
        if not flt(z): continue
        f={'b':z['bottomPrice'],'u':z['topPrice'],'c':cl}.get(r.get('f'))
        if r.get('f')=='c' and cl is None: continue
        q=sim(z['code'],z['i'],e,s,f,r['hold'],r.get('arm'),r.get('tr'))
        if q is not None: v.append(q*100); d.append(int(z['d']))
    return np.array(v),np.array(d)
up=lambda z:bool(UP.get(int(z['d']),False))
if __name__=='__main__':
    for nm,T in (('다음 날 시가',A),('장중 돌파 순간',B)):
        print('\n##',nm,len(T))
        for t,r in R.items():
            v,d=go(T,r)
            if len(v): st(t,v,d)
        r=R['다진 저점, +20% 뒤 고점-20%, 120일']; v,d=go(T,r)
        for t,m in (('2021~22',d<20230101),('2023~24',(d>=20230101)&(d<20250101)),('2025~26',d>=20250101)): st(t,v[m],d[m])
        for t,g in (('코스피 60일선 위',up),('아래',lambda z:not up(z)),('거래 2배 이상',lambda z:(z['volumeRatio'] or 0)>=2),('2배 미만',lambda z:(z['volumeRatio'] or 0)<2)): st(t,*go(T,r,g))
    # 같은 날 아무 종목(시총·거래대금 같은 관문) 비교
    rng=np.random.default_rng(1); by={}
    for f in H:
        k=f[:6]; D,a=bars(k); am=pd.Series(a[:,3]*a[:,4]).rolling(20).mean().values/1e8; cp=(CAP.get(k) or 0)*a[:,3]/a[-1,3]
        for i in np.flatnonzero((am>=10)&(cp>=3000)): by.setdefault(int(D[i]),[]).append((k,i))
    for t in ('20일 보유','60일 보유'):
        r=R[t]; dif=[];dd=[]
        for z,s,e,_ in A:
            q=sim(z['code'],z['i'],e,s,None,r['hold'])
            if q is None: continue
            P=by.get(int(z['d']),[]); u=[]
            for j in rng.choice(len(P),min(30,len(P)),replace=False):
                k,i=P[j]; a=bars(k)[1]
                if i+1<len(a) and a[i+1,0]<a[i,3]*1.29:
                    y=sim(k,i,a[i+1,0],i+1,None,r['hold'])
                    if y is not None: u.append(y)
            if u: dif.append((q-np.mean(u))*100); dd.append(int(z['d']))
        st('같은 날 아무 종목 대비 '+t,dif,dd)
