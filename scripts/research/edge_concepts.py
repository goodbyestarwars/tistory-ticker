# -*- coding: utf-8 -*-
"""사용자가 보는 지표 하나하나를 그대로 규칙으로 옮겨 독립 매매로 채점하고, '224일선 가파른 상승' 뼈대와 결합했을 때를 비교. 비용 0.25%. 연구 전용."""
import json, re, sys
import numpy as np
src, d1 = sys.argv[1:3]
import importlib.util
M = np.load(src + '/panel_meta.npz'); date, didx, tv, sid = M['date'], M['didx'], M['tv20'], M['sid']
nm = json.load(open(d1 + '/names.json')); na = json.load(open(src + '/panel_names.json'))
earn = json.load(open('/home/ubuntu/lab5y/earn.json')); un = json.load(open('/home/ubuntu/lab5y/universe.json'))
stock = np.array([bool(earn.get(c)) and c.endswith('0') and not re.search(r'스팩|리츠', un.get(c, '')) for c in map(str, M['codes'])])
R, B = np.load(d1 + '/R.npy', mmap_mode='r'), np.load(d1 + '/B.npy', mmap_mode='r'); base = (tv >= 2e9) & stock[sid]; yr = date // 10000
XA, XB = np.load(src + '/panel_X.npy', mmap_mode='r'), np.load(d1 + '/X2.npy', mmap_mode='r')
def g(n): return np.asarray(XA[:, na.index(n)] if n in na else XB[:, nm['x2'].index(n)])
from numba import njit
@njit(cache=True)
def indep(ix, sid, didx, b, ns):
    end = np.full(ns, -1); keep = np.zeros(len(ix), np.bool_)
    for i in range(len(ix)):
        k = ix[i]
        if didx[k] > end[sid[k]]: keep[i] = True; end[sid[k]] = didx[k] + b[k]
    return ix[keep]
S = {
 '아무 종목(기준선)': base,
 '볼린저 하단 터치': g('bb_pctb') <= 0,
 '볼린저 상단 돌파': g('bb_pctb') >= 1,
 '224일선±5% + 구름 근처 왔다갔다': (g('hover224_40') >= 25) & (g('hover224_cloud40') >= 12),
 '빠질 때 덜 빠지는 종목(상위10%)': g('res_down60') >= .008,
 '고점 막힘+저점 상승': (g('lowblocks_up') == 3) & (g('highblocks_std') <= .8) & (g('res40_dist') <= 1.5),
 '위쪽 20%에 매물대 없음': (g('ovh20') <= .03),
 '5일선 돌림(하락 뒤)': (g('ma5_turn') == 1) & (g('ma5_downlen') >= 5),
 '거래량 말라붙고 옆배열': (g('v5_60') <= .4) & (g('ma_tangle') <= .12) & (g('rng5_60') <= .7),
 '조용한 눌림(상승 중)': (g('ma20_60_gap') > 1) & (g('pull_from_hi20') <= -.06) & (g('pull_from_hi20') >= -.18) & (g('v5_60') <= .6),
 '추세전환+기간대칭+각도': (g('sym_time') >= .8) & (g('sym_time') <= 1.25) & (g('sym_angle') >= .8) & (g('fall_ang') >= .15),
 '거래량 폭발(전일3배+·+5%)': (g('v_v1') >= 3) & (g('ret1') >= .05),
 '낙폭과대 반등(기존 단타1위)': (g('rsi14') <= 36.25) & (g('ret5') <= -.1277),
 '영업이익 흑자+증가': (g('op_pos') == 1) & (g('op_yoy') >= .2),
}
tr = (g('ma224_ang20') >= 2.48)
def go(m, e):
    r = np.asarray(R[:, e], float) - .0025; b = np.asarray(B[:, e], int)
    ix = indep(np.where(m & base & ~np.isnan(r))[0], sid, didx, b, len(stock)); return ix, r
def show(n, m, pre):
    best = None
    for e, en in enumerate(nm['exits']):
        if not en.startswith(pre): continue
        ix, r = go(m, e); k = yr[ix] <= 2024
        if k.sum() < 60: continue
        v = min(np.mean([r[ix[yr[ix] == Y]].mean() if (yr[ix] == Y).sum() > 5 else 0 for Y in range(2021, 2025)]), 9)
        if best is None or v > best[0]: best = (v, en, ix, r)
    if best is None: print('  %-22s 표본 부족' % n); return
    _, en, ix, r = best; w = r[ix]
    print('  %-22s %-10s n=%5d 평균 %5.2f%% 승%2.0f +%.0f/%.0f PF%.2f | %s' % (n, en, len(ix), w.mean() * 100, (w > 0).mean() * 100, w[w > 0].mean() * 100, w[w <= 0].mean() * 100, w[w > 0].sum() / -w[w <= 0].sum(), ' '.join('%d:%.1f' % (Y % 100, r[ix[yr[ix] == Y]].mean() * 100 if (yr[ix] == Y).any() else 0) for Y in range(2021, 2027))))
for pre, t in (('D_', '단타(최대 3일)'), ('W_', '스윙(최대 10일)'), ('L_', '중장기(최대 60일)')):
    print('##', t, '— 청산은 21~24년 자료로만 고름')
    for n, m in S.items(): show(n, m, pre)
    if pre != 'D_':
        print('  -- 224일선 가파른 상승과 결합')
        for n, m in S.items(): show('+' + n, m & tr, pre)
