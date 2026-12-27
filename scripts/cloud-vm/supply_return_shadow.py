# -*- coding: utf-8 -*-
"""매물대 강한 돌파 뒤 돌파선으로 되돌아온 자리 모의 기록 (2026-12-28 시작, 주문·자동매매 연결 없음).

밤 검색(shape_scan)이 끝난 직후 한 번 돈다. 저장된 일봉만 읽어 외부 호출·상시 프로세스가 없다.
일봉 묶음·단위 변경 판정·저장은 기준봉 기록(bar_reclaim_shadow)의 것을 그대로 쓴다. 매수·매도·비교 방식이 달라 파일을 나눴다.

규칙(RULE_VERSION, 기록 도중 바꾸지 않는다 - 바꾸려면 새 버전으로 따로 쌓는다):
- 매물대: 직전 60·120·250거래일(그날 제외) 거래량을 가격 30칸에 나눠 담고, 이어진 4칸 중 거래량이 가장 많은 띠.
- 강한 돌파: 전날 종가는 띠 위쪽 이하, 그날은 종가가 띠 위·전일비 +5%↑·양봉이고, 직전 40거래일 중 35일 이상 종가가 띠 위쪽 이하.
- 신호: 가장 최근 돌파에서 6~20거래일 지나 종가가 돌파선(돌파한 날의 띠 위쪽) 0~4% 위이고, 그사이 저가가 돌파선 -5% 아래로 내려간 적이 없는 날. 세 기간 중 하나만 맞아도 된다.
- 위치: 250일 최고가 -10% 안, 20>60>112>224일선, 코스피 종가가 60일선 위.
- 대상: 보통주, 20일 평균 거래대금 10억↑, 종가 1,000원↑. 같은 종목은 20거래일이 지나야 다시 센다.
- 매수: 다음 날 시가(신호 종가 +15% 이상이면 매수 없음). 매도: -15% 손절(시가가 더 낮으면 시가), 익절 없음, 60거래일째 종가.
- 비교군(peers): 신호가 난 날 위치·대상 조건만 맞은 모든 종목을 같은 방법으로 산 결과. 돌파·되돌림의 효과를 위치 효과와 나눠 본다.
끝난 기록은 다시 계산하지 않는다. 결측은 0으로 채우지 않는다.
사용: python supply_return_shadow.py [--out 파일] [--since YYYY-MM-DD]   (운영 파일은 시작일부터만 쌓는다)
"""
import argparse
import bisect
import json
import os
import sys
from datetime import datetime

from bar_reclaim_shadow import CALENDAR_CODE, COST_PCT, KST, LATE_DAYS, MIN_SAMPLE, Series, clean_bars
from pattern_tracker import load_bars
from snapshot_io import atomic_json

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_FILE = os.path.join(HERE, 'supply_return_shadow.json')
RULE_VERSION = 'supply-return-v1'
START_DATE = '2026-12-28'
WINDOWS, BINS, BAND = (60, 120, 250), 30, 4
WARMUP = 230
BREAK_RISE, UNDER_SPAN, UNDER_DAYS = 0.05, 40, 35
AGE_FROM, AGE_TO, NEAR, UNDERCUT = 6, 20, 0.04, 0.05
HIGH_GAP, MIN_AVG_AMOUNT, MIN_PRICE = 0.10, 10e8, 1000
REPEAT_GAP, MAX_GAP_UP, STOP, HOLD_DAYS = 20, 0.15, 0.15, 60
FINAL = ('closed', 'missed', 'excluded')
SIGNAL_FIELDS = ('code', 'name', 'signalDate', 'signalClose', 'breakDate', 'breakLine', 'window', 'daysAfterBreak', 'fromLinePct', 'volumeRatio')
# 규칙을 고른 과거 자료의 성적. '6~20일'은 두 기간을 모두 본 뒤 골랐으므로 검증된 값이 아니다. 새 기록과 합치지 않는다.
RESEARCH = {'costPct': COST_PCT, 'untilMar2024': {'count': 82, 'avgPct': 9.04, 'diffPct': 7.28},
            'afterApr2024': {'count': 142, 'avgPct': 9.40, 'diffPct': 3.55}, 'winPct': 46, 'medianPct': -3.8,
            'note': '큰 상승 몇 번이 평균을 만든다. 신호가 난 41개월 중 평균 플러스는 21개월'}


