# -*- coding: utf-8 -*-
"""전 검색기 전수 조합 탐색 (연구 전용, 주문·검색기 변경 없음 - 2026-12-09 사용자 지시).

사용자 지시: "단타/스윙 전부 마찬가지. 기본 전제는 전달했고 최적은 니가 찾아. 답이 없는 검색기는 삭제 후보로.
10번이 안 되면 100번을 검색해서 모든 조합을 만들어서라도 결과를 봐야 해."

신호(과거 재현, 신호일 t 종가까지만 사용):
  menu_sig_*.tsv  현재 메뉴 모양 primary: liveFlow·trendBreakout(단타) / pullbackRebreak·bottomFormation(스윙) / longTermQuality(중장기)
  legacy_sig_*.tsv  pattern_detect 재현: pullback·doubleBottom·invHeadShoulders(스윙) / maCloudBreakout(중장기)
  rising_sig.tsv  risingLows(스윙) · qlp_sig.tsv 주도주 조용한 눌림(스윙) · base_signals.tsv 바닥 박스 돌파(스윙)
  edge_sig.tsv  surgeNextDay·gapVolumeClose(단타) / revSideBreakout·upMarketLeader(스윙)
  미측정: rsHighResidual(KOSDAQ 지수 없음), timeLagAccumulation(기관·외국인 일별 수급 원자료 없음), gongpasan(숨김).
  같은 종목 신호는 5거래일 간격으로 솎는다(연속 신호 중복 방지).
평가: t+1 시가 진입, 비용 0.7%. 고정 보유가 아니라 익절 도달과 손절선 종가 이탈의 '순서'로 끝난다.
  손절은 종가가 손절선 아래면 다음 날 시가가 여전히 아래일 때 그 시가에 판다(exit-v3와 같은 확인). 익절은 장중 고가 도달 시 max(시가, 목표가).
  상한 일수까지 둘 다 없으면 그날 종가. 본전 이동(BE): 목표의 절반에 닿으면 손절선을 진입가로 올린다.
  매도 격자(기간별): 단타 익절 3·5·7·10% × 손절 신호일 저가·-3·-5·-7% × 상한 3·5일 × BE
                     스윙 익절 7·10·15·20·30% × 손절 20일 저가·-5·-7·-10·-15% × 상한 20·40·60일 × BE
                     중장기 익절 15·20·30·50% × 손절 40일 저가·60일 저가·-10·-15·-20% × 상한 60·120·250일 × BE
  거르기 격자: 특징 25개 × 학습 신호 분위수 20/40/60/80% × 이상/이하 단일, 학습 상위 25개 단일의 2개 조합, 상위 12개의 3개 조합.
  기준선 BASE: 같은 기간 유동성 종목(종가 1,000원·20일 거래대금 10억 이상) 무작위 3%에 같은 매도.
선정: 학습·검증 모두 BASE보다 좋고(초과>0) 표본 학습 80·검증 40·시험 30건 이상인 조합 중 min(학습 초과, 검증 초과) 최대.
  시험(2025-07~2026-08)은 선정에 쓰지 않은 마지막 확인. 선정 조합은 종목별 보유 중 재진입 금지로 다시 계산해 실제 거래 수치를 낸다.
판정: 유지 = 시험 평균>0 그리고 시험 초과>0 / 약함 = 둘 중 하나 / 삭제 후보 = 둘 다 아님 또는 학습·검증 통과 조합 없음.
유동성: 환경변수 MINVAL(억원, 기본 10) 이상 20일 평균 거래대금 신호만(2차부터).
실행: [MINVAL=10] python scanner_grid_study.py <lab5y> <out.json>  (홈 폴더의 신호 TSV를 읽는다)
"""
import glob
import itertools
import json
import math
import os
import sys

import numpy as np
import pandas as pd
from numba import njit

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import long_term_box_study as B  # noqa: E402

HOME = os.path.expanduser('~')
COST = 0.007
PERIODS = ('train', 'valid', 'test')
HORIZON = {'liveFlow': 'day', 'trendBreakout': 'day', 'surgeNextDay': 'day', 'gapVolumeClose': 'day',
           'quietLeaderPullback': 'swing', 'revSideBreakout': 'swing', 'upMarketLeader': 'swing', 'pullbackRebreak': 'swing',
           'bottomFormation': 'swing', 'pullback': 'swing', 'doubleBottom': 'swing', 'invHeadShoulders': 'swing',
           'risingLows': 'swing', 'baseBreakout': 'swing', 'longTermQuality': 'long', 'maCloudBreakout': 'long'}
