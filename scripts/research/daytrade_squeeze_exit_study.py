# -*- coding: utf-8 -*-
"""수렴 뒤 돌파 단타의 매도 방식 비교: +5% 익절 + 손절폭 변화 (연구용, 실전 연결 없음 - 2026-11-22 사용자 지시 "해봐").

신호·돌파 매수·국면·기간·비용(왕복 0.3%)은 daytrade_squeeze_study 의 BO 와 같다. 신호 P2·P3·P3V, 기준선은 모양 없이 돌파한 아무 종목(ALL).
매도(결과 보기 전 고정): 진입가 +5% 닿으면 익절, 손절 -3% / -5% / 없음. 일봉은 장중 순서를 모른다.
  비관(하한): 같은 날 +5%와 손절이 모두 닿으면 손절. 돌파 매수라면 돌파 전 저가도 손절로 센다.
  낙관(상한): 시가 갭상승 진입은 저가로 손절 판정, 장중 돌파 진입은 저가를 무시하고 종가 기준(종가 수익 <= -손절폭이면 -손절폭)으로만 손절.
인정 기준: 비관 값이 가능한 모든 기간에서 평균 > 0, 기준선 대비 초과 > 0, 매매 300건·거래일 30일 이상.
실행: python daytrade_squeeze_exit_study.py <lab5y> <out.json>
"""
import json
import os
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import daytrade_regime_study as B  # noqa: E402
import daytrade_rules_study as R  # noqa: E402
import daytrade_squeeze_study as S  # noqa: E402

TPV = 0.05
SLS = (0.03, 0.05, None)


def rets(df, sl):
    ent, nh, nl, nc, gap = df.ent.values, df.nh.values, df.nl.values, df.nc.values, df.gapup.values
    tp_hit = nh >= ent * (1 + TPV)
    close = nc / ent - 1
    if sl is None:
        pess = np.where(tp_hit, TPV, close)
        opt = pess
    else:
        stop_low = nl <= ent * (1 - sl)
        pess = np.where(stop_low, -sl, np.where(tp_hit, TPV, close))
        stop_exact = np.where(gap, stop_low, close <= -sl)
        opt = np.where(stop_exact & ~tp_hit, -sl, np.where(tp_hit & ~(gap & stop_low), TPV, np.where(stop_exact, -sl, close)))
    return pess - B.COST, opt - B.COST


def main(lab, out_path):
    reg = R.regimes2(os.path.join(lab, 'kospi_naver.json'))
    frames = []
    for f in sorted(x for x in os.listdir(os.path.join(lab, 'cache')) if x.endswith('.json')):
        px = [r for r in json.load(open(os.path.join(lab, 'cache', f), encoding='utf-8'))['px']
              if r[0] < B.CUTOFF and r[1] > 0 and r[2] > 0 and r[3] > 0 and r[4] > 0]
        if len(px) >= 30:
            o = S.one(px)
            frames.append(o[o.BO_ok])
    df = pd.concat(frames, ignore_index=True)
    df['per'] = df.d.map(B.period_of)
    df = df[df.per.notna()].reset_index(drop=True)
    cols = {}
    for sl in SLS:
        cols[sl] = rets(df, sl)
    table, passed = {}, []
    for rg in ('ALL', 'SIDE2', 'UP2'):
        on = df.d.isin(set(reg.index[reg[rg].values])).values
        for sl in SLS:
            for bound, arr in (('비관', cols[sl][0]), ('낙관', cols[sl][1])):
                for r in ('ALL', 'P2', 'P3', 'P3V'):
                    m = on & df[r].values
                    key = '%s|%s|SL%s|%s' % (rg, r, 'X' if sl is None else int(sl * 100), bound)
                    table[key] = {p: {**B.summarize(arr[m & (df.per.values == p)]), 'days': int(df.d[m & (df.per.values == p)].nunique())} for p, _, _ in B.PERIODS}
    for key, cells in table.items():
        rg, r, sl, bound = key.split('|')
        base = table['%s|ALL|%s|%s' % (rg, sl, bound)]
        for p in cells:
            if cells[p].get('n') and base[p].get('n'):
                cells[p]['excess'] = round(cells[p]['avg'] - base[p]['avg'], 2)
        have = [p for p in cells if cells[p].get('n')]
        if r != 'ALL' and bound == '비관' and len(have) >= 2 and all(cells[p]['avg'] > 0 and cells[p].get('excess', -1) > 0 and cells[p]['n'] >= 300 and cells[p]['days'] >= 30 for p in have):
            passed.append(key)
    json.dump({'table': table, 'passed': passed}, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('통과:', passed)
    for key, cells in table.items():
        print('%-22s' % key, ' | '.join('%s n%s avg%s win%s pf%s ex%s' % (p, cells[p].get('n'), cells[p].get('avg'), cells[p].get('win'), cells[p].get('pf'), cells[p].get('excess')) for p in ('train', 'valid', 'test')))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
