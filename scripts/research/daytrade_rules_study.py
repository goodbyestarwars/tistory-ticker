# -*- coding: utf-8 -*-
"""횡보장·상승장 단타 규칙 후보 비교 (연구용, 실전·주문 연결 없음 - 2026-11-22 사용자 지시 "니가 단타를 한다면").

후보 8개와 매도 2가지를 결과 보기 전에 고정했다. 매수 = t+1 시가(전일 t 종가까지 + t+1 시가 갭만 사용), 매도는 같은 날.
  R1 전일 -5% 이하 | R2 R1 + 갭하락 -2% 이하 | R3 전일 +5% 이상 + 종가가 범위 상위 20%
  R4 갭상승 +3% 이상 | R5 갭하락 -3% 이하 | R6 5일 연속 하락 마감 | R7 20일 저점 5% 이내 + 전일 양봉
  R8 전일 +5% 이상 + 거래량 3배 + 종가 상위 20%
매도 C = 그날 종가 / TP = +3% 익절·-2% 손절(같은 날 둘 다 닿으면 손절 먼저, 안 닿으면 종가).
국면: daytrade_regime_study 의 SIDE2·UP·ALL + UP2(종가>60일선 & 60일선 20일 변화율>0, 넓은 상승장).
유동성·비용(왕복 0.3%)·기간은 daytrade_regime_study와 같다. 시가 갭은 시초 동시호가 예상체결가로 알 수 있다고 가정한다(근사).
인정 기준(결과 보기 전): 비용 뺀 평균 > 0, 가능한 모든 기간에서 기준선 대비 초과 > 0, 매매 300건·거래일 30일 이상.
실행: python daytrade_rules_study.py <lab5y> <out.json>
"""
import json
import os
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import daytrade_regime_study as B  # noqa: E402

TP, SL = 0.03, 0.02


def regimes2(path):
    reg = B.regimes(path)
    rows = json.load(open(path, encoding='utf-8')).get('rows') or []
    idx = pd.Series({str(r['date']).replace('-', '')[:8]: float(r['close']) for r in rows if r.get('close')}).sort_index()
    m60 = idx.rolling(60).mean()
    slope = m60 / m60.shift(20) - 1
    reg['UP2'] = ((idx > m60) & (slope > 0)).fillna(False)
    return reg


def one(px):
    a = np.array([r[1:6] for r in px], dtype=float)
    df = pd.DataFrame({'d': [r[0] for r in px], 'o': a[:, 0], 'h': a[:, 1], 'l': a[:, 2], 'c': a[:, 3], 'v': a[:, 4]})
    vavg = df.v.rolling(20).mean().shift(1)
    amt = (df.c * df.v).rolling(20).mean().shift(1)
    vr = df.v / vavg
    pret = df.c / df.c.shift(1) - 1
    pos = (df.c - df.l) / (df.h - df.l).replace(0, np.nan)
    no, nh, nl, nc, nv = (df[k].shift(-1) for k in ('o', 'h', 'l', 'c', 'v'))
    gap = no / df.c - 1
    down5 = (df.c < df.c.shift(1)).rolling(5).sum() == 5
    near = df.c <= df.l.rolling(20).min() * 1.05
    c_ret = nc / no - 1 - B.COST
    stop, take = nl <= no * (1 - SL), nh >= no * (1 + TP)
    tp_ret = np.where(stop, -SL, np.where(take, TP, nc / no - 1)) - B.COST
    ok = (amt >= B.MIN_AMT) & (df.c >= 1000) & (nv > 0) & (gap < 0.29) & c_ret.notna() & vr.notna() & pret.notna() & pos.notna()
    out = pd.DataFrame({'d': df.d, 'C': c_ret, 'TP': tp_ret})
    top = pos >= 0.8
    out['ALL'] = True
    out['R1'] = pret <= -0.05
    out['R2'] = (pret <= -0.05) & (gap <= -0.02)
    out['R3'] = (pret >= 0.05) & top
    out['R4'] = gap >= 0.03
    out['R5'] = gap <= -0.03
    out['R6'] = down5
    out['R7'] = near & (df.c > df.o)
    out['R8'] = (pret >= 0.05) & (vr >= 3) & top
    return out[ok]


def main(lab, out_path):
    reg = regimes2(os.path.join(lab, 'kospi_naver.json'))
    frames = []
    files = sorted(f for f in os.listdir(os.path.join(lab, 'cache')) if f.endswith('.json'))
    for n, f in enumerate(files, 1):
        px = [r for r in json.load(open(os.path.join(lab, 'cache', f), encoding='utf-8'))['px']
              if r[0] < B.CUTOFF and r[1] > 0 and r[2] > 0 and r[3] > 0 and r[4] > 0]
        if len(px) >= 30:
            frames.append(one(px))
        if n % 500 == 0:
            print(n, 'files', flush=True)
    df = pd.concat(frames, ignore_index=True)
    df['per'] = df.d.map(B.period_of)
    df = df[df.per.notna()]
    rules = ['ALL'] + ['R%d' % i for i in range(1, 9)]
    table, passed = {}, []
    for rg in ('ALL', 'SIDE2', 'UP', 'UP2'):
        sub = df[df.d.isin(set(reg.index[reg[rg].values]))]
        for ex in ('C', 'TP'):
            for r in rules:
                s = sub[sub[r]]
                table['%s|%s|%s' % (rg, r, ex)] = {p: {**B.summarize(s[s.per == p][ex].values), 'days': int(s[s.per == p].d.nunique())} for p, _, _ in B.PERIODS}
    for key, cells in table.items():
        rg, r, ex = key.split('|')
        base = table['%s|ALL|%s' % (rg, ex)]
        for p in cells:
            if cells[p].get('n') and base[p].get('n'):
                cells[p]['excess'] = round(cells[p]['avg'] - base[p]['avg'], 2)
        if r != 'ALL':
            have = [p for p in cells if cells[p].get('n')]
            if have and all(cells[p]['avg'] > 0 and cells[p].get('excess', -1) > 0 and cells[p]['n'] >= 300 and cells[p]['days'] >= 30 for p in have) and len(have) >= 2:
                passed.append(key)
    json.dump({'table': table, 'passed': passed}, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('통과:', passed)
    for key, cells in table.items():
        print('%-14s' % key, ' | '.join('%s n%s d%s avg%s win%s pf%s ex%s' % (p, cells[p].get('n'), cells[p].get('days'), cells[p].get('avg'), cells[p].get('win'), cells[p].get('pf'), cells[p].get('excess')) for p in ('train', 'valid', 'test')))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
