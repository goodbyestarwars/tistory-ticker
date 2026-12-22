# -*- coding: utf-8 -*-
"""스윙·단타 '추세가 곧 돌아설 종목': 낙폭과대 뼈대에 사용자 재료(전환·대칭·거래량·재무·매물대·시장)를 하나씩 얹어 본다. 독립 매매, 비용 0.25%.
하루 쏠림을 막기 위해 '날짜 동일가중' 평균도 함께 낸다. 연구 전용."""
import sys
import numpy as np
from edge_concepts_lib import Lab
L = Lab(sys.argv[1], sys.argv[2]); g = L.g; yr = L.yr
def line(n, m, ex, close=False):
    ix, r = L.trades(m, ex, close); w = r[ix]
    if len(ix) < 60: print('%-30s 표본 %d' % (n, len(ix))); return
    ud, iv = np.unique(L.didx[ix], return_inverse=True); dm = np.bincount(iv, w) / np.bincount(iv); dy = np.array([yr[ix][iv == i][0] for i in range(len(ud))])
    y = [r[ix[yr[ix] == Y]].mean() * 100 if (yr[ix] == Y).sum() >= 8 else np.nan for Y in range(2021, 2027)]; z = [dm[dy == Y].mean() * 100 if (dy == Y).sum() >= 5 else np.nan for Y in range(2021, 2027)]
    print('%-30s %s%-9s n=%5d 일수%4d 평균%5.2f 승%2.0f +%.0f/%.0f PF%.2f | %s || 날짜가중 %.2f | %s' % (n, '종' if close else '시', ex, len(ix), len(ud), w.mean() * 100, (w > 0).mean() * 100, w[w > 0].mean() * 100, w[w <= 0].mean() * 100, w[w > 0].sum() / -w[w <= 0].sum(), ' '.join('%4.1f' % v for v in y), dm.mean() * 100, ' '.join('%4.1f' % v for v in z)))
rsi, r5, r1, clv, vr, op, sup, ma60, m1, ang40, ovh10, up, zz, bd, sym, lw, tvv, dd, ma224, br5, vsec, gapu = (g(n) for n in ('rsi14', 'ret5', 'ret1', 'clv', 'vol_ratio20', 'op_pos', 'ma112_dist', 'ma60_dist', 'mkt_ret1', 'reg40_ang', 'ovh10', 'up_streak', 'ma5_turn', 'bull_div', 'sym_time', 'lower_wick', 'tv20_eok', 'dd120', 'ma224_ang20', 'mkt_breadth20', 'vs_sec5', 'gap_above'))
O = (rsi <= 36.25) & (r5 <= -.1277)
for ex, t in (('D_S8_T20', '단타 3일'), ('W_S8_T20', '스윙 10일'), ('W_S5_T20', '스윙 10일')):
    print('##', t, ex)
    line('낙폭과대(기준)', O, ex); line('낙폭과대', O, ex, True)
    line('더 깊게 5일-20%', O & (r5 <= -.20), ex); line('RSI≤28', O & (rsi <= 28), ex)
    line('시장도 급락한 날(-2%↓)', O & (m1 <= -.02), ex); line('시장 멀쩡(-0.5%↑)', O & (m1 > -.005), ex)
    line('시장 폭 바닥(20일선위<20%)', O & (br5 < .2), ex); line('시장 폭 정상(≥35%)', O & (br5 >= .35), ex)
    line('오늘 양봉 전환', O & (r1 > 0), ex); line('오늘도 급락(-5%↓)', O & (r1 <= -.05), ex); line('아래꼬리/고가마감', O & (clv >= .6), ex)
    line('거래량 폭발(20일2배+)', O & (vr >= 2), ex); line('거래량 조용(1배↓)', O & (vr <= 1), ex)
    line('112일선 -6ATR 이하', O & (sup <= -6), ex); line('40일 하락각도 급함', O & (ang40 <= np.nanquantile(ang40, .05)), ex)
    line('바로 위 매물대 적음', O & (ovh10 <= .10), ex); line('영업흑자', O & (op == 1), ex); line('영업적자', O & (op == 0), ex)
    line('기간대칭 .7~1.4', O & (sym >= .0) & (sym <= .3), ex); line('업종보다 많이 빠짐', O & (vsec <= -.10), ex); line('업종과 같이 빠짐', O & (vsec > -.05), ex)
    line('거래대금 100억+', O & (tvv >= 2), ex); line('224일선 상승 중', O & (ma224 > 1), ex)