LABEL = {'liveFlow': '거래량·가격 회복(일봉 모양)', 'trendBreakout': '추세 돌파', 'surgeNextDay': '급등 다음날',
         'gapVolumeClose': '갭·거래량 마감', 'quietLeaderPullback': '주도주 조용한 눌림', 'revSideBreakout': '역배열 끝 옆배열 돌파',
         'upMarketLeader': '상승장 강한 종목', 'pullbackRebreak': '눌림·재돌파(메뉴 모양)', 'bottomFormation': '바닥 형성(메뉴 모양)',
         'pullback': '눌림목(pattern_detect)', 'doubleBottom': '쌍바닥', 'invHeadShoulders': '역헤드앤숄더', 'risingLows': '저점 높이기',
         'baseBreakout': '바닥 박스 돌파(엔진)', 'longTermQuality': '224일선·구름대(중장기 메뉴 모양)', 'maCloudBreakout': '구름대 돌파'}


def exit_grid(h):
    out = []
    if h == 'day':
        for tp, (sk, sv), cap, be in itertools.product((.03, .05, .07, .10), ((1, 0), (0, -.03), (0, -.05), (0, -.07)), (3, 5), (0, 1)):
            out.append((tp, sk, sv, cap, be))
    elif h == 'swing':
        for tp, (sk, sv), cap, be in itertools.product((.07, .10, .15, .20, .30), ((2, 0), (0, -.05), (0, -.07), (0, -.10), (0, -.15)),
                                                     (20, 40, 60), (0, 1)):
            out.append((tp, sk, sv, cap, be))
    else:
        for tp, (sk, sv), cap, be in itertools.product((.15, .20, .30, .50), ((3, 0), (4, 0), (0, -.10), (0, -.15), (0, -.20)),
                                                     (60, 120, 250), (0, 1)):
            out.append((tp, sk, sv, cap, be))
    return out


def exit_name(x):
    tp, sk, sv, cap, be = x
    stop = {1: '신호일저가', 2: '20일저가', 3: '40일저가', 4: '60일저가'}.get(sk) or '%d%%' % round(sv * 100)
    return '익절+%d%%/손절 %s/상한 %d일%s' % (round(tp * 100), stop, cap, '/본전이동' if be else '')


@njit(cache=True)
def simulate(O, H, L, C, gidx, gend, lines, tp_a, sk_a, sv_a, cap_a, be_a, R, HD):
    for s in range(len(gidx)):
        g = gidx[s]
        end = gend[s]
        if g + 1 > end:
            continue
        e = O[g + 1]
        for x in range(len(tp_a)):
            tp = tp_a[x]
            sk = sk_a[x]
            line = e * (1 + sv_a[x]) if sk == 0 else lines[s, sk - 1]
            if line >= e * 0.995:
                line = e * 0.995
            trig = e * (1 + tp * 0.5)
            pend = False
            ret = np.nan
            hold = 0
            lim = min(g + cap_a[x], end)
            k = g + 1
            while k <= lim:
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
                if be_a[x] == 1 and H[k] >= trig and line < e:
                    line = e
                if C[k] < line:
                    pend = True
                k += 1
            if np.isnan(ret) and g + cap_a[x] <= end:
                ret = C[g + cap_a[x]] / e - 1
                hold = cap_a[x]
            if not np.isnan(ret):
                R[s, x] = ret - COST
                HD[s, x] = hold


@njit(cache=True)
def volume_profile(h, l, c, v, win=250):
    """매물대(2026-12-09 사용자 아이디어: 현재가 위 빨간 선까지 매물대가 비면 쭉 날아간다).
    지난 win봉의 (고+저+종)/3 가격에 거래대금을 쌓아 현재 종가 기준으로 잰다.
    ovh10/ovh20: 현재가~+10%/+20% 구간 거래대금 비중(작을수록 위가 빔), sup10: -10%~현재가 비중(받침),
    air: 현재가 위 2% 칸 중 비중 4% 이상인 첫 칸까지 거리(없으면 0.4)."""
    n = len(c)
    o10 = np.full(n, np.nan)
    o20 = np.full(n, np.nan)
    s10 = np.full(n, np.nan)
    air = np.full(n, np.nan)
    for i in range(win - 1, n):
        tot = 0.0
        a = 0.0
        b = 0.0
        sp = 0.0
        bands = np.zeros(20)
        ci = c[i]
        for j in range(i - win + 1, i + 1):
            tp = (h[j] + l[j] + c[j]) / 3.0
            val = tp * v[j]
            tot += val
            r = tp / ci - 1
            if 0 < r <= 0.1:
                a += val
            if 0 < r <= 0.2:
                b += val
            if -0.1 <= r <= 0:
                sp += val
            if 0 < r <= 0.4:
                k = int(r / 0.02)
                if k >= 20:
                    k = 19
                bands[k] += val
        if tot <= 0:
            continue
        o10[i] = a / tot
        o20[i] = b / tot
        s10[i] = sp / tot
        air[i] = 0.4
        for k in range(20):
            if bands[k] / tot >= 0.04:
                air[i] = k * 0.02
                break
    return o10, o20, s10, air


