# -*- coding: utf-8 -*-
"""바닥 반전을 실제 주문 엔진 방식(칸 수·추격 금지·14시 이후 매도 지연·하락장 차단)으로 바꿨을 때 성적 차이. 연구 전용.
python bottom_turn_live_gap.py <market_cap_cache.json> <신호 파일...>"""
import numpy as np
import bottom_turn_eval as E
BASE = E.sim; big = [s for s in E.S if s['cap'] >= 3000]; R = (.2, .2, 10, 0)
deep = lambda s: s['ma']                                     # 운영 목록 순서: 60일선에서 먼 종목 먼저
gap = lambda s: E.PX[s['code']][1][s['i'] + 1, 0] / E.PX[s['code']][1][s['i'], 3] - 1
def live(delay):
    """엔진: 최대 보유는 확정봉 10개를 채운 다음 날 시가. delay=True면 손절·익절도 모두 다음 날 시가(14시 뒤 도달을 최악으로 가정)."""
    def f(s, stop, take, days, ma):
        a = E.PX[s['code']][1]; i = s['i']; e = a[i + 1, 0]; nx = lambda j: (a[j + 1, 0] / e - 1 - E.C, j + 1) if j + 1 < len(a) and a[j + 1, 0] > 0 else None
        for j in range(i + 1, min(i + 1 + days, len(a))):
            o, h, l, c = a[j]
            if o > 0 and j > i + 1 and (o <= e * (1 - stop) or o >= e * (1 + take)): return o / e - 1 - E.C, j
            if l > 0 and l <= e * (1 - stop): return nx(j) if delay else (-stop - E.C, j)
            if h >= e * (1 + take): return nx(j) if delay else (take - E.C, j)
        return nx(i + days) if i + days < len(a) else None
    return f
def show(name, sel, slots=10):
    T = E.run(sel, R); r = np.array([x[1] for x in T]) * 100; A = E.acct(sel, R, deep, slots)
    print('%-34s %3d건 평균 %+.1f 승 %.0f%% 최악 %.0f | %2d칸 %.2f배 낙폭 %.0f%% %d건 1회 %+.1f' % (name, len(r), r.mean(), (r > 0).mean() * 100, r.min(), slots, A[0], A[1], A[2], A[3]), flush=True)
print('신호', len(big))
for n in (10, 5, 3, 2, 1): show('연구 규칙', big, n)
g = np.array([gap(s) for s in big]) * 100; print('시가 갭 % 분위', np.percentile(g, (10, 25, 50, 75, 90)).round(1))
for lim in (.02, .05, .10): show('갭 %d%% 이상 안 삼' % (lim * 100), [s for s in big if gap(s) < lim])
show('갭 2% 이상만', [s for s in big if gap(s) >= .02])
for d, nm in ((False, '엔진 매도: 만기 다음날 시가'), (True, '엔진 매도: 전부 다음날 시가(최악)')):
    E.sim = live(d)
    for n in (10, 1): show(nm, big, n)
    show(nm + ' 갭2%', [s for s in big if gap(s) < .02])
E.sim = BASE
print('코스피 행 예', E.kp[-1])
nxt = lambda s: E.kr[E.KI[s['date']] + 1] * 100 if s['date'] in E.KI and E.KI[s['date']] + 1 < len(E.kr) else 0
for t in (-1.5, -2.5): show('매수일 코스피 종가 %.1f%% 이하만' % t, [s for s in big if nxt(s) <= t]) if sum(nxt(s) <= t for s in big) > 4 else print(t, sum(nxt(s) <= t for s in big))
show('매수일 코스피 -1.5% 넘게 안 빠진 날', [s for s in big if nxt(s) > -1.5])
