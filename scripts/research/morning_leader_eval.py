# -*- coding: utf-8 -*-
"""아침 단타 검증 2단계: 조건별·청산별 성적. 비용 0.35%. 앞기간(~6월)에서 고르고 뒷기간(7월~)에서 확인."""
import sys, itertools, numpy as np
z=np.load(sys.argv[1]); X=z['X']; R=z['R']-.0035; W=z['W']; f={k:X[:,i] for i,k in enumerate(z['F'])}; T=list(z['T'])+[0]; S=list(z['S'])+['prevlow',0]; N=list(z['N'])
A=f['date']<20260701; print('기간',f['date'].min(),f['date'].max(),'n',len(X))
s=f['snap']; g,c=f['gap'],f['chg']; ok=np.isfinite(R[:,0,0,4])
fan=(f['d5']>0)&(f['d20']>0)&(f['d60']>0)&(f['d120']>0)
C={'아무 종목':ok,'전일대비 +1~6.5%':(c>.01)&(c<.065),'갭 2~3%':(g>=.02)&(g<=.03),
'갭2~3 + 거래량2배':(g>=.02)&(g<=.03)&(f['volx']>=2),'갭2~3 + 거래량5배':(g>=.02)&(g<=.03)&(f['volx']>=5),
'갭2~3 + 20일선 위 + 최근 급등(10일내 +7%)':(g>=.02)&(g<=.03)&(f['d20']>0)&(f['burst10']>=.07),
'위 + 거래량2배':(g>=.02)&(g<=.03)&(f['d20']>0)&(f['burst10']>=.07)&(f['volx']>=2),
'120일선 갭 돌파':(f['p120']<0)&(f['d120']>0)&(g>=.02),'120일선 갭돌파+모든 이평 위':(f['p120']<0)&fan&(g>=.02),
'위 + 거래량2배 ':(f['p120']<0)&fan&(g>=.02)&(f['volx']>=2),
'5종목 닮은꼴(+1~6.5%,20일선 위,10일내 +7%)':(c>.01)&(c<.065)&(f['d20']>0)&(f['burst10']>=.07),
'닮은꼴 + 시가 위 + 거래량1.5배':(c>.01)&(c<.065)&(f['d20']>0)&(f['burst10']>=.07)&(f['fromopen']>0)&(f['volx']>=1.5),
'닮은꼴 + 10일내 +15%':(c>.01)&(c<.065)&(f['d20']>0)&(f['burst10']>=.15)}
def line(m,a,b,n):
    o=[]
    for P in (A,~A):
        k=m&P&np.isfinite(R[:,a,b,n]); r=R[k,a,b,n]
        if len(r)<30: o.append('n=%d'%len(r)); continue
        o.append('n%6d 승률%5.1f 평균%6.2f 질때%6.1f 하위5%%%6.1f'%(len(r),(r>0).mean()*100,r.mean()*100,r[r<=0].mean()*100,np.quantile(r,.05)*100))
    return ' | '.join(o)
for q in (3,10,23):
    print('\n#### 9시 %d분 확인 뒤 매수'%q)
    for k,m in C.items():
        m=m&(s==q); print(k)
        for nm,a,b,n in (('+2.5 손절없음 10일',0,6,4),('+2.5 -5% 10일',0,2,4),('+2.5 전일저점 10일',0,5,4),('+2.5 당일',0,6,0)): print('   %-18s'%nm,line(m,a,b,n))
        # 앞기간 최고 청산
        best=max(((np.nanmean(R[m&A,a,b,n]) if (m&A).sum()>30 else -9),a,b,n) for a,b,n in itertools.product(range(6),range(7),range(5))); _,a,b,n=best
        print('   앞기간 최고 익절%s 손절%s %d일'%(T[a],S[b],N[n]),line(m,a,b,n))