def roll(s, w, f):
    return getattr(s.rolling(w, min_periods=w), f)()


FEATS = ['ret5', 'ret20', 'ret60', 'c_m20', 'c_m60', 'c_m120', 's20', 's60', 'rng20', 'atrp', 'volr', 'lval', 'hl', 'dd',
         'alow', 'dret', 'gap', 'body', 'ushadow', 'frg20', 'updown', 'kret20', 'k60', 'fin1', 'fin',
         'ovh10', 'ovh20', 'sup10', 'air']


def load(lab):
    kp = json.load(open(os.path.join(lab, 'kospi_naver.json'), encoding='utf-8'))['rows']
    ks = pd.Series([r['close'] for r in kp], index=[str(r['date']) for r in kp])
    k60 = (ks > ks.rolling(60).mean()).astype(float)
    kret20 = ks / ks.shift(20) - 1
    earn = json.load(open(os.path.join(lab, 'earn.json'), encoding='utf-8'))
    O, H, L, C, feats, index = [], [], [], [], [], {}
    off = 0
    for fn in sorted(os.listdir(os.path.join(lab, 'cache'))):
        if not fn.endswith('.json'):
            continue
        code = fn[:6]
        px = [r for r in json.load(open(os.path.join(lab, 'cache', fn), encoding='utf-8'))['px']
              if r[0] < B.CUTOFF and r[1] > 0 and r[2] > 0 and r[3] > 0 and r[4] > 0]
        if len(px) < 200:
            continue
        d = [str(r[0]) for r in px]
        df = pd.DataFrame({'o': [r[1] for r in px], 'h': [r[2] for r in px], 'l': [r[3] for r in px], 'c': [r[4] for r in px],
                           'v': [r[5] for r in px],
                           'fp': [(r[6] if len(r) > 6 and r[6] is not None else np.nan) for r in px]}, dtype=float)
        c, o, h, l, v = df.c, df.o, df.h, df.l, df.v
        pc = c.shift()
        tr = pd.concat([h, pc], axis=1).max(axis=1) - pd.concat([l, pc], axis=1).min(axis=1)
        m20, m60, m120 = roll(c, 20, 'mean'), roll(c, 60, 'mean'), roll(c, 120, 'mean')
        f = pd.DataFrame(index=df.index)
        f['ret5'], f['ret20'], f['ret60'] = c / c.shift(5) - 1, c / c.shift(20) - 1, c / c.shift(60) - 1
        f['c_m20'], f['c_m60'], f['c_m120'] = c / m20 - 1, c / m60 - 1, c / m120 - 1
        f['s20'], f['s60'] = m20 / m20.shift(10) - 1, m60 / m60.shift(20) - 1
        f['rng20'] = roll(h, 20, 'max') / roll(l, 20, 'min') - 1
        f['atrp'] = roll(tr, 20, 'mean') / c
        f['volr'] = roll(v, 5, 'mean') / roll(v, 60, 'mean')
        val20 = roll(c * v, 20, 'mean') / 1e8
        f['lval'] = np.log10(val20.clip(lower=0.01))
        f['hl'] = roll(l, 10, 'min') / roll(l.shift(10), 30, 'min') - 1
        f['dd'] = c / roll(h, 250, 'max') - 1
        f['alow'] = c / roll(l, 250, 'min') - 1
        f['dret'], f['gap'] = c / pc - 1, o / pc - 1
        f['body'] = (c - o) / o
        rngd = (h - l).replace(0, np.nan)
        f['ushadow'] = ((h - np.maximum(o, c)) / rngd).fillna(0)
        f['frg20'] = (df.fp - df.fp.shift(20)).fillna(0)
        up = (c > pc).astype(float)
        f['updown'] = roll(v * up, 20, 'sum') / roll(v * (1 - up), 20, 'sum').clip(lower=1)
        f['kret20'] = [kret20.get(x, np.nan) for x in d]
        f['k60'] = [k60.get(x, np.nan) for x in d]
        fin, fin1 = B.fin_series(d, B.earn_events(earn.get(code)))
        f['fin'], f['fin1'] = fin.astype(float), fin1.astype(float)
        f['ovh10'], f['ovh20'], f['sup10'], f['air'] = volume_profile(h.values, l.values, c.values, v.values)
        f['liq'] = ((c >= 1000) & (val20 >= 10)).astype(float)
        f['low1'] = l
        f['low20'], f['low40'], f['low60'] = roll(l, 20, 'min'), roll(l, 40, 'min'), roll(l, 60, 'min')
        f['d'] = d
        f['gi'] = np.arange(off, off + len(df))
        f['gend'] = off + len(df) - 1
        index[code] = {x: k for k, x in enumerate(d)}
        feats.append(f.assign(code=code))
        O.append(o.values), H.append(h.values), L.append(l.values), C.append(c.values)
        off += len(df)
    return (np.concatenate(O), np.concatenate(H), np.concatenate(L), np.concatenate(C),
            pd.concat(feats, ignore_index=True), index)


