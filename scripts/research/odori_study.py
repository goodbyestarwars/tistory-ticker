# -*- coding: utf-8 -*-
"""오돌이(5일선을 돌린 봉) + 바닥 버팀·단봉 다지기·양봉 잉태·상승장 강세 연구 (연구용, 실전 연결 없음 - 2026-12-02).

사용자 정의(2026-12-02):
  - 오돌이 = 5일선을 '돌린' 봉: 5일선이 내려오거나 평평하다가 오늘 위로 꺾이고 종가가 5일선 위.
  - 바닥(보통 역배열)에서 올라올 때는 장대양봉으로 직전 5봉 고가를 뚫어야 한다.
  - 옆배열에서는 장대양봉이 아니어도 '소파동 돌파'(5봉 이상 내려온 작은 하락 추세선을 종가로 돌파)로 본다.
    장대양봉 돌파와 소파동 돌파는 별개 경로다.
  - 추가: 하락장에서 덜 밀린 종목, 단봉으로 바닥을 다지며 저점이 더 안 깨지는 종목,
    종가가 전날 시가 안(전날 음봉 몸통 안의 작은 양봉), 상승장에서 지수보다 더 오른 비테마 강한 종목(+수급).

평가(기존 검색기 평가 규칙: 고가 기준):
  - 포착가 = 신호일 종가. 주 지표 = 이후 20거래일 최고 고가 상승률. 보조 = 5일 최고 고가, 20일 뒤 종가, 20일 최저 저가(MAE).
  - 초과 = 같은 날짜·같은 ATR% 10분위의 전체 종목 평균을 뺀 값(변동성 착시 제거).
  - t값은 날짜별 평균 초과의 t(같은 날 신호끼리 묶음).
자료: Oracle 운영 ohlc_snapshot.db daily_prices(2024-06~) 읽기 전용 사본, KOSPI 지수(lab5y/kospi.json + investor_trend_daily.index_close),
      investor_flow_daily(외국인·기관 순매수 주식 수, 2026-05~).
한계: 생존 편향(현재 DB 종목), 테마 판정은 섹터 자료가 부족해 '당일 +12% 초과 또는 직전 20일 +20% 급등 이력' 제외로 근사.
실행: python odori_study.py <snapshot.sqlite> <kospi.json> <out.json>
"""
import json
import sqlite3
import sys

import numpy as np
import pandas as pd

MIN_AMOUNT = 3e9      # 20일 평균 거래대금 30억원
MIN_PRICE = 1000
H_LONG, H_SHORT = 20, 5
COMPUTE_SWING = True  # 매도 규칙 연구(odori_exit_study)는 소파동 계산이 필요 없어 끈다


def load_index(db, kospi_json):
    rows = json.load(open(kospi_json, encoding='utf-8'))['rows']
    idx = {r['date'].replace('-', ''): float(r['close']) for r in rows if r.get('close')}
    con = sqlite3.connect(db)
    for d, c in con.execute("SELECT date, index_close FROM investor_trend_daily WHERE market='KOSPI' AND index_close IS NOT NULL"):
        idx.setdefault(str(d).replace('-', ''), float(c))
    s = pd.Series(idx).sort_index()
    s.index = pd.to_datetime(s.index, format='%Y%m%d')
    return s.pct_change() * 100


def downswing_break(h, c, t, min_len=5, max_len=20):
    """소파동 돌파: t 이전 5~20봉 안의 고점 P에서 내려오는 추세선(P와 그 뒤 가장 높은 고점 Q를 잇는 선)을 t 종가가 넘는가.
    P 이후 t-1까지 고가는 모두 P보다 낮아야(작은 하락 파동), 선은 내려가거나 평평해야 한다."""
    best = False
    for m in range(min_len, max_len + 1):
        p = t - m
        if p < 1:
            break
        win = h[p:t]
        if h[p] < win.max():
            continue  # P가 그 구간 최고점이 아니면 파동 시작점 아님
        if m < 3:
            continue
        sub = h[p + 2:t]
        if len(sub) == 0:
            continue
        j = p + 2 + int(np.argmax(sub))
        slope = (h[j] - h[p]) / (j - p)
        if slope > 0:
            continue
        line_t = h[p] + slope * (t - p)
        # 직전 봉까지는 선 아래에 있다가 오늘 종가로 넘음
        line_prev = h[p] + slope * (t - 1 - p)
        if c[t] > line_t and c[t - 1] <= line_prev:
            best = True
            break
    return best


