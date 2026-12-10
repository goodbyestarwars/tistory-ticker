# -*- coding: utf-8 -*-
"""섹터 상승 → 하락까지 걸린 시간, 외국인 매집 선행 시점, 뉴스 보도량 시점 연구 (읽기 전용, 연구 전용 - 2026-11-29).

질문(사용자): "보통 상승한 섹터는 얼마 만에 하락했어? 뉴스랑 일봉으로. 외국인 매집이 얼마 전에 이뤄졌는지도 봐."
검색기·주문·운영 무변경. 결과는 실계좌·자동매매 근거가 아니다.

입력(두 출처 모두 같은 종목별 캐시 형식, 출처를 섞지 않고 실행별로 따로 보고한다)
  <cache>/<code>.json = {"px": [[YYYYMMDD, open, high, low, close, volume, ...], ...],
                         "flow": {YYYYMMDD: [foreign_net(주), inst_net(주), ...]}}
  - Oracle: spring_export_cache.py 가 ohlc_snapshot.db(daily_prices·investor_flow_daily, 읽기 전용)에서 만든다.
  - NAVER: fetch_naver_flow_cache.py (2021년 이후 연구용 캐시).
  섹터: data/sectors-v3.js (사용자 37개 사업분야, 중복 소속 유지, 큐레이션 그룹 '코스피 3대장' 제외)
  시장 비교: data/chart-history/domestic.js 의 KOSPI 일봉
  뉴스(선택): sector_news_gdelt.py 결과 <news>/<섹터>.json (한국 매체 영문 기사 일별 건수)
        또는 --news-db <news_momentum.db> (Oracle, 종목별 이슈 기사 수, 최근 90일만)

정의(초안, 아래 숫자는 모두 --옵션으로 바꿔 민감도를 본다)
  섹터 지수: 구성종목 종가 수익률의 동일가중 평균(하루 ±30% 초과는 자료 오류로 제외, 구성종목 절반 이상·최소 2개 있는 날만).
  흐름(모양 우선): 섹터 지수 종가에 '고점 대비 θ 하락 / 저점 대비 θ 상승'으로 방향이 바뀌는 지그재그를 그린다.
    고정 θ(기본 10%)와 섹터 변동성 비례 θ(중앙값 20일 절대 수익률 × 1.5, 최소 8%)를 함께 본다.
  상승 구간: 지그재그 저점 T → 고점 P, 상승률 ≥ G(기본 20%).
  눈에 띈 시점 V: T 이후 처음 +15%에 닿은 날(뉴스·사람이 알아채는 시점의 근사).
  하락 확인 C: P 이후 처음 고점 대비 −θ 마감한 날(그날 종가로 알 수 있다 = 미래 정보 없음).
  외국인: 구성종목 외국인 순매수(주) × 종가 = 금액, 섹터 20일 평균 거래대금으로 나눈 누적선 CF.
    매집 시작 A = [T−120, T+10] 안에서 CF가 가장 낮았던 날(누적선 바닥), 매도 전환 D = [A, P+60] 안 CF 최고점.
    창 끝에 걸리면 '불명확'으로 따로 센다. 기준 비교: 같은 섹터 모든 날의 60일 누적 변화 분포 대비 백분위.
  뉴스: 10거래일 합 (일치 기사 / 전체 감시 기사) 비율. 보도 정점 N = [T, P+40] 안 최고점.

사용:
  python3 sector_cycle_study.py --cache <cache> --sectors data/sectors-v3.js --index data/chart-history/domestic.js \
      [--news <news 폴더> | --news-db <news_momentum.db>] [--start 20240624] [--end 20261128] [--theta 0.10] [--gain 0.20] [--label oracle] [--out result.json]
"""
import argparse
import bisect
import json
import math
import os
import re
import statistics
import sys

LIMIT = 0.30
OFFSETS = list(range(-120, 61, 5))  # 이벤트 기준일 대비 5거래일 구간 시작 위치


