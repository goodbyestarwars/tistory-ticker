# -*- coding: utf-8 -*-
"""역배열 바닥 다지기에서 '바닥을 깨기 전에 오르는' 모양 찾기 (연구 전용, 주문 연결 없음 - 2026-12-09 사용자 지시).

사용자 지시: "역배열 상태에서 완전 바닥을 다지는 상태(20일이든 40일이든) 조건을 찾는 게 너의 롤". 시장 관문(KOSPI 60일선) 없음.
12/02 BOTTOM_STAGE_STUDY는 고가 성과라 바닥 이탈 뒤 고가도 성공으로 셌다(무효화 86%). 여기서는 순서를 본다.

대상(신호일 t 종가까지만): 60일선 < 120일선, 종가 < 120일선(역배열), 1년 고점 대비 -25% 이하, 종가 ≤ 1년 최저 저가 ×1.25,
  최저 저가 뒤 5거래일 이상, 종가 ≥ 1,000원, 20일 평균 거래대금 ≥ 5억. 종목별 2거래일마다 1행.
결과(t+1 시가 진입 e, 바닥 B = 최근 40봉 최저 저가):
  win   120거래일 안에 고가가 e×1.2에 먼저 닿음(같은 날 바닥 이탈 종가와 겹치면 실패로 본다).
  fail  그 전에 종가가 B×0.98 아래.   time  둘 다 아님.
  ret   win이면 +20%, fail이면 다음 날 시가, time이면 120거래일째 종가 (비용 0.7%) — 모양 비교용 예시 손익.
특징: 바닥 경과일·하락폭·바닥 위 위치·20/40일 가격 폭·변동성 수축·거래량 수축·저점 높이기·이평선 기울기·이평선 거리·
  5일선 위·매집봉·상승일 거래량 비중·외국인 지분 변화·5/20일 수익률·이익 우상향.
분석: 학습(2021~23)에서 특징 5분위별 win률과 얕은 결정나무(깊이 3) 규칙을 찾고, 검증·시험에서 그대로 확인. 같은 종목은 20거래일 안 중복 제외.
실행: python bottom_feature_study.py build <작업 폴더> <rows.csv.gz>  /  python bottom_feature_study.py analyze <rows.csv.gz> <out.json>
"""
import json
import os
import sys

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import long_term_box_study as B  # noqa: E402

COST = 0.007
H = 120
FEATS = ['since_low', 'dd', 'above_low', 'rng20', 'rng40', 'atr_c', 'vol_c', 'hl', 's20', 's60', 'c_m20', 'c_m60',
         'above_m5', 'accu', 'updown', 'frg20', 'ret5', 'ret20', 'fin', 'fin1']


def roll(x, w, f='mean'):
    return getattr(pd.Series(x).rolling(w), f)().values


def build(lab, out):
    earn = json.load(open(os.path.join(lab, 'earn.json'), encoding='utf-8'))
    rows = []
    files = sorted(f for f in os.listdir(os.path.join(lab, 'cache')) if f.endswith('.json'))
    for nf, f in enumerate(files, 1):
        code = f[:6]
        px = [r for r in json.load(open(os.path.join(lab, 'cache', f), encoding='utf-8'))['px']
              if r[0] < B.CUTOFF and r[1] > 0 and r[2] > 0 and r[3] > 0 and r[4] > 0]
        if len(px) < 300:
            continue
        d = [r[0] for r in px]
        o, h, l, c, v = (np.array([r[k] for r in px], dtype=float) for k in (1, 2, 3, 4, 5))
        fp = np.array([(r[6] if len(r) > 6 and r[6] is not None else np.nan) for r in px], dtype=float)
        m5, m20, m60, m120 = roll(c, 5), roll(c, 20), roll(c, 60), roll(c, 120)
        val20 = roll(c * v, 20) / 1e8
        hi250, lo250 = roll(h, 250, 'max'), roll(l, 250, 'min')
        pc = np.r_[c[0], c[:-1]]
        tr = np.maximum(h, pc) - np.minimum(l, pc)
        atr20 = roll(tr, 20)
        v20 = roll(v, 20)
        fin, fin1 = B.fin_series(d, B.earn_events(earn.get(code)))
        n = len(c)
        for i in range(260, n - 1, 2):
            per = B.period_of(d[i])
            if not per:
                continue
            if not (m60[i] < m120[i] and c[i] < m120[i] and c[i] <= hi250[i] * 0.75 and c[i] <= lo250[i] * 1.25
                    and c[i] >= 1000 and val20[i] >= 5):
                continue
            a = i - 249
            low_i = a + (i - a) - int(np.argmin(l[a:i + 1][::-1]))  # 마지막 최저(가장 최근 바닥)
            since = i - low_i
            if since < 5:
                continue
            e = o[i + 1]
            base = float(l[i - 39:i + 1].min())
            res, ret, hd = 'time', None, H
            for k in range(i + 1, min(i + 1 + H, n)):
                if c[k] < base * 0.98:
                    res = 'fail'
                    ret = (o[k + 1] if k + 1 < n else c[k]) / e - 1 - COST
                    hd = k - i
                    break
                if h[k] >= e * 1.2:
                    res, ret, hd = 'win', 0.2 - COST, k - i
                    break
            if res == 'time':
                if i + H >= n:
                    continue
                ret = c[i + H] / e - 1 - COST
            up = c[i - 19:i + 1] > pc[i - 19:i + 1]
            vv = v[i - 19:i + 1]
            big = (v[i - 39:i + 1] > 2 * v20[i - 40]) & (c[i - 39:i + 1] > o[i - 39:i + 1]) & (c[i - 39:i + 1] >= pc[i - 39:i + 1] * 1.03)
            rows.append(dict(
                code=code, d=d[i], period=per, i=i, res=res, win=int(res == 'win'), ret=round(ret, 4), hold=hd,
                since_low=since, dd=c[i] / hi250[i] - 1, above_low=c[i] / lo250[i] - 1,
                rng20=h[i - 19:i + 1].max() / l[i - 19:i + 1].min() - 1, rng40=h[i - 39:i + 1].max() / l[i - 39:i + 1].min() - 1,
                atr_c=atr20[i] / max(atr20[i - 40], 1e-9), vol_c=v20[i] / max(roll_mean(v, i - 120, i - 20), 1e-9),
                hl=l[i - 9:i + 1].min() / l[i - 39:i - 9].min() - 1,
                s20=m20[i] / m20[i - 10] - 1, s60=m60[i] / m60[i - 20] - 1, c_m20=c[i] / m20[i] - 1, c_m60=c[i] / m60[i] - 1,
                above_m5=int(c[i] > m5[i] and m5[i] > m5[i - 1]), accu=int(big.sum()),
                updown=vv[up].sum() / max(vv[~up].sum(), 1.0), frg20=fp[i] - fp[i - 20],
                ret5=c[i] / c[i - 5] - 1, ret20=c[i] / c[i - 20] - 1, fin=int(fin[i]), fin1=int(fin1[i])))
        if nf % 500 == 0:
            print(nf, 'files', len(rows), 'rows', flush=True)
    df = pd.DataFrame(rows)
    df.to_csv(out, index=False, compression='gzip')
    print('rows', len(df), df.groupby('period').res.value_counts().unstack().to_dict())


