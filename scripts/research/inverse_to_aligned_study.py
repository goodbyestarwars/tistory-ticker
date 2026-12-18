"""역배열 -> 정배열 전환 시점 모의 (5년 일봉 ~/lab5y/cache, 시뮬레이션 전용).

매수 시점(모두 신호 다음 날 시가 진입, 사후 정보 없음):
  E1 20/60 골든크로스      : 역배열 이력 뒤 20일선이 60일선을 처음 상향
  E2 정배열 완성           : 5>20>60>120 첫날
  E3 정배열 후 첫 20일선 눌림: E2 뒤 30일 안에 저가가 20일선 1% 안으로 온 뒤 종가가 5일선 위
  E4 정배열 + 120일선 상승 : E2 이면서 120일선이 20일 전보다 높음
역배열 이력: 신호 전 120일 안에 종가<20<60<120 상태가 20일 이상.
유동성: 20일 평균 거래대금 30억원 이상, 종가 1,000원 이상.
매도 격자: 손절(-5,-7,-10%, 20일선/60일선 종가 이탈 다음 날 시가) x 익절(없음,+10,+20,+30%) x 최대 보유(10,20,60,120일).
비용 0.5%. 같은 날 모든 유동 종목을 같은 보유로 산 평균(시장 기준)과의 차이도 함께 본다.
"""
import glob, json, os, sys
from collections import defaultdict

DIR = os.path.expanduser(sys.argv[1] if len(sys.argv) > 1 else '~/lab5y/cache')
COST = 0.5


def ma(a, n, i):
    return sum(a[i - n + 1:i + 1]) / n if i >= n - 1 else None


def load():
    for f in glob.glob(os.path.join(DIR, '*.json')):
        code = os.path.basename(f)[:6]
        if not code.isdigit():
            continue
        try:
            px = json.load(open(f, encoding='utf-8')).get('px') or []
        except ValueError:
            continue
        if len(px) < 300:
            continue
        yield code, px


def prep(px):
    d = [r[0] for r in px]; o = [r[1] for r in px]; h = [r[2] for r in px]; l = [r[3] for r in px]; c = [r[4] for r in px]; v = [r[5] for r in px]
    n = len(c)
    m = {k: [None] * n for k in (5, 20, 60, 120)}
    for k in m:
        s = 0.0
        for i in range(n):
            s += c[i]
            if i >= k:
                s -= c[i - k]
            if i >= k - 1:
                m[k][i] = s / k
    val = [None] * n; s = 0.0
    for i in range(n):
        s += c[i] * v[i]
        if i >= 20:
            s -= c[i - 20] * v[i - 20]
        if i >= 19:
            val[i] = s / 20
    return d, o, h, l, c, m, val


def signals(d, o, h, l, c, m, val):
    n = len(c)
    inv = [m[120][i] is not None and c[i] < m[20][i] < m[60][i] < m[120][i] for i in range(n)]
    al = [m[120][i] is not None and m[5][i] > m[20][i] > m[60][i] > m[120][i] for i in range(n)]
    cum = [0] * (n + 1)
    for i in range(n):
        cum[i + 1] = cum[i] + inv[i]
    out = defaultdict(list)
    last_e2 = -999
    for i in range(140, n - 1):
        if val[i] is None or val[i] < 3e9 or c[i] < 1000:
            continue
        hist = cum[i] - cum[i - 120] >= 20
        if hist and m[20][i] > m[60][i] and m[20][i - 1] <= m[60][i - 1]:
            out['E1 20/60 골든크로스'].append(i)
        if hist and al[i] and not any(al[i - 20:i]):
            out['E2 정배열 완성'].append(i); last_e2 = i
            if m[120][i] > m[120][i - 20]:
                out['E4 정배열+120일선 상승'].append(i)
        if 0 < i - last_e2 <= 30 and al[i] and l[i] <= m[20][i] * 1.01 and c[i] > m[5][i] and not any(j in out['E3 정배열 후 첫 20일선 눌림'] for j in range(last_e2 + 1, i)):
            out['E3 정배열 후 첫 20일선 눌림'].append(i)
    return out


