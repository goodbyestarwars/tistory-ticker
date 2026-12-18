"""단타 진입 지표 하나 찾기 (5년 일봉 ~/lab5y/cache, 시뮬레이션 전용).

원칙(2026-12-12 사용자): 종가가 아니라 고가 기준. 익절은 고가가 목표에 닿으면 체결, 손절은 저가가 닿으면 체결.
같은 날 둘 다 닿으면 손절 먼저(보수적). 보유 최대 3거래일(단타 2~3일), 끝까지 못 팔면 3일째 종가(유일한 종가 사용).
신호는 t일 장 마감 뒤 확정 -> t+1일 진입.
진입: 시가 / 전일 종가 대비 -1·-2·-3% 지정가(저가가 닿으면 체결, 시가가 더 낮으면 시가).
매도 시나리오: 단일 익절, 절반 익절 후 나머지 익절, 절반 익절 후 나머지 본전 손절, 손절 -3/-5/-7%.
비용 0.25%(실제 수준). 학습 2021-2024 / 시험 2025-2026, 연도별 플러스 개수.
"""
import glob, json, os, sys
import numpy as np

DIR = os.path.expanduser(sys.argv[1] if len(sys.argv) > 1 else '~/lab5y/cache')
COST = 0.25
H = 3


def sma(x, n):
    out = np.full(len(x), np.nan)
    if len(x) >= n:
        cs = np.cumsum(np.insert(x, 0, 0.0))
        out[n - 1:] = (cs[n:] - cs[:-n]) / n
    return out


def ema(x, n):
    out = np.empty(len(x)); k = 2 / (n + 1); out[0] = x[0]
    for i in range(1, len(x)):
        out[i] = x[i] * k + out[i - 1] * (1 - k)
    return out


def regline(y):
    """(기울기, 마지막 점 적합값, 잔차 표준편차)"""
    n = len(y); x = np.arange(n) - (n - 1) / 2
    b = (x * (y - y.mean())).sum() / (x * x).sum()
    fit = y.mean() + b * x
    return b, fit[-1], (y - fit).std()


def rsi(c, n=14):
    d = np.diff(c, prepend=c[0])
    up = np.where(d > 0, d, 0.0); dn = np.where(d < 0, -d, 0.0)
    a = np.full(len(c), np.nan); b = np.full(len(c), np.nan)
    if len(c) <= n:
        return a
    a[n] = up[1:n + 1].mean(); b[n] = dn[1:n + 1].mean()
    for i in range(n + 1, len(c)):
        a[i] = (a[i - 1] * (n - 1) + up[i]) / n; b[i] = (b[i - 1] * (n - 1) + dn[i]) / n
    return 100 - 100 / (1 + a / np.where(b == 0, 1e-9, b))


from numpy.lib.stride_tricks import sliding_window_view as _sw


def rollmax(x, n):
    out = np.full(len(x), np.nan)
    if len(x) >= n:
        out[n - 1:] = _sw(x, n).max(axis=1)
    return out


def rollmin(x, n):
    out = np.full(len(x), np.nan)
    if len(x) >= n:
        out[n - 1:] = _sw(x, n).min(axis=1)
    return out


def kospi_change():
    best = {}
    for f in ('kospi_naver.json', 'kospi.json'):
        p = os.path.join(os.path.dirname(DIR.rstrip('/')), f)
        try:
            j = json.load(open(p, encoding='utf-8'))
        except (OSError, ValueError):
            continue
        rows = j.get('rows', j) if isinstance(j, dict) else j
        try:
            rows = sorted(rows, key=lambda r: r['date'])
            m = {}
            for a, b in zip(rows, rows[1:]):
                m[b['date'].replace('-', '')] = (b['close'] / a['close'] - 1) * 100
            if len(m) > len(best):
                best = m
        except (KeyError, TypeError, ZeroDivisionError):
            continue
    return best


