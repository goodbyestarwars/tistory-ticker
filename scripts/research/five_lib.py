# -*- coding: utf-8 -*-
"""검색기 5개를 같은 기준으로 다시 계산하는 공통 틀: 매매 경로, 계좌, 통계. 연구 전용(주문 연결 없음)."""
import json,os,glob,numpy as np,pandas as pd
P=os.path.expanduser('~/lab5y/'); SG=set('004690 003380 016710 003100 004360 032190 017390 030210'.split())
MID,NEW=20240401,20261119
SUB=json.load(open(os.path.expanduser('~/research/revacc/sub.json'),encoding='utf-8')); W=json.load(open(P+'wics.json')); CAP=json.load(open(P+'cap_20261224.json'))['data']; NM=json.load(open(P+'universe.json'))
sec=lambda k: SUB.get(k) or (W.get(k) or {}).get('industry') or k
K={int(str(r['date']).replace('-','')):float(r['close']) for r in json.load(open(P+'kospi_naver.json'))['rows']}
K.update({int(a):b for a,b in json.load(open(os.path.expanduser('~/research/kospi_ext.json'))).items()}); K=pd.Series(K).sort_index(); UP=K>K.rolling(60).mean()
B={}
def bars(k):
    if k not in B: a=json.load(open('bars/%s.json'%k)); B[k]=(np.array([int(x[0]) for x in a]),np.array([x[1:] for x in a],float))
    return B[k]
HOLD=dict(fan=60,turn=10,surge=120,conv=120)
def trade(s,k,i,line,mode='gap'):
    """운영 매도 규칙 그대로. mode: naive=손절선 값에 정확히 팔렸다고 봄, gap=갭이면 시가(운영 연구 기준), lock=하한가에 묶인 날은 못 팔고 다음 날 시가.
    반환 (청산 봉, 청산가, 이유) 또는 자료가 끝나면 이유 'open'."""
    D,a=bars(k); o,h,l,c=a[:,0],a[:,1],a[:,2],a[:,3]; n=len(c); e=o[i+1]; pk=e; sup=line; hard={'fan':e*.92,'turn':e*.8}.get(s,0.); H=HOLD[s]
    def locked(t): return mode=='lock' and h[t]<=c[t-1]*.715 and h[t]==l[t]
    def out(t,p,why):
        while t<n and locked(t): t+=1; p=o[t] if t<n else p
        return (t,p,why) if t<n else (n-1,c[-1],'open')
    for t in range(i+1,min(n,i+1+H)):
        if t>i+1 and abs(o[t]/c[t-1]-1)>.305: return None
        if hard>0 and l[t]<=hard: return out(t,hard if mode=='naive' or t==i+1 else min(o[t],hard),'stop' if hard<e else 'trail')
        if s=='turn' and h[t]>=e*1.2: return t,max(o[t],e*1.2) if t>i+1 else e*1.2,'take'
        pk=max(pk,h[t])
        if s=='fan': hard=max(hard,pk*.8)
        if s=='conv' and pk>=e*1.15: hard=max(hard,pk*.88)
        if s in('surge','conv') and c[t]<sup:
            if mode=='naive': return t,sup,'floor'
            return out(t+1,o[t+1],'floor') if t+1<n else (t,c[t],'open')
        if s=='surge': sup=max(sup,l[max(0,t-19):t+1].min()*.99)
    t=i+H
    return (t,c[t],'time') if t<n else (n-1,c[-1],'open')
def load():
    S=[json.loads(x) for f in glob.glob('sig_*.jsonl') for x in open(f)]; R=[]
    for z in S:
        s,k,i=z['s'],z['code'],z['i']; D,a=bars(k); d=int(z['d']); c=a[:,3]
        cap=(CAP.get(k) or 0)*c[i]/c[-1]; up=bool(UP.get(d,False))
        if cap<3000 or z['amt']<(10 if s=='conv' else 30) or i+1>=len(c): continue
        q=c[max(1,i-59):i+1]/c[max(0,i-60):i][-len(c[max(1,i-59):i+1]):]
        if (abs(q-1)>.31).any() or a[i+1,0]>=c[i]*1.29: continue
        R.append(dict(s=s,code=k,i=i,d=d,ed=int(D[i+1]),e=a[i+1,0],gap=a[i+1,0]/c[i]-1,line=z['line'],rank=z['rank'],cap=cap,amt=z['amt'],up=up,sec=sec(k)))
    X=pd.DataFrame(R).sort_values(['s','code','i']).reset_index(drop=True)
    X['dist']=np.where(X.s=='fan',.08,np.where(X.s=='turn',.2,1-X.line/X.e))
    for m in('naive','gap','lock'):
        z=[trade(r.s,r.code,r.i,r.line,m) for r in X.itertuples()]
        X['x_'+m]=[q[0] if q else -1 for q in z]; X['p_'+m]=[q[1] if q else np.nan for q in z]; X['w_'+m]=[q[2] if q else 'bad' for q in z]; X['r_'+m]=X['p_'+m]/X.e-1
    X=X[X.w_gap!='bad'].copy(); X['xd']=[int(bars(k)[0][x]) for k,x in zip(X.code,X.x_gap)]; X['days']=X.x_gap-X.i
    return X