def load_sectors(path):
    src = open(path, encoding='utf-8').read()
    body = src[src.index('window.SECTOR_MAP'):]
    out = {}
    for name, block in re.findall(r'"([^"]+)"\s*:\s*\[(.*?)\]', body, re.S):
        if name == '코스피 3대장':
            continue
        codes = re.findall(r'code:\s*"([0-9A-Z]{6})"', block)
        if codes:
            out[name] = codes
    return out


def load_kospi(path):
    src = open(path, encoding='utf-8').read()
    head = src.index('["domestic"]')
    obj = json.loads(src[src.index('{', head):src.rindex('}') + 1])
    return {r[0]: r[4] for r in obj['series']['KOSPI']}


def load_stock(cache, code, start, end):
    path = os.path.join(cache, code + '.json')
    if not os.path.exists(path):
        return None
    d = json.load(open(path, encoding='utf-8'))
    px = {}
    for r in d.get('px') or []:
        day = str(r[0]).replace('-', '')[:8]
        if start <= day <= end and r[4] and r[5] is not None:
            px[day] = (float(r[4]), float(r[5]))
    flow = {}
    for day, v in (d.get('flow') or {}).items():
        day = str(day).replace('-', '')[:8]
        if v and v[0] is not None:
            flow[day] = float(v[0])
    return px, flow


def build_sector(cache, codes, start, end):
    stocks = {}
    for c in codes:
        s = load_stock(cache, c, start, end)
        if s and len(s[0]) > 60:
            stocks[c] = s
    if len(stocks) < 2:
        return None
    days = sorted(set().union(*[set(px) for px, _ in stocks.values()]))
    prev = {}
    level, lvls, tv, fv, members, flow_cov = 100.0, [], [], [], [], []
    for day in days:
        rets, value, fval, fcnt, present = [], 0.0, 0.0, 0, 0
        for c, (px, flow) in stocks.items():
            if day not in px:
                continue
            close, vol = px[day]
            present += 1
            value += close * vol
            if c in prev:
                r = close / prev[c] - 1
                if abs(r) <= LIMIT:
                    rets.append(r)
            prev[c] = close
            if day in flow:
                fval += flow[day] * close
                fcnt += 1
        need = max(2, math.ceil(len(stocks) * 0.5))
        if len(rets) >= need:
            level *= 1 + sum(rets) / len(rets)
        lvls.append(level)
        tv.append(value)
        fv.append(fval if fcnt >= need else None)
        members.append(present)
        flow_cov.append(fcnt)
    return {'days': days, 'level': lvls, 'value': tv, 'fval': fv, 'n': len(stocks), 'members': members}


def zigzag(L, th):
    """종가 지그재그. 반환: [(idx, 'L'|'H', 확인 idx)], 마지막 미확정 극값 (idx, 'H'|'L')."""
    piv = []
    mode, hi, lo = None, 0, 0
    for i in range(1, len(L)):
        x = L[i]
        if mode is None:
            if x > L[hi]:
                hi = i
            if x < L[lo]:
                lo = i
            if hi > lo and L[hi] >= L[lo] * (1 + th):
                piv.append((lo, 'L', i)); mode = 'up'
            elif lo > hi and L[lo] <= L[hi] * (1 - th):
                piv.append((hi, 'H', i)); mode = 'down'
        elif mode == 'up':
            if x > L[hi]:
                hi = i
            elif x <= L[hi] * (1 - th):
                piv.append((hi, 'H', i)); mode = 'down'; lo = i
        else:
            if x < L[lo]:
                lo = i
            elif x >= L[lo] * (1 + th):
                piv.append((lo, 'L', i)); mode = 'up'; hi = i
    tail = (hi, 'H') if mode == 'up' else (lo, 'L') if mode == 'down' else None
    return piv, tail


def cum_flow(sec):
    """외국인 순매수 금액 / 섹터 20일 평균 거래대금 누적 (단위: '평균 하루 거래대금의 몇 배')."""
    out, acc = [], 0.0
    vals = sec['value']
    for i, f in enumerate(sec['fval']):
        w = vals[max(0, i - 19):i + 1]
        adv = sum(w) / len(w) if w else 0
        if f is not None and adv > 0:
            acc += f / adv
            out.append(acc)
        else:
            out.append(None if i == 0 or out[-1] is None else out[-1])
    return out


