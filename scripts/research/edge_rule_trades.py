# -*- coding: utf-8 -*-
"""규칙을 '독립 매매'로 채점: 같은 종목은 보유가 끝나야 재매수. 종목×일 전체 신호가 아니라 실제 매매 건수로 승률·손익비를 낸다. 비용 0.25%. 연구 전용.
탐색구간 2021~24 / 미사용 2025·2026. 사용: python edge_rule_trades.py <패널> <d1> <rules json> <표시개수>"""
import json, re, sys
import numpy as np
from numba import njit
src, d1, rf, TOP = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
J = json.load(open(rf)); M = np.load(src + '/panel_meta.npz'); date, didx, tv, sid = M['date'], M['didx'], M['tv20'], M['sid']
nm = json.load(open(d1 + '/names.json')); na = json.load(open(src + '/panel_names.json'))
earn = json.load(open('/home/ubuntu/lab5y/earn.json')); un = json.load(open('/home/ubuntu/lab5y/universe.json'))
stock = np.array([bool(earn.get(c)) and c.endswith('0') and not re.search(r'스팩|리츠', un.get(c, '')) for c in map(str, M['codes'])])
RR = np.load(d1 + ('/R.npy' if J['ent'] == 'o' else '/R_close.npy'), mmap_mode='r'); BB = np.load(d1 + '/B.npy', mmap_mode='r')
e = nm['exits'].index(J['ex']); r = np.asarray(RR[:, e], float) - .0025; b = np.asarray(BB[:, e], int)
base = (tv >= 2e9) & stock[sid] & ~np.isnan(r); yr = date // 10000
XA, XB = np.load(src + '/panel_X.npy', mmap_mode='r'), np.load(d1 + '/X2.npy', mmap_mode='r'); cache = {}
def col(n):
    if n not in cache: cache[n] = np.asarray(XA[:, na.index(n)] if n in na else XB[:, nm['x2'].index(n)])
    return cache[n]
@njit(cache=True)
def indep(ix, sid, didx, b, ns):
    end = np.full(ns, -1); keep = np.zeros(len(ix), np.bool_)
    for i in range(len(ix)):
        k = ix[i]
        if didx[k] > end[sid[k]]: keep[i] = True; end[sid[k]] = didx[k] + b[k]
    return ix[keep]
out = []; seen = set()
for z in sorted(J['rules'], key=lambda z: -z['s']):
    m = base.copy()
    for n, op, th in z['c']: m &= (col(n) <= th) if op == '<=' else (col(n) >= th)
    ix = indep(np.where(m)[0], sid, didx, b, len(stock)); k = (len(ix), round(float(r[ix].mean()), 5))
    if len(ix) < 60 or k in seen: continue
    seen.add(k); out.append((z, ix))
def st(q):
    if len(q) < 8: return '표본부족'
    w = r[q]; return 'n%d(%d일,%d종목) %.1f%% 승%.0f +%.0f/%.0f PF%.2f' % (len(q), len(np.unique(didx[q])), len(np.unique(sid[q])), w.mean() * 100, (w > 0).mean() * 100, w[w > 0].mean() * 100, w[w <= 0].mean() * 100, w[w > 0].sum() / max(-w[w <= 0].sum(), 1e-9))
a = np.array([[r[ix[yr[ix] == Y]].mean() if (yr[ix] == Y).sum() >= 8 else np.nan for Y in range(2021, 2027)] for _, ix in out])
print(J['ex'], J['ent'], '탐색조합', J['tested'], '규칙', len(out), '| 연도별 평균%', np.round(np.nanmean(a, 0) * 100, 2), '| 2025·2026 모두 플러스 %.0f%%' % (((a[:, 4] > 0) & (a[:, 5] > 0)).mean() * 100))
for i, (z, ix) in enumerate(out[:TOP]):
    print('-', ' & '.join('%s%s%.3g' % tuple(c) for c in z['c'])); print('   21~24', st(ix[yr[ix] <= 2024]), '[', ' '.join('%.1f' % (v * 100) for v in a[i][:4]), '] | 25', st(ix[yr[ix] == 2025]), '| 26', st(ix[yr[ix] == 2026]))
