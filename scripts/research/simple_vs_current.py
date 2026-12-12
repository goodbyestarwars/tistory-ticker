"""단순형 vs 현재 검색기 (2026-12-13, 시뮬레이션 전용). 사용자: '단순한게 가장 강력, 기본으로 돌아가자'.
현재 = 기존 재현 신호(~/menu_sig_*, legacy_sig_*, qlp_sig, edge_sig, rising_sig; 11-20~12-09 코드 기준).
단순형 = 가격·거래량·이평·기간만으로 조건 1~2개.
같은 자료(~/lab5y 5년 일봉, 20일 거래대금 30억↑, 종가 1,000원↑), 같은 매도 규칙(메뉴의 현재 규칙), 같은 체결:
다음 날 시가 진입, 손절: low=저가 닿으면 / close=종가 이탈 뒤 다음 날 시가, 익절은 고가, 추적은 고가가 +a% 닿은 뒤 최고 종가 -t% 종가 이탈 → 다음 날 시가.
자료 끝까지 못 채운 보유는 마지막 종가. 비용 0.25%. 학습 2021~2024 / 시험 2025~2026.
"""
import glob, json, os
import numpy as np, pandas as pd
from numpy.lib.stride_tricks import sliding_window_view as swv

HOME = os.path.expanduser('~'); DIR = HOME + '/lab5y/cache'; COST = 0.25
rng = np.random.default_rng(3)

def sma(x, n):
    o = np.full(len(x), np.nan); cs = np.cumsum(np.insert(x, 0, 0.0)); o[n - 1:] = (cs[n:] - cs[:-n]) / n; return o
def rmax(x, n): o = np.full(len(x), np.nan); o[n - 1:] = swv(x, n).max(1); return o
def rmin(x, n): o = np.full(len(x), np.nan); o[n - 1:] = swv(x, n).min(1); return o
def first(b, gap=1):  # 켜진 첫날(직전 gap일 동안 꺼져 있었음)
    b = np.nan_to_num(b).astype(bool); cs = np.cumsum(np.insert(b.astype(int), 0, 0)); prev = np.zeros(len(b), int)
    prev[gap:] = cs[gap:len(b)] - cs[:len(b) - gap]; return b & (prev == 0)

# 메뉴: (현재 신호 소스, 매도 규칙) ; 규칙 = (손절%, 손절방식, 익절% or None, 최대일, 추적(a,t) or None)
MENUS = {
 '옆배열 돌파(단타)':      (('edge', ['revSideBreakout'], 'sb'), (3, 'close', 15, 20, None)),
 '거래량·가격 회복(단타)': (('menu', ['liveFlow'], None), (3, 'close', None, 3, (5, 5))),
 '추세 돌파(스윙)':        (('menu', ['trendBreakout'], None), ('siglow', 'close', None, 10, None)),
 '주도주 조용한 눌림(스윙)': (('qlp', ['quietLeaderPullback'], None), (3, 'close', 30, 10, (8, 8))),
 '바닥 형성(스윙)':        (('mix', ['bottomFormation', 'doubleBottom', 'invHeadShoulders', 'risingLows'], None), (3, 'close', None, 10, (5, 5))),
 '224일선·구름대(중장기)':  (('mix', ['longTermQuality', 'maCloudBreakout'], None), (20, 'close', None, 250, None)),
 '눌림·재돌파(중장기)':     (('mix', ['pullbackRebreak', 'pullback'], None), (20, 'close', None, 250, None)),
}
SIMPLE = {
 '옆배열 돌파(단타)': ['5일 +22.5%↑ & 변동성 6.6%↑', '20일 고가 돌파 & 몸통 3%↑'],
 '거래량·가격 회복(단타)': ['거래량 2배↑ & 전일 고가 돌파', '거래량 3배↑ & 윗꼬리 짧은 양봉'],
 '추세 돌파(스윙)': ['20일 고가 첫 돌파', '60일 고가 돌파 & 거래량 1.5배'],
 '주도주 조용한 눌림(스윙)': ['120일 +50%↑ & 고점 -10~-20% & 거래대금 300억↑', '120일 +30%↑ & 60일선 위·20일선 아래'],
 '바닥 형성(스윙)': ['52주 저점 +15% 안 & 20일선 첫 돌파', '저점 상승(20일 저점>60일 저점) & 52주 저점 +30% 안'],
 '224일선·구름대(중장기)': ['224일선 첫 돌파', '224일선 첫 돌파 & 224일선 상승'],
 '눌림·재돌파(중장기)': ['120일 +30%↑ & 고점 -8~-20% & 5일 고가 돌파', '20일선 재돌파 & 60일선 상승'],
}

