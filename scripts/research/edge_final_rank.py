# -*- coding: utf-8 -*-
"""확정 후보 3종: 운영 조건(거래대금 30억+·업종 '기타' 제외·업종 5종목 이상)으로 다시 채점하고, 같은 날 후보가 많을 때 무엇부터 볼지 순위 기준을 고른다.
순위는 2021~24로 고르고 2025~26으로 확인. 하루 상위 N개를 그대로 샀을 때의 평균(비용 0.25%). 연구 전용."""
import json, sys
import numpy as np
from edge_concepts_lib import Lab
L = Lab(sys.argv[1], sys.argv[2], tvmin=3e9); g = L.g; w = json.load(open('/home/ubuntu/lab5y/wics.json')); ind = np.array([(w.get(c) or {}).get('industry') or '기타' for c in L.codes])
u, ii = np.unique(ind, return_inverse=True); key = L.didx.astype(np.int64) * len(u) + ii[L.sid]; cnt = np.bincount(key)[key]; known = (ind != '기타')[L.sid] & (cnt >= 5)
s5, rsi, ovh = g('sec_r5'), g('rsi14'), g('ovh20'); fan = (g('ma224_ang20') >= 2.5) & (g('ma_tangle') >= .4) & (g('bb_hug_up') >= 3) & (g('bb_pctb') >= .8)
S = {'단타 업종급락 -10%': ((s5 <= -.10) & (rsi <= 36.25) & known, 'D_S8_T20'), '스윙 업종급락 -8%·매물대없음': ((s5 <= -.08) & (rsi <= 36.25) & (ovh <= .12) & known, 'W_S8_T20'), '스윙 -10%·매물대없음': ((s5 <= -.10) & (rsi <= 36.25) & (ovh <= .12) & known, 'W_S8_T20'), '중장기 부챗살': (fan, 'L_S8_TR20')}
K = ['sec_r5', 'ret5', 'rsi14', 'ovh20', 'tv20_eok', 'op_pos', 'vs_sec5', 'atr_pct', 'dd120', 'dd250', 'ma224_dist', 'ma224_ang20', 'ma_tangle', 'ma112_dist', 'vol_ratio20', 'ret1', 'clv', 'ret20', 'rs60', 'res_down60', 'bb_pctb', 'sup10']
K = [k for k in K if k in L.na or k in L.x2]
for n, (m, ex) in S.items():
    ix, r = L.trades(m, ex); a = r[ix]; Y = L.yr[ix]
    print('## %s %s 독립매매 n=%d 평균 %.2f 승%2.0f +%.1f/%.1f PF%.2f | %s | 동시겹침 단타∩ %d' % (n, ex, len(ix), a.mean() * 100, (a > 0).mean() * 100, a[a > 0].mean() * 100, a[a <= 0].mean() * 100, a[a > 0].sum() / -a[a <= 0].sum(), ' '.join('%5.1f' % (a[Y == y].mean() * 100) if (Y == y).sum() > 4 else ' - ' for y in range(2021, 2027)), 0))
    q = np.where(m & L.base & ~np.isnan(r))[0]; d = L.didx[q]; print('   신호일 %d, 하루 후보 중앙 %d 최대 %d' % (len(np.unique(d)), np.median(np.unique(d, return_counts=True)[1]), np.unique(d, return_counts=True)[1].max())); out = []
    for k in K:
        v = np.nan_to_num(np.asarray(g(k)[q], float), nan=0)
        for sg in (1, -1):
            o = np.lexsort((sg * v, d)); dd = d[o]; st = np.r_[0, np.where(np.diff(dd))[0] + 1]; pos = np.arange(len(o)) - np.repeat(st, np.diff(np.r_[st, len(o)])); res = []
            for N in (5, 10):
                z = q[o[pos < N]]; e = L.yr[z] <= 2024; res += [r[z[e]].mean() * 100, r[z[~e]].mean() * 100]
            out.append((min(res[0], res[2]), '%s %s' % (k, '낮은순' if sg == 1 else '높은순'), res))
    e = L.yr[q] <= 2024; print('   전체 평균 21~24 %.2f / 25~26 %.2f' % (r[q[e]].mean() * 100, r[q[~e]].mean() * 100))
    for o in sorted(out, key=lambda z: -z[0])[:7]: print('   %-20s 상위5 %.2f→%.2f  상위10 %.2f→%.2f' % ((o[1],) + tuple(o[2])))
