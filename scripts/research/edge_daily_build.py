# -*- coding: utf-8 -*-
"""단타·스윙·중장기 발굴 연구 1단계: 기존 257개 지표 패널에 사용자 관점 지표를 더하고, 손익비 중심 청산 격자를 붙인다.
연구 전용(주문·화면 연결 없음). 서버 ~/rvenv, 장외·nice 실행.

진입: 신호일(t) 종가까지의 자료만 보고 t+1 시가. 시가가 +25% 이상 뜨면 체결 불가로 제외.
청산: 짧은 손절 + (고정 익절 | 고가 추적 | 이평 이탈) + 최대 보유. 고가·저가로 체결 판정.
  - 같은 봉에서 손절과 익절이 모두 닿으면 손절 우선. 시가가 손절선 아래면 시가에 체결(갭 손실 반영).
  - 추적선은 '전 봉까지의' 최고 고가로만 만든다(당일 고가를 미리 보지 않음).
비용은 여기서 빼지 않는다(후속 단계에서 차감).
사용: python edge_daily_build.py <기존 패널 폴더> <out>
"""
import json, os, sys, time
import numpy as np
from numba import njit, prange

HOME = os.path.expanduser('~')
LAB = os.path.join(HOME, 'lab5y')
CACHE = os.path.join(LAB, 'cache')


def exit_grid():
    """(이름, 손절, 익절, 추적폭, 이평이탈, 최대보유, ATR배수여부). 0은 미사용."""
    g = []
    for S in (0.03, 0.05, 0.08):
        for T in (0.05, 0.10, 0.20):
            g.append(('D_S%d_T%d' % (S * 100, T * 100), S, T, 0, 0, 3, 0))
        g.append(('D_S%d_TR5' % (S * 100), S, 0, 0.05, 0, 3, 0))
        g.append(('D_S%d_H3' % (S * 100), S, 0, 0, 0, 3, 0))
    for S in (0.03, 0.05, 0.08):
        for T in (0.10, 0.20, 0.30):
            g.append(('W_S%d_T%d' % (S * 100, T * 100), S, T, 0, 0, 10, 0))
        for X in (0.08, 0.12):
            g.append(('W_S%d_TR%d' % (S * 100, X * 100), S, 0, X, 0, 10, 0))
        g.append(('W_S%d_H10' % (S * 100), S, 0, 0, 0, 10, 0))
        g.append(('W_S%d_MA5' % (S * 100), S, 0, 0, 5, 10, 0))
    for S in (0.05, 0.08, 0.12):
        for X in (0.12, 0.20):
            g.append(('L_S%d_TR%d' % (S * 100, X * 100), S, 0, X, 0, 60, 0))
        g.append(('L_S%d_T30' % (S * 100), S, 0.30, 0, 0, 60, 0))
        g.append(('L_S%d_T50' % (S * 100), S, 0.50, 0, 0, 60, 0))
        g.append(('L_S%d_MA20' % (S * 100), S, 0, 0, 20, 60, 0))
        g.append(('L_S%d_H60' % (S * 100), S, 0, 0, 0, 60, 0))
    g.append(('D_A1_TR1.5', 1.0, 0, 1.5, 0, 3, 1))
    g.append(('W_A1.5_TR3', 1.5, 0, 3.0, 0, 10, 1))
    g.append(('L_A2_TR4', 2.0, 0, 4.0, 0, 60, 1))
    return g


