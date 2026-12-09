# -*- coding: utf-8 -*-
"""검색기 알고리즘 2단계: 사용자 규칙을 넣은 기간별 전수 탐색 (연구 전용, 주문 연결 없음 - 2026-12-09 사용자 위임).

사용자 규칙(2026-12-09 "검색기는 너에게 일임, 다만 아래는 반영"):
  1) 하락장 거래 금지 — 중장기·신저가(바닥권) 계열은 용인.
     하락장 = KOSPI 종가가 60일 이동평균 아래(운영 주도주 marketRest와 같은 정의).
     단타·스윙은 바닥 계열(바닥 형성·쌍바닥·역헤드앤숄더·바닥 박스 돌파·옆배열 돌파·저점 높이기)이 아니면 하락장 신호를 뺀다.
     중장기·바닥 계열은 관문 없이 두되, 'KOSPI 60일선 위'를 거르기 후보로 남긴다.
  2) 단타 2~3일, 3) 스윙 1~2주(5·7·10거래일), 4) 중장기 3주 이상(15·20·40·60·120·250거래일) — 상한 일수.
  5) 기간별로 익절·손절을 따로 찾는다. 6) 승률이 아니라 손익비: 평균 이익 / 평균 손실 ≥ 1.5를 학습·검증 모두 요구.
매도 격자(익절 '없음' = 추적 손절·상한으로만 정리. 추적 = 고가가 진입가×(1+tr)에 닿은 뒤 최고 종가×(1-tr) 종가 이탈):
  단타   익절 5·7·10·15%·없음 × 손절 신호일 저가·-2·-3·-5% × 상한 2·3일 × 추적 없음·3·5%
  스윙   익절 10·15·20·30%·없음 × 손절 신호일 저가·20일 저가·-3·-5·-7·-10% × 상한 5·7·10일 × 추적 없음·5·8%
  중장기 익절 20·30·50%·없음 × 손절 40일 저가·60일 저가·-7·-10·-15·-20% × 상한 15·20·40·60·120·250일 × 추적 없음·10·15%
  일봉에 ±30.5% 넘는 하루 변동(수정주가 오류, 5년 349만 봉 중 123개)이 보유 중 끼면 그 거래는 뺀다.
  자료 끝까지 끝나지 않은 보유는 마지막 종가로 평가(중도 절단 거래를 빼면 손절만 남는 왜곡).
  손절은 종가 이탈 뒤 다음 날 시가가 여전히 아래면 그 시가(exit-v3와 같은 확인). 비용 0.7%. 20일 거래대금 10억 이상.
거르기: 특징 25개 단일 + 상위 25개의 2개 조합(3개 조합은 과적합 위험으로 뺌). 표본 학습 100·검증 50건 이상.
선정: 학습·검증 모두 무작위(같은 관문·같은 매도) 대비 초과>0, 손익비≥1.5인 조합 중 min(학습 초과, 검증 초과) 최대.
  시험(2025-07~2026-08)은 선정에 쓰지 않는다. 신뢰도 = 상위 20개 후보 중 시험에서도 초과>0인 비율.
각 검색기를 단타·스윙·중장기 세 기간 모두로 평가해 가장 맞는 기간을 찾는다.
실행: [MINVAL=10] python scanner_algo_study.py <lab5y> <out.json>
"""
import itertools
import json
import os
import sys

import numpy as np
from numba import njit

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import long_term_box_study as B  # noqa: E402
import scanner_grid_study as G  # noqa: E402

COST = 0.007
PERIODS = ('train', 'valid', 'test')
BOTTOM = {'bottomFormation', 'doubleBottom', 'invHeadShoulders', 'baseBreakout', 'revSideBreakout', 'risingLows'}
MINN = {'train': 100, 'valid': 50}
MIN_PAYOFF = 1.5
NONE_TP = 9.0


def grid(h):
    if h == 'day':
        it = itertools.product((.05, .07, .10, .15, NONE_TP), ((1, 0), (0, -.02), (0, -.03), (0, -.05)), (2, 3), (0, .03, .05))
    elif h == 'swing':
        it = itertools.product((.10, .15, .20, .30, NONE_TP), ((1, 0), (2, 0), (0, -.03), (0, -.05), (0, -.07), (0, -.10)),
                               (5, 7, 10), (0, .05, .08))
    else:
        it = itertools.product((.20, .30, .50, NONE_TP), ((3, 0), (4, 0), (0, -.07), (0, -.10), (0, -.15), (0, -.20)),
                               (15, 20, 40, 60, 120, 250), (0, .10, .15))
    return [(tp, sk, sv, cap, tr) for tp, (sk, sv), cap, tr in it]