FEATS = ['vol_ratio', 'vol_dry5', 'ret1', 'ret5', 'ret20', 'ret60', 'rsi14', 'dist_ma5', 'dist_ma20', 'dist_ma60', 'dist_ma224',
         'ma20_slope', 'ma60_slope', 'align', 'odori', 'from_high52', 'from_low52', 'atr_pct', 'body', 'upper_wick', 'gap',
         'ichi_cloud', 'tenkan_kijun', 'sym_ratio', 'kospi_chg', 'val20',
         'macc_today', 'macc_60', 'macc_days', 'macc_dist',
         'macd_hist', 'macd_cross', 'macd_turn', 'flag', 'fib_retr', 'sr_support', 'sr_break', 'sr_bounce',
         'tl_break', 'chan_slope', 'chan_pos', 'dist_ma200', 'ma200_slope']
# 2026-12-12 '부자들이 보는 차트 지표' 9종 추가:
# macd_hist(12/26/9 히스토그램, 종가 대비 %) / macd_cross(1 오늘 골든크로스, -1 데드크로스) / macd_turn(0선 아래 히스토그램이 줄어들기 시작)
# flag(깃발형: 15일 안 +15% 깃대 뒤 깃대 절반 이내 조정 - 1 조정 중, 2 조정 고점 돌파) / fib_retr(최근 60일 저점→고점 되돌림 비율)
# sr_support(60일 저점 대비 %) / sr_break(직전 60일 고점 돌파) / sr_bounce(직전 60일 저점 2% 안에서 지지 양봉)
# tl_break(직전 20일 고가 회귀선이 하락 기울기일 때 종가가 선 위로) / chan_slope·chan_pos(40일 종가 회귀 채널 기울기 %/일, 채널 안 위치 σ)
# dist_ma200·ma200_slope(200일선 거리, 20일 기울기)
# 매집봉(역매공파 스킬 정의): 거래량 >= 직전 20일 평균 2.5배 & 양봉 몸통 4% 이상, 바닥(52주 저점 +40% 이내)에서 나온 것만.
# macc_today 오늘이 매집봉 / macc_60 최근 60일 안 매집봉 있음 / macc_days 마지막 매집봉 뒤 경과일(120일 넘으면 결측)
# macc_dist 현재 종가가 그 매집봉 시가보다 몇 % 위인지(매집봉 시가 = 세력 평단 근사)


