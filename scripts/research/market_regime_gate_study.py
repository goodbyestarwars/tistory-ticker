# -*- coding: utf-8 -*-
# 하락장 판정 방식 비교: 60일선 vs 당일 등락률 (연구 전용)
import json, glob, os, random, statistics as st, collections
HOME=os.path.expanduser('~'); LAB='/home/ubuntu/lab5y'
SCAN={'revSideBreakout':3,'trendBreakout':10,'quietLeaderPullback':10,'bottomFormation':10,'longTermQuality':20,'pullbackRebreak':20,'liveFlow':3}
kp=json.load(open(LAB+'/kospi_naver.json'))['rows']; kd=[str(r['date']) for r in kp]; kc=[r['close'] for r in kp]
kidx={d:i for i,d in enumerate(kd)}
def kchg(d,off=0):
    i=kidx.get(d); 
    if i is None or i+off>=len(kc) or i+off<1: return None
    return kc[i+off]/kc[i+off-1]-1
def zchg(d,off=0):
    i=kidx.get(d)
    if i is None or i+off>=len(kc) or i+off<21: return None
    j=i+off; v=sum(abs(kc[k]/kc[k-1]-1) for k in range(j-20,j))/20
    return (kc[j]/kc[j-1]-1)/v if v else None
def above60(d):
    i=kidx.get(d)
    if i is None or i<59: return None
    return kc[i]>sum(kc[i-59:i+1])/60
# 60일선 전환 시점
prev=None
for i in range(59,len(kc)):
    a=kc[i]>sum(kc[i-59:i+1])/60
    if prev is not None and a!=prev and kd[i]>='20260101': print('60MA flip',kd[i],'above' if a else 'below',kc[i])
    prev=a
pk=max(range(len(kc)),key=lambda i:kc[i] if kd[i]>='20260101' else 0); print('2026 peak',kd[pk],kc[pk])
raw=collections.defaultdict(set)
for f in glob.glob(HOME+'/menu_sig_*.tsv'):
    for l in open(f):
        c,d,g,k=l.split('\t')[:4]
        if k=='primary' and g in SCAN: raw[g].add((c.zfill(6),d))
for f in ('edge_sig.tsv','qlp_sig.tsv'):
    for l in open(HOME+'/'+f):
        c,d,s=l.rstrip('\n').split('\t')[:3]
        if s in SCAN: raw[s].add((c.zfill(6),d))
cache={}
def px(c):
    if c not in cache:
        p=LAB+'/cache/'+c+'.json'; cache[c]=json.load(open(p))['px'] if os.path.exists(p) else []
    return cache[c]
rnd=random.Random(7)
res=collections.defaultdict(list)
for g,rows in raw.items():
    rows=sorted(rows); last={}
    keep=[]
    for c,d in rows:
        if d<'20210901': continue
        p=px(c); idx={r[0]:i for i,r in enumerate(p)}; i=idx.get(d)
        if i is None or i<20 or i+SCAN[g]>=len(p): continue
        if c in last and i-last[c]<5: continue
        last[c]=i
        if sum(r[4]*r[5] for r in p[i-19:i+1])/20<1e9: continue
        if any(abs(p[j][4]/p[j-1][4]-1)>0.305 for j in range(i+1,i+SCAN[g]+1)): continue
        keep.append((c,d,i))
    rnd.shuffle(keep)
    for c,d,i in keep[:6000]:
        p=px(c)
        if not p[i+1][1]: continue
        r=p[i+SCAN[g]][4]/p[i+1][1]-1-0.007
        a=above60(d); s0=kchg(d); s1=kchg(d,1)
        if a is None or s0 is None or s1 is None: continue
        z=zchg(d,1)
        if z is None: continue
        zb='z<-2' if z<-2 else ('z-2~-1.5' if z<-1.5 else ('z-1.5~-1' if z<-1 else ('z-1~0' if z<0 else ('z0~1' if z<1 else 'z>1'))))
        for key in (g,'ALL'):
            res[(key,'60MA','above' if a else 'below')].append(r)
            res[(key,'entryZ',zb)].append(r)
            res[(key,'combo',('A' if a else 'B')+('+' if s1>=0 else '-'))].append(r)
        res[(g,'all','')].append(r)
f=lambda v:'n%5d avg %+6.2f%% med %+6.2f%% win %2d%%'%(len(v),100*st.mean(v),100*st.median(v),100*sum(x>0 for x in v)/len(v))
for k in sorted(res): print('%-20s %-8s %-7s %s'%(k+(f(res[k]),)))