def use(X,s,market=True):
    x=X[X.s==s]
    if market and s in('surge','conv'): x=x[x.up]
    if market and s=='turn': x=x[x.gap<.02]
    return x
def one(x):
    """같은 종목 보유 중 다시 산 것은 뺀다."""
    keep=[]; til={}
    for j,k,i,e in zip(x.index,x.code,x.i,x.x_gap):
        if i>=til.get(k,-1): keep.append(j); til[k]=e
    return x.loc[keep]
DAYS=np.array([d for d in K.index if d>=20210101]); PATH={}
def path(k):
    if k not in PATH:
        D,a=bars(k); j=np.searchsorted(D,DAYS,'right')-1; PATH[k]=np.where(j>=0,a[np.maximum(j,0),3],np.nan)
    return PATH[k]
def acct(x,N=10,cost=.0035,mode='gap',order=None,risk=None,cap=None,down=None,t0=None,t1=None,wmax=None):
    """한 계좌. 칸=전일 평가금/N. risk: 거래당 잃는 돈 상한(평가금 비율)으로 비중을 줄임. cap: 같은 업종 동시 보유 상한. down: 코스피 60일선 아래일 때 칸 수."""
    x=x[x.w_gap!='bad']; t0=t0 or int(x.ed.min()); t1=t1 or int(DAYS[-1]); T=np.flatnonzero((DAYS>=t0)&(DAYS<=t1)); by={}
    for r in x.itertuples():
        if t0<=r.ed<=t1: by.setdefault(r.ed,[]).append(r)
    cash=1.; pos=[]; eq=[]; tr=[]; miss=0; sk=0; val=1.; inv=[]
    for t in T:
        d=int(DAYS[t]); lim=N if down is None or bool(UP.iloc[UP.index.get_loc(DAYS[t])-1]) else down
        for r in sorted(by.get(d,[]),key=order or (lambda r:-r.rank)):
            if any(p[0].code==r.code for p in pos): continue
            if len(pos)>=lim: miss+=1; continue
            if cap and sum(p[0].sec==r.sec for p in pos)>=cap: sk+=1; continue
            w=1/N if risk is None else min(wmax or 1/N,risk/max(r.dist,.01)); w=min(cash,val*w)
            if w<=1e-9: miss+=1; continue
            cash-=w; pos.append((r,w,getattr(r,'p_'+mode),int(getattr(r,'xd'))))
        for p in [p for p in pos if p[3]<=d]:
            g=p[2]/p[0].e-1-cost; cash+=p[1]*(1+g); tr.append((g,p[0],d)); pos.remove(p)
        val=cash+sum(p[1]*path(p[0].code)[t]/p[0].e for p in pos); eq.append(val); inv.append(1-cash/val)
    eq=np.array(eq); g=np.array([z[0] for z in tr]); st=m=0
    for v in g: st=st+1 if v<=0 else 0; m=max(m,st)
    return dict(mult=eq[-1],dd=(eq/np.maximum.accumulate(np.r_[1.,eq])[1:]-1).min()*100,n=len(g),avg=g.mean()*100 if len(g) else np.nan,streak=m,miss=miss,sk=sk,inv=np.mean(inv)*100,eq=eq,days=DAYS[T])
rng=np.random.default_rng(7)
def ci(v,mo):
    u=np.unique(mo)
    if len(u)<4: return '(표본 부족)'
    ix=[np.flatnonzero(mo==z) for z in u]; b=[v[np.concatenate([ix[j] for j in rng.integers(0,len(u),len(u))])].mean() for _ in range(1000)]; return '(%+.1f~%+.1f)'%tuple(np.quantile(b,[.05,.95]))
def st(t,v,d):
    v=np.asarray(v,float); d=np.asarray(d)
    if len(v)==0: print('  %-30s 0건'%t); return
    s=np.sort(v); w=v[v>0]; l=v[v<=0]
    print('  %-30s %4d건 평균 %+5.1f %s 가운데 %+5.1f 이김 %2.0f%% 이길때 %+5.1f 질때 %+5.1f 최악 %+4.0f 상위5뺌 %+5.1f 상위10뺌 %+5.1f'%(t,len(v),v.mean(),ci(v,d//100),np.median(v),(v>0).mean()*100,w.mean() if len(w) else 0,l.mean() if len(l) else 0,s[0],s[:-5].mean() if len(s)>8 else np.nan,s[:-10].mean() if len(s)>15 else np.nan))
A=lambda t,a: print('  %-34s 계좌 %.2f배 낙폭 %.0f%% 매매 %d 1회 %+.1f%% 연속손실 %d 투자비중 %.0f%% 칸없어 못삼 %d 업종상한 %d'%(t,a['mult'],a['dd'],a['n'],a['avg'],a['streak'],a['inv'],a['miss'],a['sk']))
