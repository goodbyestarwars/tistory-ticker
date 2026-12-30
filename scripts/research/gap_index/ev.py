# 틈 지수 연구(2026-12-31). 실행 순서와 결과: docs/stock-search/studies/GAP_INDEX_STUDY_2026-12-31.md
import pandas as pd,numpy as np,numba as nb,sys
from build_ex import ex
d=pd.read_parquet('panel.parquet'); st=np.load('st.npy')
A={c:d[c].values.astype(float) for c in ['O','H','L','C','V','atr','v20p','m5','m20','m60','m112','m224','sa','sb','l20','h250','idx']}
ok=d.ok.values
COL=['t','B','a','len','touch','depth','angle','retr','tratio','voldry','volbrk','rngdry','acc','tests','hLow','hBrk','hLine','Slow','Sbrk','Sline','P','pullbars','rs','lineang']
@nb.njit
def scan(st,O,H,L,C,V,atr,v20p,idx,ok,W,mindep,minlen):
    out=[]; brk=[]
    for s in range(len(st)-1):
        a0,b0=st[s],st[s+1]; t=a0+max(W,130)
        while t<b0-1:
            # 고점(가장 높은 곳)에서 시작해 이후 꼭짓점을 모두 덮는 하락 추세선
            lo=t-W; a=lo
            for i in range(lo,t-20):
                if H[i]>=H[a]: a=i
            if t-a<minlen or not ok[t]: t+=1; continue
            la=np.log(H[a]); m=-9e9; b=-1
            for j in range(a+10,t-5):
                pv=True
                for k in range(1,6):
                    if H[j]<H[j-k] or H[j]<H[j+k]: pv=False;break
                if pv:
                    q=(np.log(H[j])-la)/(j-a)
                    if q>m: m=q;b=j
            if b<0 or m>=0: t+=1; continue
            ln=np.exp(la+m*(t-a)); ln1=np.exp(la+m*(t-1-a))
            if not(C[t]>ln and C[t-1]<=ln1): t+=1; continue
            good=True
            for i in range(b+1,t-1):
                if C[i]>np.exp(la+m*(i-a)): good=False;break
            tr=a+1
            for i in range(a+1,t+1):
                if L[i]<L[tr]: tr=i
            dep=1-L[tr]/H[a]
            if not good or dep<mindep: t+=1; continue
            touch=0;last=-9
            for i in range(a,t):
                if abs(H[i]/np.exp(la+m*(i-a))-1)<.02 and i-last>=5: touch+=1;last=i
            B=t; s0=b
            for i in range(b,B+1):
                if L[i]<L[s0]: s0=i
            Slow=L[s0]; Sbrk=L[B]; brk.append((B,a,Slow,dep,touch))
            P=H[B];ip=B;hL=1;hB=1;hN=1; fired=False; u=B+1
            while u<min(B+41,b0-1):
                if H[u]>P: P=H[u];ip=u;
                if C[u]<Slow: hL=0
                if C[u]<Sbrk: hB=0
                if C[u]<np.exp(la+m*(u-a)): hN=0
                if u-ip>=2 and ok[u]:
                    lw=ip+1
                    for i in range(ip+1,u+1):
                        if L[i]<L[lw]: lw=i
                    if P-L[lw]>=max(.03*P,atr[u]) and C[u]>H[u-1] and C[u]>O[u] and C[u]<=P:
                        adv=max(ip-s0,1); pb=u-ip
                        va=V[s0:ip+1].mean(); vp=V[ip+1:u].mean()
                        ra=((H[s0:ip+1]-L[s0:ip+1])/C[s0:ip+1]).mean(); rp=((H[ip+1:u]-L[ip+1:u])/C[ip+1:u]).mean()
                        rise=np.log(P/L[s0])/adv; fall=np.log(H[a]/L[tr])/max(tr-a,1)
                        acc=0
                        for i in range(u-60,u):
                            rg=H[i]-L[i]
                            if V[i]>=3*v20p[i] and v20p[i]>0 and rg>0 and ((H[i]-max(O[i],C[i]))/rg>=.4 or C[i]>=C[i-1]*1.07):
                                keep=True
                                for z in range(i+1,u+1):
                                    if C[z]<L[i]: keep=False;break
                                if keep: acc+=1
                        tests=0;lt=-9
                        for i in range(s0,u+1):
                            if L[i]<=Slow*1.03 and i-lt>=5: tests+=1;lt=i
                        rs=np.log(C[u]/C[ip])-np.log(idx[u]/idx[ip])
                        out.append((u,B,a,u-a,touch,dep,rise/max(fall,1e-9),(P-L[lw])/max(P-L[s0],1e-9),pb/adv,vp/max(va,1e-9),V[B]/max(v20p[B],1e-9),rp/max(ra,1e-9),acc,tests,hL,hB,hN,Slow,Sbrk,np.exp(la+m*(u-a)),P,pb,rs,m*100))
                        fired=True;break
                u+=1
            t=(u if fired else B)+1
    return out,brk
def run(W=120,dep=.2,minlen=40):
    o,b=scan(st,A['O'],A['H'],A['L'],A['C'],A['V'],A['atr'],A['v20p'],A['idx'],ok,W,dep,minlen)
    e=pd.DataFrame(o,columns=COL); k=pd.DataFrame(b,columns=['t','a','Slow','depth','touch'])
    for x in (e,k):
        x['t']=x.t.astype(int); i=x.t.values
        for c in ['Code','dt','mk','kup','mup','f20','f60','x3','x1','b_f20','b_f60','b_x3','b_x1','Marcap','atrp','C','m5','m20','m60','m112','m224','sa','sb','h250']: x[c]=d[c].values[i]
        y=x.dt//10000; x['per']=np.select([y<=2009,y<=2018,y<=2023],['A00-09','B10-18','C19-23'],'D24-26')
        x.query('dt<=20260911 and f20==f20',inplace=True); x['ym']=x.dt//100
    return e,k
def tab(x,by=None,cost=.35):
    def f(g):
        r={'n':len(g)}
        for c in ('f20','f60','x3','x1'): r[c]=g[c].mean()*100-cost; r['ex_'+c]=(g[c]-g['b_'+c]).mean()*100
        r['win_x3']=(g.x3>.0035).mean()*100; return pd.Series(r)
    return x.groupby((by or [])+['per']).apply(f,include_groups=False).round(2)
if __name__=='__main__':
    pd.set_option('display.width',200)
    for W,dp in [(60,.15),(120,.2),(120,.3),(240,.3)]:
        e,k=run(W,dp); print('\n#### W',W,'하락폭',dp); print('돌파 당일 매수\n',tab(k).to_string())
        e['hold']=np.where((e.hLow==1)&(e.hBrk==1),'2돌파봉저가 지킴',np.where(e.hLow==1,'1직전저점만 지킴','0깨짐'))
        print(tab(e,['hold']).to_string())
        if (W,dp)==(120,.2): e.to_pickle('e120.pkl')
