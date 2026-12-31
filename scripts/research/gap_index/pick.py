# A~Z 조합 연구(2026-12-31). 결과: docs/stock-search/studies/AZ_COMBO_STUDY_2026-12-31.md
import numpy as np,pandas as pd,json
z=np.load('grid.npz'); masks,N,S,W,T,NM=[z[k] for k in ('masks','N','S','W','T','NM')]; names,EX=json.load(open('az.json'))
P=[slice(0,10),slice(10,19),slice(19,24),slice(24,27)]; n=np.stack([N[:,p].sum(1) for p in P],1); mean=np.stack([S[:,p].sum(1) for p in P],1)/np.maximum(n,1)[:,:,None]*100  # K,4,10
tr=(S[:,:19].sum(1)/np.maximum(N[:,:19].sum(1),1)[:,None])*100; te=(S[:,19:].sum(1)/np.maximum(N[:,19:].sum(1),1)[:,None])*100; ntr=N[:,:19].sum(1);nte=N[:,19:].sum(1)
lab=lambda q:''.join(names[i][0] for i in range(26) if q>>i&1)+('+시장' if q>>26&1 else '')
ok=(ntr>=300)&(nte>=100)&(NM[:,0]>=60); print('표본 충분 조건',ok.sum())
A=mean[ok]; print('네 기간 모두 +2%↑',(A>=2).all(1).sum(),' 네 기간 모두 플러스',(A>0).all(1).sum(),'/',ok.sum()*10)
a=tr[ok].ravel();b=te[ok].ravel(); print('선택구간-검증구간 상관',np.corrcoef(a,b)[0,1],'순위',pd.Series(a).corr(pd.Series(b),method='spearman'))
t=T[:,0,:,1]; g=ok[:,None]&(tr>=2)&(mean[:,0]>0)&(mean[:,1]>0); print('학습 통과',g.sum(),'검증 평균',te[g].mean(),'검증 +2%↑ 비율',(te[g]>=2).mean(),'검증 플러스',(te[g]>0).mean(),' 전체 검증 평균',te[ok].mean())
rows=[]
for sc,nm in ((t,'달t'),(tr,'평균')):
    f=np.where(g,sc,-9); i=np.argsort(-f,axis=None)[:3000]; K,E=np.unravel_index(i,f.shape); print(nm,{q:round(float(te[K[:q],E[:q]].mean()),2) for q in(10,50,100,500,3000)}); 
    for k,e in list(zip(K,E))[:25]:
        w=W[k,2:,e].sum(0); nn=nte[k]; print(lab(masks[k]),EX[e],'학습',ntr[k],round(tr[k,e],1),'t',round(t[k,e],1),'기간별',mean[k,:,e].round(1),'검증',nn,round(te[k,e],2),'t',round(T[k,1,e,1],1),'승률',round(w[0]/nn*100),'손익비',round(w[1]/w[0]/(-w[2]/(nn-w[0])),2))
