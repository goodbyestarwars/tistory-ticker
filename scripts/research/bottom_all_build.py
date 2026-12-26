# -*- coding: utf-8 -*-
"""바닥 지표 전수 비교 1단계: 60일 고점에서 15% 이상 내려온 종목·날마다 바닥 조건을 켜짐/꺼짐으로 만들고 매도 28가지 결과를 붙인다.
모든 조건은 그날 종가까지의 자료만 쓰고 다음 날 시가에 산다(실적·공시는 접수일이 그날보다 앞선 것만). 연구 전용."""
import glob, json, os, re, sys, time
from multiprocessing import Pool
import numpy as np
from numba import njit
B = '/home/ubuntu/lab5y/'; C = .0035
EX = [(s, t, d) for s in (.05, .08, .15, 0) for t, d in ((.1, 5), (.1, 10), (0, 10), (.2, 20), (0, 20), (-1, 20), (0, 60))]
en = ['%s %s 최대%d일' % ('손절%d%%' % round(s * 100) if s else '손절없음', '익절%d%%' % round(t * 100) if t > 0 else '20일선 매도' if t < 0 else '익절없음', d) for s, t, d in EX]
G = np.array(EX, float)
@njit
def sim(o, h, l, c, m, idx, G):
    N = len(c); R = np.full((len(idx), len(G)), np.nan, np.float32); E = np.zeros((len(idx), len(G)), np.int32); L = np.full((len(idx), 3), np.nan, np.float32)
    for a in range(len(idx)):
        i = idx[a]; e = o[i + 1]
        if e <= 0 or e >= c[i] * 1.29 or i + 21 > N: continue
        L[a, 0] = l[i + 1:i + 21].min() / e - 1; L[a, 1] = h[i + 1:i + 21].max() / e - 1; L[a, 2] = 0
        for j in range(i + 1, i + 21):      # -5%보다 +10%가 먼저 (같은 날이면 실패)
            if l[j] <= e * .95: break
            if h[j] >= e * 1.1: L[a, 2] = 1; break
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
@njit
def ema(x, a):
    y = np.empty(len(x)); s = x[0]
    for i in range(len(x)): s += a * (x[i] - s); y[i] = s
    return y
@njit
def roll(x, w, f):      # f 0=최소 1=최대, 앞부분은 있는 만큼
    y = np.empty(len(x))
    for i in range(len(x)): z = x[max(0, i - w + 1):i + 1]; y[i] = z.min() if f == 0 else z.max()
    return y
@njit
def psar(h, l):
    n = len(h); up = np.zeros(n, np.bool_); u = True; s = l[0]; ep = h[0]; af = .02
    for i in range(1, n):
        s += af * (ep - s)
        if u:
            s = min(s, l[i - 1], l[max(0, i - 2)])
            if l[i] < s: u = False; s = ep; ep = l[i]; af = .02
            elif h[i] > ep: ep = h[i]; af = min(.2, af + .02)
        else:
            s = max(s, h[i - 1], h[max(0, i - 2)])
            if h[i] > s: u = True; s = ep; ep = h[i]; af = .02
            elif l[i] < ep: ep = l[i]; af = min(.2, af + .02)
        up[i] = u
    return up
@njit
def shape(l, h, k, osc):    # 저점 두 개: 앞 저점(10~40일 전) 대비 이번 저점. 쌍바닥/저점 상승/다이버전스(지표 4종)
    n = len(k); D = np.zeros((n, 3 + osc.shape[0]), np.bool_); poc = np.full(n, np.nan)
    for i in range(45, n):
        z = i - 40 + np.argmin(l[i - 40:i - 9]); w = i - 6 + np.argmin(l[i - 6:i + 1]); mid = h[z:w + 1].max(); q = l[w] / l[z]
        D[i, 0] = abs(q - 1) <= .03 and mid >= l[z] * 1.08 and k[i] > l[w] * 1.02
        D[i, 1] = q > 1.03 and q < 1.15 and mid >= l[z] * 1.1
        D[i, 2] = q < 1. and k[i] > l[z] and l[w] > l[z] * .93       # 앞 저점 깨고 되찾음
        for a in range(osc.shape[0]): D[i, 3 + a] = q < 1. and osc[a, w] > osc[a, z] + abs(osc[a, z]) * .1
    return D
