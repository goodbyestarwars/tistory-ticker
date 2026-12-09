# -*- coding: utf-8 -*-
"""entry_timing_study.py 보조: -3% 눌림 지정가 체결 시점의 당일 누적 거래량(직전 5일 같은 시각 평균 대비)으로 나눠 성과 비교 + 반등 확인 매수. 연구 전용. 실행: python3 entry_timing_pullback_volume.py (entry_timing_study.py를 /tmp에 둔 뒤)"""
import json,sys,statistics as st
exec(open('/tmp/entry_timing_study.py').read().split("if __name__")[0])
sig=json.load(open(OUT+'/signals.json'))
res={}
for s in sig:
    g=s['scanner']; H=SCAN[g]; reg='up' if s['d']<'20260601' else 'down'
    p=px(s['code']); idx={r[0]:i for i,r in enumerate(p)}; i=idx[s['d']]
    c0=p[i][4]; days=[p[i+k][0] for k in (1,2,3)]; exitp=p[i+H][4]
    allb=bars(s['code'],s['d'])
    m=[b for b in allb if b[0] in days]
    if not m or m[0][0]!=days[0]: continue
    if any(abs(p[j][4]/p[j-1][4]-1)>0.305 for j in range(i+1,i+H+1)): continue
    last1=[x for x in m if x[0]==days[0]][-1]; k=p[i+1][4]/last1[5] if last1[5] else 1
    m=[(x[0],x[1],x[2]*k,x[3]*k,x[4]*k,x[5]*k,x[6]) for x in m]
    prevdays=sorted({b[0] for b in allb if b[0]<=s['d']})[-5:]
    for j,b in enumerate(m):
        if b[4]<=c0*0.97:
            e=min(c0*0.97,b[2]); r=(exitp/e-1)-COST
            # 눌림 당일 시작~체결 봉까지 누적 거래량 / 직전 5일 같은 시각까지 평균 누적
            cum=sum(x[6] for x in m[:j+1] if x[0]==b[0])
            ref=[sum(x[6] for x in allb if x[0]==d and x[1]<=b[1]) for d in prevdays]
            ref=[v for v in ref if v>0]
            if not ref: break
            vr=cum/(sum(ref)/len(ref))
            # 신호일 거래량 대비(신호일 자체가 거래량 터진 날인지)
            sigv=sum(x[6] for x in allb if x[0]==s['d'])
            grp='quiet<0.8' if vr<0.8 else ('mid0.8-1.5' if vr<1.5 else 'heavy>=1.5')
            res.setdefault((g,reg,grp),[]).append(r); res.setdefault((g,reg,'all'),[]).append(r)
            res.setdefault(('ALL',reg,grp),[]).append(r)
            for q in range(j+1,len(m)):
                pv=m[max(j,q-3):q]
                if pv and m[q][5]>max(x[3] for x in pv) and m[q][6]>=sum(x[6] for x in pv)/len(pv):
                    rr=(exitp/(m[q][5]*1.002)-1)-COST
                    res.setdefault(('ALL',reg,'confirm'),[]).append(rr); res.setdefault((g,reg,'confirm'),[]).append(rr)
                    res.setdefault(('ALL',reg,'confirm-'+grp),[]).append(rr)
                    break
            break
def f(v): return 'n%3d avg %+6.2f%% med %+6.2f%% win %2d%%'%(len(v),100*st.mean(v),100*st.median(v),100*sum(x>0 for x in v)/len(v)) if v else 'n0'
for key in sorted(res): print('%-20s %-5s %-11s %s'%(key+(f(res[key]),)))
