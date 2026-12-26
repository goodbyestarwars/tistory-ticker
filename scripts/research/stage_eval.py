import numpy as np,pandas as pd; from stage_build import CF,EX,SG
D=pd.read_pickle('st_D.pkl'); r=np.load('st_r.npy'); b=np.load('st_b.npy'); tr=(D.d<20240101).values; sg=D.code.isin(SG).values; mo=D.d.values//100; g,g1,g2,op=[D[x].values for x in ('g','g1','g2','op')]
al=np.ones(len(D),bool); EF={'실적 무관':al,'증가율 상승(가속)':(g>g1)&(g>0),'증가율 상승 2연속':(g>g1)&(g1>g2)&(g>0),'증가하지만 둔화':(g<=g1)&(g>0),'이익 감소':g<=0,'20%↑ 증가+가속':(g>=.2)&(g>g1),'흑자+가속':(op>0)&(g>g1)&(g>0),'가속 직전은 평탄':(np.abs(g1)<.2)&(g>.2),'감소지만 덜 나빠짐':(g<=0)&(g>g1)}
def st(x): x=x[np.isfinite(x)]; w=x[x>0]; l=x[x<=0]; return 'n%d 승%.0f 비%.2f %+.2f%%'%(len(x),len(w)/len(x)*100,w.mean()/-l.mean(),x.mean()*100) if len(w)>2 and len(l)>2 else 'n%d'%len(x)
base=(D.q==99).values; BM=pd.DataFrame(r[base&~sg]).groupby(mo[base&~sg]).mean(); BX=BM.reindex(mo).values
def two(m,x): e=r[:,x]-BX[:,x]; return ' | '.join(st(r[m&t,x])+' 초과%+.2f'%(np.nanmean(e[m&t])*100) if (m&t).sum()>20 else 'n%d'%(m&t).sum() for t in (tr,~tr))
SN={1:'1단계 박스',2:'2단계 상승',3:'3단계 천장',4:'4단계 하락',0:'그 외'}
print('== 단계 자체(60일/120일 보유, 앞|뒤)'); 
for k in (1,2,3,4,0): print(SN[k],two(base&~sg&(D.kind==k).values,12),'// 120일',two(base&~sg&(D.kind==k).values,13))
print('== 단계×실적(120일)'); [print(SN[k],n,two(base&~sg&(D.kind==k).values&EF[n],13)) for k in (1,2,3,4) for n in ('증가율 상승(가속)','증가하지만 둔화','이익 감소')]
q0=CF.index((120,.40)); KN={0:'돌파 다음날',1:'정배열 첫 눌림',2:'정배열 아닌 첫 눌림'}
print('== 120일 박스 폭40%'); [print(KN[k],n,EX[x],two((D.q==q0).values&~sg&(D.kind==k).values&EF[n],x)) for k in (0,1,2) for n in ('실적 무관','증가율 상승(가속)','이익 감소') for x in (4,8,13)]
print('== 정배열 첫 눌림, 매도별(실적 무관 / 가속)'); [print(EX[x],two((D.q==q0).values&~sg&(D.kind==1).values,x),' ## ',two((D.q==q0).values&~sg&(D.kind==1).values&EF['증가율 상승(가속)'],x)) for x in range(len(EX))]
VF={'없음':al,'돌파 거래량2배↑':(D.bvr>=2).values,'100억↑':(D.amt>=1e10).values,'30억↑':(D.amt>=3e9).values}; rows=[]
for q in range(len(CF)):
    for k in (0,1,2):
        for n in EF:
            for f in VF:
                m=(D.q==q).values&(D.kind==k).values&~sg&EF[n]&VF[f]; a,z=r[m&tr],r[m&~tr]
                for x in range(len(EX)):
                    y,w=a[:,x],z[:,x]; y=y[np.isfinite(y)]; w=w[np.isfinite(w)]
                    if len(y)>=60 and len(w)>=60: rows.append((CF[q],KN[k],n,f,EX[x],len(y),y.mean()*100,(y>0).mean()*100,len(w),w.mean()*100,(w>0).mean()*100,y[y>0].mean()/-y[y<=0].mean(),w[w>0].mean()/-w[w<=0].mean()))
R=pd.DataFrame(rows,columns='q k n f x na ya wa nb yb wb pa pb'.split()); print('== 조합',len(R),'앞 %.2f 뒤 %.2f'%(R.ya.mean(),R.yb.mean()))
for th in (0,2,4): z=R[R.ya>=th]; print('앞 %d%%↑'%th,len(z),'뒤 평균 %.2f 뒤도 %.0f%%'%(z.yb.mean(),(z.yb>=th).mean()*100) if len(z) else '')
print(R.groupby('n')[['ya','yb']].mean().round(2).to_string()); print(R.groupby('k')[['ya','yb']].mean().round(2).to_string()); R['m']=R[['ya','yb']].min(axis=1)
for c in ('ya','m'):
    print('상위',c); [print(z.q,z.k,z.n,z.f,z.x,'앞 %+.1f(%d 승%.0f 비%.1f) 뒤 %+.1f(%d 승%.0f 비%.1f)'%(z.ya,z.na,z.wa,z.pa,z.yb,z.nb,z.wb,z.pb)) for z in R.sort_values(c,ascending=False).drop_duplicates(['q','k','n']).head(12).itertuples()]
