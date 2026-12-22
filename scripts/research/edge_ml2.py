# -*- coding: utf-8 -*-
"""전진검증 v2: 일반 상장주만(ETF·우선주·스팩 제외), 거래대금 20억+, 2022~2026 매년 직전까지로 학습. 설명용 대리 규칙(얕은 나무)도 저장.
사용: python edge_ml2.py <패널> <d1> <청산> <시험연도>"""
import json, re, sys, time
import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor
from sklearn.tree import DecisionTreeRegressor
src, d1, ex, Y = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]); t0 = time.time()
M = np.load(src + '/panel_meta.npz'); date, didx, tv, sid, codes = M['date'], M['didx'], M['tv20'], M['sid'], [str(c) for c in M['codes']]
nm = json.load(open(d1 + '/names.json')); na = json.load(open(src + '/panel_names.json'))
earn = json.load(open('/home/ubuntu/lab5y/earn.json')); un = json.load(open('/home/ubuntu/lab5y/universe.json'))
stock = np.array([bool(earn.get(c)) and c.endswith('0') and not re.search(r'스팩|리츠', un.get(c, '')) for c in codes])
if Y == 2022: print('일반주', stock.sum(), '/', len(codes))
r = np.asarray(np.load(d1 + '/R.npy', mmap_mode='r')[:, nm['exits'].index(ex)], dtype=np.float64); H = nm['grid'][nm['exits'].index(ex)][5]
base = (tv >= 2e9) & stock[sid]; yr = date // 10000; d0 = didx[yr == Y].min(); D = didx.max() + 1
tr = np.where(base & (didx < d0 - H - 2) & ~np.isnan(r))[0]; te = np.where(base & (yr == Y))[0]
ok = base & ~np.isnan(r); mu = np.bincount(didx[ok], r[ok], D) / np.maximum(np.bincount(didx[ok], minlength=D), 1)
y = np.clip(r - mu[didx], -.15, .35)
if len(tr) > 200000: tr = np.sort(np.random.default_rng(7).choice(tr, 200000, replace=False))
XA, XB = np.load(src + '/panel_X.npy', mmap_mode='r'), np.load(d1 + '/X2.npy', mmap_mode='r')
Xt = np.concatenate([XA[tr], XB[tr]], 1)
m = HistGradientBoostingRegressor(max_iter=150, learning_rate=.05, max_leaf_nodes=20, min_samples_leaf=600, l2_regularization=50, max_features=.25, max_bins=63, early_stopping=False, random_state=1).fit(Xt, y[tr])
pt = m.predict(Xt); p = np.concatenate([m.predict(np.concatenate([XA[q], XB[q]], 1)) for q in np.array_split(te, max(len(te) // 60000, 1))])
names = na + nm['x2']; keep = [i for i, n in enumerate(names) if not n.startswith('mkt_')]
Xs = np.nan_to_num(Xt[:, keep], nan=-999); s = DecisionTreeRegressor(max_depth=4, min_samples_leaf=2500).fit(Xs, pt); T = s.tree_
paths = []
def walk(i, c):
    if T.children_left[i] < 0: paths.append((float(T.value[i][0][0]), int(T.n_node_samples[i]), c)); return
    f = names[keep[T.feature[i]]]; walk(T.children_left[i], c + [(f, '<=', float(T.threshold[i]))]); walk(T.children_right[i], c + [(f, '>', float(T.threshold[i]))])
walk(0, []); paths.sort(key=lambda z: -z[0])
np.savez(d1 + '/p2_%s_%d.npz' % (ex, Y), rows=te, p=p, thr=np.quantile(pt, [.9, .95, .98, .99, .995])); json.dump(paths[:4], open(d1 + '/sur_%s_%d.json' % (ex, Y), 'w'))
print(ex, Y, len(tr), len(te), round(time.time() - t0), '초', paths[0])
