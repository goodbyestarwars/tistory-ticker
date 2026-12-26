# -*- coding: utf-8 -*-
"""주도주 조용한 눌림(quietLeaderPullback): 매도 기준 비교와 10칸 계좌. 5년 일봉, 비용 0.7%, 다음 날 시가 매수. 연구 전용(주문 연결 없음).
안 끝난 매매는 마지막 종가로 평가한다. 같은 날 같은 업종은 무작위 1종목(운영은 가장 조용한 1종목이라 정확히 같지는 않다).
사용: python quiet_pullback_exit.py <패널 폴더> <d1 폴더> <qlp_sig.tsv>"""
import json, sys
from multiprocessing import Pool
import numpy as np
sys.argv, SIG = sys.argv[:3], sys.argv[3]
import exit_pct_vs_ma as E
L = E.L; COST = E.COST
D = dict(stop=0, cstop=0, take=0, trail=0, ctrail=0, carm=0, ma=0, arm=0, cap=250)
def R(**k): return dict(D, **k)
RULES = {'예전 v3: 종가-10%, +10%뒤 60일선, 250일': R(cstop=.10, ma=60, arm=.10), '실계좌 sw1: 종가-3%, +30%, 10일': R(cstop=.03, take=.30, carm=.08, ctrail=.08, cap=10),
         '부챗살 규칙: -8%, 최고가-20%, 60일': R(stop=.08, trail=.20, cap=60), '-8%, 최고가-20%, 250일': R(stop=.08, trail=.20), '-10%, 최고가-30%, 250일': R(stop=.10, trail=.30),
         '-8%, +20%, 10일': R(stop=.08, take=.20, cap=10), '3일선 이탈 + -8%': R(stop=.08, ma=3), '5일선 이탈 + -8%': R(stop=.08, ma=5), '20일선 이탈 + -8%': R(stop=.08, ma=20), '60일선 이탈 + -8%': R(stop=.08, ma=60),
         '종가-10%, +10%뒤 20일선, 250일': R(cstop=.10, ma=20, arm=.10), '종가-10%, +10%뒤 60일선, 60일': R(cstop=.10, ma=60, arm=.10, cap=60)}
def one(job):
    s, ks = job; b = [x for x in json.load(open('/home/ubuntu/lab5y/cache/%s.json' % L.codes[s]))['px'] if x[1] and x[2] and x[3]]
    d = [int(x[0]) for x in b]; o, h, l, c = ([float(x[j]) for x in b] for j in (1, 2, 3, 4)); cs = np.r_[0, np.cumsum(c)]; n = len(c); pos = {x: i for i, x in enumerate(d)}; out = []
    ma = {m: np.r_[np.full(m - 1, np.nan), (cs[m:] - cs[:-m]) / m] for m in (3, 5, 20, 60)}
    def leave(i, r):
        e = i + 1; p = o[e]; st = p * (1 - r['stop']) if r['stop'] else 0; ct = p * (1 - r['cstop']) if r['cstop'] else 0; pk = p; pc = 0; pend = False; hi = p
        above = bool(r['ma']) and c[i] > ma[r['ma']][i]
        for k in range(e, n):
            if k > e and abs(o[k] / c[k - 1] - 1) > .305: return None
            if pend and o[k] < ct: return k, o[k], 1
            pend = False
            if l[k] <= st: return k, min(o[k], st), 1
            if r['take'] and h[k] >= p * (1 + r['take']): return k, max(o[k], p * (1 + r['take'])), 1
            pk = max(pk, h[k]); pc = max(pc, c[k])
            if r['trail']: st = max(st, pk * (1 - r['trail']))
            if r['ctrail'] and pk >= p * (1 + r['carm']): ct = max(ct, pc * (1 - r['ctrail']))
            if r['ma']:
                m = ma[r['ma']][k]
                if c[k] >= m: above = True
                elif (above or r['arm']) and pk >= p * (1 + r['arm']): return (k + 1, o[k + 1], 1) if k + 1 < n else (k, c[k], 0)
            if ct and c[k] <= ct: pend = True
            if k - e + 1 >= r['cap']: return k, c[k], 1
        return n - 1, c[-1], 0
    for k in ks:
        i = pos.get(int(L.date[k]))
        if i is None or i + 1 >= n: continue
        for rn, r in RULES.items():
            q = leave(i, r)
            if q: out.append(('조용', '시가', rn, k, d[i + 1], d[q[0]], q[1] / o[i + 1] - 1 - COST, q[2]))
    return out
