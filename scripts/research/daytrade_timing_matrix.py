# -*- coding: utf-8 -*-
"""단타 타이밍 전수 비교: 매수 시점 12 x (손절 3 x 익절 5 x 보유 3) x 지표 조건 전체. 급락한 날의 신호는 제외. 연구 전용(주문 연결 없음).
선택은 2021~2024, 확인은 2025~2026. 비용 0.35%. 같은 날 손절·익절이 다 닿으면 손절. 지정가로 산 날의 익절은 종가가 익절가 위일 때만 인정.
돌파 매수일의 손절은 순서를 알 수 없어 나쁜 쪽(lo: 저가가 닿으면 손절)과 좋은 쪽(hi: 종가로 판단)을 따로 계산한다.
사용: python daytrade_timing_matrix.py <패널> <d1> build|scan [out.npz]"""
import json, sys, time
import numpy as np
from numba import njit, prange, set_num_threads
from edge_concepts_lib import Lab
set_num_threads(3); COST = .0035
ENT = [('다음날 시가', 0, 0), ('신호일 종가', 1, 0), ('-2% 지정가', 2, .02), ('-4% 지정가', 2, .04), ('-6% 지정가', 2, .06), ('-8% 지정가', 2, .08), ('+3% 돌파 lo', 3, .03), ('+3% 돌파 hi', 4, .03), ('+5% 돌파 lo', 3, .05), ('+5% 돌파 hi', 4, .05), ('전날 고가 돌파 lo', 5, 0), ('전날 고가 돌파 hi', 6, 0)]
EX = [(s, t, h) for s in (.03, .05, .08) for t in (.03, .05, .10, .20, 0) for h in (1, 2, 3)]
@njit(parallel=True, cache=True)
def sim(P, ek, ev, G):
    """P: 행 x 4일(신호일 포함) x OHLC."""
    N = len(P); R = np.full((N, len(ek) * len(G)), np.nan, np.float32)
    for q in prange(N):
        c0 = P[q, 0, 3]; h0 = P[q, 0, 1]
        for a in range(len(ek)):
            k = ek[a]; o, h, l, c = P[q, 1]; f = 1
            if k == 0: e = o
            elif k == 1: e = c0; f = 1
            elif k == 2:
                lv = c0 * (1 - ev[a])
                if l > lv: continue
                e = min(o, lv)
            else:
                lv = c0 * (1 + ev[a]) if k <= 4 else h0 * 1.001
                if h < lv: continue
                e = max(o, lv)
            if o >= c0 * 1.29 and k != 1: continue
            if k == 1 and c0 >= P[q, 0, 0] * 1.29: continue
            atopen = k <= 1 or e == o
            for g in range(len(G)):
                S, T, D = G[g]; st = e * (1 - S); tk = e * (1 + T) if T > 0 else 1e18; r = np.nan
                for d in range(1, 1 + int(D)):
                    O, H, Lw, C = P[q, d]
                    first = d == 1
                    if (not first or k == 1) and O <= st: r = O / e - 1; break
                    if first and not atopen and (k == 4 or k == 6): hit = C <= st
                    else: hit = Lw <= st
                    if hit: r = -S; break
                    if first and not atopen and k == 2: hit = C >= tk
                    else: hit = H >= tk
                    if hit: r = max(T, O / e - 1) if (not first or k == 1) else T; break
                    if d == int(D): r = C / e - 1
                R[q, a * len(G) + g] = r
    return R
def load(src, d1, cache='/home/ubuntu/lab5y/cache', A=0, kospi=True):
    L = Lab(src, d1, tvmin=3e9); K = np.where(L.base & (L.date >= A))[0]
    P = np.full((len(K), 4, 4), np.nan); sid = L.sid[K]
    for s in np.unique(sid):
        x = np.array([[float(v) for v in r[:5]] for r in json.load(open('%s/%s.json' % (cache, L.codes[s])))['px'] if r[1] and r[2] and r[3]])
        ix = np.where(sid == s)[0]; i = np.searchsorted(x[:, 0], L.date[K[ix]])
        ok = (i + 3 < len(x)); ix, i = ix[ok], i[ok]; ok = x[i, 0] == L.date[K[ix]]; ix, i = ix[ok], i[ok]
        for d in range(4): P[ix, d] = x[i + d, 1:5]
    j = np.abs(P[:, 1:, 0] / P[:, :-1, 3] - 1).max(1); good = ~np.isnan(P[:, 3, 3]) & (j < .305) & (P[:, 0, 3] >= 1000); return L, K[good], P[good]
def calm(dates, full=False):
    """급락한 날 제외. 고정 %가 아니라 직전 20일 변동성(σ)으로 잰다: 신호일 KOSPI 등락 > -1σ 이고 5일 등락 > -σ√5(그날 종가까지의 값만)."""
    kp = json.load(open('/home/ubuntu/lab5y/kospi_naver.json'))['rows']; kd = np.array([int(str(r['date']).replace('-', '')) for r in kp]); kc = np.array([float(r['close']) for r in kp]); r = np.r_[0, kc[1:] / kc[:-1] - 1]
    ok = {}
    for i in range(25, len(kd)):
        sg = r[i - 20:i].std(); ok[int(kd[i])] = r[i] > -sg and kc[i] / kc[i - 5] - 1 > -sg * 5 ** .5
    return np.array([ok.get(int(d), False) for d in dates])
if __name__ == '__main__':
    t0 = time.time(); L, K, P = load(sys.argv[1], sys.argv[2]); m = calm(L.date[K]); print('행', len(K), '평상시', m.mean().round(2), '날', len(np.unique(L.date[K][m])), int(time.time() - t0), '초', flush=True)
    K, P = K[m], P[m]; R = sim(P, np.array([e[1] for e in ENT]), np.array([float(e[2]) for e in ENT]), np.array(EX, float)); print('계산', R.shape, int(time.time() - t0), '초', flush=True)
    np.save('/home/ubuntu/edge_lab/dt_R.npy', R); np.save('/home/ubuntu/edge_lab/dt_K.npy', K)
    y = L.yr[K]; A = R - COST
    print('\n아무 종목(평상시), 매수 시점별 가장 나은 매도')
    for a, e in enumerate(ENT):
        M = np.nanmean(A[:, a * 45:(a + 1) * 45], 0); b = int(M.argmax()); print('%-16s 채워짐%3.0f%% 최고 %+.2f%% %s' % (e[0], 100 * np.mean(~np.isnan(A[:, a * 45])), M[b] * 100, EX[b]))
