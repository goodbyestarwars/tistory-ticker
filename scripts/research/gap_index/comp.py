# 틈 지수 연구(2026-12-31). 실행 순서와 결과: docs/stock-search/studies/GAP_INDEX_STUDY_2026-12-31.md
import pandas as pd,numpy as np
d=pd.read_parquet('panel.parquet'); X=pd.read_parquet('feat.parquet')
u=d.ok&d.f20.notna()&(d.dt<=20260911)
Y=d.loc[u,['Code','dt','mk','kup','mup','f20','f60','x3','x1','b_f20','b_f60','b_x3','b_x1','Marcap']].copy(); X=X[u]
y=Y.dt//10000; Y['p']=np.select([y<=2009,y<=2018,y<=2023],['A00-09','B10-18','C19-23'],'D24-26')
rk=lambda c:X[c].groupby(Y.dt).rank(pct=True)
R=pd.DataFrame({'급등없음':1-rk('최대급등20'),'변동작음':1-rk('변동폭'),'갭누적없음':1-rk('밤힘60'),'바닥가까움':1-rk('60바닥거리'),'고점가까움':rk('1년고점거리'),'손바뀜적음':1-rk('회전20'),'급락없음':rk('최대급락20')}).astype('float32')
S={'가격6':['급등없음','변동작음','갭누적없음','바닥가까움','고점가까움','급락없음'],'가격6+손바뀜':list(R),'고점+바닥':['고점가까움','바닥가까움'],'고점+바닥+급등없음+갭':['고점가까움','바닥가까움','급등없음','갭누적없음'],'고점+바닥+급등+갭+손바뀜':['고점가까움','바닥가까움','급등없음','갭누적없음','손바뀜적음']}
def show(m):
    o=Y[m]; r={}
    for p,g in o.groupby('p'):
        n=g.groupby('dt')[['f20','f60','x3','x1']].mean().mean()*100-.35
        r[p]=dict(n=len(g),f20=n.f20,f60=n.f60,x3=n.x3,x1=n.x1,ex20=(g.f20-g.b_f20).groupby(g.dt).mean().mean()*100,ex60=(g.f60-g.b_f60).groupby(g.dt).mean().mean()*100)
    return pd.DataFrame(r).T.round(2)
for k,v in S.items():
    s=R[v].mean(axis=1); Y['s_'+k]=s.groupby(Y.dt).rank(pct=True).astype('float32')
    print('\n###',k)
    t=pd.DataFrame({'p':Y.p,'q':np.minimum((Y['s_'+k]*10).astype(int),9),'dt':Y.dt,'f20':Y.f20,'f60':Y.f60,'x3':Y.x3}).groupby(['p','q','dt']).mean().groupby(['p','q']).mean()*100-.35
    print('60일 10분위\n',t.f60.unstack().round(1).to_string()); print('상위10%\n',show(Y['s_'+k]>.9).to_string())
uni=show(slice(None)) if False else None
Y=Y.join(R); Y.to_parquet('score.parquet')
e=pd.read_pickle('e120.pkl').set_index('t'); 
for k in S:
    sc=Y['s_'+k]
    for nm,ev in [('모양+지지지킴',e[e.hLow==1]),('모양+지지깨짐',e[e.hLow==0])]:
        i=ev.index.intersection(Y.index); 
        for a,b in [(0,.5),(.7,1),(.9,1)]:
            m=i[(sc[i]>a)&(sc[i]<=b)]; print('\n',k,nm,'점수',a,b); print(show(Y.index.isin(m)).to_string())
