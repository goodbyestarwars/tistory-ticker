# -*- coding: utf-8 -*-
"""중장기 '부챗살 주도주' 규칙 고원 확인. 독립 매매, 비용 0.25%. 연구 전용."""
import sys, itertools
import numpy as np
from edge_concepts_lib import Lab
L = Lab(sys.argv[1], sys.argv[2]); g = L.g; yr = L.yr
ang, fan, hug, pb, dd, ov, br, m20, atr, w60, al = (g(n) for n in ('ma224_ang20', 'ma_tangle', 'bb_hug_up', 'bb_pctb', 'dd250', 'ovh20', 'mkt_breadth60', 'mkt_ret20', 'atr_pct', 'box60_width', 'ma_align'))
def line(n, m, ex='L_S8_TR20'):
    ix, r = L.trades(m, ex); w = r[ix]
    if len(ix) < 40: print(n, '표본', len(ix)); return
    y = [r[ix[yr[ix] == Y]].mean() * 100 if (yr[ix] == Y).sum() >= 5 else np.nan for Y in range(2021, 2027)]
    ud, iv = np.unique(L.date[ix] // 100, return_inverse=True); mm = np.bincount(iv, w) / np.bincount(iv)
    print('%-44s %-10s n=%4d(%3d종목) 평균%5.2f 승%2.0f +%.0f/%.0f PF%.2f 월t%.1f | %s' % (n, ex, len(ix), len(np.unique(L.sid[ix])), w.mean() * 100, (w > 0).mean() * 100, w[w > 0].mean() * 100, w[w <= 0].mean() * 100, w[w > 0].sum() / -w[w <= 0].sum(), mm.mean() / mm.std() * len(mm) ** .5, ' '.join('%5.1f' % v for v in y)))
print('열: 21 22 23 24 | 25 26')
for a, f in itertools.product((1.5, 2.0, 2.5, 3.0), (.2, .3, .4, .5, .7)): line('224각도≥%.1f 부챗살≥%.0f%% 상단타기3+ %%b.8' % (a, f * 100), (ang >= a) & (fan >= f) & (hug >= 3) & (pb >= .8))
B = (ang >= 2.5) & (fan >= .4)
print('-- 재료 빼보기(각도2.5·부챗살40% 고정)')
line('재료 없음', B); line('+%b≥.8', B & (pb >= .8)); line('+상단타기≥3', B & (hug >= 3)); line('+상단타기≥5', B & (hug >= 5)); line('+52주고점10%내', B & (dd >= -.1)); line('+매물대<3%', B & (ov <= .03)); line('부챗살만 40%', fan >= .4); line('부챗살 40%·정배열4', (fan >= .4) & (al == 4))
F = B & (hug >= 3) & (pb >= .8)
print('-- 시장 관문'); line('시장20일≥0', F & (m20 >= 0)); line('시장20일≥-3%', F & (m20 >= -.03)); line('60일선위≥30%', F & (br >= .3)); line('60일선위<30%', F & (br < .3))
print('-- 변동폭'); line('ATR≤5%', F & (atr <= .05)); line('ATR 5~8%', F & (atr > .05) & (atr <= .08)); line('ATR>8%', F & (atr > .08))
print('-- 청산')
for e in [e for e in L.ex if e.startswith('L_') or e in ('W_S5_T20', 'W_S5_H10', 'W_S8_T20', 'W_S3_H10', 'D_S5_H3')]: line('기본', F, e)
