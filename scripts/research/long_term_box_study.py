# -*- coding: utf-8 -*-
"""중장기 검색기 재설계 검증: 이익 우상향 + 전고점 뒤 깊은 조정 + 매수 관찰 박스 (연구 전용, 주문 연결 없음 - 2026-12-09 사용자 요청).

사용자 조건: 1) 재무적으로 이익이 우상향 2) 전고점 찍고 바닥에서 기어다니는 종목 3) 차트 보조지표 '매수 관찰 박스' 모양.
비교: 현재 중장기 메뉴(longTermQuality, menu_replay_batch 재현 신호 = 재무 관문 제외 근사)와 아무 종목(같은 날 무작위 5%).

입력(Oracle ~/lab5y): cache/<code>.json 5년 일봉, earn.json DART 분기 3개월 실적(접수일 다음 날부터 사용 - 미래 비참조),
  menu_sig_*.tsv(현재 메뉴 재현 신호).
조건(모두 신호일 t 종가까지만 사용):
  FIN   이익 우상향: 최근 4개 분기 영업이익 합(TTM) > 0, TTM > 1년 전 같은 4개 분기 합, 최근 분기 영업이익 ≥ 0,
        그리고 직전 완결 사업연도 영업이익 > 그 전 해 > 그 전전 해(2년 연속 증가).
  FIN1  FIN의 TTM 조건만(연간 2년 연속 증가 없음).
  LIQ   종가 ≥ 5,000원, 20일 평균 거래대금(종가×거래량) ≥ 30억(현재 중장기 관문과 같은 값, 시총은 자료 없음).
  BOX   js/chart-sr.js buyZone 그대로 이식: 최근 250봉 1년 고점 뒤 조정 ≥ max(15%, ATR20×4), 바닥 재방문 2회 이상(confirmed),
        현재가가 박스 하단 1/3(lower). BOXIN은 lower 또는 inside.
그룹: NEW(FIN&LIQ&BOX) · NEW_IN(FIN&LIQ&BOXIN) · NEW_TTM(FIN1&LIQ&BOX) · BOX_ONLY(LIQ&BOX) · FIN_ONLY(FIN&LIQ) · CUR · BASE.
매도: E20·E60·E120(n거래일째 종가) · BOXSTOP(종가가 박스 손절선=조정 최저가 아래면 다음 시가, 아니면 120거래일째 종가)
      · exit-v3(stop_close_study CLOSE_R, 운영 주도주와 같은 규칙). t+1 시가 매수, 비용 0.7%, 보유 중 재진입 금지.
초과 = 같은 매도 규칙의 BASE 평균 대비 %p. 기간 학습 2021~2023 · 검증 2024~2025.6 · 시험 2025.7~2026.8.
관문: 환경변수 GATE=K60이면 신호일 KOSPI 종가가 60일 이동평균 위인 날만 진입(하락장 매매 금지 규칙). 기본 ALL.
실행: [GATE=K60] python long_term_box_study.py <작업 폴더> <out.json> <menu_sig.tsv> [...]
"""
import json
import math
import os
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import stop_close_study as S  # noqa: E402

COST = 0.007
PERIODS = (('train', '20210101', '20231231'), ('valid', '20240101', '20250630'), ('test', '20250701', '20260831'))
EXITS = ('E20', 'E60', 'E120', 'BOXSTOP', 'exit-v3')
GROUPS = ('NEW', 'NEW_IN', 'NEW_TTM', 'BOX_ONLY', 'FIN_ONLY', 'CUR', 'BASE')
BASE_RATE = 0.05
SEED = 20261209
CUTOFF = '20261113'
Q = {'11013': 1, '11012': 2, '11014': 3, '11011': 4}


def period_of(d):
    for name, a, b in PERIODS:
        if a <= d <= b:
            return name
    return None


# ---------------- 재무(접수일 다음 날부터) ----------------
def earn_events(rows):
    """[(가용일 YYYYMMDD, (연도,분기), op3m, op3m_prev)] 가용일 순. 같은 분기는 뒤 보고가 덮어쓴다(정정)."""
    ev = []
    for r in rows or []:
        try:
            avail, year, rep, op, opp = str(r[0]), int(r[1]), str(r[2]), r[6], r[7]
        except (IndexError, TypeError, ValueError):
            continue
        if rep not in Q or op is None or opp is None:
            continue
        ev.append((avail, (year, Q[rep]), float(op), float(opp)))
    ev.sort(key=lambda x: x[0])
    return ev


