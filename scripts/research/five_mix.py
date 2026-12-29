import sys; from five_lib import *
X=load() if len(sys.argv)>1 else pd.read_pickle('five.pkl'); T3=pd.read_pickle('rot5.pkl'); T3=T3[(T3.fill==1)&(T3.nd==5)]
r3=pd.DataFrame([dict(s='rot',code=r.code,i=0,d=r.d,ed=r.d,e=r.e*.97,gap=0,rank=-r.rank,sec=sec(r.code),dist=.07,up=bool(UP.get(r.d)),p_gap=r.e*.97*(1+r.rT),r_gap=r.rT,w_gap='x',xd=r.xT,days=r.hd) for r in T3.itertuples()])
Y={s:use(X,s) for s in('fan','turn','surge','conv')}; Y['rot']=r3; L=dict(fan='①',turn='②',rot='③',surge='④',conv='⑤'); O=['fan','turn','rot','surge','conv']
print('== 같은 1년(2025-12-02~2026-12-28), 10칸, 비용 0.35 / 0.7'); 
for s in O: A(L[s]+' 0.35',acct(Y[s],t0=20251202)); A(L[s]+' 0.7',acct(Y[s],t0=20251202,cost=.007))
print('== 5년(③ 제외), 비용 0.7');
for s in('fan','turn','surge','conv'): A(L[s],acct(Y[s],t0=20210415,cost=.007))
print('\n== 겹침: 행 검색기 매매 중, 같은 종목이 열 검색기에서 앞뒤 10거래일 안에 신호 / 보유 기간에 같은 업종을 함께 든 비율')
ix={int(d):i for i,d in enumerate(DAYS)}; Z={s:(one(Y[s]) if s!='rot' else r3) for s in O}
for a in O:
    row=[]
    for b in O:
        if a==b: row.append('-'); continue
        za,zb=Z[a],Y[b]; lo=20251202 if 'rot' in(a,b) else 0; za=za[za.d>=lo]; zb=zb[zb.d>=lo-300]; m=n=0; g={}; 
        for r in zb.itertuples(): g.setdefault(r.code,[]).append(ix.get(r.d,-99))
        q=zb.sec.values,zb.ed.values,zb.xd.values
        for r in za.itertuples():
            m+=any(abs(v-ix[r.d])<=10 for v in g.get(r.code,[])); n+=((q[0]==r.sec)&(q[1]<=r.xd)&(q[2]>=r.ed)).any()
        row.append('%s 종목%d/%d 업종%d%%'%(L[b],m,len(za),n/max(len(za),1)*100))
    print(L[a],' | '.join(row))
print('\n== 다섯 검색기를 한 계좌로(10칸, 비용 0.35)')
def mix(ss,lo): return pd.concat([Y[s].assign(rank=np.random.default_rng(3).random(len(Y[s]))) for s in ss])
for nm,ss,t0 in(('①②④⑤ 5년',['fan','turn','surge','conv'],20210415),('②④⑤ 5년',['turn','surge','conv'],20210415),('다섯 1년',O,20251202)):
    x=mix(ss,t0)
    for cp in(None,3,2,1):
        q=[]
        for sd in range(20): y=x.assign(rank=np.random.default_rng(sd).random(len(x))); a=acct(y,t0=t0,cap=cp); q.append((a['mult'],a['dd'],a['n'],a['streak'],a['inv'],a['sk']))
        q=np.array(q); print('  %s 업종상한 %s: 가운데 %.2f배 (%.2f~%.2f) 낙폭 %.0f%% 매매 %d 연속손실 %d 투자비중 %.0f%% 업종 때문에 못삼 %d'%(nm,cp or '없음',np.median(q[:,0]),q[:,0].min(),q[:,0].max(),*np.median(q[:,1:],0)))
print('\n== ① 약세장 칸 줄이기: 비용 0.7, 신호 순서 무작위 30번(가운데)')
f=Y['fan']; f8=f[~f.code.isin(SG)]
for nm,x in(('전체',f),('8종목 뺌',f8)):
    for cp in(None,1,2):
        for dn in(None,5,3,0):
            o=[]
            for a,b in((None,None),(None,20240331),(MID,None)):
                q=np.array([[ (z:=acct(x.assign(rank=np.random.default_rng(sd).random(len(x))),cost=.007,down=dn,cap=cp,t0=a,t1=b))['mult'],z['dd'],z['streak']] for sd in range(30 if cp is None else 12)]); o.append('%.2f배/%.0f%%/연속%d'%tuple(np.median(q,0)))
            print('  %s 업종상한%s 약할때 %s칸 | 전체 %s | 앞 %s | 뒤 %s'%(nm,cp or '없음',10 if dn is None else dn,*o))
print('\n== ② 바닥 반전'); t=X[X.s=='turn']; z=one(use(X,'turn')); c=z[z.w_gap!='open']; g=c.groupby('d').r_gap.agg(['size','mean']); print('신호 날',len(g),'많은 날',g.sort_values('size',ascending=False).head(6).round(3).to_dict('index')); st('날짜 평균으로',g['mean'].values*100-.35,g.index.values); k=g['size'].nlargest(3).index; st('가장 많은 3일 뺌',c[~c.d.isin(k)].r_gap*100-.35,c[~c.d.isin(k)].d)
def fl(k,d,n):
    F=json.load(open(P+'cache/%s.json'%k))['flow']; ks=sorted(q for q in F if q<=str(d))[-n:]; return sum(F[q][0]+F[q][1] for q in ks) if ks and ks[-1]==str(d) else np.nan
for n in(1,3,5):
    v=np.array([fl(k,d,n) for k,d in zip(c.code,c.d)]); st('외인+기관 %d일 순매수'%n,c[v>0].r_gap*100-.35,c[v>0].d); st('외인+기관 %d일 순매도'%n,c[v<0].r_gap*100-.35,c[v<0].d)
v=np.array([(fl(k,d,1)>0) and (fl(k,d,2)-fl(k,d,1)<0) for k,d in zip(c.code,c.d)]); st('순매도→순매수 전환일',c[v].r_gap*100-.35,c[v].d)
print('  12월 하순(배당락 전후) 신호',((c.d%10000>=1220)&(c.d%10000<=1231)).sum()); 
s5=pd.DataFrame({k:pd.Series(path(k)).pct_change(5) for k in[f[:-5] for f in os.listdir('bars')]}); s5.index=DAYS; sv=pd.Series({k:sec(k) for k in s5}); m5=s5.T.groupby(sv).mean().T; w=np.array([m5.at[d,q] if d in m5.index and q in m5 else np.nan for d,q in zip(c.d,c.sec)]); st('업종 5일 -10% 이하였던 것',c[w<=-.1].r_gap*100-.35,c[w<=-.1].d); st('업종 5일 -10% 아니었던 것',c[w>-.1].r_gap*100-.35,c[w>-.1].d)