def load_sig():
    S = {}
    def add(df, col):
        for g, sub in df.groupby(col):
            S.setdefault(g, set()).update(zip(sub['code'], sub['d']))
    for p in glob.glob(HOME + '/menu_sig_*.tsv'):
        df = pd.read_csv(p, sep='\t', dtype={'code': str, 'd': str}); add(df[df['kind'] == 'primary'], 'group')
    for p in glob.glob(HOME + '/legacy_sig_*.tsv') + [HOME + '/qlp_sig.tsv', HOME + '/edge_sig.tsv']:
        add(pd.read_csv(p, sep='\t', dtype={'code': str, 'd': str}), 'scanner')
    df = pd.read_csv(HOME + '/rising_sig.tsv', sep='\t', dtype={'code': str, 'd': str}); add(df[df['kind'] == 'primary'], 'group')
    return S

def simulate(W, siglow, rule):
    sl, mode, tp, H, tr = rule
    O, Hh, L, C = (W[:, :H, i] for i in range(4)); n = len(O)
    p = np.ones(n)  # 진입가 1로 정규화(시가 기준)
    stop = siglow if sl == 'siglow' else np.full(n, 1 - sl / 100)
    ret = np.full(n, np.nan); done = np.zeros(n, bool); pend = np.zeros(n, bool)
    armed = np.zeros(n, bool); mc = np.zeros(n); lastc = np.full(n, np.nan)
    for k in range(H):
        o, h, l, c = O[:, k], Hh[:, k], L[:, k], C[:, k]
        av = ~np.isnan(o)
        x = pend & ~done & av; ret = np.where(x, o - 1, ret); done |= x
        if mode == 'low':
            x = ~done & av & (l <= stop); ret = np.where(x, np.where((k > 0) & (o < stop), o, stop) - 1, ret); done |= x
        if tp:
            t = 1 + tp / 100; x = ~done & av & (h >= t); ret = np.where(x, np.where((k > 0) & (o > t), o, t) - 1, ret); done |= x
        if mode == 'close':
            pend |= ~done & av & (c < stop)
        if tr:
            armed |= av & (h >= 1 + tr[0] / 100); mc = np.where(av, np.maximum(mc, np.nan_to_num(c)), mc)
            pend |= ~done & av & armed & (c < mc * (1 - tr[1] / 100))
        lastc = np.where(av, c, lastc)
    ret = np.where(done, ret, lastc - 1)
    return ret * 100 - COST