def name(x):
    tp, sk, sv, cap, tr = x
    stop = {1: '신호일 저가', 2: '20일 저가', 3: '40일 저가', 4: '60일 저가'}.get(sk) or '%d%%' % round(sv * 100)
    t = '익절 없음' if tp >= NONE_TP else '익절 +%d%%' % round(tp * 100)
    return '%s / 손절 %s / 최대 %d일%s' % (t, stop, cap, (' / 추적 %d%%' % round(tr * 100)) if tr else '')


@njit(cache=True)
def simulate(O, H, L, C, gidx, gend, lines, tp_a, sk_a, sv_a, cap_a, tr_a, R, HD):
    for s in range(len(gidx)):
        g = gidx[s]
        end = gend[s]
        if g + 1 > end:
            continue
        e = O[g + 1]
        for x in range(len(tp_a)):
            tp = tp_a[x]
            sk = sk_a[x]
            tr = tr_a[x]
            line = e * (1 + sv_a[x]) if sk == 0 else lines[s, sk - 1]
            if line >= e * 0.995:
                line = e * 0.995
            pend = False
            armed = False
            maxc = e
            ret = np.nan
            hold = 0
            lim = min(g + cap_a[x], end)
            k = g + 1
            bad = False
            while k <= lim:
                # 일봉 캐시의 수정주가 오류(가격제한폭 ±30% 초과 하루 변동, 예 003060 2026-05-08 +1286%)가 낀 거래는 버린다.
                if abs(C[k] / C[k - 1] - 1) > 0.305 or abs(O[k] / C[k - 1] - 1) > 0.305:
                    bad = True
                    break
                if pend:
                    if O[k] < line:
                        ret = O[k] / e - 1
                        hold = k - g
                        break
                    pend = False
                if H[k] >= e * (1 + tp):
                    ret = max(O[k], e * (1 + tp)) / e - 1
                    hold = k - g
                    break
                if tr > 0:
                    if H[k] >= e * (1 + tr):
                        armed = True
                    if armed:
                        if C[k] > maxc:
                            maxc = C[k]
                        if maxc * (1 - tr) > line:
                            line = maxc * (1 - tr)
                if C[k] < line:
                    pend = True
                k += 1
            if bad:
                continue
            if np.isnan(ret):
                if g + cap_a[x] <= end:
                    ret = C[g + cap_a[x]] / e - 1
                    hold = cap_a[x]
                else:
                    # 자료 끝(2026-11-12)까지 상한에 못 미친 보유는 마지막 종가로 평가한다. 빼면 시험 기간 중장기가
                    # 일찍 손절된 거래만 남아 승률 2~15%로 왜곡됐다(2026-12-09 1차 실행).
                    ret = C[end] / e - 1
                    hold = end - g
            if not np.isnan(ret):
                R[s, x] = ret - COST
                HD[s, x] = hold


def make_filters(X, P):
    tr = (P == 'train')
    filters = [('전체', np.ones(len(P), bool))]
    for f in G.FEATS:
        col = X[f].values
        if f in ('k60', 'fin', 'fin1'):
            filters.append(('%s=1' % f, col == 1))
            continue
        vals = col[tr & ~np.isnan(col)]
        if len(vals) < 100:
            continue
        for q in (20, 40, 60, 80):
            t = float(np.percentile(vals, q))
            filters.append(('%s≥%.4g' % (f, t), col >= t))
            filters.append(('%s≤%.4g' % (f, t), col <= t))
    return filters


def evaluate(masks, R, P):
    M = np.array([m for _, m in masks], dtype=np.float32)
    ok = ~np.isnan(R)
    Rz = np.where(ok, R, 0.0).astype(np.float32)
    pos = (Rz > 0).astype(np.float32)
    neg = ((Rz <= 0) & ok).astype(np.float32)
    out = {}
    for p in PERIODS:
        Mp = M * (P == p)[None, :].astype(np.float32)
        cnt = Mp @ ok.astype(np.float32)
        sm = Mp @ Rz
        sp, cp = Mp @ (Rz * pos), Mp @ pos
        sn, cn = Mp @ (Rz * neg), Mp @ neg
        with np.errstate(invalid='ignore', divide='ignore'):
            out[p] = {'mean': sm / cnt, 'n': cnt, 'payoff': (sp / cp) / (-sn / cn), 'win': cp / cnt}
    return out


