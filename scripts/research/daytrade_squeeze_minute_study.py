# -*- coding: utf-8 -*-
"""수렴 돌파 단타의 1분봉 검증 (연구용, 실전·주문 연결 없음 - 2026-11-22 사용자 승인 "새로 받아").

입력: daytrade_squeeze_minute_plan.py 의 items(처리군 P3 / 대조군 CTL, t+1 거래일, 전일 고가) + 받은 1분봉(<code>_<day>.json).
매수(결과 보기 전 고정): 그날 분봉에서 전일 고가에 처음 닿는 분. 첫 봉 시가가 이미 전일 고가 이상이면 시가. 진입가 = 그 가격 x 1.001(슬리피지).
  진입 분의 저가는 돌파 전 값일 수 있어 첫 봉 시가가 전일 고가 이상일 때만 손절 판정에 쓴다. 진입 분의 고가는 익절 판정에 쓴다(보수적이지 않음, 분 단위 한계).
매도 격자: 익절 +3%/+5% x 손절 -2%/-3%/-5%/없음, 그리고 장 마감(마지막 봉 종가). 같은 분봉에서 둘 다 닿으면 손절 먼저. 비용 왕복 0.3%.
핵심: +5% 먼저 vs -3% 먼저(first touch), MFE/MAE. 처리군-대조군 평균 차이에 날짜 묶음 부트스트랩 95% 구간(2,000회)을 붙인다.
실행: python daytrade_squeeze_minute_study.py <items.json> <분봉 폴더> <out.json>
"""
import json
import os
import sys

import numpy as np

COST, SLIP = 0.003, 0.001
TPS, SLS = (0.03, 0.05), (0.02, 0.03, 0.05, None)


def load(item, folder):
    p = os.path.join(folder, '%s_%s.json' % (item['code'], item['day']))
    if not os.path.exists(p):
        return None
    bars = [b for b in json.load(open(p, encoding='utf-8')).get('bars') or [] if b[2] > 0 and b[3] > 0]
    return bars if len(bars) >= 300 else None


def simulate(item, bars):
    H = item['prevHigh']
    ei, base = None, None
    for i, b in enumerate(bars):
        if i == 0 and b[1] >= H:
            ei, base = 0, b[1]
            break
        if b[2] >= H:
            ei, base = i, max(b[1], H) if i else H
            break
    if ei is None:
        return None
    ent = base * (1 + SLIP)
    gap = ei == 0 and bars[0][1] >= H
    rest = bars[ei:]
    # 진입 분: 고가는 쓰고 저가는 갭 진입일 때만 쓴다
    path = [(b[2], b[3] if (k > 0 or gap) else None, b[4]) for k, b in enumerate(rest)]
    out = {'ent': ent, 'mfe': max(p[0] for p in path) / ent - 1, 'mae': min((p[1] for p in path if p[1] is not None), default=ent) / ent - 1,
           'close': bars[-1][4] / ent - 1 - COST}
    # first touch +5 vs -3
    ft = 0
    for h, l, c in path:
        up, dn = h >= ent * 1.05, l is not None and l <= ent * 0.97
        if dn:
            ft = -1
            break
        if up:
            ft = 1
            break
    out['ft'] = ft
    for tp in TPS:
        for sl in SLS:
            r = None
            for h, l, c in path:
                if sl is not None and l is not None and l <= ent * (1 - sl):
                    r = -sl
                    break
                if h >= ent * (1 + tp):
                    r = tp
                    break
            out['tp%d_sl%s' % (tp * 100, 'X' if sl is None else int(sl * 100))] = (r if r is not None else bars[-1][4] / ent - 1) - COST
    return out


def summarize(x):
    x = np.asarray(x, dtype=float)
    if not len(x):
        return {'n': 0}
    w, ls = x[x > 0], x[x <= 0]
    return {'n': int(len(x)), 'avg': round(float(x.mean()) * 100, 2), 'win': round(float((x > 0).mean()) * 100, 1),
            'pf': round(float(w.sum() / -ls.sum()), 2) if len(ls) and ls.sum() < 0 else None}


def boot_diff(a, b, da, db, n=2000, seed=7):
    """처리군-대조군 평균 차(%p) 의 날짜 묶음 부트스트랩 95% 구간."""
    rng = np.random.default_rng(seed)
    days = sorted(set(da) | set(db))
    ia = {d: [] for d in days}
    ib = {d: [] for d in days}
    for v, d in zip(a, da):
        ia[d].append(v)
    for v, d in zip(b, db):
        ib[d].append(v)
    diffs = []
    for _ in range(n):
        pick = rng.choice(len(days), len(days))
        xa = [v for k in pick for v in ia[days[k]]]
        xb = [v for k in pick for v in ib[days[k]]]
        if xa and xb:
            diffs.append(np.mean(xa) - np.mean(xb))
    return [round(float(np.percentile(diffs, 2.5)) * 100, 2), round(float(np.percentile(diffs, 97.5)) * 100, 2)]


def main(items_path, folder, out_path):
    items = json.load(open(items_path, encoding='utf-8'))['items']
    res = {'P3': [], 'CTL': []}
    miss = {'P3': 0, 'CTL': 0, 'noBreak': 0}
    for it in items:
        bars = load(it, folder)
        if bars is None:
            miss[it['kind']] += 1
            continue
        r = simulate(it, bars)
        if r is None:
            miss['noBreak'] += 1
            continue
        res[it['kind']].append((it['day'], r))
    keys = ['close'] + ['tp%d_sl%s' % (tp * 100, 'X' if sl is None else int(sl * 100)) for tp in TPS for sl in SLS]
    table = {'missing': miss}
    for kind in ('P3', 'CTL'):
        rs = [r for _, r in res[kind]]
        t = {'n': len(rs), 'mfeAvg': round(float(np.mean([r['mfe'] for r in rs])) * 100, 2) if rs else None,
             'maeAvg': round(float(np.mean([r['mae'] for r in rs])) * 100, 2) if rs else None,
             'first+5': round(float(np.mean([r['ft'] == 1 for r in rs])) * 100, 1) if rs else None,
             'first-3': round(float(np.mean([r['ft'] == -1 for r in rs])) * 100, 1) if rs else None}
        for k in keys:
            t[k] = summarize([r[k] for r in rs])
        table[kind] = t
    table['diff'] = {k: {'delta': round(table['P3'][k]['avg'] - table['CTL'][k]['avg'], 2),
                         'ci95': boot_diff([r[k] for _, r in res['P3']], [r[k] for _, r in res['CTL']],
                                           [d for d, _ in res['P3']], [d for d, _ in res['CTL']])} for k in keys if table['P3'][k].get('n') and table['CTL'][k].get('n')}
    json.dump(table, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(json.dumps({k: table[k] for k in ('missing',)}, ensure_ascii=False))
    for kind in ('P3', 'CTL'):
        t = table[kind]
        print(kind, 'n', t['n'], 'MFE', t['mfeAvg'], 'MAE', t['maeAvg'], '+5먼저', t['first+5'], '-3먼저', t['first-3'])
    for k in keys:
        print('%-10s' % k, 'P3', table['P3'][k], '| CTL', table['CTL'][k], '| 차', table['diff'].get(k))


if __name__ == '__main__':
    main(*sys.argv[1:4])
