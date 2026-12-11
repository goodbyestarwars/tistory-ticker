# -*- coding: utf-8 -*-
"""수렴 뒤 단타를 '당일 고가' 기준으로 본 최대 상승/최대 하락 (연구용, 실전 연결 없음 - 2026-11-22 사용자 지시 "고가로 계산해봐").

매수는 daytrade_squeeze_study 와 같다(BO 돌파 / OP 시가). 성과 = 당일 고가/진입가 - 1 (고점에서 판다는 이상적 상한, 실현 불가),
위험 = 당일 저가/진입가 - 1. 비용은 빼지 않은 값(상한)과 왕복 0.3% 뺀 값을 모두 적는다. 돌파 진입의 저가는 진입 전 값일 수 있어 하한이 과장될 수 있다.
실행: python daytrade_squeeze_high_study.py <lab5y> <out.json>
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


def stats(g, ent):
    up = (g.nh / ent.loc[g.index] - 1).values * 100
    dn = (g.nl / ent.loc[g.index] - 1).values * 100
    if not len(up):
        return {'n': 0}
    return {'n': int(len(up)), 'hiAvg': round(float(up.mean()), 2), 'hiMed': round(float(np.median(up)), 2),
            'ge3': round(float((up >= 3).mean()) * 100, 1), 'ge5': round(float((up >= 5).mean()) * 100, 1),
            'ge10': round(float((up >= 10).mean()) * 100, 1), 'loAvg': round(float(dn.mean()), 2),
            'le3': round(float((dn <= -3).mean()) * 100, 1), 'hiNet': round(float(up.mean()) - 0.3, 2)}


def main(lab, out_path):
    reg = R.regimes2(os.path.join(lab, 'kospi_naver.json'))
    frames = []
    for f in sorted(x for x in os.listdir(os.path.join(lab, 'cache')) if x.endswith('.json')):
        px = [r for r in json.load(open(os.path.join(lab, 'cache', f), encoding='utf-8'))['px']
              if r[0] < B.CUTOFF and r[1] > 0 and r[2] > 0 and r[3] > 0 and r[4] > 0]
        if len(px) >= 30:
            frames.append(S.one(px))
    df = pd.concat(frames, ignore_index=True)
    df['per'] = df.d.map(B.period_of)
    df = df[df.per.notna()]
    table = {}
    for rg in ('ALL', 'SIDE2', 'UP2'):
        sub = df[df.d.isin(set(reg.index[reg[rg].values]))]
        for kind in ('BO', 'OP'):
            s0 = sub[sub[kind + '_ok']]
            ent = s0.ent if kind == 'BO' else s0.no
            for r in ('ALL', 'P2', 'P3', 'P3V'):
                s = s0[s0[r]]
                table['%s|%s|%s' % (rg, kind, r)] = {p: stats(s[s.per == p], ent) for p, _, _ in B.PERIODS}
    json.dump(table, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    for key, cells in table.items():
        print('%-14s' % key, ' | '.join('%s n%s 고가평균%s 중앙%s ≥5%%:%s ≥10%%:%s 저가평균%s' % (p, cells[p].get('n'), cells[p].get('hiAvg'), cells[p].get('hiMed'), cells[p].get('ge5'), cells[p].get('ge10'), cells[p].get('loAvg')) for p in ('train', 'valid', 'test')))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