@njit(cache=True)
def simulate(o, h, l, c, m5, m20, atr, ts, G):
    n = len(c)
    K = G.shape[0]
    R = np.full((len(ts), K), np.nan, dtype=np.float32)
    B = np.zeros((len(ts), K), dtype=np.int8)
    for a in range(len(ts)):
        t = ts[a]
        if t + 1 >= n:
            continue
        e = o[t + 1]
        if not (e > 0) or e / c[t] - 1.0 >= 0.25:
            continue
        for k in range(K):
            S, T, X, M, H, isatr = G[k, 0], G[k, 1], G[k, 2], int(G[k, 3]), int(G[k, 4]), G[k, 5]
            if t + H >= n:
                continue
            if isatr > 0:
                u = atr[t] / c[t]
                S, X = S * u, X * u
            stop = e * (1.0 - S)
            peak = e
            r = np.nan
            j = 1
            while j <= H:
                d = t + j
                if o[d] <= stop:
                    r = o[d] / e - 1.0
                    break
                if l[d] <= stop:
                    r = stop / e - 1.0
                    break
                if T > 0 and h[d] >= e * (1.0 + T):
                    r = max(o[d] / e - 1.0, T)
                    break
                if M == 5 and j >= 2 and c[d] < m5[d]:
                    r = c[d] / e - 1.0
                    break
                if M == 20 and j >= 2 and c[d] < m20[d]:
                    r = c[d] / e - 1.0
                    break
                if h[d] > peak:
                    peak = h[d]
                if X > 0:
                    q = peak * (1.0 - X)
                    if q > stop:
                        stop = q
                j += 1
            if j > H:
                j = H
                r = c[t + H] / e - 1.0
            R[a, k] = r
            B[a, k] = j
    return R, B


@njit(cache=True)
def mfe_before_stop(o, h, l, c, ts, Ss, Hs):
    """사용자 채점표: 손절선에 닿기 전까지 도달한 최고 고가(%). 손절이 먼저면 -S. 같은 봉은 손절 우선."""
    n = len(c)
    out = np.full((len(ts), len(Ss) * len(Hs)), np.nan, dtype=np.float32)
    for a in range(len(ts)):
        t = ts[a]
        if t + 1 >= n:
            continue
        e = o[t + 1]
        if not (e > 0) or e / c[t] - 1.0 >= 0.25:
            continue
        for i in range(len(Ss)):
            for q in range(len(Hs)):
                if t + Hs[q] >= n:
                    continue
                pk = 0.0
                for j in range(1, Hs[q] + 1):
                    if l[t + j] <= e * (1.0 - Ss[i]):
                        break
                    if h[t + j] / e - 1.0 > pk:
                        pk = h[t + j] / e - 1.0
                out[a, i * len(Hs) + q] = pk
    return out


@njit(cache=True)
def roll_mean(x, w):
    n = len(x)
    out = np.full(n, np.nan)
    s = 0.0
    for i in range(n):
        s += x[i]
        if i >= w:
            s -= x[i - w]
        if i >= w - 1:
            out[i] = s / w
    return out


UF = ['ovh10', 'ovh20', 'ovh_all', 'sup10', 'gap_above', 'lowblocks_up', 'highblocks_std', 'tri_conv', 'res40_dist', 'res40_touch',
      'res_down60', 'res_down20', 'below224_frac', 'cross224_age', 'hover224_40', 'hover224_cloud40', 'ma5_turn', 'ma5_downlen',
      'ma5_curv', 'rng5_60', 'v5_60', 'v20_120', 'v_v1', 'acc_cnt60', 'acc_since', 'acc_hold', 'acc_vs_high', 'cnt15_60', 'cnt15_250',
      'on20', 'id20', 'h1', 'wick_cnt20', 'tight10', 'box60_width', 'box60_len', 'bb_hug_up', 'bb_hug_lo', 'ma_align', 'ma_tangle',
      'sym_time', 'sym_angle', 'rise_ang', 'fall_ang', 'v_at_low', 'v_on_turn', 'pull_vol_dry', 'mkt_day_mult']


