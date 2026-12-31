# A~Z 조합 연구(2026-12-31). 결과: docs/stock-search/studies/AZ_COMBO_STUDY_2026-12-31.md
from wf import *
from wf2 import cool,ev,report
b=d.ok.values&~np.isnan(R[:,0])&(dt<=20260911)&(dt>=20000101); ltr={a[0]:i for i,a in enumerate(names)}
f=lambda c,g:np.flatnonzero(b&((MM&(sum(1<<ltr[z] for z in c)|(g<<26)))==(sum(1<<ltr[z] for z in c)|(g<<26))))
rng=np.random.default_rng(0); al=np.flatnonzero(b); by=pd.Series(al).groupby(dt[al]).apply(np.array).to_dict()
near=np.flatnonzero(b&((M>>ltr['C'])&1==1)); bn=pd.Series(near).groupby(dt[near]).apply(np.array).to_dict()
for c in ('CNPY','CNY','MNTY','TWZ'):
    ix=cool(f(c,1)); ix=ix[np.argsort(dt[ix],kind='stable')]; x=report(c+'+시장',ev(ix)); x.to_pickle(f's_{c}.pkl')
    for nm,B in (('아무 종목',by),('고점10%안 종목',bn)):
        ct=np.concatenate([rng.choice(B[z],3) for z in dt[ix]]); m=ev(ct).groupby('dt').ret.mean(); y=x.assign(ret=x.ret-x.dt.map(m)).dropna(); print('초과 vs 같은날',nm,stats(y)[['평균','하한','상한']].T.to_string())
    for s in (10,20):
        o=[]
        for sd in range(8):
            cc,k,nn=account(x,np.random.default_rng(sd).random(len(d)),s); o.append((cc.iloc[-1],(cc/cc.cummax()-1).min()*100))
        print(s,'칸 8회',np.sort([a for a,_ in o]).round(1),'낙폭',np.sort([a for _,a in o]).round(0),'\n',summ(cc,k,nn))
    print('매도별',{EX[k]:(round(R[ix,k].mean()*100,1),round((R[ix,k]>0).mean()*100),round(R[ix,k][R[ix,k]>0].mean()/-R[ix,k][R[ix,k]<=0].mean(),2),[round(R[ix,k][x.per.values==q].mean()*100,1) for q in ('A00-09','B10-18','C19-23','D24-26')]) for k in range(1,10)} if len(ix)==len(x) else '')
# 민감도 CNPY
X=pd.read_parquet('feat.parquet'); V=pd.read_parquet('panel.parquet',columns=['V','v20p']); vr=(V.V/V.v20p).values; up=C>np.r_[np.nan,C[:-1]]; hi=-X['1년고점거리'].values; ms=X['최대급등20'].values; yk=(X['낮힘60']>X['밤힘60']).values; ku=d.kup.values==1
print('민감도 고점/급등/거래배수'); 
for h_ in (.05,.1,.15):
  for s_ in (.05,.07,.10):
    for v_ in (1.5,2,3):
        ix=cool(np.flatnonzero(b&ku&yk&up&(hi<=h_)&(ms<np.log(1+s_))&(vr>=v_))); y=ev(ix); print(h_,s_,v_,len(y),round(y.ret.mean()*100,1),(y.groupby('per').ret.mean()*100).round(1).tolist())
