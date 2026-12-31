# A~Z 조합 연구(2026-12-31). 결과: docs/stock-search/studies/AZ_COMBO_STUDY_2026-12-31.md
import numpy as np,pandas as pd,json,numba as nb
from port import *
z=np.load('grid.npz'); masks,N,S=z['masks'],z['N'],z['S']; names,EX=json.load(open('az.json')); q=np.load('az.npz'); M,R=q['M'],q['R']; MM=M|((d.kup.values==1).astype(np.int64)<<26)
L1=[n[0] for n in names]; lab=lambda q:''.join(L1[i] for i in range(26) if q>>i&1)+('+시장' if q>>26&1 else '')
def select(Y,top=50,minmean=2.):
    k=Y-2000-1            # Y-2년까지만 학습(보유기간 겹침 방지)
    h=k//2; n=N[:,:k].sum(1); a=S[:,:k].sum(1)/np.maximum(n,1)[:,None]*100; a1=S[:,:h].sum(1); a2=S[:,h:k].sum(1); yrs=(N[:,:k]>=5)
    pos=((S[:,:k]>0)&yrs[:,:,None]).sum(1)/np.maximum(yrs.sum(1),1)[:,None]
    ok=(n>=300)[:,None]&(yrs.sum(1)>=k*.6)[:,None]&(a>=minmean)&(a1>0)&(a2>0)&(pos>=.6); f=np.where(ok,a,-9); f[:,0]=-9 ; f[:,1]=-9  # 손절 없는 매도는 제외
    e=int(np.argmax([np.sort(f[:,j])[-300:].mean() for j in range(10)])); i=np.argsort(-f[:,e]); ch=[]
    for c in i[:4000]:
        if f[c,e]<-1: break
        if all(not(((masks[c]&masks[o])in(masks[c],masks[o])) and abs(n[c]/n[o]-1)<.15) for o in ch): ch.append(c)
        if len(ch)==top: break
    return ch,e
@nb.njit(parallel=True)
def score(MM,ms,ix):
    o=np.zeros(len(ix),np.int32)
    for i in nb.prange(len(ix)):
        for m in ms:
            if MM[ix[i]]&m==m:o[i]+=1
    return o
if __name__=='__main__':
    base=d.ok.values&~np.isnan(R[:,0])&(dt<=20260911); yy=dt//10000; sc=np.zeros(len(d),np.int32); ex_=np.full(len(d),-1,np.int8); rep=[]
    for Y in range(2008,2027):
        ch,e=select(Y); ix=np.flatnonzero(base&(yy==Y)); s=score(MM,masks[ch],ix); sc[ix]=s; ex_[ix]=e; k=Y-2000; nn=N[ch,k]; hit=nn>=5; r=S[ch,k,e][hit]/nn[hit]*100
        uni=R[ix,e].mean()*100; w=R[ix[s>0],e] if (s>0).any() else np.array([0.]); w5=R[ix[s>=10],e] if (s>=10).any() else np.array([np.nan])
        rep.append((Y,EX[e],len(ch),r.mean() if len(r) else np.nan,uni,(s>0).sum(),w.mean()*100,(s>=10).sum(),w5.mean()*100)); print(*[x if not isinstance(x,(float,np.floating)) else round(float(x),2) for x in rep[-1]],lab(masks[ch[0]]) if ch else '',lab(masks[ch[1]]) if len(ch)>1 else '')
    np.savez('wf.npz',sc=sc,ex=ex_)
