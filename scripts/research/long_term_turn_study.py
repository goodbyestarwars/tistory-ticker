# -*- coding: utf-8 -*-
"""중장기 재설계 2차: 바닥에서 5일선을 올라탄 날 매수 + 익절/바닥 손절 (연구 전용, 주문 연결 없음 - 2026-12-09 사용자 요청).

1차(long_term_box_study.py)는 박스 하단에 있기만 하면 매수해 n거래일 고정 보유로 평가했다. 사용자 지적:
"거의 최하단에서 산 것이 더 빠지면 안 된다" -> 바닥에서 기다가 고개를 든 날(5일선 돌파)에 사고,
+10% 익절 / 바닥 이탈 손절로 끝날 때까지 들고 간다(보유 일수 고정 없음, 120거래일은 미결 정리 상한).

매수 신호(신호일 t 종가까지만 사용, t+1 시가 매수, 비용 0.7%, 보유 중 재진입 금지):
  공통 FIN(이익 우상향)·FIN1(분기 TTM만)·LIQ·BOX는 long_term_box_study와 같다. 단 BOX 위치는 below/above가 아닌 박스 안(lower·inside).
  X5  종가가 5일선 위로 올라선 날(전일 종가 ≤ 전일 5일선, 당일 종가 > 당일 5일선)이고 5일선이 전일보다 높다(기울기 위).
  T5  5일선 기울기가 꺾여 위로 선 날(5일선 당일 > 전일, 전일 ≤ 전전일), 종가가 5일선 위.
묶음: NEW_X5(FIN&LIQ&BOX&X5) · NEW_T5 · TTM_X5(FIN1&LIQ&BOX&X5) · BOX_X5(LIQ&BOX&X5) · CUR · BASE.
매도:
  TP10_BOT    장중 고가가 진입가 +10%면 max(시가, +10%)에 익절. 종가가 바닥(박스 anchor = 1년 고점 뒤 최저 저가) 아래면
              다음 날 시가가 바닥 아래일 때 그 시가에 손절(회복해 시작하면 보유, exit-v3와 같은 확인). 120거래일 미결이면 종가.
  TP15_BOT    익절 +15%, 나머지 같음.
  TP10_S10    익절 +10%, 손절은 종가 -10% + 다음 날 시가 확인(exit-v3 손절). 바닥 없는 CUR·BASE도 같은 규칙으로 비교.
  TP10_BOT10  TP10_BOT + 종가 -10% 손절 중 먼저 오는 쪽.
초과 = TP10_S10의 BASE 평균 대비 %p(바닥 손절 규칙은 BASE에 바닥이 없어 같은 규칙 비교 불가 -> 참고값).
3차(2026-12-09 사용자 승인 "ㅇㅇ"): 박스 바닥이 실제로 버텼는지와 손절 여유를 더한다.
  _H20/_H40  바닥(1년 고점 뒤 최저 저가)을 찍은 날이 신호일보다 20/40거래일 이상 앞(그 뒤 새 저점 없음은 정의상 성립).
  TP10_ATR   익절 +10%, 손절선 = 바닥 - ATR20 (종가 이탈 + 다음 날 시가 확인).  TP10_ATR2  바닥 - 2×ATR20.
실행: [GATE=K60] python long_term_turn_study.py <작업 폴더> <out.json> <menu_sig.tsv> [...]
"""
import json
import os
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import long_term_box_study as B  # noqa: E402

COST = B.COST
PERIODS = B.PERIODS
EXITS = ('TP10_BOT', 'TP15_BOT', 'TP10_S10', 'TP10_BOT10', 'TP10_ATR', 'TP10_ATR2')
GROUPS = ('NEW_X5', 'NEW_T5', 'TTM_X5', 'BOX_X5', 'NEW_X5_H20', 'NEW_X5_H40', 'TTM_X5_H20', 'TTM_X5_H40',
          'BOX_X5_H20', 'BOX_X5_H40', 'CUR', 'BASE')
HOLD = 120


