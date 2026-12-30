# 틈 지수 연구(2026-12-31). 실행 순서와 결과: docs/stock-search/studies/GAP_INDEX_STUDY_2026-12-31.md
import pandas as pd,numpy as np
L=[]
for y in range(1999,2027):
    d=pd.read_parquet(f'marcap/data/marcap-{y}.parquet')

    d=d.rename(columns={'ChagesRatio':'ChangesRatio'})
    d=d[d.Market.astype(str).str.startswith(('KOSPI','KOSDAQ'))]
    d['Code']=d.Code.astype(str).str.zfill(6)
    d=d[d.Code.str.endswith('0')&~d.Name.astype(str).str.contains('스팩|기업인수목적')]
    L.append(d[['Date','Code','Market','Open','High','Low','Close','Changes','ChangesRatio','Volume','Amount','Marcap']])
d=pd.concat(L); d['mk']=d.Market.astype(str).str.startswith('KOSDAQ').astype('int8'); d=d.drop(columns='Market')
d['Date']=pd.to_datetime(d.Date); d=d.drop_duplicates(['Code','Date']).sort_values(['Code','Date']).reset_index(drop=True)
print(len(d),d.Code.nunique(),d.Date.min(),d.Date.max(), d.isna().sum())
d.to_parquet('raw.parquet')
# 수정계수 점검
p=d.groupby('Code').Close.shift(); base=d.Close-d.Changes; r=base/p
print('기준가≠전일종가', (abs(r-1)>.001).sum(), 'ratio incons', (abs((d.Close/base-1)*100-d.ChangesRatio)>.2).sum())
print(d.assign(r=r)[(r<.6)|(r>1.6)].groupby(d.Date.dt.year).size())
x=(d.Close/p-1); print('비정상 일수익(무조정)',(abs(x)>.31).sum(),' 조정후',(abs(d.Close/base-1)>.31).sum())
for c,s,e in [('005930','2018-04-25','2018-05-08'),('035720','2021-04-08','2021-04-19'),('247540','2022-06-20','2022-06-30')]:
    print(d[(d.Code==c)&d.Date.between(s,e)][['Date','Open','Close','Changes','ChangesRatio','Volume']])
