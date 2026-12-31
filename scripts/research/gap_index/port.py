# 틈 지수·A~Z 조합 연구(2026-12-31). 계좌 시작일 오류 수정본
import pandas as pd,numpy as np,numba as nb
d=pd.read_parquet('panel.parquet',columns=['Code','dt','mk','kup','O','H','L','C','Close','Marcap','ok','l20','f20','h250']); st=np.load('st.npy')
Y=pd.read_parquet('score.parquet',columns=['dt','p','kup','s_고점+바닥','고점가까움','바닥가까움','b_f60']); s2=Y['s_고점+바닥']
end=np.empty(len(d),int)
for a,b in zip(st[:-1],st[1:]): end[a:b]=b
O,H,L,C=[d[x].values for x in 'OHLC']; dt=d.dt.values
days=np.unique(dt); di=np.searchsorted(days,dt); idx=pd.read_parquet('idx.parquet'); kos=idx[0].copy(); kos.index=idx.index.year*10000+idx.index.month*100+idx.index.day; kos=kos.reindex(days).ffill().values
C0=.0035
def trade(t,S,arm=.15,tr=.12,mx=120):
    b=end[t]; e=O[t+1]; pk=e; last=min(t+mx,b-1)
    for u in range(t+1,last+1):
        if arm is not None and pk>=e*(1+arm):
            q=pk*(1-tr)
            if L[u]<=q: return min(O[u],q),u
        if S>0 and C[u]<S: return (O[u+1],u+1) if u+1<b else (C[u],u)
        pk=max(pk,H[u])
    return C[last],last
per=lambda y:'A00-09' if y<2010 else 'B10-18' if y<2019 else 'C19-23' if y<2024 else 'D24-26'
def stats(x,seed=0):
    out=[]
    for p,g in list(x.groupby('per'))+[('전체',x)]:
        r=g.ret*100; w=r[r>0]; l=r[r<=0]; ms=[v.values for _,v in r.groupby(g.dt//100)]
        rng=np.random.default_rng(seed); bs=[np.concatenate([ms[i] for i in rng.integers(0,len(ms),len(ms))]).mean() for _ in range(400)]
        out.append((p,len(g),r.mean(),np.percentile(bs,2.5),np.percentile(bs,97.5),r.median(),(r>0).mean()*100,w.mean(),l.mean(),r.sort_values().iloc[:-max(1,len(r)//20)].mean(),g.hold.mean()))
    return pd.DataFrame(out,columns='기간 건수 평균 하한 상한 중간 승률 이길때 질때 상위5%뺀 보유일'.split()).set_index('기간').round(2)
def trades(ev,**k):
    R=[]
    for t,S in zip(ev.t.values,ev.S.values):
        if H[t+1]==L[t+1] and C[t+1]>C[t]*1.14: continue
        px,u=trade(t,S,**k); R.append((t,u,px/O[t+1]-1-C0,u-t,dt[t]))
    x=pd.DataFrame(R,columns=['t','u','ret','hold','dt']); x['per']=[per(q//10000) for q in x.dt]; return x
def account(x,pri,slots=10):
    x=x.assign(pri=pri[x.t.values]).sort_values(['dt','pri'],ascending=[True,False]); eq=1.;cash=1.;pos=[];curve=[];by={k:v for k,v in x.groupby(di[x.t.values]+1)}; n=0
    d0=di[x.t.values].min()
    rows={}
    for q in range(d0,len(days)):
        # 시가: 종가이탈분/장중청산 모두 당일 처리
        keep=[]
        for t,u,sh,px in pos:
            if di[u]==q: cash+=sh*px*(1-C0/2)
            else: keep.append((t,u,sh,px))
        pos=keep
        if q in by and len(pos)<slots:
            for r in by[q].itertuples():
                if len(pos)>=slots: break
                if any(d.Code.values[z[0]]==d.Code.values[r.t] for z in pos) or di[r.t+1]!=q: continue
                a=min(eq/slots,cash)
                if a<eq/slots*.5: break
                e=O[r.t+1]; sh=a*(1-C0/2)/e; cash-=a; pos.append((r.t,r.u,sh,(r.ret+C0+1)*e)); n+=1
        v=cash
        for t,u,sh,px in pos:
            i=t+1+0; j=rows.get(t,t+1)
            while j+1<=u and di[j+1]<=q: j+=1
            rows[t]=j; v+=sh*(C[j] if di[u]!=q else px)
        eq=v; curve.append((q,eq))
        # 매수 당일 청산건
        k2=[]
        for z in pos:
            if di[z[1]]==q: cash+=z[2]*z[3]*(1-C0/2)
            else: k2.append(z)
        pos=k2
    c=pd.Series([v for _,v in curve],index=[days[q] for q,_ in curve]); k=pd.Series(kos,index=days).reindex(c.index); return c,k,n
def summ(c,k,n):
    o=[]
    for a,b,nm in [(2000e4,2010e4,'A00-09'),(2010e4,2019e4,'B10-18'),(2019e4,2024e4,'C19-23'),(2024e4,2027e4,'D24-26'),(0,9e9,'전체')]:
        r=[]
        for z in (c,k):
            z=z[(z.index>=a)&(z.index<b)]
            if len(z)<200: r+=[np.nan,np.nan]; continue
            yr=len(z)/247; r+=[(z.iloc[-1]/z.iloc[0])**(1/yr)*100-100,(z/z.cummax()-1).min()*100]
        o.append([nm]+r)
    return pd.DataFrame(o,columns=['기간','연수익','최대하락','코스피연','코스피하락']).round(1).to_string(index=False)+f'\n매매수 {n} 최종 {c.iloc[-1]:.2f}배 코스피 {k.iloc[-1]/k.iloc[0]:.2f}배'