def run_exit(o, h, l, c, i, name, bot):
    bottom, atr = bot
    if name in ('TP10_ATR', 'TP10_ATR2'):
        if bottom <= 0:
            return None
        bottom = bottom - atr * (2 if name == 'TP10_ATR2' else 1)
    n = len(c)
    if i + 1 >= n:
        return None
    e = o[i + 1]
    tp = e * (1.15 if name == 'TP15_BOT' else 1.10)
    use_bot = name in ('TP10_BOT', 'TP15_BOT', 'TP10_BOT10', 'TP10_ATR', 'TP10_ATR2') and bottom > 0
    use_pct = name in ('TP10_S10', 'TP10_BOT10')
    line = max(bottom if use_bot else 0, e * 0.9 if use_pct else 0)
    pending = False
    for k in range(i + 1, min(i + 1 + HOLD, n)):
        if pending:
            if o[k] < line:
                return o[k] / e - 1 - COST, k - i, 'stop'
            pending = False
        if h[k] >= tp:
            return max(o[k], tp) / e - 1 - COST, k - i, 'tp'
        if line and c[k] < line:
            if k + 1 >= n:
                return None
            pending = True
    if i + HOLD >= n:
        return None                      # 아직 끝나지 않은 거래는 뺀다
    return c[i + HOLD] / e - 1 - COST, HOLD, 'time'


def sequential(idx, o, h, l, c, name, bottoms):
    out, until = [], -1
    for i in idx:
        if i <= until:
            continue
        r = run_exit(o, h, l, c, i, name, bottoms.get(i, (0.0, 0.0)))
        if r is None:
            until = len(c)
            continue
        out.append((i, r))
        until = i + r[1]
    return out


def summarize(rows):
    if not rows:
        return {'trades': 0}
    tr = np.array([r[0] for r in rows])
    hd = np.array([r[1] for r in rows])
    why = [r[2] for r in rows]
    w, ls = tr[tr > 0], tr[tr <= 0]
    return {'trades': int(len(tr)), 'win': round(float((tr > 0).mean()) * 100, 1), 'avg': round(float(tr.mean()) * 100, 2),
            'pf': round(float(w.sum() / -ls.sum()), 2) if len(ls) and ls.sum() < 0 else None,
            'tpPct': round(why.count('tp') / len(why) * 100, 1), 'stopPct': round(why.count('stop') / len(why) * 100, 1),
            'timePct': round(why.count('time') / len(why) * 100, 1),
            'stopAvg': round(float(np.mean([r[0] for r in rows if r[2] == 'stop'])) * 100, 2) if 'stop' in why else None,
            'holdMed': int(np.median(hd)), 'worst': round(float(tr.min()) * 100, 1)}