def band_top(s, t, window):
    """t일 직전 window일 거래량이 가장 두꺼운 가격 띠의 위쪽."""
    first = t - window
    low, high = min(s.l[first:t]), max(s.h[first:t])
    width = (high - low) / BINS
    if width <= 0:
        return None
    bins = [0.0] * BINS
    for j in range(first, t):
        a, b = min(BINS - 1, int((s.l[j] - low) / width)), min(BINS - 1, int((s.h[j] - low) / width))
        for k in range(a, b + 1):
            bins[k] += s.v[j] / (b - a + 1)
    if not sum(bins):
        return None
    sums = [sum(bins[k:k + BAND]) for k in range(BINS - BAND + 1)]
    return low + (sums.index(max(sums)) + BAND) * width


def break_line(s, q, window):
    """q일이 강한 돌파면 돌파선, 아니면 None."""
    if q <= window + 61 or s.c[q] < s.c[q - 1] * (1 + BREAK_RISE) or s.c[q] <= s.o[q]:
        return None
    top = band_top(s, q, window)
    if top is None or not s.c[q - 1] <= top < s.c[q] or sum(c <= top for c in s.c[q - UNDER_SPAN:q]) < UNDER_DAYS:
        return None
    return top


def in_place(s, x):
    """코스피를 뺀 위치·대상 조건."""
    if x < WARMUP or s.c[x] < MIN_PRICE or s.avg('amount', x, 20) < MIN_AVG_AMOUNT or s.jumped(x - 119, x):
        return False
    m20, m60, m112, m224 = (s.avg('c', x, n) for n in (20, 60, 112, 224))
    return m20 > m60 > m112 > m224 and s.c[x] / max(s.h[max(0, x - 249):x + 1]) - 1 > -HIGH_GAP


def signal_at(s, x, lines=None):
    """x일 종가까지의 값으로 본 신호. lines는 (돌파일, 기간)별 계산을 다시 쓰기 위한 저장소."""
    if not in_place(s, x):
        return None
    lines = {} if lines is None else lines
    for window in WINDOWS:
        for age in range(1, AGE_TO + 1):
            q = x - age
            if (q, window) not in lines:
                lines[q, window] = break_line(s, q, window)
            top = lines[q, window]
            if top is None:
                continue
            if age >= AGE_FROM and top < s.c[x] <= top * (1 + NEAR) and min(s.l[q + 1:x + 1]) >= top * (1 - UNDERCUT):
                return dict(signalDate=s.date[x], signalClose=s.c[x], breakDate=s.date[q], breakLine=round(top, 2), window=window,
                            daysAfterBreak=age, fromLinePct=round((s.c[x] / top - 1) * 100, 2),
                            volumeRatio=round(s.v[x] / s.v[q], 2) if s.v[q] else None)
            break  # 가장 최근 돌파만 본다
    return None


def settle(s, signal_date):
    """신호 하나의 지금까지 결과. 산 날 저가가 손절선에 닿아도 손절로 본다(순서를 모르므로 나쁜 쪽)."""
    i = bisect.bisect_left(s.date, signal_date)
    if i >= len(s) or s.date[i] != signal_date:
        return None  # 결측을 결과로 바꾸지 않는다
    if i + 1 >= len(s):
        return dict(status='waiting')
    last = min(len(s) - 1, i + HOLD_DAYS)
    entry = s.o[i + 1]
    stop = entry * (1 - STOP)
    hit = next((j for j in range(i + 1, last + 1) if s.l[j] <= stop), None)
    end = last if hit is None else hit
    if s.jumped(i + 1, end):
        return dict(status='excluded', reason='가격 단위 변경 의심')
    if entry >= s.c[i] * (1 + MAX_GAP_UP):
        return dict(status='missed', reason='시가 급등')
    out = dict(entryDate=s.date[i + 1], entryPrice=entry, days=end - i, highPct=round((max(s.h[i + 1:end + 1]) / entry - 1) * 100, 2),
               lowPct=round((min(s.l[i + 1:end + 1]) / entry - 1) * 100, 2))
    if hit is None and last < i + HOLD_DAYS:
        return dict(out, status='open', lastDate=s.date[end], lastPrice=s.c[end], grossPct=round((s.c[end] / entry - 1) * 100, 3))
    price = s.c[end] if hit is None else stop if hit == i + 1 else min(stop, s.o[hit])
    return dict(out, status='closed', exitReason='time' if hit is None else 'stop', exitDate=s.date[end], exitPrice=round(price, 2),
                grossPct=round((price / entry - 1) * 100, 3))


