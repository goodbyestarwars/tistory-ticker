# -*- coding: utf-8 -*-
"""스윙 검색기 기간 매도 연구 (연구 전용, 실전·주문 연결 없음 - 2026-12-11).

사용자 기간 규칙(스윙 1~2주)에 맞춰 자동매매 스윙 그룹(pullback·doubleBottom·invHeadShoulders)의
매도 규칙을 '최대 보유일 x 손절 x 익절' 격자로 비교한다. 기존 exit-v2(S10/MA60/250)는 참고 대조.
legacy_scorecard_study의 엔진 관문(engine_ok)·기간 구분·비용·기준선(무작위 5%)을 그대로 재사용한다.

매매(일봉 근사): 신호일 t 종가까지 보고 t+1 시가 매수. 매일 순서대로
  1) 저가가 손절선 이하 -> min(시가, 손절선) 매도  (같은 날 손절·익절 둘 다 닿으면 보수적으로 손절)
  2) 고가가 익절선 이상 -> max(시가, 익절선) 매도
  3) 보유일이 최대 보유일이면 그날 종가 매도
판정(결과 보기 전 고정):
  - 검색기마다 valid 구간에서 거래 100건 이상·PF 1.2 이상인 조합 중 평균 수익률 최고를 고른다.
  - 고른 조합이 test 구간에서도 평균 > 0 이고 PF >= 1.1 이면 '채택', 아니면 '미채택'(기본안 유지 보고).
실행: python swing_period_exit_study.py <작업 폴더> <out.json> <신호.tsv> [신호.tsv ...]
"""
import itertools
import json
import os
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import menu_scorecard_study as M  # noqa: E402
import legacy_scorecard_study as L  # noqa: E402

SWING = ('pullback', 'doubleBottom', 'invHeadShoulders')
HOLDS = (5, 7, 10)
STOPS = (0.03, 0.05, 0.07, 0.10)
TAKES = (None, 0.05, 0.08, 0.10, 0.15)
GRID = list(itertools.product(HOLDS, STOPS, TAKES))


def name_of(g):
    hold, stop, take = g
    return 'H%d_S%d_T%s' % (hold, round(stop * 100), 'none' if take is None else round(take * 100))


def period_exit(o, h, l, c, i, g):
    hold, stop, take = g
    n = len(c)
    if i + hold >= n:
        return None
    e = o[i + 1]
    sl, tp = e * (1 - stop), (e * (1 + take) if take else None)
    for k in range(i + 1, i + 1 + hold):
        d = k - i
        if l[k] <= sl:
            return min(o[k], sl) / e - 1 - M.COST, d
        if tp and h[k] >= tp:
            return max(o[k], tp) / e - 1 - M.COST, d
    return c[i + hold] / e - 1 - M.COST, hold


def sequential(idx, fn):
    out, until = [], -1
    for i in idx:
        if i <= until:
            continue
        r = fn(i)
        if r is None:
            break
        out.append((i, r[0]))
        until = i + r[1]
    return out


def main(lab, out_path, sig_paths):
    sig = pd.concat([pd.read_csv(p, sep='\t', dtype={'code': str, 'd': str}) for p in sig_paths], ignore_index=True)
    sig = sig[(sig.d < M.CUTOFF) & sig.scanner.isin(SWING)]
    rng = np.random.default_rng(M.SEED)
    keys = list(SWING) + ['BASE']
    exits = [name_of(g) for g in GRID] + ['exit-v2']
    res = {(k, e): {p: [] for p, _, _ in M.PERIODS} for k in keys for e in exits}
    by_code = {code: g for code, g in sig.groupby('code')}
    files = sorted(f for f in os.listdir(os.path.join(lab, 'cache')) if f.endswith('.json'))
    for n, f in enumerate(files, 1):
        code = f[:6]
        px = [r for r in json.load(open(os.path.join(lab, 'cache', f), encoding='utf-8'))['px']
              if r[0] < M.CUTOFF and r[1] > 0 and r[2] > 0 and r[3] > 0 and r[4] > 0]
        if len(px) <= M.WIN:
            continue
        dates = [r[0] for r in px]
        o, h, l, c, v = (np.array([r[k] or 0 for r in px], dtype=float) for k in (1, 2, 3, 4, 5))
        cs = pd.Series(c)
        m20, m60 = cs.rolling(20).mean().values, cs.rolling(60).mean().values
        pos = {d: i for i, d in enumerate(dates)}
        jobs = []
        g0 = by_code.get(code)
        if g0 is not None:
            for scanner, gg in g0.groupby('scanner'):
                jobs.append((scanner, sorted({pos[d] for d in gg.d if d in pos})))
        cand = np.arange(M.WIN - 1, len(c) - 1)
        jobs.append(('BASE', sorted(cand[rng.random(len(cand)) < M.BASE_RATE].tolist())))
        for key, idx in jobs:
            idx = [i for i in idx if L.engine_ok(o, h, l, c, v, i)]
            for g in GRID:
                for i, r in sequential(idx, lambda i, g=g: period_exit(o, h, l, c, i, g)):
                    p = M.period_of(dates[i])
                    if p:
                        res[(key, name_of(g))][p].append(r)
            for i, r, _ in L.sequential(idx, o, h, l, c, m20, m60, 'exit-v2'):
                p = M.period_of(dates[i])
                if p:
                    res[(key, 'exit-v2')][p].append(r)
        if n % 300 == 0:
            print(n, 'files', flush=True)
    table = {'%s|%s' % k: {p: M.summarize(v) for p, v in per.items()} for k, per in res.items()}
    for key, cells in table.items():
        scanner, e = key.split('|')
        base = table['BASE|' + e]
        for p in ('train', 'valid', 'test'):
            if cells[p].get('trades') and base[p].get('trades'):
                cells[p]['excess'] = round(cells[p]['avg'] - base[p]['avg'], 2)
    picks = {}
    for s in SWING:
        ok = [(table['%s|%s' % (s, e)]['valid'].get('avg'), e) for e in exits if e != 'exit-v2'
              and table['%s|%s' % (s, e)]['valid'].get('trades', 0) >= 100
              and (table['%s|%s' % (s, e)]['valid'].get('pf') or 0) >= 1.2]
        if not ok:
            picks[s] = {'pick': None, 'verdict': '미채택(valid 조건 충족 조합 없음)'}
            continue
        best = max(ok)[1]
        t = table['%s|%s' % (s, best)]['test']
        good = (t.get('avg') or -1) > 0 and (t.get('pf') or 0) >= 1.1
        picks[s] = {'pick': best, 'valid': table['%s|%s' % (s, best)]['valid'], 'test': t,
                    'exitV2': table['%s|exit-v2' % s], 'verdict': '채택' if good else '미채택(test 미통과)'}
    json.dump({'signals': {k: int((sig.scanner == k).sum()) for k in SWING}, 'picks': picks, 'table': table},
              open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(json.dumps(picks, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3:])
