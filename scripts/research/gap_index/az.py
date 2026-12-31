# A~Z 조합 연구(2026-12-31). 결과: docs/stock-search/studies/AZ_COMBO_STUDY_2026-12-31.md
import pandas as pd,numpy as np,numba as nb
d=pd.read_parquet('panel.parquet'); st=np.load('st.npy'); X=pd.read_parquet('feat.parquet'); G=lambda s:s.groupby(d.Code,sort=False)
roll=lambda s,n,fn='mean',mp=None:getattr(G(s).rolling(n,min_periods=mp or n),fn)().reset_index(level=0,drop=True)
O,H,L,C,V=d.O,d.H,d.L,d.C,d.V; pc=G(C).shift(); ph=G(H).shift(); rg=(H-L).replace(0,np.nan)
hi=-X['1년고점거리']; lo=X['60바닥거리']
top=np.maximum(d.sa,d.sb); above=C>top
b=(V>=3*d.v20p)&(((H-np.maximum(O,C))/rg>=.4)|(C>=pc*1.07))
low_b=G(L.where(b)).ffill(limit=60)               # 최근 매집봉 저가
minc_since=None
bid=G(b.astype(int)).cumsum(); cm=C.groupby([d.Code,bid],sort=False).cummin()
h20p=G(roll(H,20,'max')).shift(); h250p=G(roll(H,250,'max',120)).shift(); l20p=G(d.l20).shift()
l1=roll(L,20,'min'); l2=G(l1).shift(20); l3=G(l1).shift(40)
hh60=roll(H,60,'max'); newhi=(H>=hh60); mas=pd.concat([d.m20,d.m60,d.m112],axis=1)
ri=np.log(d.idx/G(d.idx).shift(60)); rs=np.log(C/G(C).shift(60))-ri
rec=lambda s,n:roll(s.astype(float),n,'max',1)>0
ev=pd.Series(False,index=d.index); e=pd.read_pickle('e120.pkl'); ev[e[e.hLow==1].t.values]=True
now=__import__('os').path.exists('evnow.pkl')
if now: q=pd.read_pickle('evnow.pkl'); ev[q[q.hLow==1].t.values]=True
D={'A 틈 35 이하':(hi+lo)<=.35,'B 추세선 돌파 뒤 눌림 지지(5일내)':rec(ev,5),'C 1년 고점 10% 안':hi<=.10,'D 60일 바닥 10% 안':lo<=.10,
'E 224일선 위':C>d.m224,'F 224일선 상승':X['224일선기울기']>0,'G 정배열 20>60>112':(d.m20>d.m60)&(d.m60>d.m112),'H 이평 수렴 5% 안':mas.max(axis=1)/mas.min(axis=1)<=1.05,
'I 구름 위':above,'J 구름 돌파(5일내)':above&rec(above&~G(above).shift(fill_value=False),5),'K 신고가 뒤 20일선 눌림':rec(newhi,15)&((C/d.m20-1).abs()<=.02)&~rec(newhi,2),
'L 저점 높임':(l1>l2)&(l2>l3),'M 매집봉 저가 지킴':low_b.notna()&(cm>=low_b),'N 20일 안 급등 없음(7%)':X['최대급등20']<np.log(1.07),'O 거래 마름':X['거래마름5/60']<.7,
'P 거래 2배 상승':(V>=2*d.v20p)&(C>pc),'Q 변동폭 2.5% 이하':d.atrp<=.025,'R 변동 축소':X['조용함10/60']<.7,'S 20일 신고가':C>h20p,'T 1년 신고가':C>h250p,
'U 바닥 깼다 회복(3일내)':rec(L<l20p,3)&(C>=l20p),'V 전일 고가 넘는 양봉':(C>ph)&(C>O),'W 지수보다 강함(60일)':rs>.10,'X 5일 -10% 급락':X['수익5']<=-.10,
'Y 갭보다 장중에 오름':X['낮힘60']>X['밤힘60'],'Z 손바뀜 적음':X['회전20']<=.003}
M=np.zeros(len(d),np.int64)
for i,(k,v) in enumerate(D.items()): M|=(np.asarray(v.fillna(False),bool).astype(np.int64)<<i)
names=list(D); 
EX=['종가 20일','종가 60일','고가+10/손절-5(20일)','고가+15/손절-5(40일)','고가+20/손절-7(60일)','고가+30/손절-10(120일)','손절-8·고점-12(120일)','손절-10·고점-20(120일)','손절2ATR·목표5ATR(60일)','20일저점 종가이탈·고점-20(120일)']
@nb.njit(parallel=True)
def sim(st,O,H,L,C,atrp,l20,ok):
    n=len(O);R=np.full((n,10),np.nan,np.float32)
    for s in nb.prange(len(st)-1):
        a,b=st[s],st[s+1]
        for t in range(a,b-1):
            if not ok[t] or (H[t+1]==L[t+1] and C[t+1]>C[t]*1.14): continue
            e=O[t+1]; R[t,0]=C[min(t+20,b-1)]/e-1; R[t,1]=C[min(t+60,b-1)]/e-1
            for k in range(2,10):
                tg=9e9;arm=9e9;tr=0.;sl=0.
                if k==2: sl,tg,mx=.05,.10,20
                elif k==3: sl,tg,mx=.05,.15,40
                elif k==4: sl,tg,mx=.07,.20,60
                elif k==5: sl,tg,mx=.10,.30,120
                elif k==6: sl,arm,tr,mx=.08,.15,.12,120
                elif k==7: sl,arm,tr,mx=.10,.20,.20,120
                elif k==8: sl,tg,mx=2*atrp[t],5*atrp[t],60
                else: sl,arm,tr,mx=2.,.20,.20,120
                S=e*(1-sl);T=e*(1+tg);pk=e;last=min(t+mx,b-1);r=C[last]/e-1
                for u in range(t+1,last+1):
                    q=S
                    if pk>=e*(1+arm): q=max(S,pk*(1-tr))
                    if L[u]<=q: r=min(O[u],q)/e-1;break
                    if H[u]>=T: r=max(O[u],T)/e-1;break
                    if k==9 and C[u]<l20[t]: r=(O[u+1] if u+1<b else C[u])/e-1;break
                    if H[u]>pk: pk=H[u]
                R[t,k]=r-.0035
            R[t,0]-=.0035;R[t,1]-=.0035
    return R
R=sim(st,O.values,H.values,L.values,C.values,d.atrp.values,d.l20.values,d.ok.values)
np.savez('az.npz',M=M,R=R); import json; json.dump([names,EX],open('az.json','w'),ensure_ascii=False)
u=d.ok.values&~np.isnan(R[:,0])&(d.dt.values<=20260911)&(d.dt.values>=20000101); y=d.dt.values//10000; p=np.select([y<=2009,y<=2018,y<=2023],[0,1,2],3)
print('표본',u.sum()); print(pd.DataFrame({EX[k]:[R[u&(p==j),k].mean()*100 for j in range(4)] for k in range(10)}).round(2).T)
ku=d.kup.values==1; 
for i,nm in enumerate(names):
    m=u&((M>>i)&1==1); print(nm,f'{m.sum()/u.sum()*100:.1f}%',' | 60일종가',[round(R[m&(p==j),1].mean()*100,1) for j in range(4)],' | 손절10추적20',[round(R[m&(p==j),7].mean()*100,1) for j in range(4)],' 시장위',[round(R[m&ku&(p==j),7].mean()*100,1) for j in range(4)])