@njit(cache=True)
def user_feats(o, h, l, c, v, mr, m5, m20, m60, m112, m224, atr, ctop, cbot, ts):
    """사용자 관점 지표. 각 t는 t까지의 봉만 사용."""
    P = np.full((len(ts), 48), np.nan, dtype=np.float32)
    n = len(c)
    v20 = roll_mean(v, 20)
    for a in range(len(ts)):
        t = ts[a]
        A = atr[t]
        ct = c[t]
        k = 0
        # 매물대: 최근 250봉 거래량을 가격대별로
        w = min(250, t + 1)
        tot = s10 = s20 = sall = b10 = 0.0
        nearest = 1e18
        for j in range(t - w + 1, t + 1):
            p = (h[j] + l[j] + c[j]) / 3.0
            tot += v[j]
            if p > ct * 1.01:
                sall += v[j]
                if p <= ct * 1.10:
                    s10 += v[j]
                if p <= ct * 1.20:
                    s20 += v[j]
                if v[j] > 2.0 * v20[j] and p < nearest:
                    nearest = p
            elif p >= ct * 0.90:
                b10 += v[j]
        tot = max(tot, 1.0)
        P[a, 0], P[a, 1], P[a, 2], P[a, 3] = s10 / tot, s20 / tot, sall / tot, b10 / tot
        P[a, 4] = (nearest / ct - 1.0) if nearest < 1e17 else 1.0
        # 고점은 막히고 저점은 높아지는 모양: 10봉 묶음 4개
        if t >= 40:
            hh = np.empty(4)
            ll = np.empty(4)
            for b in range(4):
                hi, lo = 0.0, 1e18
                for j in range(t - 40 + 1 + b * 10, t - 40 + 1 + b * 10 + 10):
                    hi = max(hi, h[j])
                    lo = min(lo, l[j])
                hh[b], ll[b] = hi, lo
            P[a, 5] = (ll[1] > ll[0]) + (ll[2] > ll[1]) + (ll[3] > ll[2])
            P[a, 6] = hh.std() / A
            P[a, 7] = ((ll[3] - ll[0]) - (hh[3] - hh[0])) / A
            mx = hh.max()
            P[a, 8] = (mx - ct) / A
            tc = 0
            for j in range(t - 39, t + 1):
                if h[j] >= mx - 0.7 * A:
                    tc += 1
            P[a, 9] = tc
        # 빠질 때 덜 빠지는 종목
        s6 = s2 = 0.0
        n6 = n2 = 0
        for j in range(max(1, t - 59), t + 1):
            if mr[j] <= -0.005:
                x = c[j] / c[j - 1] - 1.0 - mr[j]
                s6 += x
                n6 += 1
                if j > t - 20:
                    s2 += x
                    n2 += 1
        if n6 >= 5:
            P[a, 10] = s6 / n6
        if n2 >= 2:
            P[a, 11] = s2 / n2
        # 224일선
        if not np.isnan(m224[t]):
            bl = q = hv = hc = 0
            for j in range(max(0, t - 249), t + 1):
                if not np.isnan(m224[j]):
                    q += 1
                    bl += c[j] < m224[j]
            P[a, 12] = bl / q
            ag = 250
            for j in range(t, max(1, t - 250), -1):
                if not np.isnan(m224[j - 1]) and c[j] > m224[j] and c[j - 1] <= m224[j - 1]:
                    ag = t - j
                    break
            P[a, 13] = ag if ct > m224[t] else -1
            for j in range(max(0, t - 39), t + 1):
                if not np.isnan(m224[j]) and abs(c[j] / m224[j] - 1) <= 0.05:
                    hv += 1
                    if not np.isnan(ctop[j]) and c[j] >= cbot[j] - 0.5 * atr[j] and c[j] <= ctop[j] + 0.5 * atr[j]:
                        hc += 1
            P[a, 14], P[a, 15] = hv, hc
        # 5일선 돌림
        if t >= 30:
            P[a, 16] = 1.0 if (m5[t] > m5[t - 1] and m5[t - 1] <= m5[t - 2]) else 0.0
            dl = 0
            j = t if m5[t] <= m5[t - 1] else t - 1
            while j > 5 and m5[j] <= m5[j - 1] and dl < 40:
                dl += 1
                j -= 1
            P[a, 17] = dl
            P[a, 18] = ((m5[t] - m5[t - 1]) - (m5[t - 3] - m5[t - 4])) / A
        if t >= 120:
            x5 = x60 = vv5 = vv60 = vv120 = 0.0
            for j in range(t - 119, t + 1):
                vv120 += v[j]
                if j > t - 60:
                    x60 += (h[j] - l[j]) / c[j]
                    vv60 += v[j]
                if j > t - 5:
                    x5 += (h[j] - l[j]) / c[j]
                    vv5 += v[j]
            P[a, 19] = (x5 / 5) / max(x60 / 60, 1e-9)
            P[a, 20] = (vv5 / 5) / max(vv60 / 60, 1.0)
            P[a, 21] = v20[t] / max(vv120 / 120, 1.0)
        P[a, 22] = v[t] / max(v[t - 1], 1.0)
        # 매집봉: 20일 평균 5배 거래량 + 장중 +8% 이상
        ac = 0
        last = -1
        c15 = c25 = wk = 0
        for j in range(max(21, t - 249), t + 1):
            up = c[j] / c[j - 1] - 1.0
            if up >= 0.15:
                c25 += 1
                c15 += j > t - 60
            if j > t - 60 and v[j] >= 5 * v20[j - 1] and h[j] / c[j - 1] - 1 >= 0.08:
                ac += 1
                last = j
            if j > t - 20 and h[j] - max(o[j], c[j]) >= 0.5 * (h[j] - l[j]) and h[j] / c[j - 1] - 1 >= 0.04:
                wk += 1
        P[a, 23] = ac
        P[a, 24] = t - last if last >= 0 else 99
        if last >= 0:
            P[a, 25] = ct / l[last] - 1.0
            P[a, 26] = ct / h[last] - 1.0
        P[a, 27], P[a, 28] = c15, c25
        s_on = s_id = 0.0
        for j in range(max(1, t - 19), t + 1):
            s_on += o[j] / c[j - 1] - 1.0
            s_id += c[j] / o[j] - 1.0
        P[a, 29], P[a, 30] = s_on, s_id
        P[a, 31] = h[t] / c[t - 1] - 1.0
        P[a, 32] = wk
        # 옆으로 조용한 정도
        mxc, mnc = 0.0, 1e18
        for j in range(max(0, t - 9), t + 1):
            mxc = max(mxc, c[j])
            mnc = min(mnc, c[j])
        P[a, 33] = (mxc / mnc - 1.0) / (A / ct)
        mxh, mnl = 0.0, 1e18
        for j in range(max(0, t - 59), t + 1):
            mxh = max(mxh, h[j])
            mnl = min(mnl, l[j])
        P[a, 34] = mxh / mnl - 1.0
        hi, lo = h[t], l[t]
        bx = 1
        for j in range(t - 1, max(0, t - 250), -1):
            hi = max(hi, h[j])
            lo = min(lo, l[j])
            if hi / lo - 1.0 > 0.30:
                break
            bx += 1
        P[a, 35] = bx
        # 볼린저 상단/하단 붙어 가기
        up_ = lo_ = 0
        for j in range(max(20, t - 19), t + 1):
            s = 0.0
            for q in range(j - 19, j + 1):
                s += (c[q] - m20[j]) ** 2
            sd = np.sqrt(s / 20)
            if h[j] >= m20[j] + 2 * sd:
                up_ += 1
            if l[j] <= m20[j] - 2 * sd:
                lo_ += 1
        P[a, 36], P[a, 37] = up_, lo_
        if not np.isnan(m224[t]):
            P[a, 38] = 1.0 * (m5[t] > m20[t]) + 1.0 * (m20[t] > m60[t]) + 1.0 * (m60[t] > m112[t]) + 1.0 * (m112[t] > m224[t])
            M = max(m5[t], m20[t], m60[t], m112[t], m224[t])
            m_ = min(m5[t], m20[t], m60[t], m112[t], m224[t])
            P[a, 39] = M / m_ - 1.0
        # 추세전환 + 기간대칭 + 각도: 120봉 고점 → 이후 저점 → 현재
        if t >= 120:
            ih = t - 119
            for j in range(t - 119, t + 1):
                if h[j] >= h[ih]:
                    ih = j
            il = ih
            for j in range(ih, t + 1):
                if l[j] <= l[il]:
                    il = j
            df, dr = il - ih, t - il
            if df >= 3 and dr >= 1:
                fa = (h[ih] - l[il]) / df / A
                ra = (ct - l[il]) / dr / A
                P[a, 40] = dr / df
                P[a, 41] = ra / max(fa, 1e-6)
                P[a, 42], P[a, 43] = ra, fa
                P[a, 44] = v[il] / max(v20[il], 1.0)
                sv = 0.0
                for j in range(il + 1, t + 1):
                    sv += v[j]
                fv = 0.0
                for j in range(ih + 1, il + 1):
                    fv += v[j]
                P[a, 45] = (sv / dr) / max(fv / df, 1.0)
        # 눌림 거래량: 최근 60봉 최대 거래량 대비 최근 3봉 평균
        mv = 0.0
        for j in range(max(0, t - 59), t + 1):
            mv = max(mv, v[j])
        P[a, 46] = ((v[t] + v[t - 1] + v[t - 2]) / 3) / max(mv, 1.0)
        s = 0.0
        for j in range(max(0, t - 19), t + 1):
            s += abs(mr[j])
        P[a, 47] = mr[t] / max(s / 20, 1e-6)
    return P