def stock_frame(code, g, kret):
    g = g.sort_values('date').reset_index(drop=True)
    if len(g) < 140:
        return None
    o, h, l, c, v = (g[k].to_numpy(float) for k in ('open', 'high', 'low', 'close', 'volume'))
    if (c <= 0).any():
        return None
    s = pd.Series(c)
    ma5, ma20, ma60, ma112 = (s.rolling(w).mean().to_numpy() for w in (5, 20, 60, 112))
    pc = np.r_[np.nan, c[:-1]]
    tr = np.nanmax(np.vstack([h - l, np.abs(h - pc), np.abs(l - pc)]), axis=0)
    atr = pd.Series(tr).rolling(14).mean().to_numpy()
    atrp = atr / c * 100
    amt20 = pd.Series(c * v).rolling(20).mean().to_numpy()
    ret = (c / pc - 1) * 100
    dates = pd.to_datetime(g['date'])
    kr = kret.reindex(dates).to_numpy()
    n = len(c)

    # 이후 성과(고가 기준)
    fh20 = np.full(n, np.nan); fh5 = np.full(n, np.nan); fc20 = np.full(n, np.nan); fl20 = np.full(n, np.nan)
    for i in range(n - 1):
        e20 = min(n, i + 1 + H_LONG)
        if i + H_LONG < n:
            fh20[i] = (h[i + 1:e20].max() / c[i] - 1) * 100
            fl20[i] = (l[i + 1:e20].min() / c[i] - 1) * 100
            fc20[i] = (c[i + H_LONG] / c[i] - 1) * 100
        if i + H_SHORT < n:
            fh5[i] = (h[i + 1:i + 1 + H_SHORT].max() / c[i] - 1) * 100

    body = c - o
    body_pct = body / o * 100
    rng = np.where(h - l > 0, h - l, np.nan)
    close_pos = (c - l) / rng
    prior_high5 = pd.Series(h).rolling(5).max().shift(1).to_numpy()

    # 오돌이: 5일선이 내려오거나 평평하다가(전일 기울기 <= 0) 오늘 위로 꺾이고 종가 > 5일선
    ma5_prev_slope = np.r_[np.nan, np.diff(ma5)]
    ma5_prev_slope = np.r_[np.nan, ma5_prev_slope[:-1]]
    ma5_slope = np.r_[np.nan, np.diff(ma5)]
    odori = (ma5_slope > 0) & (ma5_prev_slope <= 0) & (c > ma5)

    # 장대양봉: 양봉, 몸통 3% 이상 또는 ATR 0.8배 이상, 종가가 봉 상단(위 60%)
    big_bull = (body > 0) & ((body_pct >= 3) | (body >= 0.8 * atr)) & (close_pos >= 0.6)
    beat5 = c > prior_high5

    # 배열 상태(전일 기준 - 오늘 돌파봉이 배열을 바꾸기 전 모양)
    def lag(x):
        return np.r_[np.nan, x[:-1]]
    m20, m60, m112, cl = lag(ma20), lag(ma60), lag(ma112), lag(c)
    reverse = (cl < m20) & (m20 < m60) & (m60 < m112)
    # 옆배열: 20·60·112일선이 서로 가까이(최대-최소 <= ATR의 2배) + 60일선 20일 기울기가 ATR 1배 이내
    ma_stack = np.vstack([m20, m60, m112])
    spread = np.nanmax(ma_stack, axis=0) - np.nanmin(ma_stack, axis=0)
    m60_slope20 = m60 - np.r_[np.full(20, np.nan), m60[:-20]]
    sideways = (spread <= 2.0 * lag(atr)) & (np.abs(m60_slope20) <= 1.0 * lag(atr))

    # 소파동 돌파는 오돌이와 별개 경로로 모든 상승 마감일에서 계산
    swing = np.zeros(n, bool)
    for t in range(25, n):
        if COMPUTE_SWING and c[t] > c[t - 1]:
            swing[t] = downswing_break(h, c, t)

    # 역배열 상태서 옆배열(2026-12-02 사용자 정정): 120~20일 전 사이에 역배열이 20일 이상 있었고 지금은 옆배열
    rev_hist = pd.Series(reverse.astype(float)).rolling(100).sum().shift(20).to_numpy() >= 20
    rev_to_side = rev_hist & sideways

    # 하락장 버팀: 직전 20일 중 KOSPI -1% 이하 날 3일 이상, 그날 평균 (종목-지수) >= 0
    down_day = kr <= -1.0
    rel = ret - kr
    resil = np.full(n, np.nan); ndown = np.zeros(n)
    for t in range(20, n):
        mk = down_day[t - 19:t + 1]
        ndown[t] = mk.sum()
        if mk.sum() >= 3:
            resil[t] = np.nanmean(rel[t - 19:t + 1][mk])

    # 단봉 바닥 다지기: 최근 10봉 평균 몸통 <= ATR의 0.5배, 최근 5봉 최저가가 그 이전 15봉 최저가의 99% 이상(저점 안 깨짐),
    # 종가가 60일 저점 대비 15% 이내(바닥 근처)
    absbody = pd.Series(np.abs(body)).rolling(10).mean().to_numpy()
    low5 = pd.Series(l).rolling(5).min().to_numpy()
    low_prev15 = pd.Series(l).rolling(15).min().shift(5).to_numpy()
    low60 = pd.Series(l).rolling(60).min().to_numpy()
    small_base = (absbody <= 0.5 * atr) & (low5 >= 0.99 * low_prev15) & (c <= low60 * 1.15)

    # 종가가 전날 시가 안: 전날 음봉, 오늘 양봉, 오늘 시가 >= 전날 종가, 오늘 종가 <= 전날 시가(전날 몸통 안의 양봉 잉태)
    po, pcl = lag(o), lag(c)
    inside_bull = (pcl < po) & (c > o) & (o >= pcl) & (c <= po)

    # 상승장 강세: 테마 근사 제외(당일 +12% 초과, 직전 20일 +20% 이상 급등일 있음)
    spike20 = pd.Series(ret >= 20).rolling(20).max().shift(1).fillna(0).to_numpy().astype(bool)
    not_theme = (ret <= 12) & ~spike20
    strong15 = (kr >= 1.5) & (ret - kr >= 2.0) & not_theme
    strong20 = (kr >= 2.0) & (ret - kr >= 2.0) & not_theme
    # 하락장 당일 버팀(상승장 강세의 거울): KOSPI -1.5% 이하인 날 종목이 지수보다 2%p 이상 덜 빠짐 / 오히려 보합 이상
    hold15 = (kr <= -1.5) & (ret - kr >= 2.0) & not_theme
    hold_up = (kr <= -1.0) & (ret >= 0) & not_theme
    # 최근 20일 안에 상승장 강세가 1번 이상(강한 종목 이력)
    strong_recent = pd.Series(strong15).rolling(20).max().fillna(0).to_numpy().astype(bool)

    f = pd.DataFrame({
        'code': code, 'date': dates, 'atrp': atrp, 'ok': (amt20 >= MIN_AMOUNT) & (c >= MIN_PRICE) & np.isfinite(ma112),
        'fh20': fh20, 'fh5': fh5, 'fc20': fc20, 'fl20': fl20, 'kr': kr, 'ret': ret,
        'odori': odori, 'big_bull': big_bull, 'beat5': beat5, 'reverse': reverse, 'sideways': sideways, 'swing': swing,
        'resil': resil, 'ndown': ndown, 'small_base': small_base, 'inside_bull': inside_bull,
        'strong15': strong15, 'strong20': strong20, 'strong_recent': strong_recent,
        'rev_to_side': rev_to_side, 'hold15': hold15, 'hold_up': hold_up,
    })
    return f


