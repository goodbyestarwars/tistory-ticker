import json,glob,os,statistics as st
L='/home/ubuntu/lab5y'
k=json.load(open(L+'/kospi_naver.json'))['rows']
kd=[r['date'] for r in k]; kc=[r['close'] for r in k]; kix={d:i for i,d in enumerate(kd)}
def kweak(d):
    i=kix.get(d)
    if i is None or i<21: return None
    a=sum(abs(kc[j]/kc[j-1]-1) for j in range(i-20,i))/20
    return (kc[i]/kc[i-1]-1) <= -a
def k60(d):
    i=kix.get(d)
    if i is None or i<60: return None
    return kc[i-1] < sum(kc[i-60:i])/60
rows=[]
for f in glob.glob(L+'/cache/*.json'):
    code=os.path.basename(f)[:-5]
    try: px=json.load(open(f))['px']
    except Exception: continue
    if len(px)<90: continue
    D=[r[0] for r in px];O=[r[1] for r in px];H=[r[2] for r in px];Lo=[r[3] for r in px];C=[r[4] for r in px];V=[r[5] for r in px]
    last={'B':-99,'ctl':-99}
    for i in range(65,len(px)-11):
        if C[i-1]<1000 or O[i]<=0: continue
        amt20=sum(C[j]*V[j] for j in range(i-20,i))/20/1e8
        E=None
        for e in range(i-5,i-41,-1):
            ve=sum(V[e-20:e])/20
            if ve>0 and C[e-1]>0 and V[e]>=5*ve and C[e]/C[e-1]>=1.08: E=e;break
        grp=None;lvl=None
        if E is not None:
            R=range(E+1,i); vr=sum(V[j] for j in R)/len(R)
            boxH=max(H[j] for j in R); boxL=min(Lo[j] for j in R)
            if vr<=0.35*V[E] and boxL>=C[E-1] and C[i-1]<=boxH:
                grp='B';lvl=boxH
        if grp is None:
            lvl=max(H[i-20:i]); grp='ctl'
            if C[i-1]>lvl: continue
        trig=lvl*1.002
        if H[i]<trig: continue
        if i-last[grp]<10: continue
        last[grp]=i
        p=max(O[i],trig)
        if p>C[i-1]*1.25: continue
        rows.append(dict(g=grp,d=D[i],amt20=amt20,gapin=O[i]>trig,ent=p/C[i-1]-1,
          r0=C[i]/p-1-0.007,r3=C[i+3]/p-1-0.007,r10=C[i+10]/p-1-0.007,
          mh10=max(H[i:i+11])/p-1,weak=kweak(D[i]),b60=k60(D[i]),
          held=C[i]>=lvl, rest=(i-E-1) if grp=='B' else None))
def summ(xs,lab):
    if len(xs)<5: print('%-30s n=%d'%(lab,len(xs)));return
    f=lambda k:[x[k] for x in xs]
    print('%-30s n=%5d 당일 %+5.2f | r3 %+5.2f | r10 %+5.2f (med %+5.2f win %2.0f%%) | 10일고가 %+5.1f'%(lab,len(xs),
      st.mean(f('r0'))*100,st.mean(f('r3'))*100,st.mean(f('r10'))*100,st.median(f('r10'))*100,sum(1 for v in f('r10') if v>0)/len(xs)*100,st.mean(f('mh10'))*100))
bk=[('<5억',0,5),('5~15억',5,15),('15~50억',15,50),('50억+',50,1e9)]
for g in ('B','ctl'):
    a=[x for x in rows if x['g']==g and x['weak'] is False]
    print('=== ',g,'(매수일 하락일 제외, 장중 박스상단 돌파 즉시 매수)')
    summ(a,'전체')
    summ([x for x in a if x['b60'] is False],'  60일선 위 시기')
    summ([x for x in a if x['b60'] is True],'  60일선 아래 시기')
    summ([x for x in a if not x['gapin']],'  장중 돌파(갭 아님)')
    summ([x for x in a if x['gapin']],'  시가부터 박스 위(갭)')
    summ([x for x in a if x['held']],'  (사후) 종가가 박스 위 유지')
    summ([x for x in a if not x['held']],'  (사후) 종가가 박스 아래로')
    for lab,lo,hi in bk: summ([x for x in a if lo<=x['amt20']<hi],'  20일평균대금 '+lab)
    if g=='B':
        for lab,lo,hi in [('쉼 4~10일',4,11),('쉼 11~20일',11,21),('쉼 21~35일',21,36)]:
            summ([x for x in a if lo<=x['rest']<hi],'  '+lab)
        for y in sorted(set(x['d'][:4] for x in a)): summ([x for x in a if x['d'][:4]==y],'  '+y)
