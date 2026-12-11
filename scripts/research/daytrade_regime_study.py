# -*- coding: utf-8 -*-
"""횡보장·상승장별 '저점 상승 + 거래량 폭발' 단타 연구 (연구용, 실전·주문 연결 없음 - 2026-11-22 사용자 지시).

자료: Oracle 5년 일봉 캐시(lab5y/cache, 종목별 px=[날짜, 시, 고, 저, 종, 거래량]) + KOSPI 일봉(kospi_naver.json).
일봉만 있어 장중 신호는 잡지 못한다. 그래서 '신호는 t일 종가까지 확인 -> t+1 시가 매수 -> t+1 종가 매도'(같은 날 사고판다)로 근사한다.
(실제 단타 진입이 장중 거래량 폭발 순간이라면 이 근사보다 유리/불리할 수 있다. 분봉은 2026년 일부 기간뿐이라 횡보장이 없다.)

신호(결과 보기 전 고정)
  저점 상승 = t일 저가 > t-1일 저가 > t-2일 저가
  거래량 폭발 = t일 거래량 >= 직전 20거래일 평균 거래량의 N배 (N=2, 3, 5)
  변형: 양봉(t일 종가 > 시가) 추가
  유동성: 직전 20일 평균 거래대금(종가x거래량) 30억원 이상, 종가 1,000원 이상. t+1 시가가 t 종가보다 29% 이상 높으면(상한가 부근) 못 사므로 제외.
시장 국면(t일 KOSPI 종가까지만 사용)
  SIDE  = 최근 60거래일 종가 폭 10% 이하 & 60일선 20일 변화율 |x| <= 1.5%   (엄격 횡보)
  SIDE2 = 폭 20% 이하 & |x| <= 3%                                          (완화 횡보)
  UP    = 종가 > 60일선 & 60일선 20일 변화율 > +3%                           (뚜렷한 상승장, SIDE2와 겹치지 않음)
비용: 왕복 0.3%(세금·수수료). 슬리피지는 별도(평균에서 0.2%p 더 빼 보면 됨).
기준선: 같은 국면·같은 기간의 유동성 통과 전 종목-일 시가->종가(ALL), 그리고 '거래량 폭발만'(저점 상승 없이) 비교로 저점 상승의 몫을 따로 본다.
기간: 학습 2021-01~2023-12 / 검증 2024-01~2025-06 / 시험 2025-07~2026-08.
실행: python daytrade_regime_study.py <작업 폴더(lab5y)> <out.json>
"""
import json
import os
import sys

import numpy as np
import pandas as pd

COST = 0.003
CUTOFF = '20261113'
PERIODS = (('train', '20210101', '20231231'), ('valid', '20240101', '20250630'), ('test', '20250701', '20260831'))
MIN_AMT = 3e9


def period_of(d):
    for name, a, b in PERIODS:
        if a <= d <= b:
            return name
    return None


def regimes(path):
    rows = json.load(open(path, encoding='utf-8')).get('rows') or []
    idx = pd.Series({str(r['date']).replace('-', '')[:8]: float(r['close']) for r in rows if r.get('close')}).sort_index()
    rng = idx.rolling(60).max() / idx.rolling(60).min() - 1
    m60 = idx.rolling(60).mean()
    slope = m60 / m60.shift(20) - 1
    ok = rng.notna() & slope.notna()
    out = pd.DataFrame({
        'SIDE': (rng <= 0.10) & (slope.abs() <= 0.015),
        'SIDE2': (rng <= 0.20) & (slope.abs() <= 0.03),
        'UP': (idx > m60) & (slope > 0.03),
    })
    out = out.where(ok, False)
    out['ALL'] = True
    out['UP'] = out['UP'] & ~out['SIDE2']
    return out


