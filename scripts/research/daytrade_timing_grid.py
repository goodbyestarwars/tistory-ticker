"""단타 타이밍 격자 모의: 매수 시점 x 익절 x 손절 x 보유기간 (1분봉 minute_bars.db).

모집단 A: 9Pay ab70-v1 신호(신호 분 이후 진입).
모집단 B: 09:30 전 체결강도 상위에 처음 든 상승 종목(사후 선택 아님)에서, 첫 관측 시각 이후 '첫 눌림 재돌파'(기법이 아닌 진입 시점 정의).
비용 0.7%(왕복 수수료·세금·슬리피지 보수적), 기간을 반으로 나눠 방향 일치 확인.
시뮬레이션 전용. 주문·설정 변경 없음.
"""
import glob, json, os, sqlite3, sys
from collections import defaultdict

APP = sys.argv[1] if len(sys.argv) > 1 else '/home/goodbyestarwars/kiwoom-api'
COST = 0.7
SPLIT = '2026-12-01'

mdb = sqlite3.connect(os.path.join(APP, 'minute_bars.db'))
ddb = sqlite3.connect(os.path.join(APP, 'ohlc_snapshot.db'))


def bars(code, day):
    return [r for r in mdb.execute('select time,open,high,low,close,volume from minute_bars where code=? and date=? and time>=? and time<=? order by time', (code, day, '0900', '1530'))]


def daily_after(code, day, n):
    return ddb.execute('select date,open,high,low,close from daily_prices where code=? and date>? order by date limit ?', (code, day, n)).fetchall()


def prev_close(code, day):
    r = ddb.execute('select close from daily_prices where code=? and date<? order by date desc limit 1', (code, day)).fetchone()
    return r[0] if r else None


def hm(t):
    return int(t[:2]) * 60 + int(t[2:])


# ---------- entries ----------
def signal_entries():
    out = []
    for f in sorted(glob.glob(os.path.join(APP, 'kiwoom_9pay_signals_*.jsonl'))):
        for line in open(f, encoding='utf-8'):
            try:
                r = json.loads(line)
            except ValueError:
                continue
            if r.get('type') != 'signal' or r.get('ruleVersion') != 'ab70-v1':
                continue
            import datetime
            ts = datetime.datetime.utcfromtimestamp(float(r['signalAt']) + 9 * 3600)
            out.append(dict(code=r['code'], day=ts.strftime('%Y-%m-%d'), t=ts.strftime('%H%M'), price=float(r['signalPrice']),
                            gap=r.get('gapPct'), weak=(r.get('marketDay') or {}).get('weakDay')))
    return out


def early_list(day):
    """09:30 전 체결강도 상위에 처음 들어온 상승 종목과 그 첫 관측 시각(HHMM). 장중에 알 수 있던 정보만."""
    import datetime
    st = datetime.datetime.strptime(day, '%Y-%m-%d') - datetime.timedelta(hours=9)
    a = (st - datetime.datetime(1970, 1, 1)).total_seconds()
    rows = ddb.execute('SELECT code, MIN(observed_ts) FROM volume_power_observations WHERE observed_ts>=? AND observed_ts<=? '
                       'AND change_rate>0 GROUP BY code', (a, a + 9.5 * 3600)).fetchall()
    return {c: datetime.datetime.utcfromtimestamp(t + 9 * 3600).strftime('%H%M') for c, t in rows}


def rebreak_entry(b, pull_min, need_vol, need_time, start_t='0900'):
    """첫 눌림 재돌파: 고점 H 이후 pull_min% 이상 눌린 뒤 종가가 H를 넘는 첫 분."""
    b = [x for x in b if x[0] >= start_t] if start_t != '0900' else b
    if len(b) < 30:
        return None
    hi = b[0][2]; hi_i = 0; low = None; low_i = None; start_i = 0
    for i in range(1, len(b)):
        t, o, h, l, c, v = b[i]
        if hm(t) > 13 * 60 + 30:
            return None
        if low is None:
            if h > hi:
                hi, hi_i = h, i
                continue
            if l <= hi * (1 - pull_min / 100):
                low, low_i = l, i
            continue
        if l < low:
            low, low_i = l, i
        if c > hi and hm(t) >= 9 * 60 + 5:
            rise_n = hi_i - start_i + 1
            pull_n = i - hi_i
            rise_v = sum(x[5] for x in b[start_i:hi_i + 1]) / max(1, rise_n)
            pull_v = sum(x[5] for x in b[hi_i + 1:i]) / max(1, pull_n - 1)
            if need_vol and not (pull_v < rise_v and v > pull_v):
                return None
            if need_time and pull_n < rise_n:
                return None
            return dict(i=i, price=c, stop_struct=low)
    return None