def main():
    print({k[0] for k in CODEMAP})
    acc = {}  # (menu, variant) -> list of (year, window, siglow)
    HM = 251
    for f in sorted(glob.glob(DIR + '/*.json')):
        code = os.path.basename(f)[:6]
        try: px = json.load(open(f, encoding='utf-8')).get('px') or []
        except ValueError: continue
        if len(px) < 300: continue
        a = np.array([r[1:6] for r in px], float); o, h, l, c, v = a.T
        if (c <= 0).any() or (o <= 0).any() or (l <= 0).any(): continue
        n = len(c); dates = [r[0] for r in px]; yrs = np.array([int(d[:4]) for d in dates]); di = {d: i for i, d in enumerate(dates)}
        val = sma(c * v, 20); v20p = np.roll(sma(v, 20), 1)
        ok = (np.arange(n) >= 250) & (np.arange(n) < n - 1) & (val >= 3e9) & (c >= 1000)
        r5 = np.full(n, np.nan); r5[5:] = c[5:] / c[:-5] - 1
        r120 = np.full(n, np.nan); r120[120:] = c[120:] / rmin(l, 120)[120:] - 1
        tr_ = np.maximum(h - l, np.maximum(abs(h - np.roll(c, 1)), abs(l - np.roll(c, 1)))); atr = sma(tr_ / c, 20)
        hi20p, hi60p, hi5p = np.roll(rmax(h, 20), 1), np.roll(rmax(h, 60), 1), np.roll(rmax(h, 5), 1)
        m20, m60, m224 = sma(c, 20), sma(c, 60), sma(c, 224); lo250 = rmin(l, 250); hi60 = rmax(h, 60)
        body = (c - o) / o; rngc = np.where(h > l, (c - l) / (h - l), 0)
        dd60 = c / hi60 - 1
        simp = {
         '5일 +22.5%↑ & 변동성 6.6%↑': (r5 >= .225) & (atr >= .066),
         '20일 고가 돌파 & 몸통 3%↑': (c > hi20p) & (body >= .03),
         '거래량 2배↑ & 전일 고가 돌파': (v >= 2 * v20p) & (c > np.roll(h, 1)),
         '거래량 3배↑ & 윗꼬리 짧은 양봉': (v >= 3 * v20p) & (body > 0) & (rngc >= .7),
         '20일 고가 첫 돌파': first(c > hi20p, 10),
         '60일 고가 돌파 & 거래량 1.5배': (c > hi60p) & (v >= 1.5 * v20p),
         '120일 +50%↑ & 고점 -10~-20% & 거래대금 300억↑': (r120 >= .5) & (dd60 <= -.1) & (dd60 >= -.2) & (val >= 3e10),
         '120일 +30%↑ & 60일선 위·20일선 아래': (r120 >= .3) & (c > m60) & (c < m20),
         '52주 저점 +15% 안 & 20일선 첫 돌파': (c <= lo250 * 1.15) & first(c > m20, 5),
         '저점 상승(20일 저점>60일 저점) & 52주 저점 +30% 안': (rmin(l, 20) > rmin(l, 60) * 1.0001) & (c <= lo250 * 1.3) & first(c > m20, 5),
         '224일선 첫 돌파': first(c > m224, 20),
         '224일선 첫 돌파 & 224일선 상승': first(c > m224, 20) & (m224 >= np.roll(m224, 20)),
         '120일 +30%↑ & 고점 -8~-20% & 5일 고가 돌파': (r120 >= .3) & (dd60 <= -.08) & (dd60 >= -.2) & (c > hi5p),
         '20일선 재돌파 & 60일선 상승': first(c > m20, 5) & (m60 > np.roll(m60, 10)),
        }
        pad = np.full(HM, np.nan)
        O_, H_, L_, C_ = (np.concatenate([x, pad]) for x in (o, h, l, c))
        def take(idx, hm):
            idx = idx[ok[idx]]
            if not len(idx): return None
            e = idx + 1; W = np.stack([swv(X, hm)[e] for X in (O_, H_, L_, C_)], -1) / o[e][:, None, None]
            return yrs[idx], W.astype(np.float32), (l[idx] / o[e]).astype(np.float32)
        for menu, ((src, groups, filt), rule) in MENUS.items():
            cur = []
            for g in groups:
                cur.extend(di[d] for d in CODEMAP.get((g, code), ()) if d in di)
            cur = np.array(sorted(set(cur)), int)
            if filt == 'sb' and len(cur): cur = cur[(r5[cur] >= .225) & (atr[cur] >= .066)]
            for var, ix in [('현재', cur)] + [(s, np.nonzero(simp[s])[0]) for s in SIMPLE[menu]]:
                if not len(ix): continue
                if len(ix) > 400 and rule[3] > 100: ix = rng.choice(ix, 400, replace=False)
                t = take(ix, rule[3])
                if t: acc.setdefault((menu, var), []).append(t)
    out = []
    for menu, (_, rule) in MENUS.items():
        for var in ['현재'] + SIMPLE[menu]:
            L = acc.get((menu, var))
            if not L: continue
            y = np.concatenate([a[0] for a in L]); W = np.concatenate([a[1] for a in L]); sl = np.concatenate([a[2] for a in L])
            if len(y) > 150000:
                s = rng.choice(len(y), 150000, replace=False); y, W, sl = y[s], W[s], sl[s]
            r = simulate(W, sl, rule)
            tr, te = r[y <= 2024], r[y >= 2025]
            pos = sum(1 for q in np.unique(y) if r[y == q].mean() > 0)
            w, ls = r[r > 0], r[r <= 0]
            row = dict(menu=menu, var=var, n=int(len(r)), avg=float(r.mean()), win=float((r > 0).mean() * 100), tr=float(tr.mean()), te=float(te.mean()),
                       pos=pos, ny=int(len(np.unique(y))), payoff=float(w.mean() / -ls.mean()) if len(w) and len(ls) else None,
                       years={int(q): round(float(r[y == q].mean()), 2) for q in np.unique(y)})
            out.append(row)
            print('%-16s %-40s n%7d avg%+6.2f win%3.0f 학습%+6.2f 시험%+6.2f %d/%d 손익비%.2f %s' % (menu, var, row['n'], row['avg'], row['win'], row['tr'], row['te'], pos, row['ny'], row['payoff'] or 0, row['years']), flush=True)
    json.dump(out, open('/tmp/simple_vs_current.json', 'w'), ensure_ascii=False)

if __name__ == '__main__':
    S0 = load_sig(); CODEMAP = {}
    for g, pairs in S0.items():
        for cc, d in pairs: CODEMAP.setdefault((g, cc), []).append(d)
    del S0
    main()
