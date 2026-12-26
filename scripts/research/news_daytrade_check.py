"""키움 뉴스가 나온 직후(다음다음 분 시가) 매수 단타 확인. 연구 전용. 비용 왕복 0.35%."""
import os,re,sqlite3,numpy as np,pandas as pd
from multiprocessing import Pool
S='/var/lib/minute_lab/data/'
TOP=[('공급계약·수주','공급계약|수주|납품'),('실적','영업이익|매출|실적|흑자|어닝'),('임상·승인','임상|FDA|승인|허가|품목'),('인수·지분','인수|지분|합병|투자 유치|최대주주'),('목표가','목표가|목표주가|투자의견'),
     ('특징주','특징주|급등|강세|상한가|신고가|↑'),('자사주·배당','자사주|배당|소각|무상증자'),('정책·테마','정부|정책|국책|선정|협약|MOU|개발|세계 최초|특허')]
def load():
    c=sqlite3.connect('kn.db'); n=pd.read_sql('select k.code,n.news_date d,n.news_time s,n.title,n.item_key from news_code k join news n using(item_key) where n.ad=0',c); n['d']=n.d.astype(int); n['t']=n.s.str[:4].astype(int)
    z=n.groupby('item_key').code.transform('size'); n=n[z<=2]                 # 여러 종목을 묶은 시황 기사 제외
    n['top']='기타'
    for a,b in TOP[::-1]: n.loc[n.title.str.contains(b),'top']=a
    return n[(n.t>=730)&(n.t<=1450)].sort_values(['d','s'])
def f(a):
    code,q=a; p=S+code+'.csv.gz'
    if not os.path.exists(p): return []
    x=pd.read_csv(p,dtype={'time':str}); x['t']=x.time.astype(int); x=x[(x.t>=900)&(x.t<=1530)&(x.date>=20261120)]; G={d:g for d,g in x.groupby('date')}; ds=sorted(G); out=[]
    for d,w in q.groupby('d'):
        if d not in G or ds.index(d)==0: continue
        g=G[d]; T=g.t.values; o,h,l,c,v=(g[k].values.astype(float) for k in('open','high','low','close','volume')); pc=G[ds[ds.index(d)-1]].close.iloc[-1]; nx=G[ds[ds.index(d)+1]] if ds.index(d)+1<len(ds) else None
        for j,r in enumerate(w.itertuples()):
            if j and r.top in set(w.top[:j]): continue                           # 같은 날 같은 주제 후속 보도 제외
            i=0 if r.t<900 else int(np.searchsorted(T,r.t,'right'))+1
            if i>=len(o)-10: continue
            e=o[i]; H=h[i:]/e-1; L=l[i:]/e-1; cl=c[-1]/e-1; a=np.argmax(H>=.03) if (H>=.03).any() else 9999; b=np.argmax(L<=-.03) if (L<=-.03).any() else 9999
            pre=c[i-1]/c[max(0,i-6)]-1 if i else np.nan; vs=v[max(0,i-3):i].mean()/max(v[max(0,i-33):max(1,i-3)].mean(),1) if i>5 else np.nan
            out.append((code,d,r.t,r.top,j,e/pc-1,pre,vs,(c[:i+1]*v[:i+1]).sum()/1e8,-.03 if b<=a and b<9999 else (.03 if a<9999 else cl),.03 if a<9999 else cl,cl,nx.close.iloc[-1]/e-1 if nx is not None else np.nan))
    return out
if __name__=='__main__':
    os.nice(10); n=load(); print('기사',len(n),n.d.min(),n.d.max())
    with Pool(4) as p: R=pd.DataFrame([r for a in p.imap_unordered(f,list(n.groupby('code')),8) for r in a],columns='code d t top j chg pre vs val pm3 tp3 day next'.split())
    k=['pm3','tp3','day','next']; R[k]=(R[k]-.0035)*100; dd=np.sort(R.d.unique()); R['half']=np.where(R.d<dd[len(dd)//2],'앞','뒤'); print('건',len(R),'날',len(dd))
    def show(nm,q):
        if len(q)<30: print(nm,len(q),'부족'); return
        print('%-22s %5d'%(nm,len(q)),'승 %.0f%%'%((q.pm3>0).mean()*100),' '.join('%s %.2f(%s)'%(x,q[x].mean(),'/'.join('%.2f'%q[x][q.half==z].mean() for z in('앞','뒤'))) for x in k))
    A=R[R.t<900]; B=R[R.t>=900]; show('장전 뉴스→시가',A); show('장중 뉴스',B); show('장중 첫 기사',B[B.j==0])
    for t in [a for a,_ in TOP]+['기타']: show('장전 '+t,A[A.top==t]); show('장중 '+t,B[B.top==t])
    show('직전5분 +1%↑',B[B.pre>.01]); show('직전5분 +2%↑ 거래3배',B[(B.pre>.02)&(B.vs>3)]); show('무반응 거래3배',B[(B.pre.abs()<.005)&(B.vs>3)]); show('등락 +4~20% 100억',B[(B.chg>.04)&(B.chg<.2)&(B.val>=100)]); show('아직 0~3%',B[B.chg.between(0,.03)&(B.j==0)])
