# -*- coding: utf-8 -*-
"""연구 공통: 패널·청산 격자 읽기와 '독립 매매'(보유 중 재매수 금지) 추출. 일반 상장주·거래대금 20억+ 기준, 비용 0.25%."""
import json, re, os
import numpy as np
from numba import njit
@njit(cache=True)
def indep(ix, sid, didx, b, ns):
    end = np.full(ns, -1); keep = np.zeros(len(ix), np.bool_)
    for i in range(len(ix)):
        k = ix[i]
        if didx[k] > end[sid[k]]: keep[i] = True; end[sid[k]] = didx[k] + b[k]
    return ix[keep]
class Lab:
    def __init__(s, src, d1, tvmin=2e9, cost=.0025):
        M = np.load(src + '/panel_meta.npz'); s.date, s.didx, s.tv, s.sid = M['date'], M['didx'], M['tv20'], M['sid']; s.codes = [str(c) for c in M['codes']]
        nm = json.load(open(d1 + '/names.json')); s.na = json.load(open(src + '/panel_names.json')); s.x2 = nm['x2']; s.ex = nm['exits']; s.mfe = nm['mfe']; s.cost = cost
        earn = json.load(open('/home/ubuntu/lab5y/earn.json')); s.names = json.load(open('/home/ubuntu/lab5y/universe.json'))
        s.stock = np.array([bool(earn.get(c)) and c.endswith('0') and not re.search(r'스팩|리츠', s.names.get(c, '')) for c in s.codes])
        s.R, s.B, s.F = (np.load(d1 + '/%s.npy' % k, mmap_mode='r') for k in 'RBF'); s.RC = np.load(d1 + '/R_close.npy', mmap_mode='r') if os.path.exists(d1 + '/R_close.npy') else None
        s.XA, s.XB = np.load(src + '/panel_X.npy', mmap_mode='r'), np.load(d1 + '/X2.npy', mmap_mode='r')
        s.base = (s.tv >= tvmin) & s.stock[s.sid]; s.yr = s.date // 10000; s._r = {}
    def g(s, n): return np.asarray(s.XA[:, s.na.index(n)] if n in s.na else s.XB[:, s.x2.index(n)])
    def ret(s, ex, close=False):
        k = (ex, close)
        if k not in s._r: s._r[k] = (np.asarray((s.RC if close else s.R)[:, s.ex.index(ex)], float) - s.cost, np.asarray(s.B[:, s.ex.index(ex)], int))
        return s._r[k]
    def trades(s, m, ex, close=False):
        r, b = s.ret(ex, close); return indep(np.where(m & s.base & ~np.isnan(r))[0], s.sid, s.didx, b, len(s.codes)), r