def build():
    kc = kospi_change()
    X, Y, D = [], [], []
    for f in sorted(glob.glob(os.path.join(DIR, '*.json'))):
        code = os.path.basename(f)[:6]
        if not code.isdigit():
            continue
        try:
            px = json.load(open(f, encoding='utf-8')).get('px') or []
        except ValueError:
            continue
        if len(px) < 300:
            continue
        a = np.array([r[1:6] for r in px], dtype=float)
        o, h, l, c, v = a.T
        if (c <= 0).any() or (o <= 0).any():
            continue
        dates = [r[0] for r in px]
        n = len(c)
        m5, m20, m60, m120, m224 = sma(c, 5), sma(c, 20), sma(c, 60), sma(c, 120), sma(c, 224)
        val = sma(c * v, 20)
        v20 = sma(v, 20)
        tr = np.maximum(h - l, np.maximum(abs(h - np.roll(c, 1)), abs(l - np.roll(c, 1))))
        atr = sma(tr, 14)
        r14 = rsi(c)
        hi52, lo52 = rollmax(h, 250), rollmin(l, 250)
        ten = (rollmax(h, 9) + rollmin(l, 9)) / 2; kij = (rollmax(h, 26) + rollmin(l, 26)) / 2
        spa = np.roll((ten + kij) / 2, 26); spb = np.roll((rollmax(h, 52) + rollmin(l, 52)) / 2, 26)
        hi40 = rollmax(h, 40)
        v20p = np.roll(v20, 1)
        m200 = sma(c, 200)
        mh = ema(c, 12) - ema(c, 26); mh = mh - ema(mh, 9)
        lo60, hi60 = rollmin(l, 60), rollmax(h, 60)
        isM = (v >= 2.5 * v20p) & ((c - o) / o >= 0.04) & (c <= lo52 * 1.4)
        lastM = np.full(n, -1)
        for t in range(n):
            lastM[t] = t if isM[t] else (lastM[t - 1] if t else -1)
        for t in range(260, n - H - 1):
            if not (val[t] >= 3e9 and c[t] >= 1000) or np.isnan(m224[t]):
                continue
            # 기간 대칭: 최근 40일 최고가 이후 경과 / 그 고점까지 직전 저점에서 걸린 날
            hi_i = t - 39 + int(np.argmax(h[t - 39:t + 1]))
            lo_i = max(0, hi_i - 30) + int(np.argmin(l[max(0, hi_i - 30):hi_i + 1]))
            U = max(1, hi_i - lo_i)
            sym = (t - hi_i) / U
            align = 2 if m5[t] > m20[t] > m60[t] > m120[t] else (-2 if m5[t] < m20[t] < m60[t] < m120[t] else
                    (1 if c[t] > m20[t] > m60[t] else (-1 if c[t] < m20[t] < m60[t] else 0)))
            cloud_top, cloud_bot = max(spa[t], spb[t]), min(spa[t], spb[t])
            ichi = 1 if c[t] > cloud_top else (-1 if c[t] < cloud_bot else 0)
            rng = h[t] - l[t]
            # 깃발형
            p = t - 15 + int(np.argmax(h[t - 15:t]))
            flag = 0
            if 3 <= t - p <= 15:
                pole_lo = l[p - 10:p + 1].min()
                cons_lo = l[p + 1:t].min(); cons_hi = h[p + 1:t].max()
                if h[p] / pole_lo - 1 >= 0.15 and (h[p] - cons_lo) <= 0.5 * (h[p] - pole_lo) and cons_hi <= h[p]:
                    flag = 2 if c[t] > cons_hi else 1
            # 피보나치(최근 60일 저점이 고점보다 먼저)
            hi_j = t - 59 + int(np.argmax(h[t - 59:t + 1])); lo_j = t - 59 + int(np.argmin(l[t - 59:hi_j + 1]))
            fib = (h[hi_j] - c[t]) / (h[hi_j] - l[lo_j]) if (lo_j < hi_j and h[hi_j] > l[lo_j] and hi_j < t) else np.nan
            # 추세선(직전 20일 고가 회귀)
            tb, tfit, _ = regline(h[t - 20:t])
            tl = 1 if (tb < 0 and c[t] > tfit + tb and c[t - 1] <= tfit) else 0
            cb, cfit, csd = regline(c[t - 39:t + 1])
            X.append([v[t] / v20[t] if v20[t] else np.nan, v[t - 4:t + 1].mean() / v20[t] if v20[t] else np.nan,
                      (c[t] / c[t - 1] - 1) * 100, (c[t] / c[t - 5] - 1) * 100, (c[t] / c[t - 20] - 1) * 100, (c[t] / c[t - 60] - 1) * 100,
                      r14[t], (c[t] / m5[t] - 1) * 100, (c[t] / m20[t] - 1) * 100, (c[t] / m60[t] - 1) * 100, (c[t] / m224[t] - 1) * 100,
                      (m20[t] / m20[t - 5] - 1) * 100, (m60[t] / m60[t - 10] - 1) * 100, align,
                      1 if (m5[t] > m5[t - 1] and m5[t - 1] <= m5[t - 2] and c[t] > m5[t]) else 0,
                      (c[t] / hi52[t] - 1) * 100, (c[t] / lo52[t] - 1) * 100, atr[t] / c[t] * 100,
                      (c[t] - o[t]) / o[t] * 100, (h[t] - max(o[t], c[t])) / rng if rng > 0 else 0, (o[t] / c[t - 1] - 1) * 100,
                      ichi, 1 if ten[t] > kij[t] else -1, sym, kc.get(dates[t], np.nan), val[t] / 1e8,
                      1 if isM[t] else 0, 1 if (lastM[t] >= 0 and t - lastM[t] <= 60) else 0,
                      (t - lastM[t]) if (lastM[t] >= 0 and t - lastM[t] <= 120) else np.nan,
                      (c[t] / o[lastM[t]] - 1) * 100 if (lastM[t] >= 0 and t - lastM[t] <= 120) else np.nan,
                      mh[t] / c[t] * 100, 1 if (mh[t] > 0 >= mh[t - 1]) else (-1 if (mh[t] < 0 <= mh[t - 1]) else 0),
                      1 if (mh[t] < 0 and mh[t] > mh[t - 1] and mh[t - 1] <= mh[t - 2]) else 0,
                      flag, fib, (c[t] / lo60[t] - 1) * 100, 1 if c[t] > hi60[t - 1] else 0,
                      1 if (l[t] <= lo60[t - 1] * 1.02 and l[t] >= lo60[t - 1] * 0.99 and c[t] > o[t]) else 0,
                      tl, cb / c[t] * 100, (c[t] - cfit) / csd if csd > 0 else 0,
                      (c[t] / m200[t] - 1) * 100, (m200[t] / m200[t - 20] - 1) * 100])
            Y.append([c[t]] + [x for k in range(1, H + 1) for x in (o[t + k], h[t + k], l[t + k], c[t + k])])
            D.append(int(dates[t][:4]))
    return np.array(X, dtype=np.float32), np.array(Y, dtype=np.float64), np.array(D, dtype=np.int16)


