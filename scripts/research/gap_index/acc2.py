# A~Z 조합 연구(2026-12-31). 결과: docs/stock-search/studies/AZ_COMBO_STUDY_2026-12-31.md
from port import *
import json
w=np.load('wf.npz')['sc'].astype(float); X=pd.read_parquet('feat.parquet',columns=['1년고점거리','60바닥거리']); g=np.nan_to_num((-X['1년고점거리']+X['60바닥거리']).values,nan=9)
def go(nm,x,pri=None,seeds=12):
    print('\n##',nm,'첫신호',x.dt.min())
    for s in (10,20):
        o=[]
        for sd in range(seeds):
            r=np.random.default_rng(sd).random(len(d)); c,k,n=account(x,(pri+r*.5) if pri is not None else r,s); o.append((c.iloc[-1],(c/c.cummax()-1).min()*100,c,n))
        o.sort(key=lambda z:z[0]); m=o[len(o)//2]; print(s,'칸 최종 최저/중간/최고',*[round(o[i][0],2) for i in (0,len(o)//2,-1)],'낙폭 최악/중간',round(min(z[1] for z in o)),round(np.median([z[1] for z in o]))); print(summ(m[2],k,m[3]))
for s in (10,20):
    c,k,n=account(pd.read_pickle('xf.pkl').assign(per=''),-g,s); print('틈 결합형',s,summ(c,k,n))
go('틈 결합형 무작위순위',pd.read_pickle('xf.pkl'),seeds=8)
go('매년 다시 뽑기 합의5',pd.read_pickle('wf5.pkl'),w); go('CNPY+시장',pd.read_pickle('s_CNPY.pkl')); go('CNY+시장',pd.read_pickle('s_CNY.pkl'))
x=pd.read_pickle('s_CNPY.pkl'); pri=np.zeros(len(d)); 