def roll_mean(x, a, b):
    return float(x[max(0, a):b].mean())


def dedup(df):
    """같은 종목은 앞 신호 뒤 20거래일 안 신호를 뺀다(겹친 표본 부풀림 방지)."""
    keep, last = [], {}
    for idx, code, i in zip(df.index, df.code, df.i):
        if code in last and i - last[code] < 20:
            continue
        keep.append(idx)
        last[code] = i
    return df.loc[keep]


def stats(df):
    if not len(df):
        return {'n': 0}
    return {'n': int(len(df)), 'win': round(df.win.mean() * 100, 1), 'fail': round((df.res == 'fail').mean() * 100, 1),
            'ret': round(df.ret.mean() * 100, 2), 'holdMed': int(df.hold.median())}


def analyze(path, out):
    from sklearn.tree import DecisionTreeClassifier, export_text
    df = pd.read_csv(path, dtype={'code': str, 'd': str}).sort_values(['code', 'd']).reset_index(drop=True)
    df['frg20'] = df.frg20.fillna(0)
    df = df.replace([np.inf, -np.inf], np.nan).dropna(subset=FEATS)
    res = {'all': {p: stats(dedup(df[df.period == p])) for p in ('train', 'valid', 'test')}}
    tr = df[df.period == 'train']
    quint = {}
    for f in FEATS:
        if df[f].nunique() <= 2:
            cuts = None
            groups = lambda x: x[f].astype(int)  # noqa: E731
        else:
            cuts = np.unique(np.nanpercentile(tr[f], [20, 40, 60, 80]))
            groups = lambda x, cuts=cuts: np.searchsorted(cuts, x[f], side='right')  # noqa: E731
        row = {}
        for p in ('train', 'valid', 'test'):
            x = df[df.period == p]
            g = groups(x)
            row[p] = [round(float(x.win[g == q].mean()) * 100, 1) if (g == q).sum() > 50 else None for q in sorted(set(g))]
        quint[f] = {'cuts': None if cuts is None else [round(float(c), 4) for c in cuts], 'winPct': row}
    res['quintiles'] = quint
    leaves = {}
    for depth in (3, 4):
        tree = DecisionTreeClassifier(max_depth=depth, min_samples_leaf=max(300, len(tr) // 100), random_state=1)
        tree.fit(tr[FEATS], tr.win)
        rules = export_text(tree, feature_names=FEATS, decimals=3)
        lv = {}
        for p in ('train', 'valid', 'test'):
            x = df[df.period == p]
            x = x.assign(leaf=tree.apply(x[FEATS]))
            for leaf, g in x.groupby('leaf'):
                lv.setdefault(int(leaf), {})[p] = stats(dedup(g))
        leaves[depth] = {'rules': rules, 'leaves': lv}
    res['tree'] = leaves
    json.dump(res, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('ALL', res['all'])
    for f, q in quint.items():
        print('%-10s' % f, q['cuts'], ' | '.join('%s %s' % (p, q['winPct'][p]) for p in ('train', 'valid', 'test')))
    for depth, t in leaves.items():
        print('==== depth', depth)
        print(t['rules'])
        for leaf, s in sorted(t['leaves'].items(), key=lambda kv: -(kv[1].get('train', {}).get('win') or 0)):
            print('leaf', leaf, ' | '.join('%s %s' % (p, s.get(p)) for p in ('train', 'valid', 'test')))


if __name__ == '__main__':
    if sys.argv[1] == 'build':
        build(sys.argv[2], sys.argv[3])
    else:
        analyze(sys.argv[2], sys.argv[3])