def load_raw(code):
    d = json.load(open(os.path.join(CACHE, code + '.json')))
    px = d['px']
    a = np.array([[float(x) for x in r[1:6]] for r in px])
    ds = np.array([int(r[0]) for r in px])
    ok = (a[:, 3] > 0) & (a[:, 0] > 0)
    if not ok.all():
        ok = (a[:, 3] > 0) & (a[:, 0] > 0) & (a[:, 1] > 0) & (a[:, 2] > 0)
        a, ds = a[ok], ds[ok]
    return ds, a


def earn_feats(rows, dates):
    """공시일 기준(신호일 이전 공시만): 영업이익 흑자, 전년 대비 영업이익·매출 대칭 증가율, 공시 후 경과."""
    out = np.full((len(dates), 6), np.nan, dtype=np.float32)
    if not rows:
        return out
    rows = sorted(rows, key=lambda r: r[0])
    pub = np.array([int(r[0]) for r in rows])
    pos = np.searchsorted(pub, dates, side='left') - 1

    def sym(x, y):
        if x is None or y is None or (abs(x) + abs(y)) == 0:
            return np.nan
        return (x - y) / (abs(x) + abs(y))
    vals = []
    for r in rows:
        rev, revp, op, opp, ni, nip = (r[4], r[5], r[6], r[7], r[8], r[9])
        vals.append([np.nan if op is None else float(op > 0), sym(op, opp), sym(rev, revp), sym(ni, nip),
                     np.nan if (op is None or not rev) else op / rev, 0.0])
    vals = np.array(vals, dtype=np.float64)
    ok = pos >= 0
    out[ok] = vals[pos[ok]]
    dd = np.array(dates)
    out[ok, 5] = (dd[ok] // 10000 - pub[pos[ok]] // 10000) * 365 + (dd[ok] // 100 % 100 - pub[pos[ok]] // 100 % 100) * 30.4 + (dd[ok] % 100 - pub[pos[ok]] % 100)
    out[out[:, 5] > 200] = np.nan
    return out


EF = ['op_pos', 'op_yoy', 'rev_yoy', 'ni_yoy', 'opm', 'earn_age']


def main(argv):
    src, out = argv[0], argv[1]
    os.makedirs(out, exist_ok=True)
    M = np.load(os.path.join(src, 'panel_meta.npz'))
    names = json.load(open(os.path.join(src, 'panel_names.json')))
    XD = np.load(os.path.join(src, 'panel_X.npy'), mmap_mode='r')
    sid, date, codes = M['sid'], M['date'], [str(c) for c in M['codes']]
    N = len(sid)
    # 시장 수익률(날짜별)
    ud, first = np.unique(date, return_index=True)
    mr_map = dict(zip(ud.tolist(), np.asarray(XD[first, names.index('mkt_ret1')]).tolist()))
    order = np.lexsort((date, sid))
    b = np.searchsorted(sid[order], np.arange(len(codes) + 1))
    grid = exit_grid()
    G = np.array([[x for x in g[1:]] for g in grid], dtype=np.float64)
    Ss, Hs = np.array([0.03, 0.05, 0.08]), np.array([3, 10, 60])
    R = np.full((N, len(grid)), np.nan, dtype=np.float32)
    B = np.zeros((N, len(grid)), dtype=np.int8)
    F = np.full((N, 9), np.nan, dtype=np.float32)
    U = np.full((N, len(UF) + len(EF)), np.nan, dtype=np.float32)
    earn = json.load(open(os.path.join(LAB, 'earn.json')))
    t0 = time.time()
    for s, code in enumerate(codes):
        rows = order[b[s]:b[s + 1]]
        if not len(rows):
            continue
        ds, a = load_raw(code)
        o, h, l, c, v = (np.ascontiguousarray(a[:, i]) for i in range(5))
        ts = np.searchsorted(ds, date[rows])
        assert (ds[ts] == date[rows]).all(), code
        m = {w: roll_mean(c, w) for w in (5, 20, 60, 112, 224)}
        tr = np.maximum(h - l, np.maximum(np.abs(h - np.r_[c[0], c[:-1]]), np.abs(l - np.r_[c[0], c[:-1]])))
        atr = roll_mean(tr, 14)
        atr = np.where(np.isnan(atr) | (atr <= 0), 0.03 * c, atr)
        n = len(c)
        import pandas as pd
        hs, ls_ = pd.Series(h), pd.Series(l)
        ten = (hs.rolling(9).max() + ls_.rolling(9).min()) / 2
        kij = (hs.rolling(26).max() + ls_.rolling(26).min()) / 2
        sa = ((ten + kij) / 2).shift(26).values
        sb = ((hs.rolling(52).max() + ls_.rolling(52).min()) / 2).shift(26).values
        mr = np.array([mr_map.get(int(x), 0.0) for x in ds])
        mr = np.nan_to_num(mr)
        R[rows], B[rows] = simulate(o, h, l, c, m[5], m[20], atr, ts, G)
        F[rows] = mfe_before_stop(o, h, l, c, ts, Ss, Hs)
        U[rows, :len(UF)] = user_feats(o, h, l, c, v, mr, m[5], m[20], m[60], m[112], m[224], atr, np.fmax(sa, sb), np.fmin(sa, sb), ts)
        U[rows, len(UF):] = earn_feats(earn.get(code), date[rows])
        if (s + 1) % 400 == 0:
            print(s + 1, '/', len(codes), round(time.time() - t0), '초', flush=True)
    # 업종 강도: 같은 날 같은 업종 평균
    import pandas as pd
    wics = json.load(open(os.path.join(LAB, 'wics.json')))
    ind = np.array([(wics.get(c) or {}).get('industry') or '기타' for c in codes])
    df = pd.DataFrame({'d': date, 'i': ind[sid], 'r1': XD[:, names.index('ret1')], 'r5': XD[:, names.index('ret5')], 'r20': XD[:, names.index('ret20')],
                       'a20': (np.asarray(XD[:, names.index('ma20_dist')]) > 0).astype(float), 'tv': M['tv20']})
    g = df.groupby(['d', 'i'])
    sec = pd.DataFrame({'sec_r1': g['r1'].transform('mean'), 'sec_r5': g['r5'].transform('mean'), 'sec_r20': g['r20'].transform('mean'), 'sec_a20': g['a20'].transform('mean')})
    gd = df.groupby('d')
    for k in ('r1', 'r5', 'r20'):
        sec['sec_x' + k[1:]] = sec['sec_' + k] - gd[k].transform('mean')
    sec['vs_sec5'] = df['r5'] - sec['sec_r5']
    sec['vs_sec20'] = df['r20'] - sec['sec_r20']
    sec['tv_rank'] = gd['tv'].rank(pct=True)
    X2 = np.concatenate([U, sec.values.astype(np.float32)], axis=1)
    X2[~np.isfinite(X2)] = np.nan
    np.save(os.path.join(out, 'X2.npy'), X2)
    np.save(os.path.join(out, 'R.npy'), R)
    np.save(os.path.join(out, 'B.npy'), B)
    np.save(os.path.join(out, 'F.npy'), F)
    json.dump({'x2': UF + EF + list(sec.columns), 'exits': [g_[0] for g_ in grid], 'grid': [list(g_) for g_ in grid],
               'mfe': ['S%d_H%d' % (S * 100, H) for S in Ss for H in Hs]}, open(os.path.join(out, 'names.json'), 'w'), ensure_ascii=False)
    print('완료', X2.shape, R.shape, round(time.time() - t0), '초', flush=True)
    yr = date // 10000
    for k, g_ in enumerate(grid):
        r = R[:, k]
        print('%-12s' % g_[0], '전체 %.2f%%' % (np.nanmean(r) * 100), ' '.join('%d:%.2f' % (y, np.nanmean(r[yr == y]) * 100) for y in range(2021, 2027)))


if __name__ == '__main__':
    main(sys.argv[1:])
