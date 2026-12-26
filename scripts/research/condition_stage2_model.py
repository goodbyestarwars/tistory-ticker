"""전체 특징으로 매달 새로 학습해 다음 달 종목을 고르는 확인(미래 자료 미사용). 연구 전용."""
import os,numpy as np,pandas as pd
from multiprocessing import Pool
os.environ['OMP_NUM_THREADS']='1'
from sklearn.ensemble import HistGradientBoostingRegressor as G
D=pd.read_pickle('cond2.pkl'); M=pd.read_pickle('cond2_mkt.pkl'); F=list(D.columns[3:24]); X=list(D.columns[24:87])
m=D.t//100*60+D.t%100-540; g=(m//5*5).clip(5,390); D['g']=[900+a if a<60 else (9+a//60)*100+a%60 for a in g]; D=D.merge(M,on=['d','g'],how='left')
sg=M[M.g==1530].set_index('d').mkt.rolling(20).std().shift(); D['z']=D.mkt/D.d.map(sg); D['rel']=D.chg-D.mkt; D['wait']=m.values-(D.cap//100*60+D.cap%100-540); F+=['mkt','z','rel','wait','ent']
D=D[~(D.z<-1)].reset_index(drop=True); D['m']=D.d//100; ms=sorted(D.m.unique()); dl=np.sort(D.d.unique())
def job(a):
    x,mo=a; te=D[D.m==mo]; cut=dl[max(0,np.searchsorted(dl,te.d.min())-3)]; tr=D[D.d<cut]; y=tr[x].clip(-.15,.2)
    w=1/tr.groupby('d').d.transform('size'); p=sum(G(max_iter=150,learning_rate=.05,max_leaf_nodes=15,min_samples_leaf=300,l2_regularization=5,random_state=s).fit(tr[F],y,sample_weight=w).predict(te[F]) for s in (0,1))
    return x,pd.DataFrame({'d':te.d,'t':te.t,'code':te.code,'p':p,'r':te[x]-.0035,'e':te.ent})
if __name__=='__main__':
    os.nice(10); T=['0.03/0.03/0','0.03/None/2','0.05/0.03/0','None/0.03/0','None/0.05/1','None/None/2']
    with Pool(4) as P: O=P.map(job,[(x,mo) for x in T for mo in ms[4:]],1)
    for x in T:
        A=pd.concat([o for n,o in O if n==x]); A=A.sort_values('p',ascending=False).drop_duplicates(['d','code']); s=[]
        for k in (1,3,10): 
            q=A.groupby('d').head(k); b=q.groupby('d').r.mean()*100; s.append('하루%d개 %.2f%%(승%.0f, 오차±%.2f)'%(k,b.mean(),(q.r>0).mean()*100,b.std()/len(b)**.5*2))
        q=A.groupby('d').head(1); print(x,'날',A.d.nunique(),'전체 %.2f'%(A.groupby('d').r.mean().mean()*100),*s,'월별1개',(q.groupby(q.d//100).r.mean()*100).round(1).tolist())