@njit
def poc120(k, v, n):      # 120일 매물대 중 가장 두꺼운 칸의 가격
    y = np.full(n, np.nan); b = np.zeros(24)
    for i in range(119, n):
        a, z = k[i - 119:i + 1].min(), k[i - 119:i + 1].max(); b[:] = 0
        if z <= a: continue
        for j in range(i - 119, i + 1): b[min(23, int((k[j] - a) / (z - a) * 24))] += v[j]
        y[i] = a + (np.argmax(b) + .5) * (z - a) / 24
    return y
def cs(x, w):
    if len(x) < w: return np.full(len(x), np.nan)
    a = np.cumsum(np.r_[0., x]); return np.r_[np.full(w - 1, np.nan), (a[w:] - a[:-w]) / w]
def rsi(k, n): d = np.diff(k, prepend=k[0]); u = ema(np.maximum(d, 0), 1 / n); w = ema(np.maximum(-d, 0), 1 / n); return 100 * u / np.maximum(u + w, 1e-9)
def lag(x, n=1): return np.r_[np.full(n, np.nan), x[:-n]]
def up_x(a, b): return (lag(a) <= lag(b)) & (a > b)     # 상향 돌파
kp = json.load(open(B + 'kospi_naver.json'))['rows']; kd = np.array([int(str(r['date']).replace('-', '')) for r in kp]); kc = np.array([float(r['close']) for r in kp]); kr = np.r_[0, kc[1:] / kc[:-1] - 1]
km60, krsi = cs(kc, 60), rsi(kc, 14); ks = np.array([kr[max(0, i - 20):i].std() if i > 5 else np.nan for i in range(len(kc))])
MK = {int(kd[i]): (kr[i] > -ks[i] and kc[i] / kc[i - 5] - 1 > -ks[i] * 5 ** .5, kc[i] > km60[i], krsi[i] <= 35, kr[i] >= ks[i], kc[i] > kc[i - 4:i + 1].mean()) for i in range(60, len(kd))}
def feats(o, h, l, k, v, d, fl, ern, ev):
    n = len(k); F = {}; sh = lag; pk = lag(k); t = (h + l + k) / 3; rg = np.maximum(h - l, 1e-9); tr = np.maximum(h, np.nan_to_num(pk, nan=0)) - np.minimum(l, np.nan_to_num(pk, nan=1e18)); atr = ema(tr, 1 / 14)
    m5, m10, m20, m60, m120, m224 = (cs(k, w) for w in (5, 10, 20, 60, 120, 224)); sd = np.sqrt(np.maximum(cs(k * k, 20) - m20 ** 2, 0)); bb = (k - m20) / np.maximum(sd, 1e-9); lb = (l - m20) / np.maximum(sd, 1e-9); v20 = cs(v, 20); vr = v / np.maximum(v20, 1)
    r14, r5, r2 = rsi(k, 14), rsi(k, 5), rsi(k, 2); ll = lambda w: roll(l, w, 0); hh = lambda w: roll(h, w, 1); ups, dns = k > pk, k < pk
    F['볼린저|하단 아래 마감'] = bb <= -2; F['볼린저|하단 2.5배 이탈'] = bb <= -2.5; F['볼린저|하단 찍고 안에서 마감'] = (lb <= -2) & (bb > -2); F['볼린저|이탈 뒤 복귀'] = (sh(bb) <= -2) & (bb > -2)
    F['볼린저|밴드 좁음'] = 4 * sd / m20 <= .15; F['볼린저|밴드 넓음'] = 4 * sd / m20 >= .4
    F['RSI|14일 30↓'] = r14 <= 30; F['RSI|14일 25↓'] = r14 <= 25; F['RSI|14일 20↓'] = r14 <= 20; F['RSI|30 상향돌파'] = up_x(r14, np.full(n, 30.)); F['RSI|5일 15↓'] = r5 <= 15; F['RSI|2일 5↓'] = r2 <= 5
    fk = 100 * (k - ll(14)) / np.maximum(hh(14) - ll(14), 1e-9); sk = np.nan_to_num(cs(fk, 3), nan=50); sdn = np.nan_to_num(cs(sk, 3), nan=50)
    F['스토캐스틱|20 아래'] = sk <= 20; F['스토캐스틱|10 아래'] = sk <= 10; F['스토캐스틱|20 아래 골든크로스'] = up_x(sk, sdn) & (sh(sk) <= 25)
    sr = 100 * (r14 - roll(r14, 14, 0)) / np.maximum(roll(r14, 14, 1) - roll(r14, 14, 0), 1e-9); F['스토캐스틱RSI|20 상향돌파'] = up_x(np.nan_to_num(cs(sr, 3), nan=50), np.full(n, 20.))
    F['윌리엄스R|-95 아래'] = 100 * (hh(14) - k) / np.maximum(hh(14) - ll(14), 1e-9) >= 95
    tm = cs(t, 20); md = np.array([np.abs(t[i - 19:i + 1] - tm[i]).mean() if i >= 19 else np.nan for i in range(n)]); cci = (t - tm) / np.maximum(.015 * md, 1e-9); F['CCI|-150 아래'] = cci <= -150; F['CCI|-200 아래'] = cci <= -200; F['CCI|-100 상향돌파'] = up_x(cci, np.full(n, -100.))
    mf = t * v; dt = np.diff(t, prepend=t[0]); p, q = cs(mf * (dt > 0), 14), cs(mf * (dt < 0), 14); mfi = 100 * p / np.maximum(p + q, 1); F['MFI|20 아래'] = mfi <= 20; F['MFI|20 상향돌파'] = up_x(mfi, np.full(n, 20.))
    mac = ema(k, 2 / 13) - ema(k, 2 / 27); sig = ema(mac, .2); hi = mac - sig; F['MACD|0 아래 골든크로스'] = up_x(mac, sig) & (mac < 0); F['MACD|막대 이틀째 줄어듦'] = (hi < 0) & (hi > sh(hi)) & (sh(hi) > lag(hi, 2)); F['MACD|시그널 위'] = (hi > 0) & (mac < 0)
    e3 = ema(ema(ema(k, 2 / 13), 2 / 13), 2 / 13); trix = e3 / np.nan_to_num(lag(e3), nan=e3[0]) - 1; F['TRIX|0 아래 골든크로스'] = up_x(trix, ema(trix, .2)) & (trix < 0)
    um, dm = np.diff(h, prepend=h[0]), -np.diff(l, prepend=l[0]); pdi = 100 * ema(np.where((um > dm) & (um > 0), um, 0), 1 / 14) / atr; mdi = 100 * ema(np.where((dm > um) & (dm > 0), dm, 0), 1 / 14) / atr; adx = ema(100 * np.abs(pdi - mdi) / np.maximum(pdi + mdi, 1e-9), 1 / 14)
    F['DMI|매수선 골든크로스'] = up_x(pdi, mdi); F['DMI|ADX 40↑ 꺾임'] = (sh(adx) >= 40) & (adx < sh(adx)) & (mdi > pdi); F['DMI|매도선 40↑'] = mdi >= 40
    ps = psar(h, l); F['파라볼릭|상승 전환'] = ps & ~np.r_[False, ps[:-1]]
    bp, tt = k - np.minimum(l, np.nan_to_num(pk, nan=1e18)), np.maximum(tr, 1e-9); a7, a14, a28 = (cs(bp, w) / cs(tt, w) for w in (7, 14, 28)); F['얼티밋|30 아래'] = 100 * (4 * a7 + 2 * a14 + a28) / 7 <= 30
    for w, m_, ths in ((20, m20, (.9, .85, .8)), (60, m60, (.8, .7)), (224, m224, (.7, .5))):
        for x in ths: F['이격도|%d일선 %d%% 아래' % (w, round(x * 100))] = k / m_ <= x
    F['켈트너|하단 아래'] = k < ema(k, 2 / 21) - 2 * atr; F['ATR|20일 고점서 5배 하락'] = hh(20) - k >= 5 * atr
    F['ROC|5일 -15%↓'] = k / lag(k, 5) <= .85; F['ROC|10일 -20%↓'] = k / lag(k, 10) <= .8; F['ROC|20일 -30%↓'] = k / lag(k, 20) <= .7
    x = np.arange(60) - 29.5; s6 = np.convolve(k, x[::-1], 'full')[:n] / (x * x).sum(); fit = m60 + s6 * 29.5; F['회귀선|60일 추세 하단'] = (k - fit) / np.maximum(np.sqrt(np.maximum(cs(k * k, 60) - m60 ** 2, 1e-9)), 1e-9) <= -1.5
    wd = k - lag(k, 5); gu, gd = np.nan_to_num(np.maximum(wd, 0)), np.nan_to_num(np.maximum(-wd, 0)); A, Z = np.zeros(n), np.zeros(n)
    for j in range(0, 70, 5): A += np.nan_to_num(lag(gu, j) if j else gu); Z += np.nan_to_num(lag(gd, j) if j else gd)
    wr = 100 * A / np.maximum(A + Z, 1e-9); F['주봉|RSI 30↓'] = wr <= 30; F['주봉|RSI 20↓'] = wr <= 20; F['주봉|5일 저점 높이고 상승'] = (ll(5) > lag(ll(5), 5)) & (k > lag(k, 5))
    obv = np.cumsum(np.sign(np.diff(k, prepend=k[0])) * v); ob = np.array([(obv[i] - obv[max(0, i - 59):i + 1].min()) / max(v[max(0, i - 59):i + 1].sum(), 1) for i in range(n)])
    F['OBV|20일선 위'] = obv > cs(obv, 20); cmf = cs((2 * k - h - l) / rg * v, 20) / np.maximum(v20, 1); F['CMF|0 위(돈 들어옴)'] = cmf > .05; F['CMF|-0.2 아래'] = cmf <= -.2
    uv, dv = cs(v * ups, 20), cs(v * dns, 20); VR = 100 * uv / np.maximum(dv, 1); F['VR|50 아래'] = VR <= 50; F['VR|30 아래'] = VR <= 30
    F['거래량|평소 60%↓'] = vr <= .6; F['거래량|평소 40%↓'] = vr <= .4; F['거래량|3배 터진 음봉'] = (vr >= 3) & (k < o); F['거래량|2배 양봉'] = (vr >= 2) & (k > o); F['거래량|투매 뒤 3일내 마름'] = (roll(np.nan_to_num(vr), 4, 1) >= 3) & (vr <= .8); F['거래량|60일 최저'] = v <= roll(v, 60, 0)
    po = poc120(k, v, n); F['매물대|최대 매물대 바로 위'] = (k >= po) & (k <= po * 1.05); F['매물대|최대 매물대 아래 20%↓'] = k <= po * .8
    bd = np.abs(k - o); lo = np.minimum(o, k) - l; hiw = h - np.maximum(o, k); po_, pk_ = lag(o), pk
    F['봉|망치형'] = (lo >= 2 * bd) & (lo >= .5 * rg) & (hiw <= .2 * rg); F['봉|긴 아래꼬리'] = lo >= .5 * rg; F['봉|역망치'] = (hiw >= 2 * bd) & (hiw >= .5 * rg) & (lo <= .2 * rg); F['봉|도지'] = (bd <= .1 * rg) & (rg / k >= .02)
    F['봉|상승장악형'] = (pk_ < po_) & (k > o) & (k >= po_) & (o <= pk_); F['봉|관통형'] = (pk_ < po_) & (k > o) & (o < pk_) & (k > (po_ + pk_) / 2) & (k < po_)
    F['봉|샛별형'] = (lag(k, 2) < lag(o, 2) * .97) & (lag(bd) < lag(bd, 2) * .4) & (k > o) & (k > (lag(k, 2) + lag(o, 2)) / 2); F['봉|양봉 3개 연속'] = (k > o) & (pk_ > po_) & (lag(k, 2) > lag(o, 2)); F['봉|장대양봉 5%↑'] = k / o >= 1.05; F['봉|장대음봉 -7%↓'] = k / pk <= .93
    F['봉|갭하락 뒤 양봉'] = (o < pk * .98) & (k > o * 1.01); F['봉|양봉'] = k > o; F['봉|3일↑ 연속하락'] = dns & (sh(k) < lag(k, 2)) & (lag(k, 2) < lag(k, 3)); F['봉|5일↑ 연속하락'] = np.nan_to_num(sum(np.nan_to_num(lag(dns.astype(float), j) if j else dns) for j in range(5))) >= 5
    F['돌파|전날 고가'] = k > lag(h); F['돌파|5일선 회복'] = up_x(k, m5); F['돌파|10일선 회복'] = up_x(k, m10); F['돌파|20일선 회복'] = up_x(k, m20); F['돌파|5·20일선 골든크로스'] = up_x(m5, m20); F['돌파|20일선 상승 전환'] = (m20 > lag(m20)) & (lag(m20) <= lag(m20, 2)); F['돌파|5일 최고가'] = k > lag(hh(5)); F['돌파|20일 최고가'] = k > lag(hh(20))
    F['저점|20일 신저가'] = l <= ll(20); F['저점|120일 신저가'] = l <= ll(120); F['저점|250일 신저가'] = (l <= ll(250)) & (np.arange(n) >= 249); F['저점|신저가 뒤 5일 버팀'] = (ll(6) > ll(60)) & (ll(12) <= ll(60)); F['저점|10일 횡보(폭 6%↓)'] = hh(10) / ll(10) <= 1.06
    S = shape(l, h, k, np.stack([r14, hi / k * 100, ob * 100, np.nan_to_num(mfi, nan=50)]))
    for j, x in enumerate(('저점|쌍바닥', '저점|저점 높임', '저점|앞 저점 깨고 되찾음', '다이버전스|RSI', '다이버전스|MACD', '다이버전스|OBV', '다이버전스|MFI')): F[x] = S[:, j]
    H60, H120, L120 = hh(60), hh(120), ll(120); L250 = ll(250)
    F['낙폭|60일 고점 -30%↓'] = k / H60 <= .7; F['낙폭|60일 고점 -40%↓'] = k / H60 <= .6; F['낙폭|250일 고점 -60%↓'] = k / hh(250) <= .4; F['낙폭|60일 고점 -15~-25%'] = k / H60 > .75
    f_ = (H120 - k) / np.maximum(H120 - L250, 1e-9); F['피보나치|50~62% 되돌림'] = (f_ >= .5) & (f_ <= .65) & (H120 / L250 >= 1.4)
    F['이평선|224일선 위'] = k > m224; F['이평선|224일선 ±3%'] = np.abs(k / m224 - 1) <= .03; F['이평선|120일선 ±3%'] = np.abs(k / m120 - 1) <= .03; F['이평선|60일선 상승 중'] = m60 > lag(m60, 5)
    X = np.array([fl.get(str(a), (np.nan,) * 3) for a in d], float); w5 = np.nan_to_num(cs(v, 5), nan=1e18) * 5
    fs = lambda j, w: np.r_[np.full(w - 1, np.nan), np.convolve(X[:, j], np.ones(w), 'valid')]
    f5, g5, p5 = fs(0, 5), fs(1, 5), fs(2, 5); f1, g1 = X[:, 0], X[:, 1]
    F['수급|외국인 5일 순매수 5%↑'] = f5 / w5 >= .05; F['수급|기관 5일 순매수 5%↑'] = g5 / w5 >= .05; F['수급|외국인·기관 같은 날 매수'] = (f1 > 0) & (g1 > 0) & (f1 + g1 >= .1 * v); F['수급|외국인 3일 연속 매수'] = (f1 > 0) & (lag(f1) > 0) & (lag(f1, 2) > 0); F['수급|기관 3일 연속 매수'] = (g1 > 0) & (lag(g1) > 0) & (lag(g1, 2) > 0)
    F['수급|개인 투매(5일 -5%↓)'] = p5 / w5 <= -.05; F['수급|개인만 삼(5일 10%↑)'] = p5 / w5 >= .1; F['수급|외국인 매도→매수 전환'] = (f1 > .05 * v) & (fs(0, 10) - f1 < 0); F['수급|기관 매도→매수 전환'] = (g1 > .05 * v) & (fs(1, 10) - g1 < 0)
    a, b_, c_ = np.zeros(n, bool), np.zeros(n, bool), np.zeros(n, bool)
    for r in sorted(ern):
        z = d > int(r[0]); op, op0 = r[6], r[7]
        if op is not None: a[z] = op > 0; b_[z] = op0 is not None and op > max(op0, 0) * 1.2; c_[z] = op0 is not None and op0 <= 0 < op
    F['실적|최근 분기 흑자'] = a; F['실적|영업이익 20%↑ 증가'] = b_; F['실적|흑자 전환'] = c_
    for key, nm_ in (('buyback', '공시|60일내 자사주'), ('contract', '공시|60일내 공급계약')):
        z = np.zeros(n, bool)
        for y, kk in ev:
            if kk == key: i = np.searchsorted(d, int(y), 'right'); z[i:i + 60] = True
        F[nm_] = z
    return F, m20
