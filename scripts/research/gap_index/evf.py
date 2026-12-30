# 틈 지수 연구(2026-12-31). 실행 순서와 결과: docs/stock-search/studies/GAP_INDEX_STUDY_2026-12-31.md
import pandas as pd,numpy as np
e=pd.read_pickle('e120.pkl'); X=pd.read_parquet('feat.parquet'); e=e.join(X,on='t'); 
e['위험폭']=1-e.Slow/e.C; e['고점까지']=e.P/e.C-1; e.to_pickle('ef.pkl'); h=e[e.hLow==1]
for w in('f20','f60','x3'): h['e'+w]=h[w]-h['b_'+w]
cols=['len','touch','depth','angle','retr','tratio','voldry','volbrk','rngdry','acc','tests','hBrk','hLine','rs','위험폭','고점까지','kup','mup','Marcap']+list(X.columns); R=[]
for c in cols:
    q=dict(재료=c)
    for p,x in h.groupby('per'):
        for w in('ef20','ef60','ex3'):
            q[w+'_'+p[0]]=x[c].corr(x[w],method='spearman')*100
    R.append(q)
print(len(h));print(pd.DataFrame(R).set_index('재료').round(1).sort_values('ef60_B').to_string())