def trade(o, h, l, c, m, i, sl, tp, hold):
    n = len(c); e = i + 1
    if e >= n:
        return None
    p = o[e]
    if p <= 0:
        return None
    for j in range(e, min(n, e + hold)):
        if isinstance(sl, float) and l[j] <= p * (1 - sl):
            return (min(o[j], p * (1 - sl)) / p - 1) * 100
        if tp and h[j] >= p * (1 + tp):
            return (max(o[j], p * (1 + tp)) / p - 1) * 100 if o[j] >= p * (1 + tp) else tp * 100
        if isinstance(sl, str) and j + 1 < n and c[j] < m[int(sl)][j]:
            return (o[j + 1] / p - 1) * 100
    j = min(n, e + hold) - 1
    if e + hold > n:
        return None
    return (c[j] / p - 1) * 100


SLS = [0.05, 0.07, 0.10, '20', '60']
TPS = [None, 0.10, 0.20, 0.30]
HOLDS = [10, 20, 60, 120]


def main():
    res = defaultdict(lambda: defaultdict(list))  # (entry, sl,tp,hold) -> year -> [ret]
    base = defaultdict(list)  # (date, hold) -> market rets
    cnt = defaultdict(int)
    for code, px in load():
        d, o, h, l, c, m, val = prep(px)
        sig = signals(d, o, h, l, c, m, val)
        for name, idx in sig.items():
            cnt[name] += len(idx)
            for i in idx:
                for sl in SLS:
                    for tp in TPS:
                        for hd in HOLDS:
                            r = trade(o, h, l, c, m, i, sl, tp, hd)
                            if r is not None:
                                res[(name, sl, tp, hd)][d[i][:4]].append(r - COST)
        for i in range(140, len(c) - 1, 5):  # 시장 기준: 5일 간격 표본
            if val[i] and val[i] >= 3e9 and c[i] >= 1000 and o[i + 1] > 0:
                for hd in HOLDS:
                    if i + hd < len(c):
                        base[(d[i][:4], hd)].append((c[i + hd] / o[i + 1] - 1) * 100 - COST)
    print('신호 수:', dict(cnt))
    print('시장 기준(아무 날 다음 날 시가 매수, 보유만):', {hd: round(sum(sum(base[(y, hd)]) for y in sorted({k[0] for k in base})) / max(1, sum(len(base[(y, hd)]) for y in {k[0] for k in base})), 2) for hd in HOLDS})
    for name in sorted(cnt):
        rows = []
        for (nm, sl, tp, hd), yr in res.items():
            if nm != name:
                continue
            allr = [x for v in yr.values() for x in v]
            if len(allr) < 50:
                continue
            ys = sorted(yr)
            pos = sum(1 for y in ys if sum(yr[y]) > 0)
            wins = [x for x in allr if x > 0]; loss = [-x for x in allr if x <= 0]
            pf = sum(wins) / sum(loss) if loss and sum(loss) else 99
            rows.append((sum(allr) / len(allr), len(allr), len(wins) / len(allr) * 100, pf, pos, len(ys), sl, tp, hd,
                         ' '.join('%s:%+.1f' % (y[2:], sum(yr[y]) / len(yr[y])) for y in ys)))
        rows.sort(key=lambda r: -r[0])
        print('\n== %s (신호 %d) ==' % (name, cnt[name]))
        print('avg%    n   win%  PF  플러스해 | 손절 익절 보유 | 연도별')
        for r in rows[:6]:
            print('%+.2f %5d %4.0f %4.2f  %d/%d | %s %s %s | %s' % r)
        b = [r for r in rows if r[6] == 0.10 and r[7] is None and r[8] == 20]
        if b:
            print('참고(손절-10%%·익절없음·20일): %+.2f n%d PF%.2f' % (b[0][0], b[0][1], b[0][3]))


