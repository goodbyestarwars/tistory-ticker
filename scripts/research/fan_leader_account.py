# -*- coding: utf-8 -*-
"""부챗살 주도주(fanLeader)를 계좌 하나로 굴렸을 때: 동시 보유 칸 수 제한, 날마다 종가 평가, 연도별 수익·최대 낙폭·연속 손절. 연구 전용(주문 연결 없음).
신호 다음 날 시가 매수, 손절 -8%/최고가 -20%/60거래일(L_S8_TR20). 사용: python fan_leader_account.py <패널 폴더> <d1 폴더>"""
import json, os, sys
import numpy as np
from edge_concepts_lib import Lab

L = Lab(sys.argv[1], sys.argv[2], tvmin=3e9, cost=0.); g = L.g
fan = (g('ma224_ang20') >= 2.5) & (g('ma_tangle') >= .4) & (g('bb_hug_up') >= 3) & (g('bb_pctb') >= .8)
r, b = L.ret('L_S8_TR20'); q = np.where(fan & L.base & ~np.isnan(r))[0]; days = np.zeros(L.didx.max() + 80, int); days[L.didx] = L.date; T = L.didx.max() + 1
rank = np.asarray(g('rs60') if 'rs60' in L.na + L.x2 else g('ret20'), float); by = {}
for k in q: by.setdefault(L.didx[k], []).append(k)
px = {}
def path(s):
    if s not in px:
        p = {int(x[0]): float(x[4]) for x in json.load(open('/home/ubuntu/lab5y/cache/%s.json' % L.codes[s]))['px']}; v = np.array([p.get(int(d), np.nan) for d in days[:T]]); i = np.maximum.accumulate(np.where(np.isfinite(v), np.arange(T), 0)); px[s] = v[i]
    return px[s]
opn = {}
def entry(k):
    s = L.sid[k]
    if s not in opn: opn[s] = {int(x[0]): float(x[1]) for x in json.load(open('/home/ubuntu/lab5y/cache/%s.json' % L.codes[s]))['px']}
    return opn[s].get(int(days[L.didx[k] + 1]), np.nan)
def run(N, cost, order, seed=0, skip=()):
    rng = np.random.default_rng(seed); cash = 1.; pos = []; eq = np.ones(T); tr = []
    for d in range(T):
        c = [k for k in by.get(d - 1, []) if L.sid[k] not in {L.sid[p[0]] for p in pos} and k not in skip]; c = sorted(c, key=lambda k: -np.nan_to_num(rank[k])) if order == 'rank' else list(rng.permutation(c))
        val = cash + sum(p[1] * path(L.sid[p[0]])[d - 1] / p[3] for p in pos)
        for k in c[:max(0, N - len(pos))]:
            w = min(cash, val / N); e = entry(k)
            if w > 1e-9 and e > 0: pos.append((k, w, d - 1 + max(int(b[k]), 1), e)); cash -= w
        # 매수(시가)를 먼저, 매도(장중)를 나중에: 그날 판 자리는 다음 날부터 쓴다.
        for p in [p for p in pos if p[2] <= d]: cash += p[1] * (1 + r[p[0]] - cost); tr.append((r[p[0]] - cost, p[0], d)); pos.remove(p)
        eq[d] = cash + sum(p[1] * path(L.sid[p[0]])[d] / p[3] for p in pos)
    return eq, tr
yr = days[:T] // 10000; ys = np.unique(yr); yend = [np.flatnonzero(yr == y)[-1] for y in ys]
def line(n, eq, tr):
    x = np.array([t[0] for t in tr]); m = c = 0
    for v in x: c = c + 1 if v <= 0 else 0; m = max(m, c)
    a = np.r_[1., eq[yend]]; dd = (eq / np.maximum.accumulate(eq) - 1).min()
    print('%-28s 매매%4d 거래당%+5.2f%% 승%2.0f%% 최종 %.2f배 낙폭%4.0f%% 연속손절 %2d | %s' % (n, len(x), x.mean() * 100, (x > 0).mean() * 100, eq[-1], dd * 100, m, ' '.join('%d:%+.0f%%' % (y, (a[i + 1] / a[i] - 1) * 100) for i, y in enumerate(ys))))
print('기간', days[0], days[T - 1], '신호일', len(by), '신호', len(q))
mo = days[sorted(by)] // 100; am = np.unique(days[:T] // 100); print('신호 있는 달 %d/%d, 연도별 신호일' % (len(np.unique(mo)), len(am)), {int(y): int((mo // 100 == y).sum()) for y in ys})
for N in (3, 5, 10):
    for cost in (.0025, .007): line('%d종목 60일상승순 비용%.2f%%' % (N, cost * 100), *run(N, cost, 'rank'))
    E = [run(N, .007, 'rand', s) for s in range(12)]; f = [e[0][-1] for e in E]; dd = [(e[0] / np.maximum.accumulate(e[0]) - 1).min() for e in E]; print('  무작위로 고르면(12번, 비용0.7%%): 최종 %.2f~%.2f배 가운데 %.2f, 낙폭 가운데 %.0f%%' % (min(f), max(f), np.median(f), np.median(dd) * 100))
eq, tr = run(5, .007, 'rank'); top = sorted(tr, reverse=True)[:5]; print('5종목에서 가장 크게 번 5건:', [(L.names.get(L.codes[L.sid[k]]), int(days[d]), round(x * 100)) for x, k, d in top]); line('  그 5건을 못 샀다면', *run(5, .007, 'rank', skip={k for _, k, _ in top}))
m = L.base; dr = np.zeros(T); sm = {}
for s in np.unique(L.sid[m]): p = path(s); z = np.r_[0, p[1:] / p[:-1] - 1]; z[~np.isfinite(z) | (np.abs(z) > .31)] = np.nan; sm[s] = z
line('(비교)아무 종목 전부 보유', np.cumprod(1 + np.nan_to_num(np.nanmean(np.array(list(sm.values())), 0))), [(0., 0, 0)])
