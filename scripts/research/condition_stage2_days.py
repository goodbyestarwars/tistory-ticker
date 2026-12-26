"""조건검색 2차 매수 연구: 시장이 크게 오른 날의 날짜별 쏠림 확인. 연구 전용."""
import numpy as np,pandas as pd
D=pd.read_pickle('cond2.pkl'); M=pd.read_pickle('cond2_mkt.pkl'); s=M[M.g==1530].set_index('d').mkt; sg=s.rolling(20).std().shift(); m5=(1+s).rolling(5).apply(np.prod,raw=True).shift()-1
m=D.t//100*60+D.t%100-540; g=(m//5*5).clip(5,390); D['g']=[900+a if a<60 else (9+a//60)*100+a%60 for a in g]; D=D.merge(M,on=['d','g'],how='left'); D['z']=D.mkt/D.d.map(sg); D['m5']=D.d.map(m5)
for e,x in ((5,'None/None/2'),(5,'None/None/1'),(5,'0.03/None/2'),(0,'None/None/1'),(3,'None/None/1')):
    q=D[(D.ent==e)&(D.z>1.5)]; y=q[x]*100-.35; b=y.groupby(q.d).mean(); r=b.values
    print(e,x,'건',len(q),'날',len(b),'건평균 %.2f 하루평균 %.2f 플러스날 %.0f%%'%(y.mean(),b.mean(),(b>0).mean()*100),'최고 3일 빼면 %.2f'%np.sort(r)[:-3].mean(),'직전5일 하락 %.2f(%d일) / 상승 %.2f(%d일)'%(b[m5.reindex(b.index)<0].mean(),(m5.reindex(b.index)<0).sum(),b[m5.reindex(b.index)>=0].mean(),(m5.reindex(b.index)>=0).sum()))
