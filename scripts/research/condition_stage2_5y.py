"""시장이 크게 오른 날 장 끝에 강한 종목을 사서 1~3일 보유: 일봉 5년 확인. 연구 전용."""
import glob,json,os,numpy as np,pandas as pd
from multiprocessing import Pool
def f(p):
    try: px=json.load(open(p))['px']
    except Exception: return None
    if len(px)<60: return None
    x=pd.DataFrame([r[:6] for r in px],columns=list('dohlcv')).astype(float); x['code']=os.path.basename(p)[:6]; pc=x.c.shift(); x['chg']=x.c/pc-1; x['val']=(x.h+x.l+x.c)/3*x.v
    x['ma20']=x.c/x.c.rolling(20).mean()-1; x['volx']=x.v/x.v.shift().rolling(20).mean(); x['fh']=x.c/x.h-1; x['gap']=x.o/pc-1; x['atr']=(x.h/x.l-1).shift().rolling(5).mean()
    x['o1']=x.o.shift(-1)/x.c-1
    for k in (1,2,3,5): x['c%d'%k]=x.c.shift(-k)/x.c-1
    x['h2']=np.maximum(x.h.shift(-1),x.h.shift(-2))/x.c-1; x['oo']=x.c.shift(-3)/x.o.shift(-1)-1
    bad=(x.chg.abs()>.305)|(x.v<=0); x['bad']=bad.rolling(6,min_periods=1).max().shift(-5).fillna(1)>0; return x
if __name__=='__main__':
    os.nice(10)
    with Pool(4) as p: A=pd.concat([a for a in p.imap_unordered(f,glob.glob(os.path.expanduser('~/lab5y/cache/*.json')),16) if a is not None])
    A=A[(A.v>0)&(A.chg.abs()<.305)]; m=A.groupby('d').chg.median(); m=m[A.groupby('d').size()>500]; z=m/m.rolling(20).std().shift(); m5=m.rolling(5).sum().shift(); hi=(1+m).cumprod(); dd=hi/hi.rolling(60).max()-1
    A['z']=A.d.map(z); A['m5']=A.d.map(m5); A['dd']=A.d.map(dd); A['y']=(A.d//10000).astype(int); A=A[~A.bad&(A.c>=1000)]; C=.0035
    S=A[(A.chg>=.04)&(A.chg<=.24)&(A.val>=1e10)]; print('기간',A.d.min(),A.d.max(),'강한날',int((z>1.5).sum()))
    def show(n,q):
        for x in ('o1','c1','c2','c3','oo'):
            r=q[x]-C; b=r.groupby(q.d).mean(); yy=b.groupby((b.index//10000).astype(int)).mean()*100
            print(n,x,'건',len(q),'날',len(b),'건 %.2f%% 하루 %.2f%% 중간 %.2f 플러스날 %.0f%%'%(r.mean()*100,b.mean()*100,b.median()*100,(b>0).mean()*100),yy.round(2).to_dict())
    show('모든날',S); show('z>1.5',S[S.z>1.5]); show('z>1.72',S[S.z>1.72]); show('z>1.72 갭<1.4%',S[(S.z>1.72)&(S.gap<.0137)])
    show('z>1.5 아무종목',A[(A.z>1.5)&(A.val>=1e10)]); show('z>1.5 직전5일↑',S[(S.z>1.5)&(S.m5>0)]); show('z>1.5 직전5일↓',S[(S.z>1.5)&(S.m5<=0)])
    # 추가 조건으로 살아나는지: 2021~24에서 고르고 2025~ 확인
    Q=S[S.z>1.5].copy(); t=Q.y<=2024; res=[]
    for f1 in ('chg','ma20','volx','fh','gap','atr','val','z','m5','dd'):
        for c in np.unique(Q[f1][t].quantile([.1,.2,.4,.6,.8,.9])):
            for s in (1,-1):
                k=(Q[f1]-c)*s>0
                for x in ('o1','c1','c2','c3','c5'):
                    r=(Q[x]-C)*100; a=r[k&t]; b=r[k&~t]
                    if len(a)>150 and len(b)>50: res.append((a.groupby(Q.d[k&t]).mean().mean(),b.groupby(Q.d[k&~t]).mean().mean(),f1,'>' if s>0 else '<',round(float(c),3),x,len(a),len(b)))
    res.sort(reverse=True); print('조건수',len(res)); [print('%.2f → %.2f'%r[:2],*r[2:]) for r in res[:12]]