def add_new(rows, found, calendar):
    """처음 보는 신호만 더한다. 같은 종목은 20거래일이 지나야 다시 센다."""
    place = {d: k for k, d in enumerate(calendar)}
    last = {}
    for r in rows:
        last[r['code']] = max(last.get(r['code'], ''), r['signalDate'])
    for r in sorted(found, key=lambda r: (r['signalDate'], r['code'])):
        before = place.get(last.get(r['code']))
        if before is not None and place[r['signalDate']] - before <= REPEAT_GAP:
            continue
        last[r['code']] = r['signalDate']
        rows.append(r)
    return rows


def peer_average(peers):
    """같은 날 같은 위치 종목의 평균(비용 전). 아직 결과가 없으면 None."""
    done = [v[1] for v in peers.values() if v[0] in ('closed', 'open')]
    return sum(done) / len(done) if done else None


def summarize(rows, peers, mature_until=None):
    """avgPct·diffPct는 60거래일이 다 지난 신호만 쓴다. 손절이 먼저 끝나 최근 신호는 성적이 나쁘게 치우친다.
    markPct는 산 것 전부를 넣고 보유 중인 것은 현재가로 친 참고값이다."""
    mark = [r['grossPct'] - COST_PCT for r in rows if r['status'] in ('closed', 'open')]
    done = [r for r in rows if r['status'] == 'closed' and mature_until and r['signalDate'] <= mature_until]
    out = dict({k: sum(r['status'] == k for r in rows) for k in ('waiting', 'open', 'closed', 'missed', 'excluded')},
               signals=len(rows), mature=len(done), enough=len(done) >= MIN_SAMPLE)
    if mark:
        out['markPct'] = round(sum(mark) / len(mark), 2)
    if done:
        net = sorted(r['grossPct'] - COST_PCT for r in done)
        half = len(net) // 2
        out.update(avgPct=round(sum(net) / len(net), 2), winPct=round(sum(x > 0 for x in net) / len(net) * 100, 1),
                   medianPct=round(net[half] if len(net) % 2 else (net[half - 1] + net[half]) / 2, 2))
        pair = [(r['grossPct'], peer_average(peers.get(r['signalDate'], {}))) for r in done]
        pair = [(a, b) for a, b in pair if b is not None]
        if pair:
            out.update(peerPct=round(sum(b for _, b in pair) / len(pair) - COST_PCT, 2), diffPct=round(sum(a - b for a, b in pair) / len(pair), 2))
    return out


def load_store(path):
    try:
        with open(path, encoding='utf-8') as f:
            data = json.load(f)
    except FileNotFoundError:
        return [], {}
    if data.get('ruleVersion') != RULE_VERSION:
        raise ValueError('다른 규칙 버전의 기록 파일')  # 덮어쓰지 않는다
    return data['records'], data['peers']


