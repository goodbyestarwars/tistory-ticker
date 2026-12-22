# -*- coding: utf-8 -*-
"""업종 동반 급락 후보(전날 확정)를 다음 날 아침 '언제' 사느냐. 1분봉 865종목, 2025-12~2026-12. 청산은 진입가 기준 손절 8%/5%·익절 20%·3거래일/10거래일. 비용 0.35%. 연구 전용.
사용: python edge_sector_morning.py <full4> <d1> <fresh 패널> <fresh d1>"""
import os, sys
import numpy as np
from multiprocessing import Pool
from edge_concepts_lib import Lab
from edge_minute_build import load, DATA
def sig(src, d1, a, b, A):
    L = Lab(src, d1); m = L.base & (L.g('sec_r5') <= A) & (L.g('rsi14') <= 36.25) & (L.date >= a) & (L.date <= b); return [(L.codes[L.sid[k]], int(L.date[k])) for k in np.where(m)[0]]
def one(a):
    code, days = a; p = os.path.join(DATA, code + '.csv.gz')
    if not os.path.exists(p): return []
    ud, st, en, t, (O, H, Lo, C, V) = load(p); out = []; dv = [V[s:e].sum() for s, e in zip(st, en)]
    for d in days:
        i = int(np.searchsorted(ud, d))
        if i + 1 >= len(ud) or ud[i] != d: continue
        i += 1; a, b = st[i], en[i]; pc = C[st[i] - 1]; mm = t[a:b]; cv = np.cumsum(V[a:b]); vw = np.cumsum((H[a:b] + Lo[a:b] + C[a:b]) / 3 * V[a:b]) / np.maximum(cv, 1); lowc = np.minimum.accumulate(Lo[a:b])
        def first(c): q = np.where(c[:-1])[0]; return a + q[0] + 1 if len(q) else None
        q15 = np.where(mm < 15)[0]; orh = H[a:a + len(q15)].max() if len(q15) else 1e18
        E = {'시가': a, '9:10': first(mm >= 10), '9:30': first(mm >= 30), '10:00': first(mm >= 60), 'VWAP회복(10분후~11시)': first((mm >= 10) & (mm <= 120) & (C[a:b] > vw * 1.003)), '15분고가돌파(~11시)': first((mm >= 15) & (mm <= 120) & (C[a:b] > orh)), '거래량30%+VWAP위(~10시)': first((mm <= 60) & (cv >= .3 * dv[i - 1]) & (C[a:b] > vw)), '거래량50%+VWAP위(~11시)': first((mm <= 120) & (cv >= .5 * dv[i - 1]) & (C[a:b] > vw)), '저점대비+3%회복(~11시)': first((mm >= 5) & (mm <= 120) & (C[a:b] >= lowc * 1.03)), '-3%더빠지면': first((mm <= 330) & (Lo[a:b] <= O[a] * .97)), '당일종가': b - 1}
        for n, j in E.items():
            if j is None or j >= b: out.append((n, d, code, np.nan, np.nan, np.nan)); continue
            e = O[j] if n != '당일종가' else C[j]; r = []
            for S, D in ((.08, 3), (.08, 10), (.05, 10)):
                last = min(i + D, len(ud)); s = e * (1 - S); x = np.nan; k0 = j + (n == '당일종가'); k1 = en[last - 1]; lo = Lo[k0:k1]; hi = H[k0:k1]; a1 = np.where(lo <= s)[0]; a2 = np.where(hi >= e * 1.2)[0]; p1 = a1[0] if len(a1) else 10 ** 9; p2 = a2[0] if len(a2) else 10 ** 9
                if p1 == p2 == 10 ** 9: x = C[k1 - 1] / e - 1
                elif p1 <= p2: x = min(s, O[k0 + p1]) / e - 1
                else: x = max(e * 1.2, O[k0 + p2]) / e - 1
                r.append(x - .0035)
            out.append((n, d, code) + tuple(r))
    return out
if __name__ == '__main__':
    for A in (-.08, -.10):
        S = sig(sys.argv[1], sys.argv[2], 20251215, 20261118, A) + sig(sys.argv[3], sys.argv[4], 20261119, 20261221, A); by = {}
        for c, d in S: by.setdefault(c, []).append(d)
        with Pool(3) as p: Z = [x for y in p.map(one, by.items(), 20) for x in y]
        nm = np.array([z[0] for z in Z]); d = np.array([z[1] for z in Z]); R = np.array([z[3:] for z in Z], float); old = d <= 20261118; print('## 업종5일<=%.0f%% 신호 %d, 날짜 %d' % (A * 100, len(S), len(set(d))))
        for n in dict.fromkeys(nm):
            q = nm == n; ok = q & ~np.isnan(R[:, 0]); print('%-26s 체결 %4d/%4d ' % (n, ok.sum(), q.sum()) + ' '.join('| %s 기존 %5.2f%% 승%2.0f 미사용 %5.2f%% 날짜평균 %5.2f' % (h, R[ok & old, j].mean() * 100, (R[ok & old, j] > 0).mean() * 100, R[ok & ~old, j].mean() * 100, np.mean([R[ok & (d == x), j].mean() for x in np.unique(d[ok])]) * 100) for j, h in enumerate(('3일S8', '10일S8', '10일S5'))))