def news_rows_db(path, codes):
    """Oracle news_momentum.db(읽기 전용)의 news_topic_daily를 섹터 구성종목으로 합산: [[YYYYMMDD, 이슈 기사 수, 1]].
    이슈별 집계라 한 기사가 여러 이슈에 들어가면 중복될 수 있고 보관은 90일이다(문서에 한계로 명시)."""
    import sqlite3
    conn = sqlite3.connect('file:%s?mode=ro' % os.path.abspath(path), uri=True)
    marks = ','.join('?' * len(codes))
    rows = conn.execute('SELECT date, SUM(news_count) FROM news_topic_daily WHERE stock_code IN (%s) GROUP BY date' % marks,
                        list(codes)).fetchall()
    conn.close()
    return [[str(d).replace('-', '')[:8], int(v or 0), 1] for d, v in rows]


def news_share(days, src, window=10):
    if isinstance(src, list):
        rows = src
    elif src and os.path.exists(src):
        rows = json.load(open(src, encoding='utf-8'))['rows']
    else:
        return None
    if not rows:
        return None
    cal = sorted(rows)
    keys = [r[0] for r in cal]
    pre_v, pre_n, sv, sn = [0], [0], 0, 0
    for r in cal:
        sv += r[1]; sn += r[2]
        pre_v.append(sv); pre_n.append(sn)
    out = []
    for i, day in enumerate(days):
        lo_day = days[max(0, i - window + 1)]
        a = bisect.bisect_left(keys, lo_day if i >= window - 1 else days[0])
        b = bisect.bisect_right(keys, day)
        if a >= b or not keys or day < keys[0] or day > keys[-1]:
            out.append(None); continue
        n = pre_n[b] - pre_n[a]
        out.append((pre_v[b] - pre_v[a]) / n * 1e4 if n > 0 else None)  # 1만 건당 일치 기사
    return out


def first(seq_range, cond):
    for i in seq_range:
        if cond(i):
            return i
    return None


def pct(x):
    return None if x is None else round(x * 100, 1)


def med(xs):
    xs = [x for x in xs if x is not None]
    return round(statistics.median(xs), 1) if xs else None


def q(xs, p):
    xs = sorted(x for x in xs if x is not None)
    if not xs:
        return None
    k = (len(xs) - 1) * p
    lo, hi = math.floor(k), math.ceil(k)
    return round(xs[lo] + (xs[hi] - xs[lo]) * (k - lo), 1)


def summarize(vals):
    vals = [v for v in vals if v is not None]
    return {'n': len(vals), 'p25': q(vals, .25), 'median': q(vals, .5), 'p75': q(vals, .75)} if vals else {'n': 0}