def search(R, P, X, base):
    filters = make_filters(X, P)
    ev = evaluate(filters, R, P)

    def score(ev):
        t, v = ev['train'], ev['valid']
        ext, exv = t['mean'] - base['train'][None, :], v['mean'] - base['valid'][None, :]
        ok = (t['n'] >= MINN['train']) & (v['n'] >= MINN['valid']) & (t['payoff'] >= MIN_PAYOFF) & (v['payoff'] >= MIN_PAYOFF)
        return np.where(ok, np.minimum(ext, exv), -np.inf), np.where(t['n'] >= MINN['train'], ext, -np.inf)

    sc, sct = score(ev)
    best = np.max(np.where(np.isfinite(sct), sct, -np.inf), axis=1)
    order = [i for i in np.argsort(-best) if i > 0 and np.isfinite(best[i])][:25]
    combos = []
    for a, b in itertools.combinations(order, 2):
        fa, fb = filters[a][0], filters[b][0]
        if fa.split('≥')[0].split('≤')[0].split('=')[0] == fb.split('≥')[0].split('≤')[0].split('=')[0]:
            continue
        combos.append((fa + ' & ' + fb, filters[a][1] & filters[b][1]))
    allf = filters + combos
    if combos:
        ev2 = evaluate(combos, R, P)
        for p in PERIODS:
            for k in ev[p]:
                ev[p][k] = np.vstack([ev[p][k], ev2[p][k]])
        sc, _ = score(ev)
    flat = np.argsort(-sc, axis=None)
    cands, seen = [], set()
    for k in flat:
        fi, xi = np.unravel_index(k, sc.shape)
        if not np.isfinite(sc[fi, xi]) or sc[fi, xi] <= 0:
            break
        if fi in seen:
            continue
        seen.add(fi)
        cands.append({'filter': allf[fi][0], 'fi': int(fi), 'xi': int(xi), 'score': round(float(sc[fi, xi]) * 100, 2),
                      'cells': {p: {'n': int(ev[p]['n'][fi, xi]), 'avg': round(float(ev[p]['mean'][fi, xi]) * 100, 2),
                                    'excess': round(float(ev[p]['mean'][fi, xi] - base[p][xi]) * 100, 2),
                                    'payoff': round(float(ev[p]['payoff'][fi, xi]), 2) if np.isfinite(ev[p]['payoff'][fi, xi]) else None,
                                    'win': round(float(ev[p]['win'][fi, xi]) * 100, 1)} for p in PERIODS}})
        if len(cands) >= 20:
            break
    return cands, allf, len(allf)


def trades(gis, gend, lines, x, P, O, H, L, C):
    R = np.full((len(gis), 1), np.nan)
    HD = np.zeros((len(gis), 1), dtype=np.int32)
    simulate(O, H, L, C, gis, gend, lines, np.array([x[0]]), np.array([x[1]], dtype=np.int64), np.array([x[2]]),
             np.array([x[3]], dtype=np.int64), np.array([x[4]]), R, HD)
    out = {p: [] for p in PERIODS}
    until = {}
    for k in np.argsort(gis, kind='stable'):
        if gend[k] in until and gis[k] <= until[gend[k]] or np.isnan(R[k, 0]):
            continue
        out[P[k]].append((R[k, 0], HD[k, 0]))
        until[gend[k]] = gis[k] + HD[k, 0]
    res = {}
    for p, v in out.items():
        if not v:
            res[p] = {'trades': 0}
            continue
        r = np.array([a for a, _ in v])
        w, ls = r[r > 0], r[r <= 0]
        res[p] = {'trades': len(r), 'avg': round(float(r.mean()) * 100, 2), 'win': round(float((r > 0).mean()) * 100, 1),
                  'avgWin': round(float(w.mean()) * 100, 2) if len(w) else None,
                  'avgLoss': round(float(ls.mean()) * 100, 2) if len(ls) else None,
                  'payoff': round(float(w.mean() / -ls.mean()), 2) if len(w) and len(ls) and ls.mean() < 0 else None,
                  'pf': round(float(w.sum() / -ls.sum()), 2) if ls.sum() < 0 else None,
                  'holdMed': int(np.median([b for _, b in v]))}
    return res