# ---------- exits ----------
def simulate(code, day, b, i0, entry, tp, sl, trail, hold, stop_struct=None):
    stop = stop_struct if sl == 'struct' else entry * (1 - sl / 100)
    peak = entry
    for t, o, h, l, c, v in b[i0 + 1:]:
        if l <= stop:
            return (min(o, stop) / entry - 1) * 100
        if tp and h >= entry * (1 + tp / 100):
            return tp
        peak = max(peak, h)
        if trail and peak > entry and l <= peak * (1 - trail / 100):
            return (peak * (1 - trail / 100) / entry - 1) * 100
        if hm(t) >= 15 * 60 + 19 and hold == 'close':
            return (c / entry - 1) * 100
    last = b[-1][4]
    if hold == 'close':
        return (last / entry - 1) * 100
    nxt = daily_after(code, day, 3)
    if not nxt:
        return None
    if hold == 'nextopen':
        return (nxt[0][1] / entry - 1) * 100
    for d, o, h, l, c in nxt[:3]:  # hold3: 3거래일, 일봉으로 손절/익절 우선 손절
        if l <= stop:
            return (min(o, stop) / entry - 1) * 100
        if tp and h >= entry * (1 + tp / 100):
            return max(tp, (o / entry - 1) * 100)
    return (nxt[min(2, len(nxt) - 1)][4] / entry - 1) * 100


TPS = [None, 3, 5, 8]
SLS = [2, 3, 5, 'struct']
TRAILS = [None, 2, 3]
HOLDS = ['close', 'nextopen', 'hold3']


def grid(cases, label, sls=SLS):
    res = []
    for tp in TPS:
        for sl in sls:
            for tr in TRAILS:
                for hd in HOLDS:
                    if hd != 'close' and tr:
                        continue
                    a, bb = [], []
                    for cs in cases:
                        r = simulate(cs['code'], cs['day'], cs['bars'], cs['i'], cs['price'], tp, sl, tr, hd, cs.get('stop_struct'))
                        if r is None:
                            continue
                        (a if cs['day'] < SPLIT else bb).append(r - COST)
                    n = len(a) + len(bb)
                    if n < 15:
                        continue
                    allr = a + bb
                    res.append((sum(allr) / n, n, sum(1 for x in allr if x > 0) / n * 100,
                                sum(a) / len(a) if a else float('nan'), sum(bb) / len(bb) if bb else float('nan'), tp, sl, tr, hd))
    res.sort(key=lambda x: -x[0])
    print('\n== %s (cases %d) ==' % (label, len(cases)))
    print('avg%   n  win%  11월   12월  | 익절 손절 트레일 보유')
    for r in res[:8]:
        print('%+.2f %4d %4.0f %+.2f %+.2f | %s %s %s %s' % r)
    base = [r for r in res if r[5] is None and r[6] == 3 and r[7] is None and r[8] == 'close']
    if base:
        print('기준(익절없음·손절3·당일종가): %+.2f n%d' % (base[0][0], base[0][1]))
    return res


def main():
    sig = signal_entries()
    cache = {}
    def gb(code, day):
        k = (code, day)
        if k not in cache:
            cache[k] = bars(code, day)
        return cache[k]

    # A: 9Pay 신호 - 매수 시점: 즉시 / -1 / -2 / -3% 눌림(14:00 전)
    for dip in (0, 1, 2, 3):
        cases = []
        for s in sig:
            b = gb(s['code'], s['day'])
            idx = [i for i, x in enumerate(b) if x[0] >= s['t']]
            if not b or not idx:
                continue
            i = idx[0]
            if dip == 0:
                cases.append(dict(s, bars=b, i=i))
                continue
            lim = s['price'] * (1 - dip / 100)
            for j in range(i, len(b)):
                if hm(b[j][0]) >= 14 * 60:
                    break
                if b[j][3] <= lim:
                    cases.append(dict(s, bars=b, i=j, price=lim)); break
        grid(cases, '9Pay 신호 · 진입 %s' % ('즉시' if dip == 0 else '-%d%% 눌림' % dip), sls=[2, 3, 5])

    # B: 저장된 전 종목-일 첫 눌림 재돌파 - 진입 조건 변형
    stored = set(mdb.execute('select code,date from minute_days').fetchall())
    sdays = sorted({d for _, d in stored})
    early = {d: early_list(d) for d in sdays}
    print('09:30 전 체결강도 상위 표본:', sum(1 for d in sdays for c in early[d] if (c, d) in stored), '/', sum(len(v) for v in early.values()))
    for pull, vol, tm, nochase in [(2, False, False, False), (3, False, False, False), (3, True, False, False),
                                   (3, False, True, False), (3, False, False, True), (3, True, True, True)]:
        cases = []
        for day in sdays:
            for code, t0 in early[day].items():
                if (code, day) not in stored:
                    continue
                full = gb(code, day)
                if nochase:
                    pc = prev_close(code, day)
                    if not pc or not full or full[0][1] / pc - 1 >= 0.05:
                        continue
                e = rebreak_entry(full, pull, vol, tm, start_t=t0)
                if e:
                    b2 = [x for x in full if x[0] >= t0]
                    cases.append(dict(code=code, day=day, bars=b2, **e))
        grid(cases, '첫 눌림 재돌파 · 눌림%d%%%s%s%s' % (pull, ' +거래량' if vol else '', ' +기간대칭' if tm else '', ' +갭5%%미만' if nochase else ''))


if __name__ == '__main__':
    main()
