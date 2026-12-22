# -*- coding: utf-8 -*-
"""단타 연구: 1분봉 1년(약 865종목)에서 '아침 거래량 폭발' 사건을 뽑고 사건 이후 손익비 청산 격자를 붙인다. 연구 전용.
사건: 09:01~14:30, 당일 누적거래량이 '전일 하루 전체 거래량'의 K배(0.3/0.5/1/2/3)를 처음 넘은 분(minute). 다음 분봉 시가 진입.
추가 사건: 시초 15분 고가 돌파(ORB), 첫 급등(+5%) 뒤 VWAP 눌림 후 재상승(PB).
청산: 손절 2/3/5% × (고정 익절 | 고가 추적 | 당일 종가), 1일·3일 보유. 같은 분봉이면 손절 우선, 손절은 min(시가, 손절선).
사용: python edge_minute_build.py <out> <샤드> <샤드수>
"""
import os, sys, time
import numpy as np
import pandas as pd
from numba import njit
DATA = '/var/lib/minute_lab/data'
KS = np.array([0.3, 0.5, 1.0, 2.0, 3.0])
GRID = [(S, T, X, D) for D in (1, 3) for S in (0.02, 0.03, 0.05) for (T, X) in ((0.05, 0), (0.10, 0), (0.20, 0), (0, 0.03), (0, 0.05), (0, 0.08), (0, 0))]


@njit(cache=True)
def sim(O, H, L, C, V, dstart, dend, i, day, G, out):
    """i=진입 분봉 전역 인덱스."""
    e = O[i]
    ND = len(dstart)
    for g in range(G.shape[0]):
        S, T, X, D = G[g, 0], G[g, 1], G[g, 2], int(G[g, 3])
        if day + D - 1 >= ND:
            continue
        stop = e * (1 - S)
        peak = e
        r = np.nan
        last = dend[day + D - 1]
        for j in range(i, last):
            if O[j] <= stop and j > i:
                r = O[j] / e - 1
                break
            if L[j] <= stop:
                r = stop / e - 1
                break
            if T > 0 and H[j] >= e * (1 + T):
                r = max(T, O[j] / e - 1)
                break
            if H[j] > peak:
                peak = H[j]
            if X > 0 and peak * (1 - X) > stop:
                stop = peak * (1 - X)
        if np.isnan(r):
            r = C[last - 1] / e - 1
        out[g] = r