def refresh(conn, basis, names, etfs, out=OUT_FILE, since=START_DATE, late_days=LATE_DAYS):
    """basis(YYYY-MM-DD) 확정 일봉까지 신호를 더하고 진행 중인 기록을 갱신한다. DB는 읽기만 한다."""
    import pattern_detect
    from db_schema import load_future_chart_since
    from shape_scan import kospi_up_dates
    calendar = [b['date'] for b in load_bars(conn, CALENDAR_CODE, upto=basis)]
    if not calendar or calendar[-1] != basis:
        raise RuntimeError('기준 일봉이 아직 없음')
    rows, peers = load_store(out)
    follow = {}
    for r in rows:
        if r['status'] not in FINAL:
            follow.setdefault(r['code'], set()).add(r['signalDate'])
    for date, group in peers.items():
        for code, v in group.items():
            if v[0] not in FINAL:
                follow.setdefault(code, set()).add(date)
    recent = [d for d in calendar[-late_days:] if d >= since]
    # 지수 종가가 아직 없는 날은 판정하지 않고 다음 밤에 따라잡는다(모르는 것을 '아래'로 치지 않는다).
    have = {str(r['date']).replace('-', '') for r in load_future_chart_since(conn, 'KOSPI', '') if r['close']}
    known = {d for d in calendar if d.replace('-', '') in have}
    up = kospi_up_dates(conn) or set()
    pending = [d for d in recent if d not in known]
    days = [d for d in recent if d in known and d in up]
    found, place, results, loaded, current = [], {}, {}, 0, 0
    for code, in conn.execute('SELECT DISTINCT code FROM daily_prices ORDER BY code').fetchall():
        code, name = str(code), names.get(str(code))
        common = bool(name) and len(code) == 6 and code.isdigit() and code[5] == '0' \
            and not pattern_detect.is_excluded_stock(dict(name=name, is_etf=name in etfs), None)
        if not common and code not in follow:
            continue
        s = Series(clean_bars(load_bars(conn, code, upto=basis)))
        if not len(s):
            continue
        dates = set(follow.get(code, ()))
        if common:
            loaded += 1
            current += s.date[-1] == basis
            lines = {}
            for d in days:
                x = bisect.bisect_left(s.date, d)
                if x < len(s) and s.date[x] == d and in_place(s, x):
                    place.setdefault(d, []).append(code)
                    dates.add(d)
                    hit = signal_at(s, x, lines)
                    if hit:
                        found.append(dict(hit, code=code, name=name, status='waiting'))
        for d in dates:
            results[code, d] = settle(s, d)
    if not loaded or current < loaded / 2:
        raise RuntimeError('일봉 최신일 부족: %d/%d' % (current, loaded))
    rows = add_new(rows, found, calendar)
    for r in rows:
        if r['signalDate'] not in peers and r['signalDate'] in place:
            peers[r['signalDate']] = {code: ['waiting', None] for code in place[r['signalDate']]}  # 신호 날 한 번 정하면 바꾸지 않는다
    for k, r in enumerate(rows):
        if r['status'] not in FINAL:
            result = results.get((r['code'], r['signalDate']))
            rows[k] = dict({f: r[f] for f in SIGNAL_FIELDS if f in r}, **result) if result else dict(r, note='일봉 확인 필요')
    for date, group in peers.items():
        for code, v in group.items():
            result = results.get((code, date))
            if v[0] not in FINAL and result:
                group[code] = [result['status'], result.get('grossPct')]
    rows.sort(key=lambda r: (r['signalDate'], r['code']))
    summary = summarize(rows, peers, calendar[-HOLD_DAYS - 1] if len(calendar) > HOLD_DAYS else None)
    atomic_json(out, dict(status='ok', ruleVersion=RULE_VERSION, orderAuthorized=False, startDate=since, dataDate=basis,
                          updatedAt=datetime.now(KST).isoformat(timespec='seconds'),
                          coverage=dict(loaded=loaded, current=current, kospiAbove60=basis in up if basis in known else None, pendingDates=pending),
                          rules=dict(entry='nextOpen', stopPct=-STOP * 100, targetPct=None, holdDays=HOLD_DAYS, costPct=COST_PCT, minSample=MIN_SAMPLE),
                          research=RESEARCH, summary=summary, records=rows, peers=peers))
    return summary


def get_payload(path=OUT_FILE, limit=200):
    """비교 종목은 목록 대신 신호마다 평균과 개수만 준다."""
    try:
        with open(path, encoding='utf-8') as f:
            data = json.load(f)
    except (OSError, ValueError):
        return dict(status='missing', ruleVersion=RULE_VERSION, orderAuthorized=False, startDate=START_DATE, records=[])
    peers = data.pop('peers', {})
    data['records'] = data['records'][-limit:][::-1]
    for r in data['records']:
        group = peers.get(r['signalDate'], {})
        average = peer_average(group)
        r.update(peerCount=len(group), peerGrossPct=None if average is None else round(average, 2))
    return data


def main(argv=None):
    import db_schema
    import rescan_patterns
    p = argparse.ArgumentParser()
    p.add_argument('--out', default=OUT_FILE)
    p.add_argument('--since', default=START_DATE)
    a = p.parse_args(argv)
    if os.path.abspath(a.out) == OUT_FILE and a.since != START_DATE:
        p.error('운영 기록은 %s부터만 쌓는다' % START_DATE)
    names, etfs = rescan_patterns.load_universe_metadata()
    conn = db_schema.get_conn()
    try:
        basis = load_bars(conn, CALENDAR_CODE)[-1]['date']
        summary = refresh(conn, basis, names, etfs, a.out, a.since)
    finally:
        conn.close()
    print(basis, RULE_VERSION, json.dumps(summary, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
