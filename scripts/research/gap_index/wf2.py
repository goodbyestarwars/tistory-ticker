# A~Z 조합 연구(2026-12-31). 결과: docs/stock-search/studies/AZ_COMBO_STUDY_2026-12-31.md
from port import *
import json
w=np.load('wf.npz'); sc=w['sc']; q=np.load('az.npz'); M,R=q['M'],q['R']; l20=d.l20.values; code=d.Code.astype('category').cat.codes.values; base=d.ok.values&~np.isnan(R[:,0])&(dt<=20260911)&(dt>=20080101)
def cool(ix,n=20):
    keep=[];last={}
    for t in ix:
        c=code[t]
        if di[t]-last.get(c,-99)>=n: keep.append(t); last[c]=di[t]
    return np.array(keep)
def ev(ix,k=dict(arm=.2,tr=.2)): return trades(pd.DataFrame({'t':ix,'S':l20[ix]}),**k)
def report(nm,x,pri=None,ref=2008):
    print('\n##',nm); print(stats(x).to_string()); g=x.groupby(x.dt//10000).ret; y=(g.mean()*100).round(1); print('연도별',y.to_dict()); w=x.ret[x.ret>0];l=x.ret[x.ret<=0]; print('손익비',round(w.mean()/-l.mean(),2),'이익합/손실합',round(w.sum()/-l.sum(),2),'플러스해',(y>0).sum(),'/',len(y))
    if pri is not None:
        for s in (10,20):
            c,k,n=account(x,pri,s); print(s,'칸\n',summ(c,k,n))
    return x
if __name__=='__main__':
    rng=np.random.default_rng(0)
    for th in (1,5,10):
        ix=cool(np.flatnonzero(base&(sc>=th))); ix=ix[np.argsort(dt[ix],kind='stable')]; x=report(f'매년 다시 뽑기, 합의 {th}개 이상',ev(ix),sc.astype(float)+rng.random(len(d))*.5)
        x.to_pickle(f'wf{th}.pkl')
    # 같은날 무작위
    al=np.flatnonzero(base); by=pd.Series(al).groupby(dt[al]).apply(np.array).to_dict(); ct=np.concatenate([rng.choice(by[z],3) for z in dt[ix]]); report('대조: 같은 날 아무 종목(합의10과 같은 날)',ev(ct))
    m=pd.Series(ev(ct).pipe(lambda c:c.groupby('dt').ret.mean())); y=x.assign(ret=x.ret-x.dt.map(m)).dropna(); print('초과\n',stats(y)[['건수','평균','하한','상한']].to_string())
