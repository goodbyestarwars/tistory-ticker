# 틈 지수 연구(2026-12-31). 실행 순서와 결과: docs/stock-search/studies/GAP_INDEX_STUDY_2026-12-31.md
import pandas as pd,numpy as np
s=open('ev.py').read().split("if __name__")[0].replace("x.query('dt<=20260911 and f20==f20',inplace=True)","x.query('dt>=20261201',inplace=True)"); exec(s)
e,k=run(120,.2); X=pd.read_parquet('feat.parquet',columns=['1년고점거리','60바닥거리']); e['틈']=((-X['1년고점거리']+X['60바닥거리']).reindex(e.t).values*100).round(1)
nm=pd.read_parquet('marcap/data/marcap-2026.parquet',columns=['Code','Name','Date','Close']); nm=nm[nm.Date==nm.Date.max()].set_index('Code'); e['이름']=e.Code.map(nm.Name); e['종가1229']=e.Code.map(nm.Close)
f=d.Close.values/d.C.values; e['신호종가']=(e.C*f[e.t]).round(); e['지지선']=(e.Slow*f[e.t]).round(); 
print('신호',len(e),'틈분포',e.틈.describe()); print(e[(e.hLow==1)&(e.틈<=35)].sort_values('dt')[['dt','Code','이름','틈','신호종가','종가1229','지지선','kup','Marcap']].to_string())
l=d[(d.dt==20261229)]; print('코스피60일선 위',l.kup.iloc[0]); z=d[d.dt>=20261215].groupby('dt').kup.first(); print(z.to_dict())
g=((-X['1년고점거리']+X['60바닥거리'])*100).reindex(l.index)[l.ok]; print('전체종목 틈 분포',(pd.cut(g,[-1,25,35,50,70,999]).value_counts(normalize=True,sort=False)*100).round(1).to_dict(),len(g))
