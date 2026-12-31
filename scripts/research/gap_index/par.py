# 연구 신호(파이썬)와 운영 함수(JS) 대조, 매도 계산 대조
import pandas as pd,numpy as np,json,subprocess,sys
sys.path.insert(0,'/home/claude/wt-az/scripts/cloud-vm'); import exit_plan as E
d=pd.read_parquet('panel.parquet',columns=['Code','dt','O','H','L','C','Close','Volume' if False else 'V','amt20','ok']); st=np.load('st.npy'); M=np.load('az.npz')['M']; names=json.load(open('az.json'))[0]; l={a[0]:i for i,a in enumerate(names)}
rng=np.random.default_rng(3); cny=sum(1<<l[z] for z in 'CNY'); p=1<<l['P']; f=[];exp=[]
idx=np.flatnonzero(d.ok.values&(d.dt.values>=20150101)); st_of=lambda t: st[np.searchsorted(st,t,'right')-1]
pick=np.r_[rng.choice(idx,2500),rng.choice(idx[(M[idx]&cny)==cny],1500),rng.choice(idx[(M[idx]&(cny|p))==(cny|p)],700)]
A=d[['O','H','L','C','V']].values; dts=d.dt.astype(str).values
with open('par.jsonl','w') as w:
    for t in pick:
        s=max(st_of(t),t-319); k=1e4/A[t,3]
        w.write(json.dumps([dict(date=dts[q][:4]+'-'+dts[q][4:6]+'-'+dts[q][6:],open=A[q,0]*k,high=A[q,1]*k,low=A[q,2]*k,close=A[q,3]*k,volume=A[q,4]/k*1e3) for q in range(s,t+1)])+'\n'); exp.append('signal' if (M[t]&(cny|p))==(cny|p) else 'wait' if (M[t]&cny)==cny else None)
js="const AW=require('/home/claude/wt-az/js/auto-wave.js');const L=require('fs').readFileSync('par.jsonl','utf8').trim().split('\\n');console.log(JSON.stringify(L.map(x=>{const h=AW.summitRestOf(JSON.parse(x)).hit;return h?h.state:null})))"
got=json.loads(subprocess.check_output(['node','-e',js],text=True)); bad=[(exp[i],got[i],int(pick[i]),dts[pick[i]],float(d.amt20.values[pick[i]])) for i in range(len(exp)) if exp[i]!=got[i]]; print('신호 대조',len(exp),'불일치',len(bad),pd.Series(exp,dtype=object).value_counts(dropna=False).to_dict()); print(bad[:8])
x=pd.read_pickle('s_CNPY.pkl'); x=x.sample(1500,random_state=1); m=[]
for r in x.itertuples():
    b=st[np.searchsorted(st,r.t,'right')]; s=max(st_of(r.t),r.t-30); bars=[dict(date=dts[q],open=A[q,0],high=A[q,1],low=A[q,2],close=A[q,3]) for q in range(s,min(b,r.t+130))]
    y=E.simulate(bars,r.t-s,E.SUMMIT_RULES['exit-sm1']); m.append(abs(y['ret']+E.COST-.0035-r.ret))
print('매도 대조 최대차',max(m),'0.01%p 초과',sum(v>1e-4 for v in m))