def one(code, px):
    a = np.array([r[1:6] for r in px], dtype=float)
    d = np.array([r[0] for r in px])
    df = pd.DataFrame({'d': d, 'o': a[:, 0], 'h': a[:, 1], 'l': a[:, 2], 'c': a[:, 3], 'v': a[:, 4]})
    vavg = df.v.rolling(20).mean().shift(1)
    amt = (df.c * df.v).rolling(20).mean().shift(1)
    df['vr'] = df.v / vavg
    df['rl'] = (df.l > df.l.shift(1)) & (df.l.shift(1) > df.l.shift(2))
    df['bull'] = df.c > df.o
    no, nc, nv = df.o.shift(-1), df.c.shift(-1), df.v.shift(-1)
    df['ret'] = nc / no - 1 - COST
    df['liq'] = (amt >= MIN_AMT) & (df.c >= 1000) & (nv > 0) & (no / df.c - 1 < 0.29) & df.ret.notna() & df.vr.notna()
    df = df[df.liq]
    return df[['d', 'ret', 'vr', 'rl', 'bull']]


def summarize(r):
    r = np.asarray(r, dtype=float)
    if not len(r):
        return {'n': 0}
    w, ls = r[r > 0], r[r <= 0]
    return {'n': int(len(r)), 'win': round(float((r > 0).mean()) * 100, 1), 'avg': round(float(r.mean()) * 100, 2),
            'pf': round(float(w.sum() / -ls.sum()), 2) if len(ls) and ls.sum() < 0 else None}


def main(lab, out_path):
    reg = regimes(os.path.join(lab, 'kospi_naver.json'))
    frames = []
    files = sorted(f for f in os.listdir(os.path.join(lab, 'cache')) if f.endswith('.json'))
    for n, f in enumerate(files, 1):
        px = [r for r in json.load(open(os.path.join(lab, 'cache', f), encoding='utf-8'))['px']
              if r[0] < CUTOFF and r[1] > 0 and r[2] > 0 and r[3] > 0 and r[4] > 0]
        if len(px) < 30:
            continue
        frames.append(one(f[:6], px))
        if n % 500 == 0:
            print(n, 'files', flush=True)
    df = pd.concat(frames, ignore_index=True)
    df['per'] = df.d.map(period_of)
    df = df[df.per.notna()]
    signals = {
        'ALL(기준선)': pd.Series(True, index=df.index),
        'V2(거래량 2배)': df.vr >= 2, 'V3(거래량 3배)': df.vr >= 3, 'V5(거래량 5배)': df.vr >= 5,
        'V3+저점상승': (df.vr >= 3) & df.rl, 'V2+저점상승': (df.vr >= 2) & df.rl, 'V5+저점상승': (df.vr >= 5) & df.rl,
        'V3+저점상승+양봉': (df.vr >= 3) & df.rl & df.bull,
    }
    table, days = {}, {}
    for rg in ('ALL', 'SIDE', 'SIDE2', 'UP'):
        on = set(reg.index[reg[rg].values])
        sub = df[df.d.isin(on)]
        days[rg] = {p: int(sub[sub.per == p].d.nunique()) for p, _, _ in PERIODS}
        for name, mask in signals.items():
            s = sub[mask.loc[sub.index]]
            table['%s|%s' % (rg, name)] = {p: {**summarize(s[s.per == p].ret.values), 'days': int(s[s.per == p].d.nunique())} for p, _, _ in PERIODS}
    for key, cells in table.items():
        rg, name = key.split('|')
        base = table['%s|ALL(기준선)' % rg]
        volo = next((v for k, v in table.items() if '+' in name and k.startswith('%s|V%s(' % (rg, name[1]))), None)
        for p in cells:
            if cells[p].get('n') and base[p].get('n'):
                cells[p]['excess'] = round(cells[p]['avg'] - base[p]['avg'], 2)
            if volo and cells[p].get('n') and volo[p].get('n') and '+' in name:
                cells[p]['vsVolOnly'] = round(cells[p]['avg'] - volo[p]['avg'], 2)
    json.dump({'regimeDays': days, 'table': table}, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('국면별 거래일 수(유동 종목 있는 날):', days)
    for key in table:
        rg, name = key.split('|')
        print('%-6s %-18s' % (rg, name), ' | '.join('%s n%s avg%s win%s pf%s ex%s vs%s' % (
            p, table[key][p].get('n'), table[key][p].get('avg'), table[key][p].get('win'), table[key][p].get('pf'),
            table[key][p].get('excess'), table[key][p].get('vsVolOnly')) for p in ('train', 'valid', 'test')))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
