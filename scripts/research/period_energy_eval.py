# -*- coding: utf-8 -*-
"""pe.pkl 평가: 기간별 돌파 뒤 힘(비교군=같은 날·시장·시총·변동폭), 돌파 전 각도 전환. 비용 0.35%. 연구 전용."""
import numpy as np,pandas as pd
CO=.35; CUT=20240401; E=pd.read_pickle('pe.pkl'); E['u']=(E.h60>=.3).where(E.h60.notna()).astype(float)
E=E.sort_values(['code','kind','brk','i','n']).drop_duplicates(['code','kind','brk','i'],keep='last')   # 같은 날 여러 길이면 가장 긴 것
def one(x,gap=20):
    k=[]; p=None; q=0
    for j,c,i in zip(x.index,x.code,x.i):
        if c!=p or i-q>=gap: k.append(j); p,q=c,i
    return x.loc[k]
NB=[(20,30,'1~1.5달'),(45,60,'2~3달'),(90,120,'4~6달'),(180,250,'9달~1년')]; KN={1:'하락 채널',2:'바닥 평평 수렴',3:'횡보 상자'}
def row(t,x):
    a=x[x.d<CUT]; b=x[x.d>=CUT]
    if len(a)<30 or len(b)<30: print('  %-24s 적음 %d/%d'%(t,len(a),len(b))); return
    m=lambda c,co=0:'%+.1f/%+.1f'%(a[c].mean()*100-co,b[c].mean()*100-co); z=lambda c:'%+.1f/%+.1f'%((a[c]-a['b_'+c]).mean()*100,(b[c]-b['b_'+c]).mean()*100)
    print('  %-24s %5d/%5d 60일최고 %s(차 %s) 60일+30%%도달 %s(차 %s) 60일최저 %s 20일 %s(차 %s) 60일 %s(차 %s) 120일 %s(차 %s) 추적 %s 목표/아랫선 %s 재이탈손절 %s 이김 %.0f%%'%(t,len(a),len(b),m('h60'),z('h60'),m('u'),z('u'),m('l60'),m('c20',CO),z('c20'),m('c60',CO),z('c60'),m('c120',CO),z('c120'),m('tr',CO),m('e_tgt',CO),m('e_back',CO),((x.tr*100-CO)>0).mean()*100))
S={}
for k in (1,2,3):
    for lab,f in (('윗선 돌파',E.brk==1),('돌파+거래량 3배↑',(E.brk==1)&(E.vr>=3)),('돌파+거래량 1.5배 미만',(E.brk==1)&(E.vr<1.5)),('돌파 전·각도 돌아선 첫날·조용',(E.brk==0)&(E.p10<0 if k!=3 else E.p10<.1)&(E.a10>0)&(E.a10p<=0)&(E.vr<1.5))):
        x=one(E[(E.kind==k)&f]); print('##',KN[k],lab)
        for a,b,t in NB: row(t,x[x.n.between(a,b)])
        if lab=='윗선 돌파': S[k]=x
print('\n## 기간과 힘의 관계(순위 상관, 비교군 차이 기준; 폭·깊이를 맞춘 뒤)')
for k,x in S.items():
    for p,y in (('앞',x[x.d<CUT]),('뒤',x[x.d>=CUT])):
        y=y.dropna(subset=['h60','c60']).assign(dh=lambda z:z.h60-z.b_h60,dc=lambda z:z.c60-z.b_c60,dl=lambda z:z.l60-z.b_l60); r=lambda c:y.n.corr(y[c],method='spearman'); w=y.assign(q=pd.qcut(y.w0,4,labels=False,duplicates='drop')); ww=np.mean([g.n.corr(g.dh,method='spearman') for _,g in w.groupby('q')]); wc=np.mean([g.n.corr(g.dc,method='spearman') for _,g in w.groupby('q')]); print(KN[k],p,len(y),'60일최고 %+.3f 60일수익 %+.3f 60일최저 %+.3f | 폭 맞춘 뒤 최고 %+.3f 수익 %+.3f'%(r('dh'),r('dc'),r('dl'),ww,wc),'폭 중간값',{t:round(y[y.n.between(a,b)].w0.median()*100) for a,b,t in NB})
print('\n## 6달↑ 돌파 날짜 쏠림');
for k,x in S.items():
    y=x[(x.n>=120)&x.c60.notna()]; g=y.groupby(y.d//100).c60.agg(['size','mean']); g['mean']*=100; print(KN[k],len(y),'날짜평균 60일 %+.1f 상위5%%뺌 %+.1f 중간 %+.1f'%(y.groupby('d').c60.mean().mean()*100-CO,y.c60.sort_values()[:-max(1,len(y)//20)].mean()*100-CO,y.c60.median()*100-CO),g.sort_values('size').tail(4).round(1).values.tolist())
B=E[(E.brk==1)&(E.n>=90)]; print(B.sample(min(8,len(B)),random_state=1)[['code','d','kind','n','du','w0','w1','sw','h60','c60']].round(2).to_string())