def fin_state(known):
    """known: {(연도,분기): (op, prev)} -> (FIN, FIN1)."""
    if not known:
        return False, False
    qs = sorted(known)
    last4 = qs[-4:]
    if len(last4) < 4:
        return False, False
    # 연속 4개 분기인지
    seq = [y * 4 + q for y, q in last4]
    if seq != list(range(seq[0], seq[0] + 4)):
        return False, False
    ttm = sum(known[k][0] for k in last4)
    ttm_prev = sum(known[k][1] for k in last4)
    fin1 = ttm > 0 and ttm > ttm_prev and known[last4[-1]][0] >= 0
    if not fin1:
        return False, False
    # 직전 완결 사업연도: 4개 분기가 모두 알려진 가장 최근 연도
    years = sorted({y for y, _ in qs if all((y, q) in known for q in (1, 2, 3, 4))})
    if not years:
        return False, True
    y = years[-1]
    a_y = sum(known[(y, q)][0] for q in (1, 2, 3, 4))
    a_y1 = sum(known[(y, q)][1] for q in (1, 2, 3, 4))
    if (y - 1) in years:
        a_y2 = sum(known[(y - 1, q)][1] for q in (1, 2, 3, 4))
    else:
        return False, True
    return (a_y > a_y1 > a_y2 and a_y > 0), True


def fin_series(dates, ev):
    """일자별 (FIN, FIN1). 가용일 '다음 날'부터 반영."""
    fin = np.zeros(len(dates), dtype=bool)
    fin1 = np.zeros(len(dates), dtype=bool)
    known, k, state = {}, 0, (False, False)
    for i, d in enumerate(dates):
        changed = False
        while k < len(ev) and ev[k][0] < d:      # 접수일 당일은 쓰지 않는다
            known[ev[k][1]] = (ev[k][2], ev[k][3])
            k += 1
            changed = True
        if changed:
            state = fin_state(known)
        fin[i], fin1[i] = state
    return fin, fin1


# ---------------- 매수 관찰 박스 (js/chart-sr.js buyZone 이식) ----------------
def buy_zone(o, h, l, c, end):
    a0 = max(0, end - 249)
    H, L, C = h[a0:end + 1], l[a0:end + 1], c[a0:end + 1]
    n = len(C)
    if n < 40:
        return None
    price = C[-1]
    t0 = max(1, n - 20)
    pc = C[t0 - 1:n - 1]
    tr = np.maximum(H[t0:], pc) - np.minimum(L[t0:], pc)
    atr = float(tr.mean()) if len(tr) else price * 0.03
    peak_idx = n - 1 - int(np.argmax(H[::-1]))           # 같은 최고가면 마지막 위치(JS >=)
    anchor = float(L[peak_idx:].min())
    peak_high = float(H[peak_idx])
    if peak_high - anchor < max(atr * 4, peak_high * 0.15):
        return None
    tol = max(atr * 0.8, anchor * 0.025)
    near = np.nonzero(np.abs(L - anchor) <= tol)[0]
    if not len(near):
        return None
    visits, cur_end, min_close = 0, None, math.inf
    for i in near:
        if cur_end is None or i - cur_end >= 10:
            visits += 1
        cur_end = i
        min_close = min(min_close, C[i])
    floor = min(max(min_close, anchor), anchor + tol / 2)
    lo, hi = floor * (1 + max(2 * atr / floor, 0.08)), floor * 1.45
    bw, step = max(atr * 0.6, floor * 0.015), floor * 0.005
    levels = []
    lv = lo
    while lv <= hi:
        levels.append(lv)
        lv += step
    if not levels:
        return None
    lv = np.array(levels)
    w = 0.5 + np.arange(n) / n
    z = (C[None, :] - lv[:, None]) / bw
    dens = (np.exp(-z * z / 2) * w[None, :]).sum(axis=1)
    max_d = dens.max()
    peak = None
    for k in range(len(dens)):
        prev = dens[k - 1] if k > 0 else -1
        nxt = dens[k + 1] if k < len(dens) - 1 else -1
        if dens[k] >= prev and dens[k] >= nxt and dens[k] >= max_d * 0.6:
            peak = k
            break
    if peak is None or dens[peak] < 3:
        return None
    ceiling = lv[peak] + bw * 0.5
    if price > ceiling * 1.25:
        return None
    pos = (price - floor) / (ceiling - floor)
    status = 'below' if price < anchor * 0.99 else ('above' if price > ceiling else ('lower' if pos <= 0.34 else 'inside'))
    return {'status': status, 'confirmed': visits >= 2, 'stop': anchor}


# ---------------- 매도 ----------------
def run_exit(o, h, l, c, m60, i, name, stop):
    n = len(c)
    if i + 1 >= n:
        return None
    e = o[i + 1]
    if name in ('E20', 'E60', 'E120'):
        k = int(name[1:])
        return None if i + k >= n else (c[i + k] / e - 1 - COST, k)
    if name == 'BOXSTOP':
        for k in range(i + 1, min(i + 121, n)):
            if c[k] < stop:
                return None if k + 1 >= n else (o[k + 1] / e - 1 - COST, k + 1 - i)
        return None if i + 120 >= n else (c[i + 120] / e - 1 - COST, 120)
    ret, hd, cens, why = S.simulate(o, h, l, c, m60, i, 'CLOSE_R')
    return None if cens or why == 'hold' and i + hd >= n - 1 else (ret, hd)


