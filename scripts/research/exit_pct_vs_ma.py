# -*- coding: utf-8 -*-
"""매도·매수 기준 비교: % 대 이평선 이탈. 3개 검색기 신호, 5년 일봉, 비용 0.7%. 연구 전용(주문 연결 없음).
이평선 이탈 = 매수 뒤 한 번이라도 종가가 이평선 위였다가 종가가 아래로 내려온 날. 매도는 다음 날 시가('종가'라고 적은 것은 그날 종가).
사용: python exit_pct_vs_ma.py <패널 폴더> <d1 폴더>"""
import json, sys
from multiprocessing import Pool
import numpy as np
from edge_concepts_lib import Lab
COST = .007
L = Lab(sys.argv[1], sys.argv[2], tvmin=3e9); g = L.g
w = json.load(open('/home/ubuntu/lab5y/wics.json')); ind = np.array([(w.get(c) or {}).get('industry') or '기타' for c in L.codes])
u, ii = np.unique(ind, return_inverse=True); key = L.didx.astype(np.int64) * len(u) + ii[L.sid]; known = (ind != '기타')[L.sid] & (np.bincount(key)[key] >= 5)
sec = (g('sec_r5') <= -.10) & (g('rsi14') <= 36.25) & known
S = {'부챗살': ((g('ma224_ang20') >= 2.5) & (g('ma_tangle') >= .4) & (g('bb_hug_up') >= 3) & (g('bb_pctb') >= .8), 60),
     '업종급락반등': (sec, 3), '급락전환': (sec & (g('ovh20') <= .12), 10)}
rank = np.nan_to_num(np.asarray(g('rs60') if 'rs60' in L.na + L.x2 else g('ret20'), float)); T = int(L.didx.max()) + 1
days = np.zeros(T, int); days[L.didx] = L.date
def R(stop=.08, take=0, trail=0, ma=0, at='open', cap=60, arm=0): return dict(stop=stop, take=take, trail=trail, ma=ma, at=at, cap=cap, arm=arm)
def rules(n, cap):
    base = R(trail=.2) if n == '부챗살' else R(take=.2, cap=cap); o = {'현재 % 규칙': base}
    for m in (3, 5, 10, 20, 60): o['%d일선 이탈만' % m] = R(stop=0, ma=m); o['%d일선 이탈 + 손절-8%%' % m] = R(ma=m)
    for m in (3, 5): o['%d일선 이탈 그날 종가 + 손절-8%%' % m] = R(ma=m, at='close')
    for m in (5, 20, 60): o['현재 %% + %d일선 이탈' % m] = dict(base, ma=m)
    for m in (5, 10, 20, 60): o['손절-8%%, +10%% 넘긴 뒤 %d일선 이탈' % m] = R(ma=m, arm=.1)
    if n == '부챗살':
        for s, t in ((.05, .2), (.10, .2), (.08, .1), (.08, .15), (.08, .3)): o['손절-%d%% 최고가-%d%%' % (s * 100, t * 100)] = R(stop=s, trail=t)
    return o
BUY = {'다음 날 시가': None, '5일선 닿으면(5일 안)': ('touch', 5), '20일선 닿으면(20일 안)': ('touch', 20), '-3% 내려오면(5일 안)': ('dip', .03), '-5% 내려오면(5일 안)': ('dip', .05)}
def one(job):
    """한 종목의 모든 신호 × 규칙. (검색기, 매수, 규칙, 신호k, 매수일, 매도일, 수익)"""
    s, ks = job; b = [x for x in json.load(open('/home/ubuntu/lab5y/cache/%s.json' % L.codes[s]))['px'] if x[1] and x[2] and x[3]]
    d = np.array([int(x[0]) for x in b]); o, h, l, c = (np.array([float(x[j]) for x in b]) for j in (1, 2, 3, 4)); cs = np.r_[0, np.cumsum(c)]; n = len(c)
    ma = {m: np.r_[np.full(m - 1, np.nan), (cs[m:] - cs[:-m]) / m] for m in (3, 5, 10, 20, 60)}; pos = {int(x): i for i, x in enumerate(d)}; out = []
    def enter(i, how):
        if how is None: return (i + 1, o[i + 1]) if i + 1 < n else None
        for k in range(i + 1, min(n, i + 1 + (20 if how == ('touch', 20) else 5))):
            lv = ma[how[1]][k - 1] if how[0] == 'touch' else c[i] * (1 - how[1])  # 전날까지 아는 가격에 걸어 둔 지정가
            if l[k] <= lv: return k, min(o[k], lv)
    def leave(i, e, p, r):
        st = p * (1 - r['stop']) if r['stop'] else 0; tk = p * (1 + r['take']) if r['take'] else 1e18; pk = p; above = bool(r['ma']) and c[i] > ma[r['ma']][i]; armed = not r['arm']
        for k in range(e, n):
            if k > e and abs(o[k] / c[k - 1] - 1) > .305: return None
            if l[k] <= st: return k, min(o[k], st) if k > e else st
            if h[k] >= tk: return k, max(o[k], tk) if k > e else tk
            pk = max(pk, h[k]); armed = armed or h[k] >= p * (1 + r['arm'])
            if r['trail']: st = max(st, pk * (1 - r['trail']))
            if r['ma']:
                m = ma[r['ma']][k]
                if c[k] >= m: above = True
                elif above and armed:
                    if r['at'] == 'close': return k, c[k]
                    return (k + 1, o[k + 1]) if k + 1 < n else None
            if k - e + 1 >= r['cap']: return k, c[k]
    for name, k in ks:
        i = pos.get(int(L.date[k]))
        if i is None: continue
        rs = rules(name, S[name][1])
        for bn, how in BUY.items():
            z = enter(i, how)
            if not z: continue
            for rn, r in (rs.items() if how is None else [('현재 % 규칙', rs['현재 % 규칙'])]):
                q = leave(i, z[0], z[1], r)
                if q: out.append((name, bn, rn, int(k), int(d[z[0]]), int(d[q[0]]), q[1] / z[1] - 1 - COST))
    return out
