import json,datetime as dt,itertools,statistics as st
R=[json.loads(l) for l in open('sig.jsonl',encoding='utf-8')]
B=json.load(open('bars.json'))
KST=dt.timezone(dt.timedelta(hours=9))
oc={}
for x in R:
  if x['type']=='outcome': oc[(x['code'],x['signalAt'])]=x
sigs=[x for x in R if x['type']=='signal']
trades=[]
for s in sigs:
  d=dt.datetime.fromtimestamp(s['at'],KST).strftime('%Y-%m-%d')
  bars=B.get(s['code']) or []
  i=next((j for j,b in enumerate(bars) if b[0]==d),None)
  if i is None: continue
  o=oc.get((s['code'],s['signalAt'])) or {}
  trades.append(dict(code=s['code'],d=d,p=s['price'],d0=bars[i],after=bars[i+1:],mfe=o.get('mfePct'),mae=o.get('maePct')))
print('signals',len(sigs),'usable',len(trades))
COST=0.7
def run(t,stop,tp,hold):
  p=t['p'];hi0=t['d0'][2];lo0=t['d0'][3]
  # day0 after signal: use outcome mfe/mae if present else bar extremes bounded
  mae=t['mae'] if t['mae'] is not None else (lo0/p-1)*100
  mfe=t['mfe'] if t['mfe'] is not None else (hi0/p-1)*100
  if mae<=stop: return stop
  if tp and mfe>=tp: return tp
  if hold==0 or not t['after']: return (t['d0'][4]/p-1)*100
  for k,b in enumerate(t['after'][:hold]):
    o,h,l,c=b[1:]
    if (o/p-1)*100<=stop: return (o/p-1)*100
    if tp and (o/p-1)*100>=tp: return (o/p-1)*100
    if (l/p-1)*100<=stop: return stop
    if tp and (h/p-1)*100>=tp: return tp
  last=t['after'][:hold][-1]
  return (last[4]/p-1)*100
res=[]
for stop,tp,hold in itertools.product([-2,-3,-5,-8,-99],[3,5,8,15,0],[0,1,2,3]):
  tt=[t for t in trades if len(t['after'])>=hold]
  r=[run(t,stop,tp,hold)-COST for t in tt]
  w=[x for x in r if x>0];l=[x for x in r if x<=0]
  pf=sum(w)/-sum(l) if l and sum(l) else 9
  half=len(r)//2
  res.append((st.mean(r),stop,tp,hold,len(r),len(w)/len(r),pf,st.mean(r[:half]),st.mean(r[half:])))
res.sort(reverse=True)
for x in res[:12]: print('avg %+.2f stop %s tp %s hold %d n %d win %.0f%% pf %.2f  1st %+.2f 2nd %+.2f'%x)
print('worst',['%+.2f'%x[0] for x in res[-3:]])
base=[x for x in res if x[1]==-99 and x[2]==0]
for x in base: print('no stop/tp hold',x[3],'%+.2f'%x[0])
print('---robust')
for stop,tp,hold in [(-99,0,3),(-99,15,3),(-5,0,3),(-3,0,2)]:
  tt=[t for t in trades if len(t['after'])>=hold]
  r=sorted(run(t,stop,tp,hold)-COST for t in tt)
  print(stop,tp,hold,'median %+.2f'%st.median(r),'win %.0f%%'%(100*sum(x>0 for x in r)/len(r)),'drop top3 %+.2f'%st.mean(r[:-3]),'top3',['%+.0f'%x for x in r[-3:]])
# baseline: stage records with first70 but never signaled, entry at close of that day
sigset={(s['code'],dt.datetime.fromtimestamp(s['at'],KST).strftime('%Y-%m-%d')) for s in sigs}
base={}
for x in R:
  if x['type']=='stage' and x.get('first70At') and not x.get('signalAt'):
    d=dt.datetime.fromtimestamp(x['first70At'],KST).strftime('%Y-%m-%d')
    if (x['code'],d) not in sigset: base[(x['code'],d)]=x.get('price')
print('baseline candidates',len(base))
print('---by date (no stop, tp15, 3d)')
from collections import defaultdict
g=defaultdict(list)
for t in trades:
  if len(t['after'])>=3: g[t['d']].append(run(t,-99,15,3)-COST)
for d in sorted(g): print(d,len(g[d]),'%+.1f'%st.mean(g[d]))
print('---baseline 70% inflow no signal, entry close of day')
bt=[]
for (c,d),p in base.items():
  bars=B.get(c) or [];i=next((j for j,b in enumerate(bars) if b[0]==d),None)
  if i is None: continue
  e=bars[i][4];a=bars[i+1:]
  if len(a)>=3: bt.append((a[2][4]/e-1)*100-COST)
print(len(bt),'mean %+.2f median %+.2f'%(st.mean(bt),st.median(bt)))
sg=[(t['after'][2][4]/t['d0'][4]-1)*100-COST for t in trades if len(t['after'])>=3]
print('signals same basis (close->3d close)',len(sg),'mean %+.2f median %+.2f'%(st.mean(sg),st.median(sg)))
