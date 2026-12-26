# -*- coding: utf-8 -*-
"""운영 검출식(bottomTurnOf) 신호와 연구 식(bottom_all_build.feats)의 신호가 같은지 대조. python bottom_turn_parity.py <신호 파일...>"""
import glob, json, sys
from multiprocessing import Pool
import numpy as np
from bottom_all_build import B, feats, cs
def one(f):
    p = json.load(open(f))['px']
    if len(p) < 200: return []
    d = np.array([int(r[0]) for r in p]); o, h, l, k, v = np.array([r[1:6] for r in p], float).T; n = len(d)
    if (k <= 0).any() or (l <= 0).any(): return None
    with np.errstate(all='ignore'):
        F, _ = feats(o, h, l, k, v, d, {}, [], []); m = F['CCI|-200 아래'] & F['이격도|60일선 70% 아래'] & F['다이버전스|MACD'] & (cs(k * v, 20) >= 3e9) & (k >= 1000) & (v > 0) & (np.arange(n) >= 130)
    return [(f[-11:-5], int(x)) for x in d[m]]
if __name__ == '__main__':
    fs = sorted(glob.glob(B + 'cache/*.json')); one(fs[0])
    with Pool(4) as p: R = p.map(one, fs, 16)
    skip = {f[-11:-5] for f, r in zip(fs, R) if r is None}; short = {f[-11:-5] for f, r in zip(fs, R) if r == []}
    py = {x for r in R if r for x in r}; js = {(s['code'], int(s['date'])) for q in sys.argv[1:] for s in map(json.loads, open(q)) if s['code'] not in skip}
    print('연구식', len(py), '운영식', len(js), '같음', len(py & js), '연구만', sorted(py - js)[:8], '운영만', sorted(js - py)[:8], '거래정지 0값 종목 제외', len(skip))
