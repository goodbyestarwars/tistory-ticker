"""상승 단계 + 영업이익 증가율순 보유가 운인지: 시작일 24개·보유 기간·순위·칸 수·거래대금·미래 급변 제외 여부. 연구 전용."""
import json,os,re,glob,numpy as np,pandas as pd; from multiprocessing import Pool; from stage_build import H,B5,SG,sma,grow,COST
EN=json.load(open(B5+'earn.json')); U=json.load(open(B5+'universe.json'))
K=json.load(open(B5+'kospi_naver.json')); K=K.get('rows',K) if isinstance(K,dict) else K; K={int(str(x['date']).replace('-','')):x['close'] for x in K}; days=np.array([d for d in sorted(K) if d>=20210628]); T=len(days); kv=np.array([K[d] for d in days])
def load(p):
    c=os.path.basename(p)[:-5]; a=np.array([[float(z or 0) for z in x[:6]] for x in json.load(open(p)).get('px') or []])
    if len(a)<200 or (a[:,1:5]<=0).any(): return None
    d=a[:,0].astype(int); o,h,l,cl,v=a[:,1:].T; m=sma(cl,150); m30=np.r_[np.full(30,np.nan),m[:-30]]; am=sma(cl*v,20); g=grow(EN[c],d); bad=np.r_[False,np.abs(cl[1:]/cl[:-1]-1)>.305]; pb=pd.Series(bad).rolling(60,min_periods=1).max().values>0
    i=np.searchsorted(d,days,'right')-1; ok=(i>=184)&(d[np.maximum(i,0)]==days); i=np.maximum(i,0); fb=np.array([bad[j:j+130].any() for j in i])
    n=np.minimum(i+1,len(d)-1); rs=np.where(i>=120,cl[i]/cl[np.maximum(i-120,0)]-1,np.nan)
    return c,o[n],cl[i],np.where(ok&(v[n]>0)&(cl[i]>=1000)&~pb[i],am[i],0),np.where((m[i]/m30[i]>1.04)&(cl[i]>m[i]),2,0),g[i,0],g[i,1],g[i,3],fb,rs
def sim(a):
    name,cond,rank,hold,N,amt,fut,start,jit=a; rg=np.random.default_rng(start*7+jit); cash=1.;pos={};eq=[];tr=[]
    st2,g,g1,op=S,GR,G1,OP
    for t in range(start,T):
        val=cash+sum(p[0]*C[k,t-1]/p[2] for k,p in pos.items()) if t else 1.
        if len(pos)<N and t>0:
            s=t-1; m=(A[:,s]>=amt)&(OPN[:,s]>0); 
            if '단계' in cond: m&=st2[:,s]==2
            if '증가' in cond: m&=g[:,s]>0
            if '가속' in cond: m&=(g[:,s]>g1[:,s])
            if '흑자' in cond: m&=op[:,s]>0
            if '2배' in cond: m&=g[:,s]>=1
            if '전환제외' in cond: m&=g[:,s]<=5
            if fut: m&=~FB[:,s]
            ix=np.flatnonzero(m); ix=ix[~np.isin(ix,list(pos))]
            if len(ix):
                v={'증가율':np.minimum(g[ix,s],1e3),'증가율5':np.minimum(g[ix,s],5),'상승률':np.nan_to_num(RS[ix,s],nan=-9),'무작위':np.zeros(len(ix))}[rank]; o=ix[np.lexsort((rg.random(len(ix)),-v))]
                if jit: o=rg.permutation(o[:30])
                for k in o[:N-len(pos)]:
                    w=min(cash,val/N)
                    if w<=1e-6: break
                    cash-=w; pos[k]=[w,min(t+hold-1,T-1),OPN[k,s]]
        for k in [k for k,p in pos.items() if p[1]<=t]: p=pos.pop(k); x=C[k,t]/p[2]-1-COST; cash+=p[0]*(1+x); tr.append((x,k))
        eq.append(cash+sum(p[0]*C[k,t]/p[2] for k,p in pos.items()))
    e=np.array(eq); q=np.array([x for x,_ in tr]); i24=np.searchsorted(days,20240101)-start; kk=kv[start:]
    return a,e[-1]/(kk[-1]/kk[0]),e[-1],(e/np.maximum.accumulate(e)-1).min()*100,(q>0).mean()*100,q[q>0].mean()/-q[q<=0].mean(),q.mean()*100,e[i24]/(kk[i24]/kk[0]),e[-1]/e[i24]/(kk[-1]/kk[i24]),np.median(q)*100
if __name__=='__main__':
    F=[p for p in sorted(glob.glob(H+'*.json')) if (k:=os.path.basename(p)[:-5]).endswith('0') and EN.get(k) and k not in SG and not re.search('스팩|리츠',U.get(k,''))]
    with Pool(4) as P: Z=[z for z in P.map(load,F,16) if z]
    OPN,C,A,S,GR,G1,OP,FB,RS=[np.array([z[i] for z in Z]) for i in range(1,10)]
    B=('상승단계+이익증가','증가율5',120,10,3e9,False); J=[('기준',)+B]+[('미래급변 제외',)+B[:5]+(True,)]+[('보유%d'%h,)+B[:2]+(h,)+B[3:] for h in (20,60,90,180,240)]+[('%d칸'%n,)+B[:3]+(n,)+B[4:] for n in (5,20)]+[('거래대금%d억'%(x/1e8),)+B[:4]+(x,False) for x in (1e9,1e10)]
    J+=[(n,c,r)+B[2:] for n,c,r in (('증가율 상한없음','상승단계+이익증가','증가율'),('증가율 5배 이하만','상승단계+이익증가+전환제외','증가율'),('흑자','상승단계+이익증가+흑자','증가율5'),('흑자+5배 이하','상승단계+이익증가+흑자+전환제외','증가율5'),('가속','상승단계+이익증가+가속','증가율5'),('2배↑ 무작위','상승단계+이익2배','무작위'),('상승단계+이익증가 무작위','상승단계+이익증가','무작위'),('단계 없이 증가율순','이익증가','증가율5'),('상승단계 상승률순','상승단계','상승률'),('상승단계+이익증가 상승률순','상승단계+이익증가','상승률'),('상승단계 무작위','상승단계','무작위'),('아무 종목 무작위','','무작위'))]
    X=[j+(s,0) for j in J for s in range(1,121,10)]+[('상위30 중 무작위10',)+B+(s,1) for s in range(1,121,10)]
    with Pool(4) as P: O=P.map(sim,X,4)
    print('종목',len(Z),'코스피 %.2f배'%(kv[-1]/kv[0])); print('시작일 12개(10일 간격): 코스피 대비 배율 가운데(최저~최고) | 앞3년 뒤3년 코스피 대비 | 낙폭 승률 손익비 회당 중간값')
    for n in dict.fromkeys(x[0] for x in X):
        o=np.array([z[1:] for z in O if z[0][0]==n]); m=np.median(o,0); print('%-24s %.2f(%.2f~%.2f) 최종%.2f배 | 앞%.2f 뒤%.2f | 낙폭%.0f 승%.0f 비%.1f 회당%+.1f 중간%+.1f'%(n,m[0],o[:,0].min(),o[:,0].max(),m[1],m[6],m[7],m[2],m[3],m[4],m[5],m[8]))
