"""1차 조건검색(등락률 4~20%, 누적 거래대금 100억, 1,000원 이상) 포착 뒤 2차 매수 자리의 결과표. 연구 전용."""
import glob, json, os, sys
import numpy as np, pandas as pd
from multiprocessing import Pool
SRC = '/var/lib/minute_lab/data/'; CACHE = os.path.expanduser('~/lab5y/cache/')
TP = (.02, .03, .05, .08, None); SL = (.02, .03, .05, None); HOR = (0, 1, 2)   # 당일/다음날/3일째 종가
EX = [(t, s, h) for t in TP for s in SL for h in HOR]
TRAIL = [(.03, .015), (.03, .025), (.05, .03)]                                   # 시작 이익, 고점 대비 되돌림 (손절 -3%, 3일)
ENT = ('now', 'pull', 'vwap', 'squeeze', 'higherlow', 'close')

def exits(o, h, l, c, day, i):
    e = o[i]; d0 = day[i]; end = [np.searchsorted(day, d0 + k, 'right') - 1 for k in HOR]
    if e <= 0 or day[end[2]] < d0 + 2: return None
    H = h[i:end[2]+1]/e - 1; L = l[i:end[2]+1]/e - 1; O = o[i:end[2]+1]/e - 1; C = c[i:end[2]+1]/e - 1
    def first(m): return int(m.argmax()) if m.any() else 10**9
    ft = {t: first(H >= t) if t else 10**9 for t in TP}; fs = {s: first(L <= -s) if s else 10**9 for s in SL}; r = []
    for t, s, k in EX:
        n = end[k] - i; a, b = ft[t], fs[s]
        if b <= a and b <= n: r.append(min(O[b], -s) if b else -s)
        elif a <= n: r.append(max(O[a], t) if a else t)
        else: r.append(C[n])
    for g, bk in TRAIL:
        pk = np.maximum.accumulate(np.r_[0, H[:-1]]); stop = np.where(pk >= g, (1+pk)*(1-bk) - 1, -.03); m = L <= stop
        r.append(min(O[m.argmax()], stop[m.argmax()]) if m.any() else C[-1])
    return r

