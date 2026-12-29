from five_lib import *
X=pd.read_pickle('five.pkl'); T=pd.read_pickle('rot5.pkl'); T=T[(T.fill==1)&(T.nd==5)]
print('④ 위험 상한 대 그냥 적게 사기'); y=use(X,'surge')
for w in(.1,.075,.05,.04,.025): A('한 종목 %.1f%%씩'%(w*100),acct(y,risk=9,wmax=w))
for r in(.005,.0075,.01,.015): A('거래당 손실 %.2f%%'%(r*100),acct(y,risk=r))
for n in(1,3,5,10): k=one(y).r_gap.nlargest(n).index; A('크게 번 %d건 못 샀다면'%n,acct(y[~y.index.isin(k)],cost=.007))
b=one(y).nlargest(5,'r_gap'); print(b.assign(nm=b.code.map(NM))[['nm','d','r_gap','days']].round(2).to_string())
print('② 하루 쏠림'); c=one(use(X,'turn')); c=c[c.w_gap!='open']
def fl(k,d,n):
    F=json.load(open(P+'cache/%s.json'%k))['flow']; ks=sorted(q for q in F if q<=str(d))[-n:]; return sum(F[q][0]+F[q][1] for q in ks) if ks and ks[-1]==str(d) else np.nan
a=np.array([fl(k,d,1) for k,d in zip(c.code,c.d)]); q=np.array([fl(k,d,2) for k,d in zip(c.code,c.d)])-a; m=(a>0)&(q<0); no=c.d.values!=20260729
for t,z in(('전환일',m),('전환 아님',~m)):
    st(t+' (7-29 뺌)',c[z&no].r_gap*100-.35,c[z&no].d); g=c[z].groupby('d').r_gap.mean(); st(t+' 날짜평균',g.values*100-.35,g.index.values)
st('전체 (7-29 뺌)',c[no].r_gap*100-.35,c[no].d)
for t,z in(('60일선 위',c.up),('60일선 아래',~c.up)): g=c[z].groupby('d').r_gap.mean(); st(t+' 날짜평균',g.values*100-.35,g.index.values)
print('③'); 
for t,z in(('전체',T),('11-24 뺌',T[T.d!=20261124])): st(t,z.rT.values*100-.35,z.d.values)
print('⑤ 거래대금'); v=X[(X.s=='conv')&X.up]
for lo,hi in((10,30),(30,1e9),(50,1e9)): z=one(v[(v.amt>=lo)&(v.amt<hi)]); st('%d억~'%lo,z.r_gap*100-.35,z.d)
