# -*- coding: utf-8 -*-
"""바닥 잡기: 볼린저 하단선 x RSI x 확인 신호 x 위치 x 시장, 매도 24가지. 신호일 종가로 판정하고 다음 날 시가 매수.
고르기 2021~2024, 확인 2025~2026. 비용 0.35%. 같은 종목은 한 매매가 끝나야 다시 산다(건수 부풀림 방지). 손절·익절 같은 날이면 손절. 연구 전용."""
import glob, itertools, json, os, re, time
import numpy as np
from numba import njit, prange, set_num_threads
set_num_threads(2); t0 = time.time(); B = '/home/ubuntu/lab5y/'; nm = json.load(open(B + 'universe.json')); earn = json.load(open(B + 'earn.json')); C = .0035
EX = [(s, t, d) for s in (.05, .08, .15, 0) for t, d in ((.1, 5), (.1, 10), (0, 10), (.2, 20), (0, 20), (-1, 20), (0, 60))]   # t=-1: 20일선 닿으면 매도
en = ['%s %s 최대%d일' % ('손절%d%%' % (s * 100) if s else '손절없음', '익절%d%%' % (t * 100) if t > 0 else '20일선 매도' if t < 0 else '익절없음', d) for s, t, d in EX]
@njit(cache=True)
def sim(o, h, l, c, m, idx, G):
    N = len(c); R = np.full((len(idx), len(G)), np.nan, np.float32); E = np.zeros((len(idx), len(G)), np.int32); L = np.full((len(idx), 2), np.nan)
    for a in range(len(idx)):
        i = idx[a]; e = o[i + 1]
        if e <= 0 or e >= c[i] * 1.29 or i + 21 > N: continue
        L[a, 0] = l[i + 1:i + 21].min() / e - 1; L[a, 1] = h[i + 1:i + 21].max() / e - 1
        for g in range(len(G)):
            S, T, D = G[g]; D = int(D)
            if i + D >= N: continue
            st = e * (1 - S) if S > 0 else 0.; r = np.nan; j = i
            for j in range(i + 1, i + D + 1):
                tk = e * (1 + T) if T > 0 else (max(m[j - 1], e * 1.005) if T < 0 else 1e18)
                if o[j] > 0 and o[j] <= st: r = o[j] / e - 1; break
                if l[j] > 0 and l[j] <= st: r = -S; break
                if h[j] >= tk: r = max(tk, o[j]) / e - 1; break
            else: r = c[j] / e - 1
            R[a, g] = r; E[a, g] = j
    return R, E, L
def rsi(k, n):
    d = np.diff(k, prepend=k[0]); u = np.zeros(len(k)); w = np.zeros(len(k)); a = b = 0.
    for i in range(1, len(k)): a += (max(d[i], 0) - a) / n; b += (max(-d[i], 0) - b) / n; u[i] = a; w[i] = b
    return 100 * u / np.maximum(u + w, 1e-9)