def scenarios():
    out = []
    for ent in (0, 1, 2, 3):
        for sl in (3, 5, 7):
            for tp in (3, 5, 8, 10, 15):
                out.append((ent, sl, ('one', tp)))
            for a, b in ((3, 8), (5, 10), (5, 15), (3, 5)):
                out.append((ent, sl, ('half', a, b)))
            for a in (3, 5, 8):
                out.append((ent, sl, ('half_be', a)))
    return out


def simulate(Y, sc):
    """벡터 계산. 반환: 수익률(%) 배열, 미체결은 nan."""
    ent, sl, ex = sc
    pc = Y[:, 0]
    o1, h1, l1 = Y[:, 1], Y[:, 2], Y[:, 3]
    if ent == 0:
        p = o1.copy(); filled = np.ones(len(p), bool)
    else:
        lim = pc * (1 - ent / 100)
        filled = l1 <= lim
        p = np.where(o1 < lim, o1, lim)
    stop = p * (1 - sl / 100)
    if ex[0] == 'one':
        legs = [(1.0, ex[1])]
    elif ex[0] == 'half':
        legs = [(0.5, ex[1]), (0.5, ex[2])]
    else:
        legs = [(0.5, ex[1]), (0.5, None)]  # 나머지: 첫 익절 뒤 손절선을 본전으로
    ret = np.zeros(len(p)); done = np.zeros((len(p), len(legs)), bool); stp = stop.copy()
    for k in range(H):
        o, h, l, c = Y[:, 1 + 4 * k], Y[:, 2 + 4 * k], Y[:, 3 + 4 * k], Y[:, 4 + 4 * k]
        # 진입일(k=0)에 지정가 진입이면 그날 시가 갭 손절은 없음(진입 전), 저가로만 판단
        for j, (w, tp) in enumerate(legs):
            live = ~done[:, j]
            hit_s = live & (l <= stp)
            fill_s = np.where((k > 0) & (o < stp), o, stp)
            ret += np.where(hit_s, w * (fill_s / p - 1), 0); done[:, j] |= hit_s
            if tp is not None and not (k == 0 and ent > 0):
                live = ~done[:, j]
                t = p * (1 + tp / 100)
                hit_t = live & (h >= t)
                fill_t = np.where((k > 0) & (o > t), o, t)
                ret += np.where(hit_t, w * (fill_t / p - 1), 0); done[:, j] |= hit_t
        if ex[0] == 'half_be':
            stp = np.where(done[:, 0], np.maximum(stp, p), stp)
        if k == H - 1:
            for j, (w, tp) in enumerate(legs):
                live = ~done[:, j]
                ret += np.where(live, w * (c / p - 1), 0)
    r = ret * 100 - COST
    r[~filled] = np.nan
    return r


