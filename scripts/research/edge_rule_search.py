# -*- coding: utf-8 -*-
"""3단계: 조건 1~4개 조합 전수(빔) 탐색. 2021~2024년만 보고 고르고, 2025·2026년은 마지막에 한 번 채점한다. 연구 전용.
점수 = 2021·2022·2023·2024 각 해의 '같은 날 평균 대비 초과' 중 가장 나쁜 해(표본 축소 보정). 신호가 특정일에 몰리지 않게 일수 하한.
사용: python edge_rule_search.py <패널> <d1> <청산> <o|c 진입> [최대깊이]
"""
import json, re, sys, time
import numpy as np
src, d1, ex, ent = sys.argv[1:5]; DEPTH = int(sys.argv[5]) if len(sys.argv) > 5 else 4
COST = 0.0025
t0 = time.time()
M = np.load(src + '/panel_meta.npz'); date, didx, tv, sid = M['date'], M['didx'], M['tv20'], M['sid']
nm = json.load(open(d1 + '/names.json')); na = json.load(open(src + '/panel_names.json'))
R = np.load(d1 + ('/R.npy' if ent == 'o' else '/R_close.npy'), mmap_mode='r')
r = np.asarray(R[:, nm['exits'].index(ex)], dtype=np.float64) - COST
earn = json.load(open('/home/ubuntu/lab5y/earn.json')); un = json.load(open('/home/ubuntu/lab5y/universe.json'))
stock = np.array([bool(earn.get(c)) and c.endswith('0') and not re.search(r'스팩|리츠', un.get(c, '')) for c in map(str, M['codes'])])
base = (tv >= 2e9) & ~np.isnan(r) & stock[sid]      # 일반 상장주만(ETF·우선주·스팩 제외)
D = didx.max() + 1
mu = np.bincount(didx[base], r[base], D) / np.maximum(np.bincount(didx[base], minlength=D), 1)
yr = date // 10000
rows = np.where(base)[0]
isr = yr[rows] <= 2024
XA, XB = np.load(src + '/panel_X.npy', mmap_mode='r'), np.load(d1 + '/X2.npy', mmap_mode='r')
feats = [(n, 0, i) for i, n in enumerate(na) if not n.startswith('mkt_')] + [(n, 1, i) for i, n in enumerate(nm['x2']) if n != 'mkt_day_mult']
rng = np.random.default_rng(1)
tr = rows[isr]
if len(tr) > 420000:
    tr = np.sort(rng.choice(tr, 420000, replace=False))      # 탐색은 표본, 최종 채점은 전체
Xt = np.concatenate([np.asarray(XA[tr]), np.asarray(XB[tr])], 1)
atoms, cols = [], []
for j, (n, w, i) in enumerate(feats):
    x = Xt[:, j]; f = np.isfinite(x)
    if f.sum() < 0.3 * len(x): continue
    seen = set()
    for q in (5, 10, 20, 35, 50):
        for side in (0, 1):
            th = np.quantile(x[f], q / 100 if side == 0 else 1 - q / 100)
            m = (x <= th) if side == 0 else (x >= th)
            k = m.mean()
            if k < 0.01 or k > 0.6 or (side, float(th)) in seen: continue
            seen.add((side, float(th))); atoms.append((j, side, float(th))); cols.append(m)
A = np.stack(cols, 1).astype(np.uint8); del cols, Xt
y = (r[tr] - mu[didx[tr]]).astype(np.float32); ra = r[tr].astype(np.float32); yy = yr[tr] - 2021
print(ex, ent, '표본', len(tr), '원자', len(atoms), round(time.time() - t0), '초', flush=True)
W = np.zeros((len(tr), 9), np.float32)
for k in range(4):
    W[yy == k, k] = y[yy == k]; W[yy == k, 4 + k] = 1
W[:, 8] = ra
fam = np.array([a[0] for a in atoms])


def score(idx):
    S = np.zeros((A.shape[1], 9))
    for a in range(0, len(idx), 60000):
        q = idx[a:a + 60000]
        S += A[q].astype(np.float32).T @ W[q]
    n = S[:, 4:8]; m = S[:, :4] / np.maximum(n, 1)
    s = (m * n / (n + 400)).min(1)      # 좁은 규칙 벌점(1차 탐색에서 스윙 과적합 확인 뒤 강화)
    s[(n < 120).any(1)] = -1
    s[S[:, 8] <= 0] -= 0.003          # 절대수익(비용 후)도 플러스인 쪽 우선
    return s, n.sum(1)


allidx = np.arange(len(tr))
s, n = score(allidx)
keep, res = [], []
def key(c): return tuple(sorted(c))
o = np.argsort(-s)[:260]
beam = [((int(a),), s[a]) for a in o]
res += [(float(v), c) for c, v in beam[:40]]
nc = A.shape[1]
for dep in range(2, DEPTH + 1):
    cand = {}
    for c, v in beam:
        m = np.ones(len(tr), bool)
        for a in c: m &= A[:, a].astype(bool)
        s, n = score(np.where(m)[0]); nc += len(s)
        s[np.isin(fam, fam[list(c)])] = -1
        for a in np.argsort(-s)[:40]:
            if s[a] > v + 0.0004: cand[key(c + (int(a),))] = float(s[a])
    srt = sorted(cand.items(), key=lambda z: -z[1])
    beam, cnt = [], {}
    for c, v in srt:                    # 같은 지표만 반복되지 않게 다양성 유지
        fs = [fam[a] for a in c]
        if max(cnt.get(f, 0) for f in fs) >= 22: continue
        for f in fs: cnt[f] = cnt.get(f, 0) + 1
        beam.append((c, v))
        if len(beam) >= {2: 90, 3: 60}.get(dep, 60): break
    res += [(v, c) for c, v in beam[:40]]
    print('깊이', dep, '후보', len(cand), '최고', round(beam[0][1] * 100, 2) if beam else None, round(time.time() - t0), '초', flush=True)
    if not beam: break
del A, W
json.dump({'ex': ex, 'ent': ent, 'tested': int(nc), 'rules': [{'s': v, 'c': [(feats[atoms[a][0]][0], '<=' if atoms[a][1] == 0 else '>=', atoms[a][2]) for a in c]} for v, c in res]},
          open(d1 + '/rules2_%s_%s.json' % (ex, ent), 'w'), ensure_ascii=False)
print('조합', nc, '저장', len(res), round(time.time() - t0), '초')