def account(tr, N=10):
    """매수(시가) 먼저, 매도 나중. 평가는 진입~청산 직선이 아니라 확정 손익 기준이 아니므로 종가로 다시 매긴다."""
    by = {}
    for t in tr: by.setdefault(t[4], []).append(t)
    cash, pos, eq, n = 1., [], [], 0
    for x in days[days > 0]:
        x = int(x); held = {L.sid[p[0][3]] for p in pos}; val = cash + sum(p[1] * mark(p[0], x, False) for p in pos)
        for t in sorted(by.get(x, []), key=lambda t: -rank[t[3]]):
            if len(pos) >= N: break
            if L.sid[t[3]] in held: continue
            a = min(cash, val / N); cash -= a; pos.append((t, a)); held.add(L.sid[t[3]]); n += 1
        for p in [p for p in pos if p[0][5] <= x]: cash += p[1] * (1 + p[0][6]); pos.remove(p)
        eq.append(cash + sum(p[1] * mark(p[0], x, True) for p in pos))
    eq = np.array(eq); return eq[-1], (eq / np.maximum.accumulate(eq) - 1).min(), n
px = {}
def mark(t, x, today):
    s = L.sid[t[3]]
    if s not in px:
        b = [y for y in json.load(open('/home/ubuntu/lab5y/cache/%s.json' % L.codes[s]))['px'] if y[1] and y[2] and y[3]]; px[s] = (np.array([int(y[0]) for y in b]), np.array([float(y[1]) for y in b]), np.array([float(y[4]) for y in b]))
    d, o, c = px[s]; j = np.searchsorted(d, x, 'right' if today else 'left') - 1; e = np.searchsorted(d, t[4]); return c[j] / o[e] if j >= e else 1.
if __name__ == '__main__':
    jobs = {}
    for nm, (m, _) in S.items():
        for k in np.where(m & L.base)[0]: jobs.setdefault(int(L.sid[k]), []).append((nm, int(k)))
    with Pool(3) as p: A = [t for o in p.imap_unordered(one, jobs.items(), 8) for t in o]
    G = {}
    for t in A: G.setdefault(t[:3], []).append(t)
    for nm in S:
        print('\n## %s  (건수·평균·승률·이길때/질때·손익비 | 21~24 / 25~26 | 보유일)' % nm)
        for (a, bn, rn), tr in G.items():
            if a != nm: continue
            tr.sort(key=lambda t: (t[4], t[3])); end = {}; keep = []
            for t in tr:
                s = L.sid[t[3]]
                if t[4] > end.get(s, 0): keep.append(t); end[s] = t[5]
            x = np.array([t[6] for t in keep]); y = np.array([t[4] // 10000 for t in keep]); di = np.searchsorted(days, [t[4] for t in keep]); hd = np.searchsorted(days, [t[5] for t in keep]) - di + 1; W = x > 0
            mo = np.array([t[4] // 100 for t in keep]); um, iv = np.unique(mo, return_inverse=True); mm = np.bincount(iv, x) / np.bincount(iv)
            tail = ' | 10칸 %.2f배 낙폭%3.0f%% %d건' % (lambda z: (z[0], z[1] * 100, z[2]))(account(tr)) if nm == '부챗살' else ''
            print('%-18s %-28s %5d %+5.2f%% 승%2.0f%% %+5.1f/%5.1f PF%.2f | %+5.2f / %+5.2f | %4.1f일%s' % ('' if BUY[bn] is None else '매수:' + bn, rn, len(x), x.mean() * 100, W.mean() * 100, x[W].mean() * 100, x[~W].mean() * 100, x[W].sum() / -x[~W].sum(), x[y <= 2024].mean() * 100, x[y > 2024].mean() * 100, hd.mean(), tail))