def sequential(idx, o, h, l, c, m60, name, stops):
    out, until = [], -1
    for i in idx:
        if i <= until:
            continue
        r = run_exit(o, h, l, c, m60, i, name, stops.get(i, 0.0))
        if r is None:
            until = len(c)
            continue
        out.append((i, r[0]))
        until = i + r[1]
    return out


def summarize(rets):
    tr = np.asarray(rets, dtype=float)
    if not len(tr):
        return {'trades': 0}
    w, ls = tr[tr > 0], tr[tr <= 0]
    return {'trades': int(len(tr)), 'win': round(float((tr > 0).mean()) * 100, 1), 'avg': round(float(tr.mean()) * 100, 2),
            'pf': round(float(w.sum() / -ls.sum()), 2) if len(ls) and ls.sum() < 0 else None}


def main(lab, out_path, sig_paths):
    sig = pd.concat([pd.read_csv(p, sep='\t', dtype={'code': str, 'd': str}) for p in sig_paths], ignore_index=True)
    sig = sig[(sig.group == 'longTermQuality') & (sig.kind == 'primary') & (sig.d < CUTOFF)]
    cur_by_code = {code: set(g.d) for code, g in sig.groupby('code')}
    earn = json.load(open(os.path.join(lab, 'earn.json'), encoding='utf-8'))
    rng = np.random.default_rng(SEED)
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
              if r[0] < CUTOFF and r[1] > 0 and r[2] > 0 and r[3] > 0 and r[4] > 0]
        if len(px) < 260:
            continue
        dates = [r[0] for r in px]
        o, h, l, c, v = (np.array([r[k] for r in px], dtype=float) for k in (1, 2, 3, 4, 5))
        m60 = pd.Series(c).rolling(60).mean().values
        val20 = pd.Series(c * v).rolling(20).mean().values / 1e8
        hi250 = pd.Series(h).rolling(250, min_periods=40).max().values
        liq = (c >= 5000) & (val20 >= 30)
        fin, fin1 = fin_series(dates, earn_events(earn.get(code)))
        idx = {g: [] for g in GROUPS}
        stops = {}
        for i in range(249, len(c) - 1):
            if not period_of(dates[i]):
                continue
            if gate == 'K60' and dates[i] not in k60:
                continue
            if dates[i] in cur_by_code.get(code, ()):
                idx['CUR'].append(i)
            if rng.random() < BASE_RATE:
                idx['BASE'].append(i)
            if not liq[i]:
                continue
            if fin[i]:
                idx['FIN_ONLY'].append(i)
            if c[i] > hi250[i] * 0.85:          # 박스 전제(1년 고점 대비 15% 이상 조정)를 먼저 걸러 계산을 줄인다
                continue
            z = buy_zone(o, h, l, c, i)
            if not z or not z['confirmed'] or z['status'] not in ('lower', 'inside'):
                continue
            stops[i] = z['stop']
            lower = z['status'] == 'lower'
            if lower:
                idx['BOX_ONLY'].append(i)
            if fin[i] and lower:
                idx['NEW'].append(i)
                if len(examples) < 400:
                    examples.append((dates[i], code))
            if fin[i]:
                idx['NEW_IN'].append(i)
            if fin1[i] and lower:
                idx['NEW_TTM'].append(i)
        for g, lst in idx.items():
            for i in lst:
                signals[g][period_of(dates[i])] += 1
            for e in EXITS:
                if g in ('CUR', 'BASE', 'FIN_ONLY') and e == 'BOXSTOP':
                    continue
                for i, r in sequential(lst, o, h, l, c, m60, e, stops):
                    res[(g, e)][period_of(dates[i])].append(r)
        if nfile % 300 == 0:
            print(nfile, 'files', flush=True)
    table = {'|'.join(k): {p: summarize(vv) for p, vv in per.items()} for k, per in res.items()}
    for key, cells in table.items():
        g, e = key.split('|')
        base = table.get('BASE|' + e) or table['BASE|E120']
        for p in cells:
            if cells[p].get('trades') and base[p].get('trades'):
                cells[p]['excess'] = round(cells[p]['avg'] - base[p]['avg'], 2)
    out = {'gate': gate, 'signals': signals, 'table': table, 'examples': sorted(examples)[-60:]}
    json.dump(out, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('signals', signals)
    for g in GROUPS:
        for e in EXITS:
            cells = table.get(g + '|' + e)
            if not cells or not any(cells[p].get('trades') for p in cells):
                continue
            print('%-9s %-8s' % (g, e), ' | '.join('%s n%s avg%s pf%s ex%s' % (p, cells[p].get('trades'), cells[p].get('avg'),
                                                                                cells[p].get('pf'), cells[p].get('excess'))
                                                    for p in ('train', 'valid', 'test')))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3:])