def best_exit():
    """사후 최적 매도: 진입 뒤 120일 안 최고가(고가 기준)와 그 날짜, 그리고 고정 보유일별 평균(종가)."""
    DAYS = [1, 2, 3, 5, 7, 10, 15, 20, 30, 40, 60, 90, 120]
    agg = defaultdict(lambda: {'peak': [], 'pday': [], 'dd': [], 'fix': defaultdict(list)})
    for code, px in load():
        d, o, h, l, c, m, val = prep(px)
        for name, idx in signals(d, o, h, l, c, m, val).items():
            for i in idx:
                e = i + 1
                if e + 120 > len(c) or o[e] <= 0:
                    continue
                p = o[e]
                hs = h[e:e + 120]
                k = max(range(120), key=lambda j: hs[j])
                a = agg[name]
                a['peak'].append((hs[k] / p - 1) * 100)
                a['pday'].append(k + 1)
                a['dd'].append((min(l[e:e + k + 1]) / p - 1) * 100)
                for n in DAYS:
                    a['fix'][n].append((c[e + n - 1] / p - 1) * 100 - COST)
    def med(x):
        x = sorted(x); return x[len(x) // 2]
    for name in sorted(agg):
        a = agg[name]; n = len(a['peak'])
        pd = a['pday']
        print('\n== %s (n=%d) ==' % (name, n))
        print('120일 안 최고가: 평균 %+.1f%%, 중앙값 %+.1f%% | 최고가까지 걸린 날: 중앙값 %d일' % (sum(a['peak']) / n, med(a['peak']), med(pd)))
        print('최고가 전 최대 하락(버텨야 했던 폭): 중앙값 %.1f%%' % med(a['dd']))
        buckets = [(1, 5), (6, 10), (11, 20), (21, 40), (41, 60), (61, 120)]
        print('최고가가 나온 시기: ' + ' '.join('%d~%d일 %.0f%%' % (lo, hi, sum(1 for x in pd if lo <= x <= hi) / n * 100) for lo, hi in buckets))
        for lim in (10, 20, 30):
            hit = sum(1 for x in a['peak'] if x >= lim) / n * 100
            print('  +%d%% 이상 고가 도달 비율: %.0f%%' % (lim, hit))
        print('고정 보유일 종가 매도 평균(비용 뺌): ' + ' '.join('%dd %+.1f' % (k, sum(v) / len(v)) for k, v in sorted(a['fix'].items())))


def trail_trade(o, h, l, c, i, rule, act, stop, when, maxh=120):
    """rule: 'ma3' 종가<3일선, 'popen' 종가<전날 시가, 'either'. act: 발동 수익(고가 기준). when: 'close' 당일 종가 / 'next' 다음 날 시가."""
    n = len(c); e = i + 1
    if e + 2 >= n or o[e] <= 0:
        return None
    p = o[e]; peak = p
    for j in range(e, min(n, e + maxh)):
        if l[j] <= p * (1 - stop):
            return (min(o[j], p * (1 - stop)) / p - 1) * 100
        peak = max(peak, h[j])
        if j < e + 1 or peak < p * (1 + act):
            continue
        ma3 = (c[j] + c[j - 1] + c[j - 2]) / 3
        hit = {'ma3': c[j] < ma3, 'popen': c[j] < o[j - 1], 'either': c[j] < ma3 or c[j] < o[j - 1]}[rule]
        if hit:
            if when == 'close':
                return (c[j] / p - 1) * 100
            return (o[j + 1] / p - 1) * 100 if j + 1 < n else None
    if e + maxh > n:
        return None
    return (c[e + maxh - 1] / p - 1) * 100


def side_breakout(d, o, h, l, c, val):
    """역배열 끝 옆배열 장대양봉 5봉 돌파(docs/ODORI_STUDY_2026-12-02.md 정의 근사)."""
    n = len(c)
    def sma(k):
        out = [None] * n; s = 0.0
        for i in range(n):
            s += c[i]
            if i >= k: s -= c[i - k]
            if i >= k - 1: out[i] = s / k
        return out
    m20, m60, m112 = sma(20), sma(60), sma(112)
    tr = [h[0] - l[0]] + [max(h[i] - l[i], abs(h[i] - c[i - 1]), abs(l[i] - c[i - 1])) for i in range(1, n)]
    atr = [None] * n
    for i in range(14, n):
        atr[i] = sum(tr[i - 13:i + 1]) / 14
    inv = [m112[i] is not None and c[i] < m20[i] < m60[i] < m112[i] for i in range(n)]
    out = []
    for i in range(240, n - 1):
        if val[i] is None or val[i] < 3e9 or c[i] < 1000 or atr[i - 1] is None:
            continue
        if sum(inv[i - 120:i - 20]) < 20:
            continue
        j = i - 1; a = atr[j]
        ms = (m20[j], m60[j], m112[j])
        if max(ms) - min(ms) > 2 * a or abs(m60[j] - m60[j - 20]) > a:
            continue
        body = c[i] - o[i]
        if body <= 0 or not (body >= o[i] * 0.03 or body >= 0.8 * atr[i]):
            continue
        if h[i] > l[i] and (h[i] - c[i]) / (h[i] - l[i]) > 0.4:
            continue
        if c[i] <= max(h[i - 5:i]):
            continue
        out.append(i)
    return out


def fixed_trade(o, h, l, c, i, stop, tp, hold, close_stop):
    n = len(c); e = i + 1
    if e >= n or o[e] <= 0 or e + hold > n:
        return None
    p = o[e]
    for j in range(e, e + hold):
        if close_stop:
            if c[j] <= p * (1 - stop):
                return (c[j] / p - 1) * 100
        elif l[j] <= p * (1 - stop):
            return (min(o[j], p * (1 - stop)) / p - 1) * 100
        if tp and h[j] >= p * (1 + tp):
            return (max(o[j], p * (1 + tp)) / p - 1) * 100
    return (c[e + hold - 1] / p - 1) * 100


def sb_study():
    combos = [(r, a, st, w) for r in ('ma3', 'popen', 'either') for a in (0, 0.05, 0.10, 0.15) for st in (0.03, 0.05, 0.07, 0.10) for w in ('close', 'next')]
    fixed = {'exit-sb2 운영(종가손절-3%·+15%·20일)': (0.03, 0.15, 20, True), 'exit-sb1(손절-10%·+15%·40일)': (0.10, 0.15, 40, False),
             '손절-5%·+15%·20일': (0.05, 0.15, 20, False), '손절-7%·익절없음·20일': (0.07, None, 20, False)}
    res = defaultdict(lambda: defaultdict(list)); fres = defaultdict(lambda: defaultdict(list)); nsig = 0
    for code, px in load():
        d, o, h, l, c, m, val = prep(px)
        for i in side_breakout(d, o, h, l, c, val):
            nsig += 1
            for cb in combos:
                r = trail_trade(o, h, l, c, i, *cb, maxh=40)
                if r is not None:
                    res[cb][d[i][:4]].append(r - COST)
            for k, f in fixed.items():
                r = fixed_trade(o, h, l, c, i, *f)
                if r is not None:
                    fres[k][d[i][:4]].append(r - COST)
    def line(yr):
        allr = [x for v in yr.values() for x in v]
        w = [x for x in allr if x > 0]; ls = [-x for x in allr if x <= 0]
        return (sum(allr) / len(allr), len(allr), len(w) / len(allr) * 100, sum(w) / sum(ls) if sum(ls) else 99,
                sum(1 for v in yr.values() if sum(v) > 0), len(yr), ' '.join('%s:%+.1f(%d)' % (y[2:], sum(v) / len(v), len(v)) for y, v in sorted(yr.items())))
    print('옆배열 돌파 신호:', nsig)
    print('\n-- 고정 규칙 --')
    for k, yr in fres.items():
        print('%+.2f n%d win%.0f PF%.2f %d/%d | %s | %s' % (line(yr)[:6] + (k, line(yr)[6])))
    lab = {'ma3': '종가<3일선', 'popen': '종가<전날시가', 'either': '둘중하나'}
    rows = [line(yr) + (cb,) for cb, yr in res.items()]
    rows.sort(key=lambda r: -r[0])
    print('\n-- 3일선/전날시가 매도(최대 40일) 상위·하위 --')
    for r in rows[:10] + rows[-3:]:
        cb = r[7]
        print('%+.2f n%d win%.0f PF%.2f %d/%d | %s 발동+%d%% 손절-%d%% %s | %s' % (r[:6] + (lab[cb[0]], cb[1] * 100, cb[2] * 100, '당일종가' if cb[3] == 'close' else '다음시가', r[6])))


def oversold_study():
    """낙폭과대: 10거래일 수익률 -20% 이하(처음 닿은 날). 맥락: 상승 중(60·120일선 모두 20일 전보다 높고, 급락 직전 종가가 120일선 위) vs 하락 중(120일선이 20일 전보다 낮음).
    매수 시점: 칼받기(낙폭과대 다음 날 시가) vs V반등 확인(10일 안에 저점 대비 종가 +10% 이상 & 양봉 & 종가>5일선 첫날, 다음 날 시가)."""
    grid = [(st, tp, hd) for st in (0.05, 0.07, 0.10) for tp in (None, 0.10, 0.20) for hd in (5, 10, 20)]
    res = defaultdict(lambda: defaultdict(lambda: defaultdict(list)))
    cnt = defaultdict(int)
    for code, px in load():
        d, o, h, l, c, m, val = prep(px)
        n = len(c); last = -99
        for i in range(140, n - 25):
            if val[i] is None or val[i] < 3e9 or c[i] < 1000 or c[i - 10] <= 0 or m[120][i - 30] is None:
                continue
            if c[i] / c[i - 10] - 1 > -0.20 or i - last < 20:
                continue
            last = i
            up = m[60][i - 10] > m[60][i - 30] and m[120][i - 10] > m[120][i - 30] and c[i - 10] > m[120][i - 10]
            down = m[120][i] < m[120][i - 20]
            ctx = '상승 중 급락' if up else '하락 중 급락' if down else '중립'
            vdrop = sum(px[k][5] for k in range(i - 9, i + 1)) / 10
            vbase = sum(px[k][5] for k in range(i - 30, i - 10)) / 20
            vr = vdrop / vbase if vbase else 9
            ctx += ' · 하락 거래량 ' + ('마름(<0.8배)' if vr < 0.8 else '폭증(>2배)' if vr > 2 else '보통')
            kinds = {'칼받기': i}
            lo = min(l[i - 9:i + 1]); vi = None
            for j in range(i + 1, min(n - 21, i + 11)):
                lo = min(lo, l[j])
                if c[j] >= lo * 1.10 and c[j] > o[j] and c[j] > m[5][j]:
                    vi = j; break
            if vi:
                kinds['V반등 확인'] = vi
            for k, idx in kinds.items():
                key = ctx + ' · ' + k
                cnt[key] += 1
                for g in grid:
                    r = fixed_trade(o, h, l, c, idx, g[0], g[1], g[2], False)
                    if r is not None:
                        res[key][g][d[idx][:4]].append(r - COST)
    for key in sorted(res):
        rows = []
        for g, yr in res[key].items():
            allr = [x for v in yr.values() for x in v]
            w = [x for x in allr if x > 0]; ls = [-x for x in allr if x <= 0]
            rows.append((sum(allr) / len(allr), len(allr), len(w) / len(allr) * 100, sum(w) / sum(ls) if sum(ls) else 99,
                         sum(1 for v in yr.values() if sum(v) > 0), len(yr), g))
        rows.sort(key=lambda r: -r[0])
        r = rows[0]; g = r[6]
        mid = [x for x in rows if x[6] == (0.07, 0.10, 10)][0]
        print('%-22s 신호%5d | 최선 %+.2f win%.0f PF%.2f %d/%d (손절-%d%% 익절%s %d일) | 기준(-7%%,+10%%,10일) %+.2f PF%.2f' % (
            key, cnt[key], r[0], r[2], r[3], r[4], r[5], g[0] * 100, '없음' if g[1] is None else '+%d%%' % (g[1] * 100), g[2], mid[0], mid[3]))


def odori_study():
    """각도기(오돌이): 5일선 기울기 전날 <=0 -> 오늘 >0, 종가>5일선. 직전 하락(5일선이 내려온 기간) 맥락으로 나눔.
    위치: 정배열 눌림(20>60>120 & 종가>60일선) / 역배열 바닥(종가<20<60<120) / 그 외.
    직전 하락 거래량: 5일선 하락 구간 평균 거래량 / 그 전 20일 평균 (마름 <0.8).
    매도: 고정 격자(2~10일) + 종가<3일선·전날시가 이탈."""
    grid = [(st, tp, hd) for st in (0.03, 0.05, 0.07) for tp in (None, 0.05, 0.10) for hd in (2, 3, 5, 10)]
    tr = [(r, 0, st, 'next') for r in ('ma3', 'popen') for st in (0.03, 0.05)]
    res = defaultdict(lambda: defaultdict(lambda: defaultdict(list))); cnt = defaultdict(int)
    for code, px in load():
        d, o, h, l, c, m, val = prep(px)
        n = len(c); m5 = m[5]
        for i in range(150, n - 12):
            if val[i] is None or val[i] < 3e9 or c[i] < 1000:
                continue
            if not (m5[i] > m5[i - 1] and m5[i - 1] <= m5[i - 2] and c[i] > m5[i]):
                continue
            k = i - 1
            while k > i - 30 and m5[k] <= m5[k - 1]:
                k -= 1
            down_n = i - 1 - k
            if down_n < 3:
                continue
            drop = c[i - 1] / c[k] - 1 if c[k] else 0
            vd = sum(px[j][5] for j in range(k, i)) / max(1, i - k)
            vb = sum(px[j][5] for j in range(k - 20, k)) / 20
            vr = vd / vb if vb else 9
            if m[20][i] > m[60][i] > m[120][i] and c[i] > m[60][i]:
                pos = '정배열 눌림'
            elif c[i - 1] < m[20][i - 1] < m[60][i - 1] < m[120][i - 1]:
                pos = '역배열 바닥'
            else:
                pos = '그 외'
            key = '%s · 하락거래량 %s' % (pos, '마름' if vr < 0.8 else '폭증' if vr > 2 else '보통')
            cnt[key] += 1
            for g in grid:
                r = fixed_trade(o, h, l, c, i, g[0], g[1], g[2], False)
                if r is not None:
                    res[key][g][d[i][:4]].append(r - COST)
            for t in tr:
                r = trail_trade(o, h, l, c, i, *t, maxh=10)
                if r is not None:
                    res[key][t][d[i][:4]].append(r - COST)
    for key in sorted(res):
        rows = []
        for g, yr in res[key].items():
            allr = [x for v in yr.values() for x in v]
            w = [x for x in allr if x > 0]; ls = [-x for x in allr if x <= 0]
            rows.append((sum(allr) / len(allr), len(allr), len(w) / len(allr) * 100, sum(w) / sum(ls) if sum(ls) else 99, sum(1 for v in yr.values() if sum(v) > 0), len(yr), g))
        rows.sort(key=lambda r: -r[0]); r = rows[0]
        trs = max((x for x in rows if isinstance(x[6][0], str)), key=lambda x: x[0])
        print('%-24s n%6d | 최선 %+.2f win%.0f PF%.2f %d/%d %s | 이탈매도 최선 %+.2f %s' % (key, cnt[key], r[0], r[2], r[3], r[4], r[5], r[6], trs[0], trs[6][:3]))


def symmetry_study():
    """기간 대칭: 직전 상승(저점->고점 U일, +20% 이상) 뒤 조정 D일. 조정 저점이 상승폭 61.8% 되돌림 위(지지 유지)이고,
    오늘 종가가 전날 고가와 5일선 위(반등 확인)인 첫날에 진입 판단. D/U 비율 구간으로 나눔. 조정 거래량(조정 평균/상승 평균)도 나눔."""
    grid = [(st, tp, hd) for st in (0.05, 0.07, 0.10) for tp in (None, 0.10, 0.20) for hd in (3, 5, 10, 20)]
    res = defaultdict(lambda: defaultdict(lambda: defaultdict(list))); cnt = defaultdict(int)
    for code, px in load():
        d, o, h, l, c, m, val = prep(px)
        n = len(c); used = set()
        for i in range(150, n - 22):
            if val[i] is None or val[i] < 3e9 or c[i] < 1000:
                continue
            if not (c[i] > h[i - 1] and c[i] > m[5][i]):
                continue
            hi_i = max(range(i - 40, i), key=lambda j: h[j])
            if hi_i in used or hi_i >= i - 1:
                continue
            lo_i = min(range(max(0, hi_i - 30), hi_i), key=lambda j: l[j])
            U = hi_i - lo_i; H = h[hi_i]; L = l[lo_i]
            if U < 3 or L <= 0 or H / L - 1 < 0.20:
                continue
            cl = min(l[hi_i:i]); D = i - hi_i
            if cl <= H - (H - L) * 0.618 or cl >= H * 0.97:
                continue
            used.add(hi_i)
            ratio = D / U
            b = '조정<0.5배' if ratio < 0.5 else '0.5~1배' if ratio < 1 else '1~2배' if ratio < 2 else '2배 이상'
            vu = sum(px[j][5] for j in range(lo_i, hi_i + 1)) / (U + 1)
            vc = sum(px[j][5] for j in range(hi_i + 1, i)) / max(1, D - 1)
            key = '%s · 조정거래량 %s' % (b, '마름(<0.6배)' if vc < 0.6 * vu else '보통')
            cnt[key] += 1
            for g in grid:
                r = fixed_trade(o, h, l, c, i, g[0], g[1], g[2], False)
                if r is not None:
                    res[key][g][d[i][:4]].append(r - COST)
    for key in sorted(res):
        rows = []
        for g, yr in res[key].items():
            allr = [x for v in yr.values() for x in v]
            w = [x for x in allr if x > 0]; ls = [-x for x in allr if x <= 0]
            rows.append((sum(allr) / len(allr), len(allr), len(w) / len(allr) * 100, sum(w) / sum(ls) if sum(ls) else 99, sum(1 for v in yr.values() if sum(v) > 0), len(yr), g))
        rows.sort(key=lambda r: -r[0]); r = rows[0]
        ref = [x for x in rows if x[6] == (0.07, 0.10, 10)][0]
        print('%-28s n%6d | 최선 %+.2f win%.0f PF%.2f %d/%d %s | 기준(-7%%,+10%%,10일) %+.2f PF%.2f' % (key, cnt[key], r[0], r[2], r[3], r[4], r[5], r[6], ref[0], ref[3]))


def trail_study():
    combos = [(r, a, st, w) for r in ('ma3', 'popen', 'either') for a in (0, 0.05, 0.10) for st in (0.07, 0.10) for w in ('close', 'next')]
    res = defaultdict(lambda: defaultdict(lambda: defaultdict(list)))
    for code, px in load():
        d, o, h, l, c, m, val = prep(px)
        sig = signals(d, o, h, l, c, m, val)
        sig['기준: 아무 날(5일 간격)'] = [i for i in range(140, len(c) - 1, 5) if val[i] and val[i] >= 3e9 and c[i] >= 1000]
        for name, idx in sig.items():
            if name.startswith('E1') or name.startswith('E3'):
                continue
            for i in idx:
                for cb in combos:
                    r = trail_trade(o, h, l, c, i, *cb)
                    if r is not None:
                        res[name][cb][d[i][:4]].append(r - COST)
    lab = {'ma3': '종가<3일선', 'popen': '종가<전날시가', 'either': '둘중하나'}
    for name in sorted(res):
        rows = []
        for cb, yr in res[name].items():
            allr = [x for v in yr.values() for x in v]
            w = [x for x in allr if x > 0]; ls = [-x for x in allr if x <= 0]
            hold = None
            rows.append((sum(allr) / len(allr), len(allr), len(w) / len(allr) * 100, sum(w) / sum(ls) if sum(ls) else 99,
                         sum(1 for v in yr.values() if sum(v) > 0), len(yr), lab[cb[0]], '+%d%%' % (cb[1] * 100), '-%d%%' % (cb[2] * 100), '당일종가' if cb[3] == 'close' else '다음시가',
                         ' '.join('%s:%+.1f' % (y[2:], sum(v) / len(v)) for y, v in sorted(yr.items()))))
        rows.sort(key=lambda r: -r[0])
        print('\n== %s ==' % name)
        print('avg%    n   win%  PF  플러스해 | 매도조건 발동 손절 체결 | 연도별')
        for r in rows[:6] + rows[-2:]:
            print('%+.2f %6d %4.0f %4.2f  %d/%d | %s %s %s %s | %s' % r)


if __name__ == '__main__':
    if len(sys.argv) > 2 and sys.argv[2] == 'sym':
        symmetry_study(); sys.exit()
    if len(sys.argv) > 2 and sys.argv[2] == 'odori':
        odori_study(); sys.exit()
    if len(sys.argv) > 2 and sys.argv[2] == 'oversold':
        oversold_study(); sys.exit()
    if len(sys.argv) > 2 and sys.argv[2] == 'sb':
        sb_study(); sys.exit()
    if len(sys.argv) > 2 and sys.argv[2] == 'trail':
        trail_study(); sys.exit()
    if len(sys.argv) > 2 and sys.argv[2] == 'best':
        best_exit()
    else:
        main()