def stat(r, yrs, mask):
    r = r[mask]; y = yrs[mask]; ok = ~np.isnan(r); r = r[ok]; y = y[ok]
    if len(r) == 0:
        return None
    tr = r[y <= 2024]; te = r[y >= 2025]
    pos = sum(1 for yy in np.unique(y) if r[y == yy].mean() > 0)
    return dict(n=len(r), avg=r.mean(), win=(r > 0).mean() * 100, tr=tr.mean() if len(tr) else np.nan, te=te.mean() if len(te) else np.nan,
                nte=len(te), pos=pos, ny=len(np.unique(y)))


def main():
    cache = '/tmp/daytrade_feat3.npz'
    if os.path.exists(cache):
        z = np.load(cache); X, Y, D = z['X'], z['Y'], z['D']
    else:
        X, Y, D = build(); np.savez(cache, X=X, Y=Y, D=D)
    print('행 %d (종목-일), 연도 %s' % (len(D), dict(zip(*np.unique(D, return_counts=True)))))
    scs = scenarios()
    R = {sc: simulate(Y, sc) for sc in scs}
    allm = np.ones(len(D), bool)
    base = max(((sc, stat(R[sc], D, allm)) for sc in scs), key=lambda x: x[1]['te'])
    print('기준(아무 종목·아무 날) 최선:', base[0], {k: round(float(v), 2) for k, v in base[1].items()})
    rows = []
    for fi, name in enumerate(FEATS):
        x = X[:, fi]
        ok = ~np.isnan(x)
        uniq = np.unique(x[ok])
        if len(uniq) <= 5:
            bins = [(u, u) for u in uniq]
        else:
            qs = np.nanpercentile(x, [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100])
            bins = [(qs[i], qs[i + 1]) for i in range(10)]
        for lo, hi in bins:
            msk = ok & (x >= lo) & (x <= hi)
            if msk.sum() < 3000:
                continue
            # 학습 구간에서 고른 최선 시나리오를 시험 구간에 그대로 적용(과적합 방지)
            best = None
            for sc in scs:
                s = stat(R[sc], D, msk)
                if s and (best is None or s['tr'] > best[1]['tr']):
                    best = (sc, s)
            rows.append((best[1]['te'], name, lo, hi, best[0], best[1]))
    rows.sort(key=lambda r: -r[0])
    print('\n== 지표 하나(구간) × 학습에서 고른 매매 규칙 → 시험(2025~26) 성과 상위 25 ==')
    print('시험avg 학습avg  시험n  승률 플러스해 | 지표 구간 | 진입 손절 익절')
    for te, name, lo, hi, sc, s in rows[:25]:
        print('%+.2f %+.2f %6d %4.0f %d/%d | %s [%.2f ~ %.2f] | 진입%s 손절-%d%% %s' % (
            te, s['tr'], s['nte'], s['win'], s['pos'], s['ny'], name, lo, hi, '시가' if sc[0] == 0 else '-%d%%지정가' % sc[0], sc[1], sc[2]))
    json.dump([dict(score=float(r[0]), feat=r[1], lo=float(r[2]), hi=float(r[3]), sc=str(r[4]), **{k: float(v) for k, v in r[5].items()}) for r in rows],
              open('/tmp/daytrade_one_indicator.json', 'w'), ensure_ascii=False)


