"""조건검색 2차 매수 연구: 시각별 전 종목 등락률 중앙값. 연구 전용."""
import glob, os, numpy as np, pandas as pd
from multiprocessing import Pool
G = [900+m if m < 60 else (9+m//60)*100+m%60 for m in range(5, 391, 5)]
def f(p):
    x = pd.read_csv(p, usecols=['date', 'time', 'close'], dtype={'time': str}); x['t'] = x.time.astype(int); x = x[(x.t >= 900) & (x.t <= 1530)]
    y = x.set_index(['date', 't']).close; y = y[~y.index.duplicated()].unstack().sort_index(axis=1).ffill(axis=1); pc = y.iloc[:, -1].shift()
    y = y.reindex(columns=sorted(set(y.columns) | set(G))).ffill(axis=1)[G]; return y.div(pc, axis=0).sub(1).stack()
if __name__ == '__main__':
    os.nice(10)
    with Pool(4) as p: S = p.map(f, sorted(glob.glob('/var/lib/minute_lab/data/*.csv.gz')), 8)
    m = pd.concat(S, axis=1).median(axis=1); m.index.names = ['d', 'g']; m.name = 'mkt'; m.reset_index().to_pickle('cond2_mkt.pkl'); print(m.describe())
