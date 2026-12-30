import numba as nb
@nb.njit
def ex(O,H,L,C,t,b,S,intr,arm,tr,mx):
    # S:손절선 intr=1 장중 터치,0 종가이탈->다음날 시가. arm 이상 오르면 고점-tr
    e=O[t+1]; pk=e; last=min(t+mx,b-1)
    for u in range(t+1,last+1):
        if intr and L[u]<=S: return min(O[u],S)/e-1
        if pk>=e*(1+arm):
            q=pk*(1-tr)
            if L[u]<=q: return min(O[u],q)/e-1
        if (not intr) and C[u]<S: return (O[u+1] if u+1<b else C[u])/e-1
        if H[u]>pk: pk=H[u]
    return C[last]/e-1
