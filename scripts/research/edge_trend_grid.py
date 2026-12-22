# -*- coding: utf-8 -*-
"""중장기 단순 규칙의 '고원' 확인: 임계값을 흔들어도 성과가 유지되는가. 독립 매매(중복 보유 금지), 비용 0.25%. 연구 전용."""
import json, re, sys, itertools
import numpy as np
from edge_concepts_lib import Lab
L = Lab(sys.argv[1], sys.argv[2]); g = L.g; yr = L.yr
a224, a448, dd, ov, hug, pb, br, m20, ang, atr = (g(n) for n in ('ma224_dist', 'ma448_dist', 'dd250', 'ovh20', 'bb_hug_up', 'bb_pctb', 'mkt_breadth60', 'mkt_ret20', 'ma224_ang20', 'atr_pct'))
def line(n, m, ex):
    ix, r = L.trades(m, ex); w = r[ix]
    if len(ix) < 50: return
    y = [r[ix[yr[ix] == Y]].mean() * 100 if (yr[ix] == Y).sum() >= 5 else np.nan for Y in range(2021, 2027)]
    print('%-46s %-10s n=%4d(%3d종목) 평균%5.2f 승%2.0f +%.0f/%.0f PF%.2f | %s' % (n, ex, len(ix), len(np.unique(L.sid[ix])), w.mean() * 100, (w > 0).mean() * 100, w[w > 0].mean() * 100, w[w <= 0].mean() * 100, w[w > 0].sum() / -w[w <= 0].sum(), ' '.join('%5.1f' % v for v in y)))
print('열: 21 22 23 24 | 25 26 (뒤 두 해가 확인용)')
A = np.ones(len(yr), bool)
for k in (3, 4, 5, 6, 7, 8): line('224일선 +%d ATR 이상' % k, a224 >= k, 'L_S8_TR20')
for k in (4, 6, 8): line('448일선 +%d ATR 이상' % k, a448 >= k, 'L_S8_TR20')
for k, d in itertools.product((5, 6, 7), (-.05, -.10, -.20)): line('224 +%dATR & 52주고점 %d%%이내' % (k, -d * 100), (a224 >= k) & (dd >= d), 'L_S8_TR20')
for k in (5, 6, 7): line('224 +%dATR & 볼린저상단(%%b.8)' % k, (a224 >= k) & (pb >= .8), 'L_S8_TR20')
for k in (5, 6, 7): line('224 +%dATR & 위 매물대<3%%' % k, (a224 >= k) & (ov <= .03), 'L_S8_TR20')
for q in (.03, .04, .05): line('224 +6ATR & 변동폭%%≤%.0f%%' % (q * 100), (a224 >= 6) & (atr <= q), 'L_S8_TR20')
b = (a224 >= 6) & (dd >= -.10)
for n, m in (('시장 60일선 위 종목≥30%', br >= .3), ('≥40%', br >= .4), ('≥50%', br >= .5), ('시장20일수익≥0', m20 >= 0), ('시장20일수익≥-3%', m20 >= -.03)): line('기본 & ' + n, b & m, 'L_S8_TR20')
for e in [e for e in L.ex if e.startswith('L_')]: line('기본(224+6ATR·고점10%내)', b, e)
