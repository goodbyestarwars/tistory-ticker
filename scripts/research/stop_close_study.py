# -*- coding: utf-8 -*-
"""QLP 매도 규칙 exit-v2의 손절 판정 방식 비교 (연구 전용, 실전·주문 연결 없음 - 2026-12-09 사용자 요청).

매수·자료·기간·보호(+10% 뒤 종가 < 60일선 -> 다음 시가)·최대 250거래일·비용 0.7%·보유 중 재진입 금지는
exit_rule_study.py의 선정 규칙 S10/MA60/250/NO와 같다. 손절 판정만 바꾼다(손절선 = 진입가 × 0.9).
  INTRA   기존: 장중 저가가 손절선에 닿으면 min(시가, 손절선)에 매도.
  CLOSE   종가가 손절선 이하면 다음 거래일 시가에 무조건 매도.
  CLOSE_R 종가가 손절선 이하면 다음 거래일 시가를 본다. 시가가 손절선 아래면 그 시가에 매도,
          손절선 이상으로 회복해 시작하면 계속 보유(이후 다시 같은 판정). (사용자 제안 규칙)
  MA5     % 손절 없음. 종가가 5일선 아래면 다음 거래일 시가 매도(+10% 뒤에도 5일선, 60일선 보호는 사실상 무의미).
  MA5_60  % 손절 없음. +10% 도달 전에는 종가 < 5일선 -> 다음 시가 매도, 도달 뒤에는 기존 60일선 보호.
  MA5_R   MA5_60과 같되 5일선 이탈 다음 날 시가가 전날 5일선 이상으로 회복해 시작하면 계속 보유.
  MA5_10  MA5_60 + 장중 -10% 손절(기존)을 바닥으로 함께 둔다.
구조·변동성 손절(2026-12-09 2차, 모두 +10% 뒤 60일선 보호·최대 250일 동일):
  STRUCT    눌림 저점 = 신호일까지 120봉 최고 종가 뒤 최저 저가(고점이 최근 2봉 안이면 최근 10봉 최저 저가).
            종가가 눌림 저점 아래면 다음 거래일 시가 매도. % 손절 없음.
  STRUCT_15 STRUCT + 장중 저가가 진입가 -15%에 닿으면 min(시가, -15%)에 매도(먼저 닿는 쪽).
  STRUCT_T  STRUCT + 시간 손절: 20거래일째까지 +10%를 한 번도 못 찍고 그날 종가가 진입가 +5% 미만이면 다음 시가 매도.
  ATR       손절선 = 진입가 - 2×ATR14(신호일). 장중 저가가 닿으면 min(시가, 손절선)(11/19 SATR와 같음).
  ATR_C     같은 손절선을 종가로 판정, 다음 거래일 시가 매도.
실행: python stop_close_study.py <작업 폴더> <shape.tsv> <out.json>
"""
import json
import os
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pullback_combo_study as P  # noqa: E402
import exit_rule_study as X  # noqa: E402

MODES = ('INTRA', 'CLOSE', 'CLOSE_R', 'MA5', 'MA5_60', 'MA5_R', 'MA5_10')
MODES2 = ('STRUCT', 'STRUCT_15', 'STRUCT_T', 'ATR', 'ATR_C')
from spring_index_study import atr14  # noqa: E402
HOLD = 250


def simulate(o, h, l, c, m60, i, mode, m5=None):
    """반환 (수익률, 보유일, 중도 절단, 끝난 이유)."""
    n = len(c)
    e = o[i + 1]
    sp = e * 0.9
    armed, pending = False, False
    for k in range(i + 1, min(i + 1 + HOLD, n)):
        days = k - i
        if pending:
            if mode in ('CLOSE', 'MA5', 'MA5_60', 'MA5_10') or (o[k] < (m5[k - 1] if mode == 'MA5_R' else sp)):
                return o[k] / e - 1 - P.COST, days, False, 'stop'
            pending = False  # 시가가 손절선 위로 회복 -> 계속 보유
        if mode in ('INTRA', 'MA5_10') and l[k] <= sp:
            return min(o[k], sp) / e - 1 - P.COST, days, False, 'stop'
        if h[k] >= e * 1.1:
            armed = True
        if armed and mode != 'MA5' and c[k] < m60[k] and k + 1 < n:
            return o[k + 1] / e - 1 - P.COST, days + 1, False, 'protect'
        if mode.startswith('MA5'):
            hit = c[k] < m5[k] and (mode == 'MA5' or not armed)
        else:
            hit = mode != 'INTRA' and c[k] <= sp
        if hit:
            if k + 1 >= n:
                break
            pending = True
    k = min(i + HOLD, n - 1)
    return c[k] / e - 1 - P.COST, k - i, i + HOLD > n - 1, 'hold'


def struct_low(c, l, i):
    a = max(0, i - 119)
    peak = a + int(np.argmax(c[a:i + 1]))
    if i - peak < 2:
        return float(np.min(l[max(0, i - 9):i + 1]))
    return float(np.min(l[peak + 1:i + 1]))


