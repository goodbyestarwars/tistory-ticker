import sys; from five_lib import *
X=pd.read_pickle('five.pkl'); NAME=dict(fan='① 부챗살',turn='② 바닥 반전',surge='④ 급등 후 20일선 눌림',conv='⑤ 바닥 수렴 전환')
print('자료',DAYS[0],DAYS[-1],'코스피 60일선 위 날 %.0f%%'%(UP[UP.index>=20210101].mean()*100))
for s in ('surge','conv','fan','turn'):
    y=use(X,s); z=one(y); c=z[z.w_gap!='open']; print('\n#####',NAME[s],'신호',len(X[X.s==s]),'규칙 통과',len(y),'독립 매매',len(z),'(보유 중',(z.w_gap=='open').sum(),')','보유 평균 %.0f일'%c.days.mean(),'손절선까지 가운데 %.0f%% (10~90%%: %.0f~%.0f)'%(z.dist.median()*100,*z.dist.quantile([.1,.9])*100))
    for co in (.35,.7): st('전체 비용%.2f'%co,c.r_gap*100-co,c.d)
    print(' [갭]'); 
    for m,n in (('naive','손절선 값에 정확히'),('gap','갭이면 시가(지금 계산)'),('lock','하한가 묶임까지')): st(n,c['r_'+m]*100-.35,c.d)
    q=c[c.w_gap.isin(['stop','trail','floor'])]; b=(q.p_gap<q.p_naive*.999); print('   손절·지지 이탈 청산 %d건 중 선보다 낮게 판 것 %d건, 평균 추가 손실 %.1f%%p, 최악 %.1f%%p'%(len(q),b.sum(),((q.r_gap-q.r_naive)[b].mean() if b.any() else 0)*100,(q.r_gap-q.r_naive).min()*100))
    if s=='surge' or s=='conv': pass
    print(' [기간]')
    for n,m in (('~2024-03',c.d<MID),('2024-04~2026-11-18',(c.d>=MID)&(c.d<NEW)),('마지막 2년(2025~)',(c.d>=20250101)&(c.d<NEW)),('2023년 4월 하한가 8종목 뺌',~c.code.isin(SG))): st(n,c[m].r_gap*100-.35,c[m].d)
    f=z[z.d>=NEW]; st('새 자료 11-19~(보유중 포함 평가)',f.r_gap*100-.35,f.d)
    if s in('surge','conv'):
        r=one(X[X.s==s]); r=r[r.w_gap!='open']
    elif s=='turn': r=one(X[X.s==s]); r=r[r.w_gap!='open']; print(' [시장] +2% 갭 포함 신호 기준')
    else: r=c
    st('코스피 60일선 위',r[r.up].r_gap*100-.35,r[r.up].d); st('코스피 60일선 아래',r[~r.up].r_gap*100-.35,r[~r.up].d)
    print(' [위험 거리]')
    for a,b in ((0,.08),(.08,.12),(.12,.2),(.2,1)):
        m=(c.dist>=a)&(c.dist<b)
        if s in('surge','conv'): st('손절선까지 %.0f~%.0f%%'%(a*100,b*100),c[m].r_gap*100-.35,c[m].d)
    if s in('surge','conv'):
        for L in (.08,.1,.12,.15): st('%.0f%% 넘으면 안 삼'%(L*100),c[c.dist<=L].r_gap*100-.35,c[c.dist<=L].d)
        R=c.r_gap/c.dist.clip(lower=.01); print('   위험 1당 수익(R) 평균 %.2f 가운데 %.2f'%(R.mean(),R.median()))
    print(' [계좌 10칸]')
    for co in (.0035,.007): A('같은 금액, 비용%.2f%%'%(co*100),acct(y,cost=co))
    A('손절선 값에 정확히(비현실)',acct(y,mode='naive')); A('8종목 뺌 비용0.7%',acct(y[~y.code.isin(SG)],cost=.007))
    A('~2024-03',acct(y,t1=20240331)); A('2024-04~',acct(y,t0=MID)); A('2025-01~',acct(y,t0=20250101)); A('새 자료 11-19~',acct(y,t0=20261120))
    if s in('surge','conv'):
        for R_ in (.005,.01): A('거래당 손실 %.1f%%로 비중 조절'%(R_*100),acct(y,risk=R_))
        for L in (.1,.12,.15): A('손절선 %.0f%% 넘으면 안 삼'%(L*100),acct(y[y.dist<=L]))
    for dn in (0,3,5): A('코스피 약할 때 %d칸'%dn,acct(y if s in('fan','surge','conv') else use(X,s,False),down=dn)) if s in('fan','turn') else None
    for cp in (1,2,3): A('같은 업종 최대 %d'%cp,acct(y,cap=cp))