def one(f):
    code = os.path.basename(f)[:6]
    x = pd.read_csv(f, dtype={'time': str}); x['t'] = x.time.astype(int); x = x[(x.t >= 900) & (x.t <= 1530) & (x.close > 0)]
    if len(x) < 5000: return []
    x = x.sort_values(['date', 't']).drop_duplicates(['date', 't']); dates, day = np.unique(x.date.values, return_inverse=True)
    o, h, l, c, v = (x[k].values.astype(float) for k in ('open', 'high', 'low', 'close', 'volume')); t = x.t.values
    s = np.searchsorted(day, np.arange(len(dates))); e = np.r_[s[1:], len(day)]
    dc = c[e-1]; dh = np.maximum.reduceat(h, s); dl = np.minimum.reduceat(l, s); dv = np.add.reduceat(v, s)
    pre = np.array([]); preh = np.array([])
    p = CACHE + code + '.json'
    if os.path.exists(p):
        px = json.load(open(p))['px']; by = {str(r[0]): r for r in px}; k0 = str(dates[0])
        if k0 in by and by[k0][4]:
            q = dc[0]/by[k0][4]; a = [r for r in px if str(r[0]) < k0][-130:]; pre = np.array([r[4]*q for r in a]); preh = np.array([r[2]*q for r in a])
    n0 = len(pre); C = np.r_[pre, dc]; HH = np.r_[preh, dh]; out = []
    for d in range(21, len(dates) - 2):
        a, b = s[d], e[d]; pc = dc[d-1]
        if b - a < 200 or not .69 < o[a]/pc < 1.31: continue
        val = np.cumsum(v[a:b]*(h[a:b]+l[a:b]+c[a:b])/3); vol = np.cumsum(v[a:b]); vw = val/np.maximum(vol, 1); g = c[a:b]/pc - 1
        m = (g >= .04) & (g <= .20) & (val >= 1e10) & (c[a:b] >= 1000)
        if not m.any(): continue
        z = int(m.argmax()); T = t[a:b]; hh = np.maximum.accumulate(h[a:b]); P = c[a:b]; Hh = h[a:b]; Ll = l[a:b]; N = b - a; sig = {}
        if T[z] <= 1450: sig['now'] = z
        rng = np.array([Hh[max(0, i-19):i+1].max()/Ll[max(0, i-19):i+1].min() - 1 for i in range(N)])
        day_r = max(hh[z]/np.minimum.accumulate(Ll)[z] - 1, .02); dip = False; piv = []; lo_i = z
        for i in range(z+1, N):
            if T[i] > 1450: break
            if not (.02 <= g[i] <= .24): continue
            if hh[i-1]/P[i-1] - 1 >= .3*day_r and P[i-1] >= vw[i-1]: dip = True
            if 'pull' not in sig and dip and i > z+5 and P[i] > Hh[i-3:i].max() and P[i] >= vw[i]: sig['pull'] = i
            if 'vwap' not in sig and i > z+15 and Ll[i-5:i].min() <= vw[i]*1.003 and P[i] > vw[i]*1.004 and P[i] > Hh[i-3:i].max() and (P[i-20:i] > vw[i-20:i]).mean() > .6: sig['vwap'] = i
            if 'squeeze' not in sig and i > z+20 and rng[i-1] < .4*day_r and P[i] > Hh[i-20:i].max() and P[i] >= hh[i-1]*.995 and v[a+i] > 2*v[a+i-20:a+i].mean(): sig['squeeze'] = i
            if 'higherlow' not in sig and i > z+30:
                q = [Ll[i-30:i-20].min(), Ll[i-20:i-10].min(), Ll[i-10:i].min()]
                if q[0] < q[1] < q[2] and P[i] > Hh[i-10:i].max() and P[i] >= vw[i]: sig['higherlow'] = i
        w = np.where(T >= 1510)[0]
        if len(w) and .04 <= g[w[0]] <= .24: sig['close'] = int(w[0])
        k = n0 + d; ma = lambda n: C[k-n:k].mean() if k >= n else np.nan
        for name, i in sig.items():
            if a+i+1 >= b: continue
            r = exits(o, h, l, c, day, a+i+1)
            if r is None: continue
            up = v[a:a+i+1][P[:i+1] > o[a:a+i+1]].sum()/max(vol[i], 1)
            ft = [T[i], T[z], g[i], o[a]/pc-1, val[i]/1e8, vol[i]/max(dv[d-20:d].mean(), 1), P[i]/vw[i]-1, P[i]/hh[i]-1, rng[i], up,
                  P[i]/ma(5)-1, P[i]/ma(20)-1, P[i]/ma(60)-1, P[i]/ma(120)-1, P[i]/HH[max(0, k-20):k].max()-1, P[i]/HH[max(0, k-120):k].max()-1,
                  pc/dc[d-6]-1 if d > 5 else np.nan, pc/dc[d-20]-1, dv[d-1]/max(dv[d-20:d].mean(), 1), (dh[d-5:d]/dl[d-5:d]-1).mean(), v[a+max(0, i-4):a+i+1].sum()/max(vol[i]/(i+1)*5, 1)]
            out.append((code, int(dates[d]), ENT.index(name), *ft, *r))
    return out
F = ['t', 'cap', 'chg', 'gap', 'val', 'volx', 'vwapd', 'fromhi', 'rng20', 'upvol', 'ma5', 'ma20', 'ma60', 'ma120', 'hi20', 'hi120', 'r5', 'r20', 'pvolx', 'atr5', 'burst']
if __name__ == '__main__':
    os.nice(10)
    with Pool(4) as p: R = [r for a in p.imap_unordered(one, sorted(glob.glob(SRC+'*.csv.gz')), 8) for r in a]
    X = ['%s/%s/%d' % (t, s, h) for t, s, h in EX] + ['tr%s/%s' % g for g in TRAIL]
    D = pd.DataFrame(R, columns=['code', 'd', 'ent']+F+X); D.to_pickle('cond2.pkl'); print(D.shape); print(D.groupby('ent').size().to_dict(), D[D.ent == 0].groupby('d').size().describe())