cs = lambda x, w: np.r_[np.full(w - 1, np.nan), np.convolve(x, np.ones(w) / w, 'valid')] if len(x) >= w else np.full(len(x), np.nan)
kp = json.load(open(B + 'kospi_naver.json'))['rows']; kd = np.array([int(str(r['date']).replace('-', '')) for r in kp]); kc = np.array([float(r['close']) for r in kp]); kr = np.r_[0, kc[1:] / kc[:-1] - 1]; km = cs(kc, 60)
calm = {int(kd[i]): (kr[i] > -kr[i - 20:i].std() and kc[i] / kc[i - 5] - 1 > -kr[i - 20:i].std() * 5 ** .5, kc[i] > km[i]) for i in range(60, len(kd))}
FN = ['bbp', 'bbp1', 'bbmin5', 'rsi', 'rsi1', 'rsi2', 'rmin5', 'up', 'vr', 'low', 'dm224', 'dh', 'div', 'bw', 'calm', 'mup', 'cu', 'streak', 'r']; A = []
G = np.array(EX, float)
for f in glob.glob(B + 'cache/*.json'):
    q = os.path.basename(f)[:6]
    if not (earn.get(q) and q.endswith('0')) or re.search('스팩|리츠', nm.get(q, '')): continue
    p = json.load(open(f))['px']
    if len(p) < 160: continue
    d = np.array([int(r[0]) for r in p]); o, h, l, k, v = np.array([r[1:6] for r in p], float).T; n = len(d)
    if (k <= 0).any(): continue
    m = cs(k, 20); sd = np.sqrt(np.maximum(cs(k * k, 20) - m * m, 0)); bp = (k - m) / np.maximum(sd, 1e-9); R = rsi(k, 14); R2 = rsi(k, 2); t20 = cs(k * v, 20) / 1e8; v20 = cs(v, 20); m2 = cs(k, 224)
    s1 = lambda x: np.r_[np.nan, x[:-1]]; mn = lambda x, w: np.array([np.nanmin(x[max(0, i - w + 1):i + 1]) if i else x[0] for i in range(n)])
    bl = (l - m) / np.maximum(sd, 1e-9); hh = np.array([h[max(0, i - 119):i + 1].max() for i in range(n)]); rr = np.r_[0, k[1:] / k[:-1] - 1]; b5 = mn(np.nan_to_num(bl, nan=9), 5); r5 = mn(R, 5); st = np.zeros(n)
    for i in range(1, n): st[i] = st[i - 1] + 1 if k[i] < k[i - 1] else 0
    jump = np.abs(rr) > .305
    c = np.where((t20 >= 10) & (v > 0) & (np.nan_to_num(b5, nan=9) <= -1.8) & (np.arange(n) >= 130) & (np.arange(n) < n - 5))[0]; c = c[[not jump[max(0, i - 25):i + 62].any() for i in c]] if len(c) else c
    c = c[[int(d[i]) in calm for i in c]] if len(c) else c
    if not len(c): continue
    dv = np.zeros(n)
    for i in c:   # 상승 다이버전스: 10~40일 전 저점보다 가격은 낮은데 RSI는 5 이상 높다
        z = np.argmin(l[i - 40:i - 9]) + i - 40; w = np.argmin(l[i - 4:i + 1]) + i - 4; dv[i] = l[w] < l[z] and R[w] > R[z] + 5
    X = np.c_[bp, s1(bp), b5, R, s1(R), R2, r5, k > o, v / v20, (np.minimum(o, k) - l) / np.maximum(h - l, 1e-9), k / m2 - 1, k / hh - 1, dv, 4 * sd / m, [calm.get(int(x), (0, 0))[0] for x in d], [calm.get(int(x), (0, 0))[1] for x in d], k > np.r_[np.inf, h[:-1]], st, rr][c]
    r, e, L = sim(o, h, l, k, np.nan_to_num(m), c, G); A.append((X, r - C, e, L, d[c], c, np.full(len(c), int(q))))
X, R, E, L, D, I, Q = (np.concatenate([a[i] for a in A]) for i in range(7)); v = {a: X[:, i] for i, a in enumerate(FN)}; tr = D < 20250101; N = len(D); print('후보', N, '종목', len(np.unique(Q)), D.min(), D.max(), int(time.time() - t0), '초', flush=True)
on = np.ones(N, bool)
g1 = {'하단 아래 종가': v['bbp'] <= -2, '하단 닿고 안에서 마감': (v['bbp'] > -2) & (v['bbmin5'] <= -2), '하단 깨고 다음날 복귀': (v['bbp1'] <= -2) & (v['bbp'] > -2), '하단 크게 이탈(2.5배)': v['bbp'] <= -2.5}
g2 = {'': on, 'RSI30↓': v['rsi'] <= 30, 'RSI25↓': v['rsi'] <= 25, 'RSI20↓': v['rsi'] <= 20, 'RSI 30 상향돌파': (v['rsi1'] <= 30) & (v['rsi'] > 30), '5일내 RSI30↓뒤 반등': (v['rmin5'] <= 30) & (v['rsi'] > v['rmin5'] + 3), 'RSI 40~': v['rsi'] >= 40, 'RSI(2) 5↓': v['rsi2'] <= 5}
g3 = {'': on, '양봉': v['up'] > 0, '전날고가 돌파': v['cu'] > 0, '거래량2배': v['vr'] >= 2, '거래량 마름': v['vr'] <= .6, '긴 아래꼬리': v['low'] >= .5, 'RSI 다이버전스': v['div'] > 0, '3일↑ 연속하락': v['streak'] >= 3}
g4 = {'': on, '224일선 위': v['dm224'] > 0, '224일선 -30%↓': v['dm224'] <= -.3, '고점대비 -40%↓': v['dh'] <= -.4, '고점대비 -20% 안': v['dh'] >= -.2, '밴드 좁음': v['bw'] <= .15, '밴드 넓음': v['bw'] >= .4}
g5 = {'': on, '평상시': v['calm'] > 0, '급락한 날': v['calm'] == 0, 'KOSPI 60일선 위': v['mup'] > 0, 'KOSPI 60일선 아래': v['mup'] == 0}
o = np.lexsort((I, Q)); SI = [o]
@njit(cache=True)
def indep(z, q, i, e):
    out = np.zeros(len(z), np.bool_); lq = -1; le = -1
    for a in range(len(z)):
        b = z[a]
        if q[b] != lq: lq = q[b]; le = -1
        if i[b] >= le: out[a] = True; le = e[b]
    return z[out]
def stat(z, g):
    z = z[~np.isnan(R[z, g])]; z = indep(z, Q, I, E[:, g]) if len(z) else z; return z