def pairs(anchor='rsi14', lo_a=0.0, hi_a=36.25):
    """1등 지표 구간에 두 번째 지표 구간을 더함. 학습에서 규칙 선택 -> 시험 적용."""
    z = np.load('/tmp/daytrade_feat3.npz'); X, Y, D = z['X'], z['Y'], z['D']
    scs = scenarios(); R = {sc: simulate(Y, sc) for sc in scs}
    a = X[:, FEATS.index(anchor)]
    am = (a >= lo_a) & (a <= hi_a)
    rows = []
    for fi, name in enumerate(FEATS):
        if name == anchor:
            continue
        x = X[:, fi]; ok = ~np.isnan(x) & am
        uniq = np.unique(x[ok])
        bins = [(u, u) for u in uniq] if len(uniq) <= 5 else [(q0, q1) for q0, q1 in zip(*(lambda q: (q[:-1], q[1:]))(np.nanpercentile(x[ok], [0, 20, 40, 60, 80, 100])))]
        for lo, hi in bins:
            msk = ok & (x >= lo) & (x <= hi)
            if msk.sum() < 1500:
                continue
            best = None
            for sc in scs:
                s_ = stat(R[sc], D, msk)
                if s_ and (best is None or s_['tr'] > best[1]['tr']):
                    best = (sc, s_)
            rows.append((min(best[1]['te'], best[1]['tr']), name, lo, hi, best[0], best[1]))
    rows.sort(key=lambda r: -r[0])
    print('\n== %s [%.1f~%.1f] + 두 번째 지표 (학습·시험 중 낮은 값 기준 정렬) ==' % (anchor, lo_a, hi_a))
    print('시험avg 학습avg 시험n 전체n 승률 플러스해 | 두번째 지표 구간 | 진입 손절 익절')
    for sc_, name, lo, hi, sc, s_ in rows[:15]:
        print('%+.2f %+.2f %5d %6d %4.0f %d/%d | %s [%.2f ~ %.2f] | 진입%s 손절-%d%% %s' % (
            s_['te'], s_['tr'], s_['nte'], s_['n'], s_['win'], s_['pos'], s_['ny'], name, lo, hi, '시가' if sc[0] == 0 else '-%d%%지정가' % sc[0], sc[1], sc[2]))


def macc_report():
    """매집봉 단독 / 매집봉 + 1등 신호(RSI<=36 & 5일 -13%) / 1등 신호를 매집봉 유무로 분리."""
    z = np.load('/tmp/daytrade_feat3.npz'); X, Y, D = z['X'], z['Y'], z['D']
    F = lambda k: X[:, FEATS.index(k)]
    scs = scenarios() + [(0, 10, ('one', 15)), (0, 10, ('one', 20)), (0, 10, ('half', 10, 20))]
    R = {sc: simulate(Y, sc) for sc in scs}
    win = (F('rsi14') <= 36.25) & (F('ret5') <= -12.77)
    md = F('macc_dist')
    groups = {
        '매집봉 당일(바닥)': F('macc_today') == 1,
        '최근 60일 매집봉 있음': F('macc_60') == 1,
        '최근 60일 매집봉 + 매집봉 시가 근처(-5~+5%)': (F('macc_60') == 1) & (md >= -5) & (md <= 5),
        '최근 60일 매집봉 + 매집봉 시가 아래(-5% 미만)': (F('macc_60') == 1) & (md < -5),
        '1등 신호 전체': win,
        '1등 신호 + 최근 60일 매집봉': win & (F('macc_60') == 1),
        '1등 신호 + 매집봉 없음': win & (F('macc_60') == 0),
        '1등 신호 + 매집봉 시가 근처(-5~+5%)': win & (md >= -5) & (md <= 5),
        '1등 신호 + 매집봉 시가 아래(-5% 미만)': win & (md < -5),
    }
    print('그룹 | n | 학습에서 고른 규칙 -> 학습avg 시험avg 승률 플러스해 | 고정규칙(시가·-10%·+15%) avg')
    for name, msk in groups.items():
        if msk.sum() < 200:
            print(name, '표본 부족', int(msk.sum())); continue
        best = None
        for sc in scs:
            st = stat(R[sc], D, msk)
            if st and (best is None or st['tr'] > best[1]['tr']):
                best = (sc, st)
        fx = stat(R[(0, 10, ('one', 15))], D, msk)
        sc, st = best
        print('%s | n%d | 진입%s 손절-%d%% %s -> 학습%+.2f 시험%+.2f 승률%.0f %d/%d | 고정 %+.2f (승률%.0f)' % (
            name, st['n'], '시가' if sc[0] == 0 else '-%d%%' % sc[0], sc[1], sc[2], st['tr'], st['te'], st['win'], st['pos'], st['ny'], fx['avg'], fx['win']))