def acc(a):
    tr, s, N = a; E.rank = np.random.default_rng(s).random(len(E.rank)); return E.account(tr, N)[:2]
if __name__ == '__main__':
    look = {(L.codes[L.sid[k]], int(L.date[k])): int(k) for k in np.where(L.base)[0]}; sg = [x.split('\t') for x in open(SIG).read().splitlines()[1:]]; K = [look[c, int(d)] for c, d, _ in sg if (c, int(d)) in look]
    kp = json.load(open('/home/ubuntu/lab5y/kospi_naver.json'))['rows']; kd = [int(str(r['date']).replace('-', '')) for r in kp]; kc = np.array([float(r['close']) for r in kp])
    up = {kd[i] for i in range(59, len(kd)) if kc[i] >= kc[i - 59:i + 1].mean()}; print('KOSPI', kd[0], kd[-1]); K = [k for k in K if int(L.date[k]) in up]  # 운영과 같은 관문: KOSPI 60일선 위인 날만
    rng = np.random.default_rng(1); K = list(rng.permutation(K)); seen, U = set(), []
    for k in K:
        q = (int(L.didx[k]), E.ind[L.sid[k]])
        if q[1] == '기타' or q not in seen: seen.add(q); U.append(int(k))
    print('신호 %d, 자료에 있음 %d, 업종당 1종목 뒤 %d, %d~%d' % (len(sg), len(K), len(U), min(L.date[U]), max(L.date[U])))
    jobs = {}
    for k in U: jobs.setdefault(int(L.sid[k]), []).append(k)
    G = {}
    with Pool(3) as p:
        for o in p.imap_unordered(one, jobs.items(), 8):
            for t in o: G.setdefault(t[2], []).append(t)
        for rn in RULES:
            tr = sorted(G[rn], key=lambda t: (t[4], t[3])); end = {}; keep = []
            for t in tr:
                if t[4] > end.get(L.sid[t[3]], 0): keep.append(t); end[L.sid[t[3]]] = t[5]
            x = np.array([t[6] for t in keep]); y = np.array([t[4] // 10000 for t in keep]); W = x > 0; hd = np.searchsorted(E.days, [t[5] for t in keep]) - np.searchsorted(E.days, [t[4] for t in keep]) + 1
            z = {N: np.array(p.map(acc, [(tr, s, N) for s in range(6)])) for N in (1, 10)}
            print('%-34s %4d건 %+6.2f%% 승%2.0f%% %+5.1f/%5.1f PF%.2f | %s | %3.0f일 안끝남%2d | 10칸 %.2f배(%.1f~%.1f) 낙폭%3.0f%% | 1칸 %.1f~%.1f배 낙폭%3.0f%%' % (rn, len(x), x.mean() * 100, W.mean() * 100, x[W].mean() * 100, x[~W].mean() * 100, x[W].sum() / -x[~W].sum(), ' '.join('%+.1f' % (x[y == q].mean() * 100) for q in np.unique(y)), hd.mean(), sum(1 - t[7] for t in keep),
                  np.median(z[10][:, 0]), z[10][:, 0].min(), z[10][:, 0].max(), np.median(z[10][:, 1]) * 100, z[1][:, 0].min(), z[1][:, 0].max(), np.median(z[1][:, 1]) * 100), flush=True)
