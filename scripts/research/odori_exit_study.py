# -*- coding: utf-8 -*-
"""역배열 끝 옆배열 돌파·상승장 강한 종목의 매도(익절·손절) 규칙 비교 (연구용, 2026-12-02).

신호는 odori_study.stock_frame과 같은 정의. 매수는 자동매매와 같게 다음 거래일 시가(시가가 신호일 종가 +2% 이상이면 추격 안 함).
손절은 저가가 닿으면 min(그날 시가, 손절가), 익절은 고가가 닿으면 max(그날 시가, 익절가). 같은 날 둘 다면 손절 우선(보수적).
보호(추적) 매도는 확정 종가 판정 뒤 다음 거래일 시가. 비용 왕복 0.7%.
실행: python odori_exit_study.py <snapshot.sqlite> <kospi.json> <out.json>
"""
import json
import sqlite3
import sys

import numpy as np
import pandas as pd

import odori_study as od

COST = 0.007
od.COMPUTE_SWING = False


def rules():
    out = []
    for stop in ('p5', 'p7', 'p10', 'low'):
        for hold in (10, 20, 40):
            for tp in (10, 15, 20, None):
                out.append(dict(stop=stop, tp=tp, trail=None, hold=hold))
            for arm, ma in ((5, 5), (10, 5), (10, 10), (10, 20), (15, 10)):
                out.append(dict(stop=stop, tp=None, trail=(arm, ma), hold=hold))
    return out


def name(r):
    s = {'p5': '손절-5%', 'p7': '손절-7%', 'p10': '손절-10%', 'low': '손절=돌파봉저가'}[r['stop']]
    if r['tp']:
        s += ' 익절+%d%%' % r['tp']
    if r['trail']:
        s += ' +%d%%뒤 종가<%d일선' % r['trail']
    return s + ' 최대%d일' % r['hold']


def simulate(o, h, l, c, ma, i, r):
    n = len(c)
    if i + 1 >= n:
        return None
    entry = o[i + 1]
    if not entry > 0 or entry >= c[i] * 1.02:
        return None
    stop = {'p5': entry * .95, 'p7': entry * .93, 'p10': entry * .90, 'low': min(l[i], entry * .97)}[r['stop']]
    tp = entry * (1 + r['tp'] / 100) if r['tp'] else None
    armed = False
    last = min(n - 1, i + r['hold'])
    if i + r['hold'] >= n:
        return None  # 결과 미확정 신호는 빼서 기간 끝 편향을 막는다
    for k in range(i + 1, last + 1):
        if l[k] <= stop:
            return min(o[k], stop) / entry - 1 - COST
        if tp and h[k] >= tp:
            return max(o[k], tp) / entry - 1 - COST
        if r['trail']:
            arm, period = r['trail']
            if h[k] >= entry * (1 + arm / 100):
                armed = True
            m = ma[period][k]
            if armed and np.isfinite(m) and c[k] < m and k < last:
                return o[k + 1] / entry - 1 - COST
    return c[last] / entry - 1 - COST


def main(db, kospi_json, out):
    kret = od.load_index(db, kospi_json)
    con = sqlite3.connect(db)
    px = pd.read_sql('SELECT code, date, open, high, low, close, volume FROM daily_prices', con)
    R = rules()
    res = {k: {j: [] for j in range(len(R))} for k in ('side', 'up')}
    when = {k: [] for k in ('side', 'up')}
    for code, g in px.groupby('code'):
        f = od.stock_frame(code, g, kret)
        if f is None:
            continue
        g = g.sort_values('date').reset_index(drop=True)
        o, h, l, c = (g[k].to_numpy(float) for k in ('open', 'high', 'low', 'close'))
        s = pd.Series(c)
        ma = {p: s.rolling(p).mean().to_numpy() for p in (5, 10, 20)}
        ok = f['ok'].to_numpy() & np.isfinite(f['kr'].to_numpy())
        sig = {'side': ok & f['rev_to_side'].to_numpy() & f['big_bull'].to_numpy() & f['beat5'].to_numpy(),
               'up': ok & f['strong15'].to_numpy()}
        dates = f['date'].to_numpy()
        for key, m in sig.items():
            for i in np.flatnonzero(m):
                rets = [simulate(o, h, l, c, ma, i, r) for r in R]
                if rets[0] is None and all(x is None for x in rets):
                    continue
                when[key].append(str(dates[i])[:10])
                for j, x in enumerate(rets):
                    res[key][j].append(x)
    report = {}
    for key in res:
        dt = np.array(when[key])
        early = dt < '2025-12-01'
        rows = []
        for j, r in enumerate(R):
            v = np.array([np.nan if x is None else x for x in res[key][j]], float)
            def stat(mask):
                x = v[mask & np.isfinite(v)]
                if len(x) < 20:
                    return None
                win, loss = x[x > 0].sum(), -x[x < 0].sum()
                return dict(n=int(len(x)), avg=round(float(x.mean() * 100), 2), win=round(float((x > 0).mean() * 100), 1),
                            pf=round(float(win / loss), 2) if loss > 0 else None)
            rows.append(dict(rule=name(r), spec=r, all=stat(np.ones(len(v), bool)), early=stat(early), late=stat(~early)))
        rows = [x for x in rows if x['all'] and x['early'] and x['late']]
        rows.sort(key=lambda x: -min(x['early']['avg'], x['late']['avg']))
        report[key] = rows
        print('==', key, 'signals', len(dt))
        for x in rows[:15]:
            print(x['rule'], x['all'], '| 앞', x['early']['avg'], x['early']['pf'], '| 뒤', x['late']['avg'], x['late']['pf'])
        base = [x for x in rows if x['spec'] == dict(stop='p10', tp=None, trail=None, hold=20)]
        if base:
            print('기준(손절-10% 20일 보유)', base[0]['all'], base[0]['early']['avg'], base[0]['late']['avg'])
    json.dump(report, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3])