def summarize(df, mask, label):
    sub = df[mask & df['fh20'].notna()]
    if len(sub) < 5:
        return {'label': label, 'n': int(len(sub))}
    by_date = sub.groupby('date')['x20'].mean()
    t = by_date.mean() / (by_date.std(ddof=1) / np.sqrt(len(by_date))) if len(by_date) > 2 and by_date.std() > 0 else float('nan')
    return {
        'label': label, 'n': int(len(sub)), 'days': int(len(by_date)), 'codes': int(sub['code'].nunique()),
        'excess20High': round(float(sub['x20'].mean()), 2), 't': round(float(t), 2),
        'beatRate': round(float((sub['x20'] > 0).mean() * 100), 1),
        'excess5High': round(float(sub['x5'].mean()), 2),
        'raw20High': round(float(sub['fh20'].mean()), 2), 'median20High': round(float(sub['fh20'].median()), 2),
        'close20': round(float(sub['fc20'].mean()), 2), 'excessClose20': round(float(sub['xc20'].mean()), 2),
        'mae20': round(float(sub['fl20'].mean()), 2),
        'firstDate': str(sub['date'].min().date()), 'lastDate': str(sub['date'].max().date()),
    }


def main(db, kospi_json, out):
    kret = load_index(db, kospi_json)
    con = sqlite3.connect(db)
    px = pd.read_sql('SELECT code, date, open, high, low, close, volume FROM daily_prices', con)
    frames = []
    for code, g in px.groupby('code'):
        fr = stock_frame(code, g, kret)
        if fr is not None:
            frames.append(fr)
    df = pd.concat(frames, ignore_index=True)
    df = df[df['ok'] & df['kr'].notna() & np.isfinite(df['atrp'])].copy()
    # 같은 날짜·ATR% 10분위 기준선
    df['dec'] = df.groupby('date')['atrp'].transform(lambda s: pd.qcut(s.rank(method='first'), 10, labels=False))
    for col, xc in (('fh20', 'x20'), ('fh5', 'x5'), ('fc20', 'xc20')):
        df[xc] = df[col] - df.groupby(['date', 'dec'])[col].transform('mean')

    # 수급(2026-05~): 당일 외국인+기관 순매수 > 0
    fl = pd.read_sql('SELECT code, date, foreign_net, inst_net FROM investor_flow_daily', con)
    fl['date'] = pd.to_datetime(fl['date'])
    fl['fo_buy'] = (fl['foreign_net'].fillna(0) + fl['inst_net'].fillna(0)) > 0
    df = df.merge(fl[['code', 'date', 'fo_buy']], on=['code', 'date'], how='left')
    has_flow = df['fo_buy'].notna()
    fo = df['fo_buy'].fillna(False).astype(bool)

    od, bb, b5, rv, sw, sg = (df[k].astype(bool) for k in ('odori', 'big_bull', 'beat5', 'reverse', 'sideways', 'swing'))
    resil_ok = df['resil'] >= 0
    sb, ib = df['small_base'].astype(bool), df['inside_bull'].astype(bool)
    s15, s20, sr = df['strong15'].astype(bool), df['strong20'].astype(bool), df['strong_recent'].astype(bool)
    all_ = pd.Series(True, index=df.index)

    rs = df['rev_to_side'].astype(bool)
    h15, hup = df['hold15'].astype(bool), df['hold_up'].astype(bool)
    early = df['date'] < '2025-12-01'
    singles = [
        ('1. 장대양봉 5봉 돌파', bb & b5),
        ('2. 소파동 돌파', sg),
        ('3. 오돌이(5일선 돌림)', od),
        ('4. 하락장 당일 버팀(KOSPI -1.5%↓, 지수보다 2%p↑ 덜 빠짐)', h15),
        ('4b. 하락장 당일 보합 이상(KOSPI -1%↓, 종목 0% 이상)', hup),
        ('4c. 하락장 20일 버팀(지수 -1% 날 평균 지수 이상)', resil_ok),
        ('5. 단봉 바닥 다지기', sb),
        ('6. 종가가 전날 시가 안 양봉', ib),
        ('7. 상승장 강세(KOSPI +1.5%↑, 지수보다 2%p↑)', s15),
        ('7b. 상승장 강세(KOSPI +2%↑)', s20),
    ]
    tests = [('기준: 전체 종목-일', all_), ('셋업: 역배열 상태서 옆배열(신호 없음)', rs)]
    for lab, m in singles:
        tests.append(('[전체] ' + lab, m))
    for lab, m in singles:
        tests.append(('[역→옆] ' + lab, rs & m))
    for lab, m in singles:
        tests.append(('[역배열 그대로] ' + lab, rv & m))
    for lab, m in [('[역→옆] 장대양봉 5봉 돌파', rs & bb & b5), ('[역→옆] 소파동 돌파', rs & sg),
                   ('[전체] 하락장 당일 버팀', h15), ('[전체] 상승장 강세', s15)]:
        tests.append((lab + ' | ~2025-11', m & early))
        tests.append((lab + ' | 2025-12~', m & ~early))
    tests += [('[전체] 상승장 강세 + 외국인·기관 순매수(2026-05~)', s15 & has_flow & fo),
              ('[전체] 상승장 강세 + 순매도(2026-05~)', s15 & has_flow & ~fo),
              ('[전체] 하락장 당일 버팀 + 순매수(2026-05~)', h15 & has_flow & fo),
              ('[전체] 하락장 당일 버팀 + 순매도(2026-05~)', h15 & has_flow & ~fo)]
    res = [summarize(df, m.fillna(False).astype(bool) if hasattr(m, 'fillna') else m, lab) for lab, m in tests]
    meta = {'rows': int(len(df)), 'codes': int(df['code'].nunique()),
            'from': str(df['date'].min().date()), 'to': str(df['date'].max().date())}
    json.dump({'meta': meta, 'results': res}, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(json.dumps(meta, ensure_ascii=False))
    for r in res:
        print(json.dumps(r, ensure_ascii=False))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3])
