# -*- coding: utf-8 -*-
"""5년 일봉 캐시(~2026-11-18) + 운영 일봉(~2026-12-28)을 이어 붙인다. 겹치는 날 종가가 다르면 비율로 맞춘다. 연구 전용."""
import json,os,re,sys
P=os.path.expanduser('~/lab5y/'); X=json.load(open(os.path.expanduser('~/research/dual_ext.json'))); NM=json.load(open(P+'universe.json')); os.makedirs('bars',exist_ok=True); n=sc=noext=0
for f in sorted(os.listdir(P+'cache')):
    k=f[:-5]; q=NM.get(k)
    if not k.endswith('0') or q is None or re.search('스팩|리츠',str(q)): continue
    p={str(r[0]):[float(v or 0) for v in r[1:6]] for r in json.load(open(P+'cache/'+f))['px']}
    if not p: continue
    e=X.get(k) or {}; last=max(p); m=1.
    if last in e and p[last][3]>0 and e[last][3]>0: m=p[last][3]/e[last][3]
    if abs(m-1)>.005: sc+=1
    if not e: noext+=1
    for d,v in e.items():
        if d>last: p[d]=[(v[0] or 0)*m,(v[1] or 0)*m,(v[2] or 0)*m,(v[3] or 0)*m,(v[4] or 0)/m]
    b=[[d]+p[d] for d in sorted(p) if p[d][0]>0 and p[d][3]>0 and p[d][4]>0]
    if len(b)<130: continue
    json.dump(b,open('bars/%s.json'%k,'w')); n+=1
print('종목',n,'비율 보정',sc,'새 자료 없음',noext)