def one(f):
    q = os.path.basename(f)[:6]
    if not (EARN.get(q) and q.endswith('0')) or re.search('스팩|리츠', NM.get(q, '')): return
    J = json.load(open(f)); p = J['px']
    if len(p) < 200: return
    d = np.array([int(r[0]) for r in p]); o, h, l, k, v = np.array([r[1:6] for r in p], float).T; n = len(d)
    if (k <= 0).any(): return
    h, l, of = (np.where(x > 0, x, k) for x in (h, l, o))     # 거래정지일의 0은 종가로 채운다(체결 판정의 시가는 원본)
    with np.errstate(all='ignore'):
        t20 = cs(k * v, 20) / 1e8; j = np.abs(np.r_[0, k[1:] / k[:-1] - 1]) > .305; jc = np.cumsum(np.r_[0, j]); i = np.arange(130, n - 21)
        ok = (t20[i] >= 10) & (v[i] > 0) & (k[i] <= .85 * roll(h, 60, 1)[i]) & (jc[np.minimum(i + 62, n)] == jc[i - 60]) & np.isin(d[i], KD); allr = i[(t20[i] >= 10) & (v[i] > 0) & (jc[np.minimum(i + 62, n)] == jc[i - 60])]; i = i[ok]
        if not len(allr): return
        F, m = feats(of, h, l, k, v, d, J.get('flow') or {}, EARN[q], EV.get(q, [])); m = np.nan_to_num(m); R, E, L = sim(o, h, l, k, m, i, G); Ra = sim(o, h, l, k, m, allr, G)[0]
    return list(F), np.array([x[i] for x in F.values()], bool).reshape(len(F), len(i)).T, R, E, L, d[i], i, np.full(len(i), int(q)), d[allr], Ra