def load_signals():
    parts = []
    for p in glob.glob(os.path.join(HOME, 'menu_sig_*.tsv')):
        s = pd.read_csv(p, sep='\t', dtype={'code': str, 'd': str})
        s = s[s.kind == 'primary']
        parts.append(s[['code', 'd']].assign(scanner=s.group.values))
    for p in glob.glob(os.path.join(HOME, 'legacy_sig_*.tsv')) + [os.path.join(HOME, 'qlp_sig.tsv'), os.path.join(HOME, 'edge_sig.tsv')]:
        if os.path.exists(p):
            parts.append(pd.read_csv(p, sep='\t', dtype={'code': str, 'd': str})[['code', 'd', 'scanner']])
    rs = pd.read_csv(os.path.join(HOME, 'rising_sig.tsv'), sep='\t', dtype={'code': str, 'd': str})
    parts.append(rs[rs.kind == 'primary'][['code', 'd']].assign(scanner='risingLows'))
    bs = pd.read_csv(os.path.join(HOME, 'base_signals.tsv'), sep='\t', header=None, names=['code', 'd', 'bs'], dtype=str)
    parts.append(bs[['code', 'd']].assign(scanner='baseBreakout'))
    sig = pd.concat(parts, ignore_index=True)
    sig['code'] = sig.code.str.zfill(6)
    sig = sig[sig.scanner.isin(HORIZON) & (sig.d < B.CUTOFF)].drop_duplicates()
    return sig


def thin(sig, feats, gap=5):
    keep = []
    for (sc, code), g in sig.groupby(['scanner', 'code']):
        last = -10 ** 9
        for gi in np.sort(g.gi.values):
            if gi - last >= gap:
                keep.append((sc, gi))
                last = gi
    return pd.DataFrame(keep, columns=['scanner', 'gi'])


def stats(r, base_mean):
    r = r[~np.isnan(r)]
    if not len(r):
        return {'n': 0}
    w, ls = r[r > 0], r[r <= 0]
    return {'n': int(len(r)), 'avg': round(float(r.mean()) * 100, 2), 'win': round(float((r > 0).mean()) * 100, 1),
            'pf': round(float(w.sum() / -ls.sum()), 2) if ls.sum() < 0 else None,
            'excess': round(float(r.mean() - base_mean) * 100, 2)}


MINN = {'train': 80, 'valid': 40, 'test': 30}