def analyse_sector(name, sec, th, gain, kospi, news_path, cost):
    L, days = sec['level'], sec['days']
    n = len(L)
    piv, tail = zigzag(L, th)
    cf = cum_flow(sec)
    ns = news_share(days, news_path)
    base60 = sorted(cf[i] - cf[i - 60] for i in range(60, n) if cf[i] is not None and cf[i - 60] is not None)
    events, open_rally = [], None
    d5 = [cf[i + 5] - cf[i] for i in range(n - 5) if cf[i] is not None and cf[i + 5] is not None]
    base5 = sum(d5) / len(d5) if d5 else 0.0

    ns_vals = [x for x in (ns or []) if x is not None]
    ns_mean = sum(ns_vals) / len(ns_vals) if ns_vals else None

    def news_profile(anchor):
        out = {}
        if not ns_mean:
            return out
        for k in OFFSETS:
            x = anchor + k
            if 0 <= x < n and ns[x] is not None:
                out[k] = ns[x] / ns_mean
        return out

    def profile(anchor):
        out = {}
        for k in OFFSETS:
            x = anchor + k
            if 0 <= x and x + 5 < n and cf[x] is not None and cf[x + 5] is not None:
                out[k] = cf[x + 5] - cf[x] - base5
        return out
    pairs = [(piv[k], piv[k + 1] if k + 1 < len(piv) else None) for k in range(len(piv)) if piv[k][1] == 'L']
    for (t, _, _), nxt in pairs:
        if nxt is not None:
            p, _, c = nxt
        elif tail and tail[1] == 'H':
            p, c = tail[0], None
        else:
            continue
        g = L[p] / L[t] - 1
        if g < gain:
            continue
        e = {'sector': name, 'trough': days[t], 'peak': days[p], 'gain': pct(g), 'rallyDays': p - t,
             'confirmed': c is not None}
        v = first(range(t + 1, p + 1), lambda i: L[i] >= L[t] * 1.15)
        e['noticeDate'] = days[v] if v is not None else None
        e['noticeToPeakDays'] = (p - v) if v is not None else None
        # 시장 비교
        kt, kp = kospi.get(days[t]), kospi.get(days[p])
        e['kospiGain'] = pct(kp / kt - 1) if kt and kp else None
        if c is not None:
            e['confirmDate'] = days[c]
            e['peakToConfirmDays'] = c - p
            e['peakToMinus10Days'] = first(range(p + 1, n), lambda i: L[i] <= L[p] * 0.9)
            if e['peakToMinus10Days'] is not None:
                e['peakToMinus10Days'] -= p
            half = L[p] - 0.5 * (L[p] - L[t])
            r50 = first(range(p + 1, n), lambda i: L[i] <= half)
            e['peakToHalfRetraceDays'] = (r50 - p) if r50 is not None else None
            # 다음 저점(지그재그 다음 L), 없으면 현재까지 최저
            later = [x for x in piv if x[0] > p and x[1] == 'L']
            nt = later[0][0] if later else (tail[0] if tail and tail[1] == 'L' else None)
            if nt is not None:
                e['nextTrough'] = days[nt]
                e['declinePct'] = pct(L[nt] / L[p] - 1)
                e['declineDays'] = nt - p
                e['declineFinal'] = bool(later)
            if v is not None:
                e['chaseReturnPct'] = pct(L[c] / L[v] * (1 - cost) - 1)  # +15% 확인 종가 → 하락 확인 종가, 왕복 비용 차감
        # 외국인 누적선
        lo_w, hi_w = max(0, t - 120), min(n - 1, t + 10)
        seg = [(cf[i], i) for i in range(lo_w, hi_w + 1) if cf[i] is not None]
        if len(seg) > 30:
            a = min(seg)[1]
            e['foreignStart'] = days[a]
            e['foreignStartEdge'] = a == seg[0][1] or a == seg[-1][1]
            e['foreignLeadVsTrough'] = t - a
            e['foreignLeadVsPeak'] = p - a
            seg2 = [(cf[i], i) for i in range(a, min(n - 1, p + 60) + 1) if cf[i] is not None]
            d = max(seg2)[1]
            e['foreignTurn'] = days[d]
            e['foreignTurnEdge'] = d == seg2[-1][1] and d < n - 1
            e['foreignTurnVsPeak'] = d - p
            e['foreignAccumAdv'] = round(cf[d] - cf[a], 2)
            if t >= 60 and cf[t] is not None and cf[t - 60] is not None and base60:
                pre = cf[t] - cf[t - 60]
                e['foreignPre60Adv'] = round(pre, 2)
                e['foreignPre60Pctile'] = round(bisect.bisect_left(base60, pre) / len(base60) * 100)
            if cf[p] is not None and cf[t] is not None:
                e['foreignDuringAdv'] = round(cf[p] - cf[t], 2)
            if p >= 20 and p + 20 < n and None not in (cf[p - 20], cf[p], cf[p + 20]):
                e['foreignPrePeak20Adv'] = round(cf[p] - cf[p - 20], 2)
                e['foreignPostPeak20Adv'] = round(cf[p + 20] - cf[p], 2)
        # 뉴스
        if ns:
            w = [(ns[i], i) for i in range(t, min(n - 1, p + 40) + 1) if ns[i] is not None]
            pre = [ns[i] for i in range(max(0, t - 120), t) if ns[i] is not None]
            during = [ns[i] for i in range(t, p + 1) if ns[i] is not None]
            if w and pre:
                nb = max(w)[1]
                e['newsPeak'] = days[nb]
                e['newsPeakVsPeak'] = nb - p
                e['newsLift'] = round((sum(during) / len(during)) / (sum(pre) / len(pre)), 2) if during and sum(pre) > 0 else None
                v_news = first(range(t, p + 1), lambda i: ns[i] is not None and ns[i] >= 1.5 * (sum(pre) / len(pre)))
                e['newsHotToPeakDays'] = (p - v_news) if v_news is not None else None
        e['_profT'] = profile(t)
        e['_profP'] = profile(p)
        e['_newsT'] = news_profile(t)
        e['_newsP'] = news_profile(p)
        if c is None:
            open_rally = e
        else:
            events.append(e)
    # 비교군: 상승 여부와 무관한 기준일(5거래일 간격)에 같은 창으로 '누적선 바닥'을 찾으면 어디에 놓이는가
    base = {'lead': [], 'clear': 0, 'total': 0, 'win20neg': 0, 'win20': 0}
    for r in range(130, n - 10, 5):
        seg = [(cf[i], i) for i in range(r - 120, r + 11) if cf[i] is not None]
        if len(seg) <= 30:
            continue
        a = min(seg)[1]
        base['total'] += 1
        if a not in (seg[0][1], seg[-1][1]):
            base['clear'] += 1
            base['lead'].append(r - a)
    for r in range(20, n - 20, 5):
        if cf[r] is not None and cf[r + 20] is not None:
            base['win20'] += 1
            base['win20neg'] += cf[r + 20] - cf[r] < 0
    state = None
    if tail:
        last_piv = piv[-1][0] if piv else 0
        # 상승 중: 기준=마지막 확정 저점, 진행 극값=지금까지 고점 / 하락 중: 기준=마지막 확정 고점, 진행 극값=지금까지 저점
        state = {'mode': '상승 중(고점 미확정)' if tail[1] == 'H' else '하락 중(저점 미확정)',
                 'pivotDate': days[last_piv], 'tradingDaysSincePivot': n - 1 - last_piv,
                 'moveFromPivotPct': pct(L[-1] / L[last_piv] - 1),
                 'runningExtremeDate': days[tail[0]], 'moveFromRunningExtremePct': pct(L[-1] / L[tail[0]] - 1)}
    return events, open_rally, state, base