NM = json.load(open(B + 'universe.json')); EARN = json.load(open(B + 'earn.json')); EV = json.load(open(B + 'events.json')); KD = np.array(list(MK))
if __name__ == '__main__':
    t0 = time.time(); fs = sorted(glob.glob(B + 'cache/*.json'))
    if len(sys.argv) > 1: fs = fs[::int(sys.argv[1])]
    one(fs[0]); one(B + 'cache/005930.json')     # 컴파일을 먼저 해 두고 나눠 돌린다
    with Pool(4) as p: A = [a for a in p.map(one, fs, 8) if a]
    FN = A[0][0]; X, R, E, L, D, I, Q, DA, RA = (np.concatenate([a[j] for a in A]) for j in range(1, 10)); R -= np.float32(C); RA -= np.float32(C)
    M = np.array([MK[int(x)] for x in D], bool); days = np.unique(DA); w = np.searchsorted(days, DA); Bm = np.stack([np.bincount(w, np.nan_to_num(RA[:, g]), len(days)) / np.maximum(np.bincount(w, ~np.isnan(RA[:, g]), len(days)), 1) for g in range(len(EX))], 1)
    # 시장 폭: 그날 후보가 전체 거래 종목에서 차지하는 비율
    br = np.bincount(np.searchsorted(days, D), minlength=len(days)) / np.maximum(np.bincount(w, minlength=len(days)), 1); bq = br[np.searchsorted(days, D)]
    bb = X[:, FN.index('볼린저|하단 아래 마감')]; lowb = (np.bincount(np.searchsorted(days, D), bb, len(days)) / np.maximum(np.bincount(w, minlength=len(days)), 1))[np.searchsorted(days, D)]
    MX = np.c_[M, bq >= .5, lowb >= .1]; MN = ['시장|평상시', '시장|KOSPI 60일선 위', '시장|KOSPI RSI 35↓', '시장|KOSPI 크게 오른 날', '시장|KOSPI 5일선 위', '시장|절반 이상이 많이 빠짐', '시장|10% 종목이 하단 이탈']
    o = np.lexsort((Q, D)); np.savez('bottom_all.npz', X=np.c_[X, MX][o], R=R[o], E=E[o], L=L[o], D=D[o], I=I[o], Q=Q[o], days=days, Bm=Bm, FN=np.array(FN + MN))
    print('행', len(D), '종목', len(np.unique(Q)), '날', len(np.unique(D)), D.min(), D.max(), '조건', len(FN) + len(MN), round(time.time() - t0), '초')
    for a, m_ in zip(FN + MN, np.c_[X, MX].mean(0) * 100): print('%s %.1f%%' % (a, m_), end=' / ')
