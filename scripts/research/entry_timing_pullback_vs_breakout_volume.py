# -*- coding: utf-8 -*-
"""entry_timing_study.py 보조: -3% 눌림 체결 시점 당일 누적 거래량을 신호(돌파)일 같은 시각 누적 거래량과 비교. 신호일 거래량 폭발(20일 평균 2배) 여부로도 나눔. 연구 전용."""
import json,sys,statistics as st
exec(open('/tmp/entry_timing_study.py',encoding='utf-8').read().split("if __name__")[0])
sig=json.load(open(OUT+'/signals.json'))
res={}
def bucket(v): return '<0.3' if v<0.3 else ('0.3-0.6' if v<0.6 else ('0.6-1.0' if v<1.0 else '>=1.0'))
for s in sig:
    g=s['scanner']; H=SCAN[g]; reg='up' if s['d']<'20260601' else 'down'
    p=px(s['code']); idx={r[0]:i for i,r in enumerate(p)}; i=idx[s['d']]
    c0=p[i][4]; days=[p[i+k][0] for k in (1,2,3)]; exitp=p[i+H][4]
    allb=bars(s['code'],s['d'])
    m=[b for b in allb if b[0] in days]
    if not m or m[0][0]!=days[0]: continue
    if any(abs(p[j][4]/p[j-1][4]-1)>0.305 for j in range(i+1,i+H+1)): continue
    # 신호일이 거래량 폭발이었는지(직전 20일 평균 대비)
    v20=sum(r[5] for r in p[i-20:i])/20; burst=p[i][5]/v20 if v20 else 0
    last1=[x for x in m if x[0]==days[0]][-1]; k=p[i+1][4]/last1[5] if last1[5] else 1
    m=[(x[0],x[1],x[2]*k,x[3]*k,x[4]*k,x[5]*k,x[6]) for x in m]
    sigb=[x for x in allb if x[0]==s['d']]
    for j,b in enumerate(m):
        if b[4]<=c0*0.97:
            e=min(c0*0.97,b[2]); r=(exitp/e-1)-COST
            cum=sum(x[6] for x in m[:j+1] if x[0]==b[0])
            ref=sum(x[6] for x in sigb if x[1]<=b[1])
            if ref<=0: break
            vb=bucket(cum/ref); bb='burst>=2' if burst>=2 else 'noburst'
            for key in ((g,reg,vb),('ALL',reg,vb),('ALL',reg,bb+' '+vb)):
                res.setdefault(key,[]).append(r)
            break
def f(v): return 'n%3d avg %+6.2f%% med %+6.2f%% win %2d%%'%(len(v),100*st.mean(v),100*st.median(v),100*sum(x>0 for x in v)/len(v)) if v else 'n0'
for key in sorted(res):
    if key[0]=='ALL' or len(res[key])>=15: print('%-20s %-5s %-18s %s'%(key+(f(res[key]),)))
