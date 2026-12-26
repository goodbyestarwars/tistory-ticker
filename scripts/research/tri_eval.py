import numpy as np,pandas as pd; from tri_build import CF,EX
from multiprocessing import Pool
D=pd.read_pickle('tri_D.pkl'); r=np.load('tri_r.npy',mmap_mode='r'); b=np.load('tri_b.npy',mmap_mode='r'); tr=(D.d<20240101).values
def st(x): x=x[np.isfinite(x)]; w=x[x>0]; l=x[x<=0]; return len(x),len(w)/max(len(x),1)*100,(w.mean()/-l.mean() if len(w) and len(l) else np.nan),x.mean()*100
ix={e:i for i,e in enumerate(EX)}; q0=(D.q==CF.index((60,.04,2))).values; q=np.where(q0)[0]
print('== 대표 모양 60일·오차4%·저점2개, 윗선까지 3%이상:',len(q)); q=q[D.room.values[q]>=.03]
print('윗선 여유/저점 여유/보유: 건 승률 손익비 평균 (앞|뒤)')
for u in (-.03,-.01,0.,.03,.06):
    for d in (0.,.03,.06,.10,9.):
        for t in (1,20,60):
            if t==1 and d!=.06: continue
            if u in(.03,-.01) and t!=60: continue
            x=ix[(u,d,0,t)]; print('윗선%+d%% 저점-%s %d일'%(u*100,'없음' if d==9 else '%d%%'%(d*100),t),*('%d 승%.0f 비%.2f %+.2f'%st(r[k,x]) for k in (q[tr[q]],q[~tr[q]])),sep=' | ')
x=ix[(0.,9.,0,60)]; ra,ba=np.asarray(r[q,x]),b[q,x]; f=np.isfinite(ra); hit=(ra>0)&(ba<59)
print('== 윗선 도달(손절 없이): 당일 %.0f%% 5일 %.0f%% 20일 %.0f%% 60일 %.0f%%'%tuple((hit&(ba<k))[f].mean()*100 for k in (1,5,20,60)))
for d in (0.,.03,.06,.10):
    x=ix[(0.,d,0,60)]; y=np.asarray(r[q,x]); g=np.isfinite(y)&f; day0=b[q,x]>0; g&=day0; ht=y>D.room.values[q]*.9-.004
    print('당일 못 팔고 남은 것: 저점 -%d%% 안 깨고 윗선 도달 %.0f%%, 저점 깨짐 %.0f%%, 60일 그대로 %.0f%%'%(d*100,(ht&g).sum()/g.sum()*100,((~ht)&(b[q,x]<59)&g).sum()/g.sum()*100,((~ht)&(b[q,x]>=59)&g).sum()/g.sum()*100))
A=np.ones(len(D),bool); V=lambda c:D[c].values
F={'없음':A,'여유2~5%':(V('room')>=.02)&(V('room')<.05),'여유5~10%':(V('room')>=.05)&(V('room')<.1),'여유10%↑':V('room')>=.1,'저점 바로 위(하단1/3)':V('pos')<.33,'상단 1/3':V('pos')>.67,'윗선3번↑':V('touch')>=3,'거래량 늘어남':V('vr')>1.3,'거래량 마름':V('vr')<.7,'100억↑':V('amt')>=1e10,'60일선 위':V('up60'),'224일선 위':V('up224'),'224일선 아래':~V('up224'),'흔들림 작음':V('atr')<.035,'흔들림 큼':V('atr')>.06}
N=list(F); FM=np.array([F[n] for n in N])
def work(qi):
    k=np.where((D.q==qi).values)[0]; out=[]; RR=np.asarray(r[k]); T=tr[k]; ok=np.isfinite(RR); Z=np.where(ok,RR,0)
    for i in range(len(N)):
        for j in range(i,len(N)):
            if i==0 and j: continue
            m=FM[i][k]&FM[j][k]; o=[]
            for s in (m&T,m&~T):
                n=ok[s].sum(0); w=(Z[s]>0).sum(0); P=np.where(Z[s]>0,Z[s],0).sum(0); o.append((n,Z[s].sum(0)/np.maximum(n,1)*100,w/np.maximum(n,1)*100,(P/np.maximum(w,1))/np.maximum((P-Z[s].sum(0))/np.maximum(n-w,1),1e-9)))
            for e in np.where((o[0][0]>=100)&(o[1][0]>=60))[0]: out.append((qi,N[i],N[j],e,*[o[z][y][e] for z in (0,1) for y in range(4)]))
    return out
if __name__=='__main__':
    with Pool(4) as P: rows=[x for y in P.imap_unordered(work,range(len(CF))) for x in y]
    R=pd.DataFrame(rows,columns='q f g e na ya wa pa nb yb wb pb'.split()); R.to_pickle('tri_rank.pkl'); print('== 조합',len(R),'앞 평균 %.2f 뒤 평균 %.2f'%(R.ya.mean(),R.yb.mean()))
    for th in (1,2,3): z=R[R.ya>=th]; print('앞 %d%%↑'%th,len(z),'→ 뒤 평균 %.2f, 뒤도 %d%%↑ %.0f%%, 뒤 플러스 %.0f%%'%(z.yb.mean(),th,(z.yb>=th).mean()*100,(z.yb>0).mean()*100))
    for tt in ('ya','mn'):
        R['mn']=R[['ya','yb']].min(axis=1); seen=set(); print('== 상위 기준',tt)
        for z in R.sort_values(tt,ascending=False).itertuples():
            if (z.f,z.g) in seen: continue
            seen.add((z.f,z.g)); print(CF[z.q],z.f,z.g,EX[z.e],'앞 %+.1f(%d,승%.0f,비%.1f) 뒤 %+.1f(%d,승%.0f,비%.1f)'%(z.ya,z.na,z.wa,z.pa,z.yb,z.nb,z.wb,z.pb))
            if len(seen)==14: break
