# -*- coding: utf-8 -*-
"""스윙·단타 '업종 동반 급락 반등' 임계값 흔들기. 독립 매매·비용 0.25%. 사건(연속된 신호일 묶음, 5거래일 이내면 한 사건) 단위로도 채점해 며칠의 쏠림을 드러낸다. 연구 전용."""
import sys
import numpy as np
from edge_concepts_lib import Lab
L = Lab(sys.argv[1], sys.argv[2]); g = L.g; yr = L.yr
rsi, r5, s5, s20, vs, ovh, op, r1, m1, m5, tv, dd, a224, d224, tang = (g(n) for n in ('rsi14', 'ret5', 'sec_r5', 'sec_r20', 'vs_sec5', 'ovh20', 'op_pos', 'ret1', 'mkt_ret1', 'mkt_ret5' if 'mkt_ret5' in L.na else 'mkt_ret1', 'tv20_eok', 'dd120', 'ma224_ang20', 'ma224_dist', 'ma_tangle'))
def line(n, m, ex, close=False):
    ix, r = L.trades(m, ex, close); w = r[ix]
    if len(ix) < 60: print('%-34s 표본 %d' % (n, len(ix))); return
    ud, iv = np.unique(L.didx[ix], return_inverse=True); ev = np.r_[0, np.cumsum(np.diff(ud) > 5)][iv]; em = np.bincount(ev, w) / np.bincount(ev); ey = np.array([yr[ix][ev == i][0] for i in range(len(em))])
    y = [r[ix[yr[ix] == Y]].mean() * 100 if (yr[ix] == Y).sum() >= 8 else np.nan for Y in range(2021, 2027)]
    print('%-34s %s%-9s n=%5d 일%4d 평균%5.2f 승%2.0f +%.0f/%.0f PF%.2f | %s || 사건%3d 평균%5.2f 플러스%2.0f%% t%.1f 일평균%5.2f' % (n, '종' if close else '시', ex, len(ix), len(ud), w.mean() * 100, (w > 0).mean() * 100, w[w > 0].mean() * 100, w[w <= 0].mean() * 100, w[w > 0].sum() / -w[w <= 0].sum(), ' '.join('%4.1f' % v for v in y), len(em), em.mean() * 100, (em > 0).mean() * 100, em.mean() / em.std() * len(em) ** .5, (np.bincount(iv, w) / np.bincount(iv)).mean() * 100))
if __name__ == '__main__':
    for ex in ('D_S8_T20', 'W_S5_T20', 'W_S8_T20'):
        print('##', ex)
        for a in (-.04, -.06, -.08, -.10, -.12): line('업종5일<=%.0f%% & RSI<=36' % (a * 100), (s5 <= a) & (rsi <= 36.25), ex)
        for q in (30, 36.25, 42, 50): line('업종5일<=-8%% & RSI<=%.0f' % q, (s5 <= -.08) & (rsi <= q), ex)
        for q in (-.08, -.128, -.16): line('업종-8%% & 5일<=%.0f%%' % (q * 100), (s5 <= -.08) & (r5 <= q), ex)
        B = (s5 <= -.08) & (rsi <= 36.25)
        line(' 기본 종가진입', B, ex, True); line(' +영업흑자', B & (op == 1), ex); line(' +매물대<=12%', B & (ovh <= .12), ex); line(' +거래대금100억', B & (tv >= 2), ex); line(' +당일시장-2%↓', B & (m1 <= -.02), ex); line(' +당일시장>-2%', B & (m1 > -.02), ex); line(' +업종보다덜빠짐', B & (vs > 0), ex); line(' +업종보다더빠짐', B & (vs < -.05), ex); line(' +224상승', B & (a224 > 0), ex)
        print('-- 강세: 매물대 없음·224 위')
        for q in (4, 6, 8): line('224이격>=%dATR & 매물대<=2%% & 부챗살.3' % q, (d224 >= q) & (g('ovh10') <= .023) & (tang >= .3), ex)