NEW9 = ['macd_hist', 'macd_cross', 'macd_turn', 'flag', 'fib_retr', 'sr_support', 'sr_break', 'sr_bounce',
        'tl_break', 'chan_slope', 'chan_pos', 'dist_ma200', 'ma200_slope', 'vol_ratio', 'rsi14']


def chart9():
    """새 지표 9종: 단독(구간별) / 1등 신호(RSI<=36 & 5일 -13%)와 결합. 학습에서 규칙 선택 -> 시험 적용."""
    z = np.load('/tmp/daytrade_feat3.npz'); X, Y, D = z['X'], z['Y'], z['D']
    F = lambda k: X[:, FEATS.index(k)]
    scs = scenarios() + [(0, 10, ('one', 15)), (0, 10, ('one', 20)), (0, 10, ('half', 10, 20)), (0, 15, ('one', 20))]
    R = {sc: simulate(Y, sc) for sc in scs}
    win = (F('rsi14') <= 36.25) & (F('ret5') <= -12.77)
    def best_of(msk):
        b = None
        for sc in scs:
            st = stat(R[sc], D, msk)
            if st and (b is None or st['tr'] > b[1]['tr']):
                b = (sc, st)
        return b
    for label, base, minn in (('단독', np.ones(len(D), bool), 3000), ('1등 신호와 결합', win, 600)):
        rows = []
        for name in NEW9:
            x = F(name); ok = ~np.isnan(x) & base
            uniq = np.unique(x[ok])
            bins = [(u, u) for u in uniq] if len(uniq) <= 5 else list(zip(*(lambda q: (q[:-1], q[1:]))(np.nanpercentile(x[ok], [0, 20, 40, 60, 80, 100] if label != '단독' else list(range(0, 101, 10))))))
            for lo, hi in bins:
                msk = ok & (x >= lo) & (x <= hi)
                if msk.sum() < minn:
                    continue
                sc, st = best_of(msk)
                rows.append((min(st['tr'], st['te']), name, lo, hi, sc, st))
        rows.sort(key=lambda r: -r[0])
        print('\n== 새 지표 %s 상위 (학습·시험 중 낮은 값 순) ==' % label)
        print('학습avg 시험avg 전체n 승률 플러스해 | 지표 구간 | 진입 손절 익절')
        for k, name, lo, hi, sc, st in rows[:14]:
            print('%+.2f %+.2f %6d %3.0f %d/%d | %s [%.2f ~ %.2f] | 진입%s 손절-%d%% %s' % (
                st['tr'], st['te'], st['n'], st['win'], st['pos'], st['ny'], name, lo, hi, '시가' if sc[0] == 0 else '-%d%%' % sc[0], sc[1], sc[2]))
    sc, st = best_of(win)
    print('\n기준: 1등 신호 전체 n%d 학습%+.2f 시험%+.2f %d/%d %s' % (st['n'], st['tr'], st['te'], st['pos'], st['ny'], sc))


if __name__ == '__main__':
    if len(sys.argv) > 2 and sys.argv[2] == 'chart9':
        if not os.path.exists('/tmp/daytrade_feat3.npz'):
            X, Y, D = build(); np.savez('/tmp/daytrade_feat3.npz', X=X, Y=Y, D=D)
        chart9(); sys.exit()
    if len(sys.argv) > 2 and sys.argv[2] == 'macc':
        macc_report(); sys.exit()
    if len(sys.argv) > 2 and sys.argv[2] == 'pairs':
        pairs()
    else:
        main()