@njit(cache=True)
def events(O, H, L, C, V, M, dstart, dend, KS, G, maxev):
    """반환 특징행: [종류, day, minute, 진입가, 누적/전일, 갭, 시가대비, 전일대비, 고점대비, VWAP대비, 최근5분 거래량비, 상승봉 거래량비, 당일폭, 누적거래대금(억), 최근5분 수익, 전일 등락, 전일거래/20일평균, 분당가속, 첫봉크기]"""
    ND = len(dstart)
    F = np.full((maxev, 20), np.nan)
    R = np.full((maxev, G.shape[0]), np.nan)
    n = 0
    dv = np.zeros(ND)
    dc = np.zeros(ND)
    for d in range(ND):
        s = 0.0
        for j in range(dstart[d], dend[d]):
            s += V[j]
        dv[d] = s
        dc[d] = C[dend[d] - 1]
    for d in range(21, ND):
        a, b = dstart[d], dend[d]
        if b - a < 60 or M[a] > 5 or dv[d - 1] <= 0:
            continue
        pc = dc[d - 1]
        v20 = dv[d - 20:d].mean()
        cum = pv = upv = tv = 0.0
        hi, lo = 0.0, 1e18
        kdone = 0
        orh = 0.0
        ordone = False
        surged = False
        dipped = False
        pbdone = False
        for j in range(a, b - 1):
            cum += V[j]
            tp = (H[j] + L[j] + C[j]) / 3
            pv += tp * V[j]
            tv = pv / 1e8
            if C[j] > O[j]:
                upv += V[j]
            hi = max(hi, H[j])
            lo = min(lo, L[j])
            m = M[j]
            if m < 15:
                orh = max(orh, H[j])
            if m > 330:
                break
            vw = pv / max(cum, 1)
            kind = -1
            while kdone < len(KS) and cum >= KS[kdone] * dv[d - 1]:
                kind = kdone
                kdone += 1
            ks = [-1, -1, -1]
            ks[0] = kind
            if (not ordone) and m >= 15 and C[j] > orh:
                ks[1] = 10
                ordone = True
            if hi / pc - 1 >= 0.05 and not surged:
                surged = True
            if surged and not pbdone:
                if L[j] <= vw * 1.002 and hi / max(L[j], 1) - 1 >= 0.02:
                    dipped = True
                elif dipped and C[j] > vw * 1.005 and C[j] > O[j]:
                    ks[2] = 11
                    pbdone = True
            for kk in ks:
                if kk < 0 or n >= maxev:
                    continue
                e = O[j + 1]
                if e / pc - 1 >= 0.27 or pc < 1000:
                    continue
                v5 = 0.0
                q5 = max(a, j - 4)
                for q in range(q5, j + 1):
                    v5 += V[q]
                F[n, 0], F[n, 1], F[n, 2], F[n, 3] = kk, d, m, e
                F[n, 4] = cum / dv[d - 1]
                F[n, 5] = O[a] / pc - 1
                F[n, 6] = C[j] / O[a] - 1
                F[n, 7] = C[j] / pc - 1
                F[n, 8] = C[j] / hi - 1
                F[n, 9] = C[j] / vw - 1
                F[n, 10] = (v5 / (j - q5 + 1)) / max(cum / (j - a + 1), 1)
                F[n, 11] = upv / max(cum, 1)
                F[n, 12] = hi / lo - 1
                F[n, 13] = tv
                F[n, 14] = C[j] / O[q5] - 1
                F[n, 15] = dc[d - 1] / dc[d - 2] - 1
                F[n, 16] = dv[d - 1] / v20
                F[n, 17] = cum / v20
                F[n, 18] = C[a] / O[a] - 1
                F[n, 19] = v20 * pc / 1e8
                sim(O, H, L, C, V, dstart, dend, j + 1, d, G, R[n])
                n += 1
    return F[:n], R[:n]


def load(path):
    d = pd.read_csv(path, dtype={'time': str})
    t = d['time'].str[:2].astype(int).values * 60 + d['time'].str[2:].astype(int).values - 540
    k = (t >= 0) & (t <= 390)
    d, t = d[k], t[k]
    dd = d['date'].values.astype(np.int64)
    o = np.lexsort((t, dd))
    dd, t = dd[o], t[o]
    ud, st = np.unique(dd, return_index=True)
    en = np.r_[st[1:], len(dd)]
    A = [d[c].values.astype(np.float64)[o] for c in ('open', 'high', 'low', 'close', 'volume')]
    return ud, st.astype(np.int64), en.astype(np.int64), t.astype(np.int64), A


if __name__ == '__main__':
    out, sh, ns = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
    os.makedirs(out, exist_ok=True)
    G = np.array(GRID, dtype=np.float64)
    files = sorted(os.listdir(DATA))[sh::ns]
    t0 = time.time()
    Fs, Rs, cs, ds = [], [], [], []
    for i, f in enumerate(files):
        if not f.endswith('.csv.gz'):
            continue
        ud, st, en, t, A = load(os.path.join(DATA, f))
        if len(ud) < 40:
            continue
        F, R = events(*A, t, st, en, KS, G, len(ud) * 7)
        if not len(F):
            continue
        Fs.append(F); Rs.append(R.astype(np.float32)); cs += [f[:-7]] * len(F); ds.append(ud[F[:, 1].astype(int)])
    np.savez(os.path.join(out, 'ev_%d.npz' % sh), F=np.concatenate(Fs), R=np.concatenate(Rs), code=np.array(cs), date=np.concatenate(ds))
    print(sh, '사건', sum(map(len, Fs)), round(time.time() - t0), '초')
