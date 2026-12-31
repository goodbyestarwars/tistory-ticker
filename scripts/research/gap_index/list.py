# A~Z 최근 해당 종목 조회(연구용)
import pandas as pd,numpy as np,json
d=pd.read_parquet('panel.parquet'); q=np.load('az.npz'); M=q['M']; names,_=json.load(open('az.json')); X=pd.read_parquet('feat.parquet'); MM=M|((d.kup.values==1).astype(np.int64)<<26); rl=np.load('../rules27.npy')
L=max(d.dt); print('최신',L, d.groupby('dt').kup.first().tail(5).to_dict()); idx=pd.read_parquet('idx.parquet')[0]; print('코스피 60일선 대비%',((idx/idx.rolling(60).mean()-1)*100).tail(3).round(1).to_dict())
nm=pd.read_parquet('marcap/data/marcap-2026.parquet',columns=['Code','Name','Date']); nm=nm.sort_values('Date').drop_duplicates('Code',keep='last').set_index('Code').Name
r=d[d.dt>=20261217].copy(); i=r.index; F=1<<26; r['점수']=[sum(((MM[k]|F)&m)==m for m in rl) for k in i]; r['시장빼고']=0
lt={a[0]:j for j,a in enumerate(names)}; c=sum(1<<lt[z] for z in 'CNPY'); r['CNPY']=(M[i]&c)==c; r['이름']=r.Code.map(nm); r['글자']=[''.join(names[j][0] for j in range(26) if M[k]>>j&1) for k in i]; r['틈']=((-X['1년고점거리']+X['60바닥거리'])[i]*100).round(0); r=r[r.ok]; f=r.Close/r.C; r['매도선']=(r.l20*f).round(0); r['시총조']=(r.Marcap/1e12).round(2); r['대금억']=(r.amt20/1e8).round(0)
z=r[(r.CNPY)|(r.점수>=5)]; print(z.sort_values(['dt','점수'])[['dt','Code','이름','점수','CNPY','Close','매도선','틈','시총조','대금억','글자']].to_string())
t=r[r.dt==L]; g=sum(1<<lt[z] for z in 'CNY'); print('대기(C·N·Y, 거래만 기다림)\n',t[(M[t.index]&g)==g].sort_values('Marcap',ascending=False)[['Code','이름','점수','Close','매도선','틈','시총조','대금억','글자']].to_string())
