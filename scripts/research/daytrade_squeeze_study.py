# -*- coding: utf-8 -*-
"""수렴(저점 상승 + 고점 하락) 뒤 단타 연구 (연구용, 실전·주문 연결 없음 - 2026-11-22 사용자 질문 "저점 상승하고 고점 낮아지는 캔들은 확 튀던데").

신호(전일 t 종가까지, 결과 보기 전 고정): P2 = t일 저점>t-1일 저점 & 고점<t-1일 고점 / P3 = 3일 연속 / P4 = 4일 연속 / P3V = P3 + t일 거래량 < 직전 20일 평균.
매수: BO = t+1에 t일 고가를 넘는 순간(시가가 이미 위면 시가) 매수 · OP = t+1 시가 매수. 매도는 t+1 종가. 비용 왕복 0.3%.
기준선: BO는 '모양 없이 t+1에 t일 고가를 넘은 아무 종목'(같은 체결 규칙), OP는 아무 종목 시가 매수.
튐: 진입가 대비 당일 고가 +5% 이상 도달 비율(hit5). 국면·기간·유동성·인정 기준은 daytrade_rules_study와 같다.
한계: 돌파 체결가는 전일 고가로 가정(실제는 슬리피지). 일봉이라 돌파 전 저점은 체결 전 움직임일 수 있다.
실행: python daytrade_squeeze_study.py <lab5y> <out.json>
"""
import json
import os
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import daytrade_regime_study as B  # noqa: E402
import daytrade_rules_study as R  # noqa: E402


def one(px):
    a = np.array([r[1:6] for r in px], dtype=float)
    df = pd.DataFrame({'d': [r[0] for r in px], 'o': a[:, 0], 'h': a[:, 1], 'l': a[:, 2], 'c': a[:, 3], 'v': a[:, 4]})
    vavg = df.v.rolling(20).mean().shift(1)
    amt = (df.c * df.v).rolling(20).mean().shift(1)
    no, nh, nc, nv = (df[k].shift(-1) for k in ('o', 'h', 'c', 'v'))
    up_l, dn_h = df.l > df.l.shift(1), df.h < df.h.shift(1)
    sq = up_l & dn_h
    p2 = sq
    p3 = sq & sq.shift(1, fill_value=False)
    p4 = p3 & sq.shift(2, fill_value=False)
    p3v = p3 & (df.v < vavg)
    base = (amt >= B.MIN_AMT) & (df.c >= 1000) & (nv > 0) & (no / df.c - 1 < 0.29) & nc.notna() & vavg.notna()
    brk = nh >= df.h
    entry = np.maximum(no, df.h)
    out = pd.DataFrame({'d': df.d})
    out['ent'], out['nh'], out['nl'], out['nc'], out['gapup'] = entry, nh, df.l.shift(-1), nc, no >= df.h
    out['no'] = no
    for kind, ok, ent in (('BO', base & brk, entry), ('OP', base, no)):
        out[kind + '_ret'] = nc / ent - 1 - B.COST
        out[kind + '_hit5'] = nh >= ent * 1.05
        out[kind + '_ok'] = ok
    out['ALL'] = True
    out['P2'], out['P3'], out['P4'], out['P3V'] = p2, p3, p4, p3v
    return out[out.BO_ok | out.OP_ok]


def main(lab, out_path):
    reg = R.regimes2(os.path.join(lab, 'kospi_naver.json'))
    frames = []
    files = sorted(f for f in os.listdir(os.path.join(lab, 'cache')) if f.endswith('.json'))
    for n, f in enumerate(files, 1):
        px = [r for r in json.load(open(os.path.join(lab, 'cache', f), encoding='utf-8'))['px']
              if r[0] < B.CUTOFF and r[1] > 0 and r[2] > 0 and r[3] > 0 and r[4] > 0]
        if len(px) >= 30:
            frames.append(one(px))
    df = pd.concat(frames, ignore_index=True)
    df['per'] = df.d.map(B.period_of)
    df = df[df.per.notna()]
    table, passed = {}, []
    for rg in ('ALL', 'SIDE2', 'UP', 'UP2'):
        sub = df[df.d.isin(set(reg.index[reg[rg].values]))]
        for kind in ('BO', 'OP'):
            s0 = sub[sub[kind + '_ok']]
            for r in ('ALL', 'P2', 'P3', 'P4', 'P3V'):
                s = s0[s0[r]]
                table['%s|%s|%s' % (rg, kind, r)] = {p: {**B.summarize(s[s.per == p][kind + '_ret'].values),
                    'days': int(s[s.per == p].d.nunique()),
                    'hit5': round(float(s[s.per == p][kind + '_hit5'].mean()) * 100, 1) if (s.per == p).any() else None} for p, _, _ in B.PERIODS}
    for key, cells in table.items():
        rg, kind, r = key.split('|')
        base = table['%s|%s|ALL' % (rg, kind)]
        for p in cells:
            if cells[p].get('n') and base[p].get('n'):
                cells[p]['excess'] = round(cells[p]['avg'] - base[p]['avg'], 2)
        have = [p for p in cells if cells[p].get('n')]
        if r != 'ALL' and len(have) >= 2 and all(cells[p]['avg'] > 0 and cells[p].get('excess', -1) > 0 and cells[p]['n'] >= 300 and cells[p]['days'] >= 30 for p in have):
            passed.append(key)
    json.dump({'table': table, 'passed': passed}, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('통과:', passed)
    for key, cells in table.items():
        print('%-14s' % key, ' | '.join('%s n%s d%s avg%s win%s pf%s ex%s hit5 %s' % (p, cells[p].get('n'), cells[p].get('days'), cells[p].get('avg'), cells[p].get('win'), cells[p].get('pf'), cells[p].get('excess'), cells[p].get('hit5')) for p in ('train', 'valid', 'test')))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
