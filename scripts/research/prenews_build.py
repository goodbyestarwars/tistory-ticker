# -*- coding: utf-8 -*-
"""재료(공시) 전후 외국인·기관 매매와 조용한 사전 매집 자료 만들기(연구 전용, 2027-01-02). 사용: prenews_build.py <lab5y> <out.pkl>"""
import sys, json, os, glob
from multiprocessing import Pool
import numpy as np, pandas as pd
L = sys.argv[1]; EV = json.load(open(L + '/events.json')); CAP = json.load(open(L + '/cap_20261224.json')); MK = json.load(open(L + '/market.json'))
def one(p):
    code = os.path.basename(p)[:-5]; j = json.load(open(p)); px = [r[:6] for r in j['px'] if r[1] and r[4]]; fl = j.get('flow') or {}
    if len(px) < 300 or not fl: return None
    x = pd.DataFrame(px, columns=list('dohlcv')); x['d'] = x.d.astype(int)
    f = [fl.get(str(d)) or [np.nan] * 3 for d in x.d]
    x['f'], x['i'], x['p'] = np.array(f, float).T
    x['code'] = code; c, v, o = x.c, x.v, x.o; x['r'] = c / c.shift(1) - 1
    x['amt20'] = (c * v).rolling(20).mean() / 1e8; x['v20'] = v.shift(1).rolling(20).mean(); x['vr'] = v / x.v20
    s = x.f + x.i
    for n in (5, 10, 20, 40, 60):
        V = v.rolling(n).sum()
        x['s%d' % n] = s.rolling(n).sum() / V; x['i%d' % n] = x.i.rolling(n).sum() / V; x['f%d' % n] = x.f.rolling(n).sum() / V
        x['g%d' % n] = c / c.shift(n) - 1; x['b%d' % n] = ((s > 0).rolling(n).mean())
    x['mx20'] = x.r.abs().rolling(20).max(); x['mx60'] = x.r.abs().rolling(60).max(); x['hi250'] = c / x.h.rolling(250, min_periods=200).max() - 1
    x['m60'] = c / c.rolling(60).mean() - 1; x['vq'] = v.rolling(5).mean() / v.rolling(60).mean()
    e = o.shift(-1)
    for n in (5, 20, 60): x['R%d' % n] = c.shift(-n) / e - 1; x['H%d' % n] = x.h[::-1].rolling(n).max()[::-1].shift(-1) / e - 1
    x['e1'] = e; x['x1'] = o.shift(-1)
    ev = {}
    for d, k in EV.get(code, []): ev.setdefault(int(d), set()).add(k)
    ix = np.searchsorted(x.d.values, sorted(ev)); ek = np.zeros(len(x), int)
    for q, d in zip(ix, sorted(ev)):
        if q < len(x): ek[q] |= ('contract' in ev[d]) * 1 | ('earn' in ev[d]) * 2 | ('buyback' in ev[d]) * 4 | ('bonus' in ev[d]) * 8 | ('facility' in ev[d]) * 16
    x['ev'] = ek
    return x.astype({k: 'float32' for k in x.columns if x[k].dtype == 'float64' and k not in 'ohlcvfip'})
if __name__ == '__main__':
    with Pool(3) as P: R = [r for r in P.imap_unordered(one, glob.glob(L + '/cache/*.json'), 16) if r is not None]
    X = pd.concat(R, ignore_index=True); K = json.load(open(L + '/kospi.json')); print(type(K), str(K)[:120]); X.to_pickle(sys.argv[2]); print(X.shape, X.d.min(), X.d.max(), X.ev.gt(0).sum())