def search(R, P, X, base_means):
    """R: 신호×매도 수익, P: 신호 기간, X: 신호 특징(DataFrame). 반환: 단일·조합 거르기 결과 후보 목록."""
    tr = (P == 'train')
    filters = [('전체', np.ones(len(P), bool))]
    for f in FEATS:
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
    pm = {p: (P == p) for p in PERIODS}
    valid_R = ~np.isnan(R)
    Rz = np.where(valid_R, R, 0.0)

    def evaluate(masks):
        M = np.array([m for _, m in masks], dtype=np.float32)
        out = {}
        for p in PERIODS:
            Mp = M * pm[p][None, :]
            cnt = Mp @ valid_R.astype(np.float32)
            sm = Mp @ Rz.astype(np.float32)
            with np.errstate(invalid='ignore', divide='ignore'):
                out[p] = (sm / cnt, cnt)
        return out

    def score(ev):
        (mt, nt), (mv, nv), (ms, ns) = ev['train'], ev['valid'], ev['test']
        ext, exv = mt - base_means['train'][None, :], mv - base_means['valid'][None, :]
        ok = (nt >= MINN['train']) & (nv >= MINN['valid'])
        return np.where(ok, np.minimum(ext, exv), -np.inf), np.where(nt >= MINN['train'], ext, -np.inf)

    ev = evaluate(filters)
    sc, sc_train = score(ev)
    # 단일 거르기 상위 25개(학습 초과 기준, 매도 무관 최대) -> 2·3개 조합
    best_single = np.nanmax(np.where(np.isfinite(sc_train), sc_train, -np.inf), axis=1)
    order = [i for i in np.argsort(-best_single) if i > 0 and np.isfinite(best_single[i])][:25]
    combos = []
    for a, b in itertools.combinations(order, 2):
        if filters[a][0].split('≥')[0].split('≤')[0] == filters[b][0].split('≥')[0].split('≤')[0]:
            continue
        combos.append((filters[a][0] + ' & ' + filters[b][0], filters[a][1] & filters[b][1]))
    for a, b, c in itertools.combinations(order[:12], 3):
        names = {filters[k][0].split('≥')[0].split('≤')[0] for k in (a, b, c)}
        if len(names) < 3:
            continue
        combos.append((' & '.join(filters[k][0] for k in (a, b, c)), filters[a][1] & filters[b][1] & filters[c][1]))
    allf = filters + combos
    if combos:
        ev2 = evaluate(combos)
        for p in PERIODS:
            ev[p] = (np.vstack([ev[p][0], ev2[p][0]]), np.vstack([ev[p][1], ev2[p][1]]))
        sc, _ = score(ev)
    flat = np.argsort(-sc, axis=None)[:200]
    cands = []
    seen = set()
    for k in flat:
        fi, xi = np.unravel_index(k, sc.shape)
        if not np.isfinite(sc[fi, xi]) or sc[fi, xi] <= 0:
            break
        if (fi,) in seen:
            continue
        seen.add((fi,))
        cands.append({'filter': allf[fi][0], 'fi': int(fi), 'xi': int(xi), 'score': round(float(sc[fi, xi]) * 100, 2),
                      'cells': {p: {'n': int(ev[p][1][fi, xi]), 'avg': round(float(ev[p][0][fi, xi]) * 100, 2),
                                    'excess': round(float(ev[p][0][fi, xi] - base_means[p][xi]) * 100, 2)} for p in PERIODS}})
        if len(cands) >= 5:
            break
    tested = len(allf) * R.shape[1]
    return cands, allf, tested


def trades(sel_g, gend, O, H, L, C, lines, x, dates_period):
    """선정 조합 실제 거래: 종목별 보유 중 재진입 금지."""
    tp, sk, sv, cap, be = x
    R = np.full((len(sel_g), 1), np.nan)
    HD = np.zeros((len(sel_g), 1), dtype=np.int32)
    simulate(O, H, L, C, sel_g, gend, lines, np.array([tp]), np.array([sk]), np.array([sv]), np.array([cap]),
             np.array([be]), R, HD)
    out = {p: [] for p in PERIODS}
    until = {}
    for k in np.argsort(sel_g, kind='stable'):
        g, end = sel_g[k], gend[k]
        if end in until and g <= until[end]:
            continue
        if np.isnan(R[k, 0]):
            continue
        out[dates_period[k]].append((R[k, 0], HD[k, 0]))
        until[end] = g + HD[k, 0]
    res = {}
    for p, v in out.items():
        if not v:
            res[p] = {'trades': 0}
            continue
        r = np.array([a for a, _ in v])
        w, ls = r[r > 0], r[r <= 0]
        res[p] = {'trades': len(r), 'avg': round(float(r.mean()) * 100, 2), 'win': round(float((r > 0).mean()) * 100, 1),
                  'pf': round(float(w.sum() / -ls.sum()), 2) if ls.sum() < 0 else None,
                  'holdMed': int(np.median([b for _, b in v]))}
    return res