def main(lab, out_path):
    O, H, L, C, F, index = G.load(lab)
    F['period'] = [B.period_of(x) for x in F.d]
    sig = G.load_signals()
    key = dict(zip(zip(F.code, F.d), F.gi))
    sig['gi'] = [key.get((c, d)) for c, d in zip(sig.code, sig.d)]
    sig = sig.dropna(subset=['gi'])
    sig['gi'] = sig.gi.astype(np.int64)
    sig = G.thin(sig, F)
    sig = sig[F.period.notna().values[sig.gi.values]]
    minval = float(os.environ.get('MINVAL', '10'))
    sig = sig[F.lval.values[sig.gi.values] >= np.log10(minval)]
    print('signals', sig.scanner.value_counts().to_dict(), flush=True)
    rng = np.random.default_rng(20261209)
    liq = (F.liq.values == 1) & F.period.notna().values & (F.lval.values >= np.log10(minval))
    base_all = np.nonzero(liq & (rng.random(len(F)) < 0.03))[0]
    k60 = F.k60.values == 1
    results = {}
    for h in ('day', 'swing', 'long'):
        gd = grid(h)
        arr = (np.array([x[0] for x in gd]), np.array([x[1] for x in gd], dtype=np.int64), np.array([x[2] for x in gd]),
               np.array([x[3] for x in gd], dtype=np.int64), np.array([x[4] for x in gd]))

        def run(gis):
            gis = np.asarray(gis, dtype=np.int64)
            lines = F[['low1', 'low20', 'low40', 'low60']].values[gis].astype(float)
            gend = F.gend.values[gis].astype(np.int64)
            R = np.full((len(gis), len(gd)), np.nan)
            HD = np.zeros((len(gis), len(gd)), dtype=np.int32)
            simulate(O, H, L, C, gis, gend, lines, *arr, R, HD)
            return R, lines, gend

        bases = {}
        for gated in (False, True):
            bg = base_all[k60[base_all]] if gated else base_all
            Rb, _, _ = run(bg)
            Pb = F.period.values[bg]
            bases[gated] = {p: np.nanmean(Rb[Pb == p], axis=0) for p in PERIODS}
        for sc in G.HORIZON:
            gated = h != 'long' and sc not in BOTTOM
            gis = np.sort(sig[sig.scanner == sc].gi.values)
            if gated:
                gis = gis[k60[gis]]
            P = F.period.values[gis]
            label = '%s|%s' % (sc, h)
            if (P == 'train').sum() < MINN['train'] or (P == 'valid').sum() < MINN['valid']:
                results[label] = {'scanner': sc, 'label': G.LABEL[sc], 'horizon': h, 'gated': gated, 'verdict': '표본 부족',
                                  'signals': {p: int((P == p).sum()) for p in PERIODS}}
                continue
            R, lines, gend = run(gis)
            X = F.iloc[gis][G.FEATS].reset_index(drop=True)
            base = bases[gated]
            cands, allf, nf = search(R, P, X, base)
            res = {'scanner': sc, 'label': G.LABEL[sc], 'horizon': h, 'gated': gated,
                   'signals': {p: int((P == p).sum()) for p in PERIODS}, 'combosTested': int(nf * len(gd))}
            plain = {}
            for p in PERIODS:
                m = np.nanmean(R[P == p], axis=0) - base[p]
                plain[p] = m
            xi0 = int(np.nanargmax(np.minimum(plain['train'], plain['valid'])))
            res['plain'] = {'exit': name(gd[xi0]), 'excess': {p: round(float(plain[p][xi0]) * 100, 2) for p in PERIODS}}
            if cands:
                reliab = float(np.mean([c['cells']['test']['excess'] > 0 for c in cands if c['cells']['test']['n'] >= 20] or [0]))
                best = cands[0]
                mask = allf[best['fi']][1]
                tl = trades(gis[mask], gend[mask], lines[mask], gd[best['xi']], P[mask], O, H, L, C)
                res.update({'reliability': round(reliab * 100), 'candidates': [
                    {'filter': c['filter'], 'exit': name(gd[c['xi']]), 'cells': c['cells']} for c in cands[:5]],
                    'chosen': {'filter': best['filter'], 'exit': name(gd[best['xi']]), 'cells': best['cells'], 'trades': tl}})
                t = tl.get('test', {})
                if t.get('trades', 0) < 30:
                    res['verdict'] = '보류(시험 거래 부족)'
                elif t['avg'] > 0 and best['cells']['test']['excess'] > 0 and (t.get('payoff') or 0) >= 1.2 and reliab >= 0.5:
                    res['verdict'] = '채택 후보'
                elif t['avg'] > 0:
                    res['verdict'] = '약함'
                else:
                    res['verdict'] = '탈락'
            else:
                res['verdict'] = '탈락(손익비·초과 조건 통과 조합 없음)'
            results[label] = res
            c = res.get('chosen')
            print(label, res['verdict'], res.get('reliability'), c and c['filter'], c and c['exit'],
                  c and json.dumps(c['trades'], ensure_ascii=False), flush=True)
    json.dump({'results': results}, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