def main(lab, out_path, sig_paths):
    sig = pd.concat([pd.read_csv(p, sep='\t', dtype={'code': str, 'd': str}) for p in sig_paths], ignore_index=True)
    sig = sig[(sig.group == 'longTermQuality') & (sig.kind == 'primary') & (sig.d < B.CUTOFF)]
    cur_by_code = {code: set(g.d) for code, g in sig.groupby('code')}
    earn = json.load(open(os.path.join(lab, 'earn.json'), encoding='utf-8'))
    rng = np.random.default_rng(B.SEED)
    gate = os.environ.get('GATE', 'ALL')
    kp = json.load(open(os.path.join(lab, 'kospi_naver.json'), encoding='utf-8'))['rows']
    kc = pd.Series([r['close'] for r in kp], index=[r['date'] for r in kp])
    k60 = set(kc.index[(kc > kc.rolling(60).mean()).values])
    res = {(g, e): {p: [] for p, _, _ in PERIODS} for g in GROUPS for e in EXITS}
    signals = {g: {p: 0 for p, _, _ in PERIODS} for g in GROUPS}
    examples = []
    files = sorted(f for f in os.listdir(os.path.join(lab, 'cache')) if f.endswith('.json'))
    for nfile, f in enumerate(files, 1):
        code = f[:6]
        px = [r for r in json.load(open(os.path.join(lab, 'cache', f), encoding='utf-8'))['px']
              if r[0] < B.CUTOFF and r[1] > 0 and r[2] > 0 and r[3] > 0 and r[4] > 0]
        if len(px) < 260:
            continue
        dates = [r[0] for r in px]
        o, h, l, c, v = (np.array([r[k] for r in px], dtype=float) for k in (1, 2, 3, 4, 5))
        m5 = pd.Series(c).rolling(5).mean().values
        val20 = pd.Series(c * v).rolling(20).mean().values / 1e8
        hi250 = pd.Series(h).rolling(250, min_periods=40).max().values
        liq = (c >= 5000) & (val20 >= 30)
        fin, fin1 = B.fin_series(dates, B.earn_events(earn.get(code)))
        idx = {g: [] for g in GROUPS}
        bottoms = {}
        for i in range(249, len(c) - 1):
            per = B.period_of(dates[i])
            if not per or (gate == 'K60' and dates[i] not in k60):
                continue
            if dates[i] in cur_by_code.get(code, ()):
                idx['CUR'].append(i)
            if rng.random() < B.BASE_RATE:
                idx['BASE'].append(i)
            if not liq[i] or c[i] > hi250[i] * 0.85:
                continue
            x5 = c[i - 1] <= m5[i - 1] and c[i] > m5[i] and m5[i] > m5[i - 1]
            t5 = m5[i] > m5[i - 1] and m5[i - 1] <= m5[i - 2] and c[i] > m5[i]
            if not (x5 or t5):
                continue
            z = B.buy_zone(o, h, l, c, i)
            if not z or not z['confirmed'] or z['status'] not in ('lower', 'inside'):
                continue
            a0 = max(0, i - 249)
            peak = a0 + (i - a0) - int(np.argmax(h[a0:i + 1][::-1]))
            held = i - (peak + int(np.argmin(l[peak:i + 1])))      # 바닥을 찍은 뒤 지난 거래일
            pc = c[i - 20:i]
            atr = float((np.maximum(h[i - 19:i + 1], pc) - np.minimum(l[i - 19:i + 1], pc)).mean())
            bottoms[i] = (z['stop'], atr)
            if x5:
                tags = ['BOX_X5'] + (['NEW_X5'] if fin[i] else []) + (['TTM_X5'] if fin1[i] else [])
                if fin[i]:
                    examples.append((dates[i], code, held))
                for t in tags:
                    idx[t].append(i)
                    for hmin in (20, 40):
                        if held >= hmin:
                            idx['%s_H%d' % (t, hmin)].append(i)
            if t5 and fin[i]:
                idx['NEW_T5'].append(i)
        for g, lst in idx.items():
            for i in lst:
                signals[g][B.period_of(dates[i])] += 1
            for e in EXITS:
                if g in ('CUR', 'BASE') and e != 'TP10_S10' or e in ('TP15_BOT', 'TP10_BOT10') and '_H' in g:
                    continue
                for i, r in sequential(lst, o, h, l, c, e, bottoms):
                    res[(g, e)][B.period_of(dates[i])].append(r)
        if nfile % 500 == 0:
            print(nfile, 'files', flush=True)
    table = {'|'.join(k): {p: summarize(vv) for p, vv in per.items()} for k, per in res.items()}
    base = table['BASE|TP10_S10']
    for key, cells in table.items():
        for p in cells:
            if cells[p].get('trades') and base[p].get('trades'):
                cells[p]['excess'] = round(cells[p]['avg'] - base[p]['avg'], 2)
    json.dump({'gate': gate, 'signals': signals, 'table': table, 'examples': sorted(examples)[-80:]},
              open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('gate', gate, 'signals', signals)
    for g in GROUPS:
        for e in EXITS:
            cells = table[g + '|' + e]
            if not any(cells[p].get('trades') for p in cells):
                continue
            print('%-7s %-10s' % (g, e), ' | '.join(
                '%s n%s avg%s win%s pf%s tp%s st%s tm%s hold%s ex%s' % (
                    p, x.get('trades'), x.get('avg'), x.get('win'), x.get('pf'), x.get('tpPct'), x.get('stopPct'),
                    x.get('timePct'), x.get('holdMed'), x.get('excess'))
                for p in ('train', 'valid', 'test') for x in [cells[p]]))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3:])
