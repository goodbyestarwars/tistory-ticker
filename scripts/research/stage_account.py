"""4단계 규칙들을 10칸 계좌로: 매수 먼저·매도 나중, 매일 종가 평가, 무작위 선택 6번. 연구 전용."""
import json,numpy as np,pandas as pd; from multiprocessing import Pool; from stage_build import CF,EX,SG,H,B5
D=pd.read_pickle('st_D.pkl'); r=np.load('st_r.npy',mmap_mode='r'); b=np.load('st_b.npy',mmap_mode='r'); G=(D.g>0); acc=G&(D.g>D.g1); S2=(D.q==99)&(D.kind==2); L=D.amt>=3e9; L1=D.amt>=1e10; ns=~D.code.isin(SG)
K=json.load(open(B5+'kospi_naver.json')); K=K.get('rows',K) if isinstance(K,dict) else K; K={int(str(x['date']).replace('-','')):x['close'] for x in K}; days=[d for d in sorted(K) if d>=20210628]
q=lambda W,g,k:(D.q==CF.index((W,g)))&(D.kind==k)
V={'그림 그대로(박스120일 첫눌림+이익 가속)':q(120,.4,1)&acc,'첫눌림 실적 무관':q(120,.4,1),'돌파 다음날+이익 가속':q(120,.4,0)&acc,'박스200일 첫눌림 100억':q(200,.6,1)&L1,'2단계+이익 증가':S2&G&L,'2단계+이익 가속':S2&acc&L,'2단계+이익 감소':S2&(D.g<=0)&L,'2단계 전체':S2&L,'아무 때나':(D.q==99)&L,'아무 때나+이익 증가':(D.q==99)&L&G}
P={}
def load(c): a=np.array([[float(z or 0) for z in x[:5]] for x in json.load(open(H+c+'.json'))['px']]); return c,(a[:,0].astype(int),a[:,1],a[:,4])
def sim(a):
    n,x,s,rank=a; m=(V[n]&ns).values; z=D.loc[m,['code','ed','g']].assign(rr=np.asarray(r[:,x])[m],nb=np.asarray(b[:,x])[m]).dropna(subset=['rr']); z=z.assign(o=-z.g.clip(upper=5) if rank else np.random.default_rng(s).random(len(z))).sort_values('o'); by=dict(tuple(z.groupby('ed'))); cash=1.;pos={};eq=[];tr=[]
    for d in days:
        val=cash+sum(p[0]*p[3] for p in pos.values())
        if d in by and len(pos)<10:
            for t in by[d].itertuples():
                if len(pos)>=10: break
                if t.code in pos: continue
                w=min(cash,val/10)
                if w<=1e-6: break
                dd,o,c=P[t.code]; i=np.searchsorted(dd,t.ed); cash-=w; pos[t.code]=[w,dd[min(i+int(t.nb),len(dd)-1)],t.rr,1.,o[i]]
        for c in [c for c,p in pos.items() if p[1]<=d]: p=pos.pop(c); cash+=p[0]*(1+p[2]); tr.append(p[2])
        for c,p in pos.items(): p[3]=P[c][2][np.searchsorted(P[c][0],d,'right')-1]/p[4]
        eq.append(cash+sum(p[0]*p[3] for p in pos.values()))
    e=np.array(eq); y=pd.Series(e,index=[d//10000 for d in days]).groupby(level=0).last(); t=np.array(tr); return a,e[-1],(e/np.maximum.accumulate(e)-1).min()*100,((y/y.shift(fill_value=1)-1)*100).round().astype(int).tolist(),len(t),(t>0).mean()*100,t[t>0].mean()/-t[t<=0].mean(),t.mean()*100
if __name__=='__main__':
    with Pool(4) as p: P=dict(p.map(load,sorted(D.code[np.logical_or.reduce([v.values for v in V.values()])&ns].unique()),32))
    J=[(n,x,s,False) for n in V for x in ((4,9) if '때나' in n else (4,6,9,13)) for s in range(5)]+[(n,x,0,True) for n in ('2단계+이익 증가','그림 그대로(박스120일 첫눌림+이익 가속)') for x in (4,6,9,13)]
    with Pool(4) as p: O=p.map(sim,J,4)
    k=np.array([K[d] for d in days]); print('코스피 %.2f배 낙폭%.0f%%'%(k[-1]/k[0],(k/np.maximum.accumulate(k)-1).min()*100))
    for i in range(0,len(O)):
        a=O[i][0]
        if a[2]: continue
        g=[o for o in O if o[0][0]==a[0] and o[0][1]==a[1] and o[0][3]==a[3]]; m=sorted(g,key=lambda o:o[1])[len(g)//2]; print(a[0],EX[a[1]],'이익증가율순' if a[3] else '무작위','%.2f배(%.2f~%.2f) 낙폭%.0f%% 연%s 매매%d 승%.0f 비%.1f 회당%+.1f'%(m[1],min(o[1] for o in g),max(o[1] for o in g),*m[2:]))
