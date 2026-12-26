# -*- coding: utf-8 -*-
"""아침 단타 검증 3단계: 하루 한 종목만 골랐을 때(거래량·급등 순위), 추천 5건과 같은 확률, 필요한 선별력."""
import sys, numpy as np
z=np.load(sys.argv[1]); X=z['X']; R=z['R']-.0035; W=z['W']; f={k:X[:,i] for i,k in enumerate(z['F'])}
A=f['date']<20260701; s=f['snap']; g,c=f['gap'],f['chg']; b=(s==3)&np.isfinite(R[:,0,6,4])
base=b&(c>.01)&(c<.065)&(f['d20']>0)
P={'갭2~3 닮은꼴':base&(g>=.02)&(g<=.03)&(f['burst10']>=.07),'닮은꼴':base&(f['burst10']>=.07),'120일선 갭돌파':b&(f['p120']<0)&(f['d120']>0)&(g>=.02)}
sc={'거래량배수':'volx','거래대금':'amt20','최근급등폭':'burst10','시가대비':'fromopen','60일고점근접':'hi60','전일상승':'prevchg'}
E={'+2.5 손절없음10일':(0,6,4),'+2.5 -8%10일':(0,4,4),'+2.5 전일저점10일':(0,5,4),'+10 -5% 5일':(3,2,3),'+15 -8% 10일':(4,3+1,4),'익절없음 전일저점10일':(5,5,4)}
print('하루 1종목(순위 1위) 평균% 앞|뒤 (승률)')
for pk,m in P.items():
  for sk,col in sc.items():
    i=np.where(m)[0]; i=i[np.lexsort((-f[col][i],f['date'][i]))]; _,u=np.unique(f['date'][i],return_index=True); i=i[u]; o=[]
    for ek,(a,bb,n) in E.items():
      r=R[i,a,bb,n]; o.append('%s %5.2f|%5.2f(%2d,%2d)'%(ek,r[A[i]].mean()*100,r[~A[i]].mean()*100,(r[A[i]]>0).mean()*100,(r[~A[i]]>0).mean()*100))
    print(pk,sk,'n%d'%len(i),'; '.join(o))
i=np.where(P['닮은꼴'])[0]
for n,nm in enumerate((1,2,3,5,10)):
  k=i[np.isfinite(R[i,0,6,n])]; h=R[k,0,6,n]>.021
  print('닮은꼴 %d일 안 +2.5%% 도달 %.1f%%  못 닿은 평균 %.1f%%  평균 %.2f%%'%(nm,h.mean()*100,R[k,0,6,n][~h].mean()*100,R[k,0,6,n].mean()*100))
print('도달 전 -5%% 이상 밀림 %.1f%%, -8%% %.1f%%'%((R[i,0,2,4]<-.03).mean()*100,(R[i,0,3,4]<-.06).mean()*100))