def vol_theta(L, floor=0.08, mult=1.5):
    r = [abs(L[i] / L[i - 20] - 1) for i in range(20, len(L))]
    return max(floor, statistics.median(r) * mult) if r else floor


def run(args):
    sectors = load_sectors(args.sectors)
    kospi = load_kospi(args.index) if args.index else {}
    all_events, opens, states, meta = [], [], {}, {}
    base_lead, base_cnt = [], {'clear': 0, 'total': 0, 'win20neg': 0, 'win20': 0}
    for name, codes in sectors.items():
        sec = build_sector(args.cache, codes, args.start, args.end)
        if not sec:
            continue
        th = vol_theta(sec['level']) if args.theta == 'vol' else float(args.theta)
        if args.news_db:
            news_path = news_rows_db(args.news_db, codes)
        else:
            news_path = os.path.join(args.news, name.replace('/', '_') + '.json') if args.news else None
        ev, op, st, bs = analyse_sector(name, sec, th, args.gain, kospi, news_path, args.cost)
        all_events += ev
        base_lead += bs['lead']
        for k in ('clear', 'total', 'win20neg', 'win20'):
            base_cnt[k] += bs[k]
        if op:
            opens.append(op)
        states[name] = st
        meta[name] = {'members': sec['n'], 'listed': len(codes), 'days': len(sec['days']),
                      'from': sec['days'][0], 'to': sec['days'][-1], 'theta': round(th, 3)}
    E = all_events
    edge_ok = [e for e in E if e.get('foreignStart') and not e.get('foreignStartEdge')]
    summary = {
        'label': args.label, 'period': [args.start, args.end], 'theta': args.theta, 'gain': args.gain,
        'sectors': len(meta), 'rallies': len(E), 'openRallies': len(opens),
        'rallyDays': summarize([e['rallyDays'] for e in E]),
        'gainPct': summarize([e['gain'] for e in E]),
        'noticeToPeakDays': summarize([e.get('noticeToPeakDays') for e in E]),
        'peakToConfirmDays': summarize([e.get('peakToConfirmDays') for e in E]),
        'peakToHalfRetraceDays': summarize([e.get('peakToHalfRetraceDays') for e in E]),
        'halfRetraceShare': round(sum(1 for e in E if e.get('peakToHalfRetraceDays') is not None) / len(E) * 100) if E else None,
        'declinePct': summarize([e.get('declinePct') for e in E if e.get('declineFinal')]),
        'declineDays': summarize([e.get('declineDays') for e in E if e.get('declineFinal')]),
        'chaseReturnPct': summarize([e.get('chaseReturnPct') for e in E]),
        'chaseWinShare': round(sum(1 for e in E if (e.get('chaseReturnPct') or -1) > 0) / max(1, sum(1 for e in E if e.get('chaseReturnPct') is not None)) * 100),
        'excessVsKospiPct': summarize([e['gain'] - e['kospiGain'] for e in E if e.get('kospiGain') is not None]),
        'foreign': {
            'events': sum(1 for e in E if e.get('foreignStart')),
            'clearStart': len(edge_ok),
            'leadVsTrough': summarize([e['foreignLeadVsTrough'] for e in edge_ok]),
            'leadVsPeak': summarize([e['foreignLeadVsPeak'] for e in edge_ok]),
            'turnVsPeak': summarize([e['foreignTurnVsPeak'] for e in edge_ok if not e.get('foreignTurnEdge')]),
            'turnBeforePeakShare': round(sum(1 for e in edge_ok if e['foreignTurnVsPeak'] < 0) / len(edge_ok) * 100) if edge_ok else None,
            'clearStartShare': round(len(edge_ok) / max(1, sum(1 for e in E if e.get('foreignStart'))) * 100),
            'baselineLeadVsRef': summarize(base_lead),
            'baselineClearShare': round(base_cnt['clear'] / max(1, base_cnt['total']) * 100),
            'postPeak20NegativeShare': round(sum(1 for e in E if (e.get('foreignPostPeak20Adv') or 0) < 0) / max(1, sum(1 for e in E if e.get('foreignPostPeak20Adv') is not None)) * 100),
            'prePeak20PositiveShare': round(sum(1 for e in E if (e.get('foreignPrePeak20Adv') or 0) > 0) / max(1, sum(1 for e in E if e.get('foreignPrePeak20Adv') is not None)) * 100),
            'baselineAny20NegativeShare': round(base_cnt['win20neg'] / max(1, base_cnt['win20']) * 100),
            'pre60Pctile': summarize([e.get('foreignPre60Pctile') for e in E]),
            'pre60PositiveShare': round(sum(1 for e in E if (e.get('foreignPre60Adv') or 0) > 0) / max(1, sum(1 for e in E if e.get('foreignPre60Adv') is not None)) * 100),
            'duringPositiveShare': round(sum(1 for e in E if (e.get('foreignDuringAdv') or 0) > 0) / max(1, sum(1 for e in E if e.get('foreignDuringAdv') is not None)) * 100),
        },
        'news': {
            'events': sum(1 for e in E if e.get('newsPeak')),
            'newsPeakVsPeak': summarize([e.get('newsPeakVsPeak') for e in E]),
            'newsPeakBeforeOrAtPeakShare': round(sum(1 for e in E if e.get('newsPeak') and e['newsPeakVsPeak'] <= 0) / max(1, sum(1 for e in E if e.get('newsPeak'))) * 100),
            'newsLift': summarize([e.get('newsLift') for e in E]),
            'newsHotToPeakDays': summarize([e.get('newsHotToPeakDays') for e in E]),
        },
    }
    def event_study(key):
        rows = []
        for k in OFFSETS:
            xs = [e[key][k] for e in E if k in e.get(key, {})]
            if len(xs) < 20:
                continue
            m = sum(xs) / len(xs)
            sd = statistics.pstdev(xs)
            rows.append({'offset': k, 'n': len(xs), 'meanExcessAdv': round(m, 3),
                         't': round(m / (sd / math.sqrt(len(xs))), 2) if sd > 0 else None,
                         'positiveShare': round(sum(1 for x in xs if x > 0) / len(xs) * 100)})
        return rows
    summary['foreign']['eventStudyVsTrough'] = event_study('_profT')
    summary['foreign']['eventStudyVsPeak'] = event_study('_profP')

    def news_study(key):
        rows = []
        for k in OFFSETS:
            xs = [e[key][k] for e in E if k in e.get(key, {})]
            if len(xs) < 20:
                continue
            rows.append({'offset': k, 'n': len(xs), 'meanRatio': round(sum(xs) / len(xs), 2),
                         'medianRatio': round(statistics.median(xs), 2),
                         'aboveAvgShare': round(sum(1 for x in xs if x > 1) / len(xs) * 100)})
        return rows
    # 뉴스 비율 = 그 시점 10거래일 보도 비율 / 그 섹터 전 기간 평균 (1 = 평소)
    summary['news']['eventStudyVsTrough'] = news_study('_newsT')
    summary['news']['eventStudyVsPeak'] = news_study('_newsP')
    for e in E + opens:
        for k in ('_profT', '_profP', '_newsT', '_newsP'):
            e.pop(k, None)
    by_sector = {}
    for name in meta:
        es = [e for e in E if e['sector'] == name]
        by_sector[name] = {'rallies': len(es), 'rallyDaysMedian': med([e['rallyDays'] for e in es]),
                           'gainMedian': med([e['gain'] for e in es]),
                           'noticeToPeakMedian': med([e.get('noticeToPeakDays') for e in es]),
                           'peakToConfirmMedian': med([e.get('peakToConfirmDays') for e in es]),
                           'declineMedian': med([e.get('declinePct') for e in es if e.get('declineFinal')]),
                           'foreignLeadVsTroughMedian': med([e['foreignLeadVsTrough'] for e in es if e.get('foreignStart') and not e.get('foreignStartEdge')]),
                           'newsPeakVsPeakMedian': med([e.get('newsPeakVsPeak') for e in es])}
    result = {'summary': summary, 'bySector': by_sector, 'sectors': meta, 'events': E, 'openRallies': opens, 'state': states}
    if args.out:
        tmp = args.out + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as fh:
            json.dump(result, fh, ensure_ascii=False, indent=1)
        os.replace(tmp, args.out)
    print(json.dumps(summary, ensure_ascii=False, indent=1))
    return result


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('--cache', required=True)
    ap.add_argument('--sectors', required=True)
    ap.add_argument('--index')
    ap.add_argument('--news', help='sector_news_gdelt.py 결과 폴더')
    ap.add_argument('--news-db', help='Oracle news_momentum.db (최근 90일, 읽기 전용)')
    ap.add_argument('--start', default='20000101')
    ap.add_argument('--end', default='29991231')
    ap.add_argument('--theta', default='0.10', help="고점 대비 하락 판정 폭(0.10) 또는 'vol'")
    ap.add_argument('--gain', type=float, default=0.20)
    ap.add_argument('--cost', type=float, default=0.0025, help='왕복 거래비용(수수료+세금+슬리피지 근사)')
    ap.add_argument('--label', default='')
    ap.add_argument('--out')
    run(ap.parse_args())
