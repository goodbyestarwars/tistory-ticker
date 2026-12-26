# -*- coding: utf-8 -*-
"""1분봉(2025-12~2026-12): +10% 마감 종목이 +3/5/10%에 처음 닿은 시각과, 그 순간 샀을 때 당일 결과. 연구 전용."""
import glob, sys
import numpy as np, pandas as pd
from concurrent.futures import ProcessPoolExecutor
def one(f):
    x = pd.read_csv(f, dtype={'date': int}); x['time'] = x['time'].astype(int); x = x[(x.time >= 900) & (x.time <= 1530)]; out = []; pc = None
    for d, g in x.groupby('date', sort=True):
        o, h, c, v, t = g.open.values, g.high.values, g.close.values, g.volume.values, g.time.values
        if len(c) < 30: pc = None; continue
        if pc and abs(c[-1] / pc - 1) < .305:
            row = [d, (o[0] / pc - 1) * 100, (c[-1] / pc - 1) * 100]
            for q in (3, 5, 10):
                i = np.argmax(h >= pc * (1 + q / 100)) if h.max() >= pc * (1 + q / 100) else -1
                row += [t[i] if i >= 0 else -1, (c[-1] / max(pc * (1 + q / 100), o[i]) - 1) * 100 if i >= 0 else np.nan]
            out.append(row)
        pc = c[-1]
    return np.array(out, float) if out else np.zeros((0, 9))
if __name__ == '__main__':
    with ProcessPoolExecutor(3) as p: X = np.concatenate(list(p.map(one, glob.glob('/var/lib/minute_lab/data/*.csv.gz'), chunksize=8)))
    U = X[:, 2] >= 10; print('종목일', len(X), '+10%% 마감 %d' % U.sum())
    for a, q in enumerate((3, 5, 10)):
        t, r = X[:, 3 + 2 * a], X[:, 4 + 2 * a]; z = U & (t > 0); print('+%d%% 첫 도달(마감 +10%% 종목): 09:05 전 %.0f%%, 09:30 전 %.0f%%, 10:30 전 %.0f%%, 13시 이후 %.0f%%' % ((q,) + tuple((s[z]).mean() * 100 for s in (t < 905, t < 930, t < 1030, t >= 1300))))
        for n, m in (('09:05 전', (t > 0) & (t < 905)), ('09:05~09:30', (t >= 905) & (t < 930)), ('09:30~10:30', (t >= 930) & (t < 1030)), ('10:30 이후', t >= 1030)): m = m & (X[:, 1] < 25); print('   %-11s 닿을 때 매수 %6d건 → +10%% 마감 %4.1f%%, 종가까지 평균 %+.2f%% 승 %.0f%%' % (n, m.sum(), U[m].mean() * 100, np.nanmean(r[m]) - .35, (r[m] > .35).mean() * 100))