def main(lab, out_path):
    O, H, L, C, F, index = load(lab)
    F['period'] = [B.period_of(x) for x in F.d]
    print('loaded', len(F), flush=True)
    sig = load_signals()
    key = dict(zip(zip(F.code, F.d), F.gi))
    sig['gi'] = [key.get((c, d)) for c, d in zip(sig.code, sig.d)]
    sig = sig.dropna(subset=['gi'])
    sig['gi'] = sig.gi.astype(np.int64)
    sig = thin(sig, F)
    sig = sig[F.period.notna().values[sig.gi.values]]
    # 2026-12-09 2차: 1차 선정 조합 다수가 20일 평균 거래대금 2억 안팎 초소형주였다(실제 체결 불가·비용 0.7% 가정 비현실).
    # MINVAL(억원, 기본 10) 미만 신호와 BASE를 뺀다.
    minval = float(os.environ.get('MINVAL', '10'))
    sig = sig[F.lval.values[sig.gi.values] >= np.log10(minval)]
    print('signals', sig.scanner.value_counts().to_dict(), flush=True)
    rng = np.random.default_rng(20261209)
    liq = (F.liq.values == 1) & F.period.notna().values & (F.lval.values >= np.log10(float(os.environ.get('MINVAL', '10'))))
    base_gi = np.nonzero(liq & (rng.random(len(F)) < 0.03))[0]
    results = {}
    for h in ('day', 'swing', 'long'):
        grid = exit_grid(h)
        arr = [np.array([x[i] for x in grid]) for i in range(5)]
        arr[1], arr[3], arr[4] = arr[1].astype(np.int64), arr[3].astype(np.int64), arr[4].astype(np.int64)

        def run(gis):
            gis = np.asarray(gis, dtype=np.int64)
            lines = F[['low1', 'low20', 'low40', 'low60']].values[gis].astype(float)
            gend = F.gend.values[gis].astype(np.int64)
            R = np.full((len(gis), len(grid)), np.nan)
            HD = np.zeros((len(gis), len(grid)), dtype=np.int32)
            simulate(O, H, L, C, gis, gend, lines, arr[0].astype(float), arr[1], arr[2].astype(float), arr[3], arr[4], R, HD)
            return R, lines, gend
        Rb, _, _ = run(base_gi)
        Pb = F.period.values[base_gi]
        base_means = {p: np.nanmean(Rb[Pb == p], axis=0) for p in PERIODS}
        for sc in [s for s, hh in HORIZON.items() if hh == h]:
            gis = np.sort(sig[sig.scanner == sc].gi.values)
            if len(gis) < 100:
                results[sc] = {'label': LABEL[sc], 'horizon': h, 'verdict': '미측정(신호 부족)', 'signals': int(len(gis))}
                continue
            R, lines, gend = run(gis)
            P = F.period.values[gis]
            X = F.iloc[gis][FEATS].reset_index(drop=True)
            # 거르기 없이 가장 나은 매도(학습 기준)와 그 성적
            plain = {}
            ex_tr = np.nanmean(R[P == 'train'], axis=0) - base_means['train']
            xi0 = int(np.nanargmax(ex_tr))
            for p in PERIODS:
                plain[p] = stats(R[P == p][:, xi0], base_means[p][xi0])
            cands, allf, tested = search(R, P, X, base_means)
            res = {'label': LABEL[sc], 'horizon': h, 'signals': {p: int((P == p).sum()) for p in PERIODS},
                   'combosTested': int(tested), 'plain': {'exit': exit_name(grid[xi0]), 'cells': plain}, 'candidates': []}
            for cnd in cands:
                cnd['exit'] = exit_name(grid[cnd['xi']])
                res['candidates'].append({k: v for k, v in cnd.items() if k not in ('fi',)})
            if cands:
                best = cands[0]
                mask = allf[best['fi']][1]
                sel = gis[mask]
                tl = trades(sel, gend[mask], O, H, L, C, lines[mask], grid[best['xi']], P[mask])
                res['chosen'] = {'filter': best['filter'], 'exit': best['exit'], 'signalCells': best['cells'], 'trades': tl}
                t = best['cells']['test']
                if t['n'] < MINN['test']:
                    res['verdict'] = '보류(시험 표본 부족)'
                elif t['avg'] > 0 and t['excess'] > 0:
                    res['verdict'] = '유지·개선 가능'
                elif t['avg'] > 0 or t['excess'] > 0:
                    res['verdict'] = '약함'
                else:
                    res['verdict'] = '삭제 후보'
            else:
                res['verdict'] = '삭제 후보(학습·검증 모두 무작위를 이긴 조합 없음)'
            results[sc] = res
            print(sc, res['verdict'], json.dumps(res.get('chosen', {}), ensure_ascii=False)[:600], flush=True)
    base_info = {'baseSignals': int(len(base_gi))}
    json.dump({'base': base_info, 'results': results}, open(out_path, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
