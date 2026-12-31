import pandas as pd,numpy as np
from port import *
q=pd.read_parquet('nowd/panel.parquet',columns=['dt','mk','C','ok','Code','Marcap','Close','m60']); I=pd.read_parquet('nowd/idx.parquet'); k=I[0]; r=k.pct_change()
raw=pd.read_parquet('nowd/raw.parquet',columns=['Date','Code','mk','Marcap']); kp=raw[raw.mk==0]; tot=kp.groupby('Date').Marcap.sum(); 
top=kp[kp.Code.isin(['005930','000660'])].groupby('Date').Marcap.sum()/tot*100
# 두 종목 뺀 코스피, 동일가중
q['r']=q.groupby('Code',sort=False).C.pct_change(); q['pm']=q.groupby('Code',sort=False).Marcap.shift()
a=q[(q.mk==0)&(q.r.abs()<.31)]; x=a[~a.Code.isin(['005930','000660'])]; exr=(x.r*x.pm).groupby(x.dt).sum()/x.pm.groupby(x.dt).sum(); eq=a[a.ok].groupby('dt').r.mean(); med=None
br=q[q.ok].assign(u=lambda z:z.C>z.m60).groupby('dt').u.mean()*100
T=pd.DataFrame({'코스피':k.values,'삼성하이닉스비중':top.reindex(k.index).values},index=k.index.strftime('%Y%m%d').astype(int)); T['두종목뺀']=(1+exr.reindex(T.index).fillna(0)).cumprod(); T['동일가중']=(1+eq.reindex(T.index).fillna(0)).cumprod(); T['60일선위비율']=br.reindex(T.index); T['변동성60']=(r.rolling(60).std()*np.sqrt(250)*100).values
print(T[T.index//100>=202412].groupby(lambda i:i//100).last().assign(**{c+'지수화':lambda z,c=c:(z[c]/z[c].iloc[0]*100).round(0) for c in ['코스피','두종목뺀','동일가중']})[['코스피지수화','두종목뺀지수화','동일가중지수화','삼성하이닉스비중','60일선위비율','변동성60']].round(1).to_string())
y1=k.pct_change(250)*100; print('1년 상승률 역대 상위',y1.groupby(y1.index.year).max().sort_values(ascending=False).head(6).round(0).to_dict()); vv=T.변동성60; print('변동성 역대',vv.groupby(vv.index//10000).max().sort_values(ascending=False).head(6).round(0).to_dict())
big=(r.abs()>.04); print('하루 4%↑ 변동일/년',big.groupby(big.index.year).sum().to_dict())
s=k[k.index>='2025-01-01']; print('저점',s.idxmin(),'고점',s.idxmax(),s.max()/s.min(), '고점뒤 최대하락',(s/s.cummax()-1).min()); T.to_pickle('T.pkl')
