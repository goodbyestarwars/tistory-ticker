import json,glob,os,statistics as st
L='/home/ubuntu/lab5y'
k=json.load(open(L+'/kospi_naver.json'))['rows']
kd=[r['date'] for r in k]; kc=[r['close'] for r in k]; kix={d:i for i,d in enumerate(kd)}
def kweak(d):
    i=kix.get(d)
    if i is None or i<21: return None
    ch=[abs(kc[j]/kc[j-1]-1) for j in range(i-20,i)]; a=sum(ch)/20
    return (kc[i]/kc[i-1]-1) <= -a
def k60(d):
    i=kix.get(d)
    if i is None or i<60: return None
    return kc[i-1] < sum(kc[i-60:i])/60
names=json.load(open(L+'/universe.json'))
rows=[]
for f in glob.glob(L+'/cache/*.json'):
    code=os.path.basename(f)[:-5]
    try: px=json.load(open(f))['px']
    except Exception: continue
    if len(px)<90: continue
    D=[r[0] for r in px];O=[r[1] for r in px];H=[r[2] for r in px];Lo=[r[3] for r in px];C=[r[4] for r in px];V=[r[5] for r in px]
    last=-99
    for i in range(65,len(px)-21):
        if C[i-1]<=0 or O[i+1]<=0 or C[i]<1000: continue
        chg=C[i]/C[i-1]-1
        if chg<0.05: continue
        v20=sum(V[i-20:i])/20
        if v20<=0: continue
        amt20=sum(C[j]*V[j] for j in range(i-20,i))/20/1e8
        # find most recent explosion E in [i-40,i-5]
        E=None
        for e in range(i-5,i-41,-1):
            if C[e-1]<=0: continue
            ve=sum(V[e-20:e])/20
            if ve>0 and V[e]>=5*ve and C[e]/C[e-1]>=1.08: E=e;break
        grp=None
        if E is not None:
            R=range(E+1,i); vr=sum(V[j] for j in R)/len(R)
            boxH=max(H[j] for j in R); boxL=min(Lo[j] for j in R)
            if vr<=0.35*V[E] and boxL>=C[E-1] and C[i]>boxH and V[i]>=2*vr:
                grp='B'
        if grp is None:
            if C[i]>max(H[i-20:i]) and V[i]>=2*v20: grp='ctl'
            else: continue
        if grp=='B':
            if i-last<10: continue
            last=i
        o=O[i+1]
        r=lambda h:C[i+h]/o-1-0.007
        rows.append(dict(code=code,d=D[i],g=grp,amt20=amt20,amtD=C[i]*V[i]/1e8,chg=chg,
          gap=o/C[i]-1,r3=r(3),r10=r(10),r20=r(20),mh10=max(H[i+1:i+11])/o-1,ml10=min(Lo[i+1:i+11])/o-1,
          weak=kweak(D[i+1]),b60=k60(D[i+1]),
          rest=(i-E-1) if grp=='B' else None))
json.dump(rows,open('/tmp/brest_rows.json','w'))
def summ(xs,lab):
    if len(xs)<5: print('%-34s n=%d'%(lab,len(xs)));return
    f=lambda k:[x[k] for x in xs]
    print('%-34s n=%4d r3 %+5.2f r10 %+5.2f (med %+5.2f win %2.0f%%) r20 %+5.2f | 10일고가 평균 %+5.1f 중앙 %+5.1f | 10일저가 %+5.1f'%(lab,len(xs),
      st.mean(f('r3'))*100,st.mean(f('r10'))*100,st.median(f('r10'))*100,sum(1 for v in f('r10') if v>0)/len(xs)*100,st.mean(f('r20'))*100,
      st.mean(f('mh10'))*100,st.median(f('mh10'))*100,st.mean(f('ml10'))*100))
bk=[('<5억',0,5),('5~15억',5,15),('15~50억',15,50),('50억+',50,1e9)]
for g in ('B','ctl'):
    a=[x for x in rows if x['g']==g]
    print('=== ',g)
    summ(a,'전체')
    nw=[x for x in a if x['weak'] is False]
    summ(nw,'매수일 하락일 제외')
    summ([x for x in nw if x['b60'] is False],'  +60일선 위')
    summ([x for x in nw if x['b60'] is True],'  +60일선 아래')
    for lab,lo,hi in bk: summ([x for x in nw if lo<=x['amt20']<hi],'  20일평균대금 '+lab)
    summ([x for x in nw if x['amt20']<15 and x['amtD']>=50],'  저유동(<15억)+당일대금50억+')
    summ([x for x in nw if x['amt20']<15 and x['amtD']<50],'  저유동(<15억)+당일대금<50억')
    if g=='B':
        for lab,lo,hi in [('쉼 4~10일',4,11),('쉼 11~20일',11,21),('쉼 21~35일',21,36)]:
            summ([x for x in nw if lo<=x['rest']<hi],'  '+lab)
        for lab,lo,hi in [('D-day +5~10%',.05,.10),('D-day +10~20%',.10,.20),('D-day +20%+',.20,1)]:
            summ([x for x in nw if lo<=x['chg']<hi],'  '+lab)
        yrs=sorted(set(x['d'][:4] for x in nw))
        for y in yrs: summ([x for x in nw if x['d'][:4]==y],'  '+y)