def simulate2(o, h, l, c, m60, atr, i, mode):
    n = len(c)
    e = o[i + 1]
    if mode.startswith('STRUCT'):
        line = struct_low(c, l, i)
    else:
        line = e - 2 * atr[i]
    floor = e * 0.85 if mode == 'STRUCT_15' else line if mode == 'ATR' else None
    armed, pending = False, False
    for k in range(i + 1, min(i + 1 + HOLD, n)):
        days = k - i
        if pending:
            return o[k] / e - 1 - P.COST, days, False, 'stop'
        if floor is not None and l[k] <= floor:
            return min(o[k], floor) / e - 1 - P.COST, days, False, 'stop'
        if h[k] >= e * 1.1:
            armed = True
        if armed and c[k] < m60[k] and k + 1 < n:
            return o[k + 1] / e - 1 - P.COST, days + 1, False, 'protect'
        hit = mode != 'ATR' and c[k] < line
        if mode == 'STRUCT_T' and not armed and days == 20 and c[k] < e * 1.05:
            if k + 1 < n:
                return o[k + 1] / e - 1 - P.COST, days + 1, False, 'time'
        if hit:
            if k + 1 >= n:
                break
            pending = True
    k = min(i + HOLD, n - 1)
    return c[k] / e - 1 - P.COST, k - i, i + HOLD > n - 1, 'hold'


def summarize(rows):
    keep, until = [], {}
    for d, code, i, r, hd, cs, why in sorted(rows):
        if code in until and i <= until[code]:
            continue
        keep.append((r, cs, why, hd))
        until[code] = i + hd
    if not keep:
        return {'trades': 0}
    tr = np.array([k[0] for k in keep])
    w, ls = tr[tr > 0], tr[tr <= 0]
    stops = np.array([k[0] for k in keep if k[2] == 'stop'])
    times = [k[0] for k in keep if k[2] == 'time']
    hd = np.array([k[3] for k in keep])
    return {'trades': int(len(tr)), 'win': round(float((tr > 0).mean()) * 100, 1),
            'avg': round(float(tr.mean()) * 100, 2),
            'pf': round(float(w.sum() / -ls.sum()), 2) if len(ls) and ls.sum() < 0 else None,
            'mdd': round(X.mdd(tr), 1), 'worst': round(float(tr.min()) * 100, 1),
            'stops': int(len(stops)), 'stopAvg': round(float(stops.mean()) * 100, 2) if len(stops) else None,
            'stopWorst': round(float(stops.min()) * 100, 1) if len(stops) else None,
            'holdMed': int(np.median(hd)), 'holdAvg': round(float(hd.mean()), 1),
            'timeExits': len(times), 'timeAvg': round(float(np.mean(times)) * 100, 2) if times else None,
            'censored': int(sum(k[1] for k in keep))}


def main(lab, shape_tsv, out_path):
    df, groups, up_side, data, src = P.prepare(lab, shape_tsv)
    qlp = groups['QLP 주도주 조용한 눌림(기존)']
    mask = qlp & up_side
    sig = df[mask.values if hasattr(mask, 'values') else mask][['d', 'code', 'i_', 'period']]
    out = {m: {'train': [], 'valid': [], 'test': []} for m in MODES + MODES2}
    dist = {'STRUCT': [], 'ATR': []}
    # 같은 신호에서 INTRA는 손절됐지만 CLOSE_R은 살아남은 경우의 최종 결과 비교
    saved = {'train': [], 'valid': [], 'test': []}
    for code, g in sig.groupby('code'):
        px = data[code]
        o, h, l, c = (np.array([r[k] for r in px], dtype=float) for k in (1, 2, 3, 4))
        m60 = pd.Series(c).rolling(60).mean().values
        m5 = pd.Series(c).rolling(5).mean().values
        atr = atr14(h, l, c)
        for d, i, per in zip(g.d, g.i_, g.period):
            res = {m: simulate(o, h, l, c, m60, int(i), m, m5) for m in MODES}
            res.update({m: simulate2(o, h, l, c, m60, atr, int(i), m) for m in MODES2})
            for m in MODES + MODES2:
                out[m][per].append((d, code, int(i)) + res[m])
            e = o[int(i) + 1]
            dist['STRUCT'].append(struct_low(c, l, int(i)) / e - 1)
            dist['ATR'].append(-2 * atr[int(i)] / e)
            if res['INTRA'][3] == 'stop' and res['CLOSE_R'][3] != 'stop':
                saved[per].append((res['INTRA'][0], res['CLOSE_R'][0]))
    table = {m: {p: summarize(v) for p, v in d.items()} for m, d in out.items()}
    sv = {p: {'n': len(v), 'intraAvg': round(float(np.mean([a for a, _ in v])) * 100, 2) if v else None,
              'closeRAvg': round(float(np.mean([b for _, b in v])) * 100, 2) if v else None,
              'closeRWin': round(float(np.mean([b > 0 for _, b in v])) * 100, 1) if v else None}
          for p, v in saved.items()}
    res = {'regime_source': src, 'signals': {p: int((sig.period == p).sum()) for p in ('train', 'valid', 'test')},
           'table': table, 'intraStoppedButCloseRSurvived': sv,
           'stopDistancePct': {k: {q: round(float(np.nanpercentile(v, q)) * 100, 1) for q in (10, 25, 50, 75, 90)}
                               for k, v in dist.items()},
           'structBeyond15Pct': round(float(np.mean(np.array(dist['STRUCT']) < -0.15)) * 100, 1),
           'structAboveEntryPct': round(float(np.mean(np.array(dist['STRUCT']) >= 0)) * 100, 1)}
    json.dump(res, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    pd.set_option('display.width', 220)
    print('신호', res['signals'])
    print(pd.DataFrame([dict(방식=m, 기간=p, **table[m][p]) for m in MODES + MODES2 for p in ('train', 'valid', 'test')]).set_index(['방식', '기간']))
    print('장중 손절됐지만 CLOSE_R로는 살아남은 신호(신호 단위, 재진입 금지 미적용):', sv)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3])