print('\n[기준] 하단선 근처 전체·기본 조합 (손절8% 익절20% 20일 / 손절없음 20일)'); g8, g0 = EX.index((.08, .2, 20)), EX.index((0, 0, 20))
def line(n, m, g):
    z = stat(o[m[o]], g); a, b = z[tr[z]], z[~tr[z]]; f = lambda y: '%+.2f%% 승%.0f%% (%d건/%d일)' % (R[y, g].mean() * 100, (R[y, g] > 0).mean() * 100, len(y), len(np.unique(D[y]))) if len(y) else '-'
    yr = ' '.join('%+.1f' % (R[z[D[z] // 10000 == y], g].mean() * 100) if (D[z] // 10000 == y).sum() > 4 else '·' for y in range(2021, 2027)); lw = L[z, 0]; print('  %-52s %-22s | 고르기 %s | 확인 %s | 해마다 %s | 20일내 추가하락 중앙 %.0f%%, 3%%안에서 바닥 %.0f%%' % (n, en[g], f(a), f(b), yr, np.nanmedian(lw) * 100, (lw > -.03).mean() * 100))
for a in g1:
    for b in ('', 'RSI30↓', 'RSI20↓', 'RSI 30 상향돌파', '5일내 RSI30↓뒤 반등'):
        for g in (g8, g0): line(a + ' + ' + b, g1[a] & g2[b], g)
line('하단 아래 + RSI30↓ + 평상시', g1['하단 아래 종가'] & g2['RSI30↓'] & g5['평상시'], g8); line('하단 아래 + RSI30↓ + 급락한 날', g1['하단 아래 종가'] & g2['RSI30↓'] & g5['급락한 날'], g8)
S = []; R0 = np.nan_to_num(R); FI = ~np.isnan(R); H = [tr & (D < 20230101), tr & (D >= 20230101), ~tr]; print(int(time.time() - t0), '초', flush=True)
for a, b, c, d, e in itertools.product(g1, g2, g3, g4, g5):
    m = g1[a] & g2[b] & g3[c] & g4[d] & g5[e]
    if (m & tr).sum() < 60 or (m & ~tr).sum() < 30: continue
    if len(np.unique(D[m & tr])) < 30: continue
    x = [R0[m & y].sum(0) / np.maximum(FI[m & y].sum(0), 1) for y in H]; w = [FI[m & y].sum(0) for y in H]; S.append(((a, b, c, d, e), (x[0] * w[0] + x[1] * w[1]) / np.maximum(w[0] + w[1], 1), np.minimum(x[0], x[1]), x[2]))
T, Mi, V = (np.array([s[i] for s in S]) for i in (1, 2, 3)); print('\n[전체 조합] 조건 %d x 매도 %d = %d가지 %d초' % (len(S), len(EX), T.size, time.time() - t0))
for th in (0, .01, .02, .03, .05): z = (T >= th) & (Mi > 0); print('  고르기 %+.0f%%↑·앞뒤 모두 플러스 %6d가지 → 확인 평균 %+.2f%%, 플러스 %.0f%%, 2%%↑ %.0f%%' % (th * 100, z.sum(), V[z].mean() * 100 if z.any() else 0, (V[z] > 0).mean() * 100 if z.any() else 0, (V[z] >= .02).mean() * 100 if z.any() else 0))
for lab, pick in (('전체', lambda k: True), ('평상시만', lambda k: k[4] == '평상시'), ('KOSPI 60일선 위', lambda k: k[4] == 'KOSPI 60일선 위')):
    print('\n[고르기 기간 상위: %s]' % lab); w = np.where((Mi > 0) & np.array([pick(s[0]) for s in S])[:, None], T, -1); used = []
    for f in np.argsort(-w, None):
        i, g = np.unravel_index(f, w.shape); k = S[i][0]
        if w[i, g] < 0 or len(used) >= 8: break
        if any(sum(p == q for p, q in zip(k, u)) >= 4 for u in used): continue
        used.append(k); line(' + '.join(x for x in k if x), g1[k[0]] & g2[k[1]] & g3[k[2]] & g4[k[3]] & g5[k[4]], g)
print('\n조건 하나를 더할 때 확인 기간 평균 변화(매도 24가지 평균)')
ix = {s[0]: n for n, s in enumerate(S)}
for p, gg in ((1, g2), (2, g3), (3, g4), (4, g5)):
    for x in gg:
        if not x: continue
        df = [(T[n].mean() - T[ix[k0]].mean(), V[n].mean() - V[ix[k0]].mean()) for k, n in ix.items() if k[p] == x for k0 in [k[:p] + ('',) + k[p + 1:]] if k0 in ix]
        if df: print('  %-22s 고르기 %+.2f%%p  확인 %+.2f%%p (%d쌍)' % ((x,) + tuple(np.mean(df, 0) * 100) + (len(df),)))
print(int(time.time() - t0), '초')
