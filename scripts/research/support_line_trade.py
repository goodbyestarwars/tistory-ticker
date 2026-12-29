# -*- coding: utf-8 -*-
"""지지라인 매매(사용자 그림, 종가배팅과 별개) 5년 일봉 검증. 연구 전용.
지지선 S = 신호일 6~25거래일 전 저가 최저(미리 정해진 선). 지수 하락 = 최근 5거래일 안 코스피 -1.5%↓ 하루.
A 버팀: 최근 6봉 저가가 S의 -1% 안쪽을 안 깸, 종가는 S 위 0~8%.  B 회복: 직전 1~2봉 종가가 S 아래였다가 오늘 종가가 S 위(그 전엔 안 깸).
매수 다음 날 시가. 매도: ① 종가가 S 아래면 다음 날 시가(최대 60일) ② ①+ +15% 넘으면 고점 -12%. 비용 0.35%.
비교군: 같은 날 같은 관문, 종가가 S 위 0~8%인데 지수 하락 조건이 없는 날(평상시 지지선 근처) / 같은 날 지지선을 깨고 못 올라온 종목."""
import json,os,glob,numpy as np,pandas as pd
P=os.path.expanduser('~/lab5y/'); MID=20240401; CO=.35
CAP=json.load(open(P+'cap_20261224.json'))['data']
K={int(str(r['date']).replace('-','')):float(r['close']) for r in json.load(open(P+'kospi_naver.json'))['rows']}
K.update({int(a):b for a,b in json.load(open(os.path.expanduser('~/research/kospi_ext.json'))).items()}); K=pd.Series(K).sort_index(); KR=K.pct_change(); DROP=set(int(d) for d in KR.index[KR<=-.015])
def exitp(o,h,l,c,i,S,trail):
    e=o[i+1]; pk=e; n=len(c)
    for t in range(i+1,min(n,i+61)):
        if t>i+1 and abs(o[t]/c[t-1]-1)>.305: return None
        pk=max(pk,h[t])
        if trail and pk>=e*1.15 and l[t]<=pk*.88: return (min(o[t],pk*.88) if t>i+1 else pk*.88)/e-1,t-i
        if c[t]<S: return (o[t+1]/e-1,t+1-i) if t+1<n else (c[t]/e-1,t-i)
    t=min(n-1,i+60); return c[t]/e-1,t-i
R=[]
for f in glob.glob('bars/*.json'):
    k=os.path.basename(f)[:6]; a=json.load(open(f))
    if len(a)<80: continue
    D=np.array([int(x[0]) for x in a]); o,h,l,c,v=[np.array([x[j] for x in a],float) for j in range(1,6)]
    amt=pd.Series(c*v).rolling(20).mean().values/1e8; cap=(CAP.get(k) or 0)*c/c[-1]
    busy=-1
    for i in range(26,len(c)-2):
        if i<=busy or amt[i]<30 or cap[i]<3000 or o[i+1]<=0: continue
        S=l[i-25:i-5].min()
        if not(S>0) or not(0<=c[i]/S-1<=.08): continue
        win=D[i-4:i+1]; drop=any(int(d) in DROP for d in win)
        cl=c[i-5:i]; A=l[i-5:i+1].min()>=S*.99
        br=cl<S; Bk=bool(br[-2:].any()) and not br[:-2].any() and c[i]>S
        typ='A' if A else ('B' if Bk else ('N' if not br.any() and l[i-5:i+1].min()>=S*.97 else None))
        if typ is None: continue
        r1=exitp(o,h,l,c,i,S,False); r2=exitp(o,h,l,c,i,S,True)
        if r1 is None or r2 is None: continue
        R.append(dict(k=k,d=int(D[i]),typ=typ,kd=drop,r1=r1[0]*100-CO,hd=r1[1],r2=r2[0]*100-CO,hd2=r2[1],dist=c[i]/S-1))
        if typ in('A','B') and drop: busy=i+r1[1]
X=pd.DataFrame(R); X.to_pickle('support_line.pkl')
def rep(t,g,col='r1'):
    if len(g)<20: print('  %-40s %d'%(t,len(g))); return
    f=g.d<MID; y=np.sort(g[col].values); dm=g.groupby('d')[col].mean()
    print('  %-40s %5d건 %4d일 앞 %+5.2f 뒤 %+5.2f 날평균 %+5.2f 가운데 %+5.1f 이김 %2.0f%% 상위10뺌 %+5.2f 보유 %4.1f일'%(t,len(g),g.d.nunique(),g[col][f].mean(),g[col][~f].mean(),dm.mean(),np.median(y),(y>0).mean()*100,y[:-10].mean(),g['hd' if col=='r1' else 'hd2'].mean()))
for col,nm in(('r1','매도① 지지선 종가 이탈'),('r2','매도② ①+ +15%뒤 고점-12%')):
    print('\n###',nm)
    rep('그림 A: 지수 하락 속 지지 버팀',X[(X.typ=='A')&X.kd],col); rep('그림 B: 지수 하락 속 깼다가 1~2봉 회복',X[(X.typ=='B')&X.kd],col)
    rep('그림 A+B',X[X.typ.isin(['A','B'])&X.kd],col)
    rep('비교: 평상시(지수 하락 없음) 지지선 근처 A',X[(X.typ=='A')&~X.kd],col); rep('비교: 평상시 B',X[(X.typ=='B')&~X.kd],col)
    rep('비교: 지수 하락 속 근처지만 A/B 아님',X[(X.typ=='N')&X.kd],col)
g=X[X.typ.isin(['A','B'])&X.kd]; print('\n연도별 매도①',g.groupby(g.d//10000).r1.agg(['size','mean']).round(2).T.to_string())
print('지지선까지 거리별',g.groupby(pd.cut(g.dist,[0,.02,.04,.06,.08])).r1.agg(['size','mean']).round(2).T.to_string())
