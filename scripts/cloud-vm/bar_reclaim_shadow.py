# -*- coding: utf-8 -*-
"""기준봉 되돌림 뒤 20일선 첫 회복 모의 기록 (2026-12-28 시작, 주문·자동매매 연결 없음).

밤 검색(shape_scan)이 끝난 직후 한 번 돈다. 저장된 일봉(daily_prices)만 읽어 외부 호출·상시 프로세스가 없다.
계좌·자금 배분 없이 신호마다 '언제 사서 언제 팔면 몇 %'만 남긴다.

규칙(RULE_VERSION, 2024-03까지의 일봉에서 고르고 그 뒤 기간으로 한 번 확인한 값. 기록 도중 바꾸지 않는다 - 바꾸려면 새 버전으로 따로 쌓는다):
- 기준봉: 거래량이 직전 20일 평균의 3배↑, 고가 전일비 +7%↑, 몸통 +5%↑, 종가가 봉 위쪽 40% 안, 거래대금 30억↑이고 그날 150위 안(상장 225거래일이 지난 보통주 중). 20거래일 안에 또 나온 봉은 세지 않는다.
- 신호(bar): 기준봉 20~150거래일 뒤, 종가가 봉 시가보다 몸통의 1.5배 이상 아래이고, 봉 뒤 최저점에서 2~20거래일 지나 20일선 위로 처음 올라온 날(최저점 대비 +20% 미만).
- 비교군(plain): 기준봉을 보지 않고 1년 고점 -30%↓, 120일 최저점 뒤 2~20거래일, 20일선 위, 최저점 대비 +20% 미만인 날. 같은 종목은 40거래일에 한 번.
- 매수: 신호 다음 날부터 5거래일 동안 신호 종가 -3% 지정가(시가가 더 낮으면 시가). 안 닿으면 매수 없음(missed).
- 매도: 산 다음 날부터 +20% 익절(시가가 더 높으면 시가), 30거래일째 종가. 손절 없음. 산 날의 고가는 순서를 알 수 없어 쓰지 않는다.
- 대상: 보통주, 직전 20일 평균 거래대금 3억↑(비교군 5억↑).
끝난 기록은 다시 계산하지 않는다. 결측은 0으로 채우지 않는다.
사용: python bar_reclaim_shadow.py [--out 파일] [--since YYYY-MM-DD]   (운영 파일은 시작일부터만 쌓는다)
"""
import argparse
import bisect
import json
import os
import sys
from datetime import datetime, timedelta, timezone

from pattern_tracker import load_bars
from snapshot_io import atomic_json

KST = timezone(timedelta(hours=9))
HERE = os.path.dirname(os.path.abspath(__file__))
OUT_FILE = os.path.join(HERE, 'bar_reclaim_shadow.json')
RULE_VERSION = 'bar-reclaim-v1'
START_DATE = '2026-12-28'
CALENDAR_CODE = '005930'
WARMUP = 225             # 224일선의 전날 값까지 필요한 봉 수
BASE_GAP, BASE_FROM, BASE_TO, BASE_RANK = 20, 20, 150, 150
MIN_BASE_AMOUNT, MIN_AVG_AMOUNT, MIN_PLAIN_AMOUNT = 30e8, 3e8, 5e8
PLAIN_GAP = 40
DIP, WAIT_DAYS, TARGET, HOLD_DAYS = 0.03, 5, 0.20, 30
MAX_JUMP = 0.40          # 하루 제한폭 30%(전일 종가가 애프터마켓 값이면 조금 넘는다)를 크게 벗어나면 액면·병합 등 단위 변경으로 본다
LATE_DAYS = 8            # 며칠 밤 실행이 빠져도 따라잡되, 뒤늦게 고쳐진 일봉으로 옛 신호를 만들어 넣지 않는다
COST_PCT = 0.35
MIN_SAMPLE = 30
FINAL = ('closed', 'missed', 'excluded')
# 신호 날 정해져 바뀌지 않는 값. 나머지는 매일 일봉으로 다시 계산한다.
SIGNAL_FIELDS = ('group', 'code', 'name', 'signalDate', 'signalClose', 'fromLowPct', 'baseDate', 'baseAmount', 'baseRank',
                 'daysAfterBase', 'reverse', 'lowDate')
# 규칙을 고르고 확인한 과거 자료의 성적. 새로 쌓는 기록과 절대 합치지 않는다. scripts/research/bar_reclaim_test.py
RESEARCH = {'costPct': COST_PCT, 'chosenUntil': '2024-03', 'checked': '2024-04~2026-11-18',
            'bar': {'count': 528, 'avgPct': 1.42, 'winPct': 51}, 'barReverse': {'count': 145, 'avgPct': 2.23, 'winPct': 52},
            'plain': {'count': 2882, 'avgPct': 1.29, 'winPct': 49},
            'note': '기준봉이 있어서 더 나은지는 확인되지 않음. 보유 중 -20% 아래를 겪은 비율 21~25%'}


class Series:
    """일봉 목록과 구간 평균. avg(kind, i, n)은 i번째 봉까지 n개 평균."""

    def __init__(self, bars):
        self.bars = bars
        self.date = [b['date'] for b in bars]
        self.o, self.h, self.l, self.c = ([float(b[k]) for b in bars] for k in ('open', 'high', 'low', 'close'))
        self.v = [float(b['volume']) for b in bars]
        self.amount = [c * v for c, v in zip(self.c, self.v)]
        self._sum = {}
        for kind in ('c', 'v', 'amount'):
            total, sums = 0.0, [0.0]
            for x in getattr(self, kind):
                total += x
                sums.append(total)
            self._sum[kind] = sums
        self.jumps = [k for k in range(1, len(bars)) if abs(self.c[k] / self.c[k - 1] - 1) > MAX_JUMP]

    def __len__(self):
        return len(self.bars)

    def avg(self, kind, i, n):
        s = self._sum[kind]
        return (s[i + 1] - s[i + 1 - n]) / n

    def jumped(self, first, last):
        return any(first <= k <= last for k in self.jumps)


def clean_bars(bars):
    return [b for b in bars if b['open'] and b['high'] and b['low'] and b['close']]


def is_base_bar(s, t):
    o, h, low, c, before = s.o[t], s.h[t], s.l[t], s.c[t], s.c[t - 1]
    return (h > low and s.v[t] >= 3 * s.avg('v', t - 1, 20) > 0 and h / before - 1 >= 0.07 and s.amount[t] >= MIN_BASE_AMOUNT
            and c / o - 1 >= 0.05 and (c - low) / (h - low) >= 0.6
            and s.avg('amount', t - 1, 20) >= MIN_AVG_AMOUNT and not s.jumped(t - 249, t))


def rank_amounts(s, first=WARMUP):
    """거래대금 순위를 매길 (날짜, 거래대금). 연구와 같이 상장 225거래일이 안 된 종목과 단위가 바뀐 종목은 순위에서 뺀다."""
    return [(s.date[k], s.amount[k]) for k in range(max(WARMUP, first), len(s))
            if s.amount[k] >= MIN_BASE_AMOUNT and s.avg('amount', k - 1, 20) >= MIN_AVG_AMOUNT and not s.jumped(k - 249, k)]


def bar_signals(s, since):
    """기준봉마다 조건이 처음 맞은 날 하나. 그날 종가까지의 값만 쓴다. 거래대금 순위는 전 종목을 읽은 뒤 거른다."""
    out, last = [], -99
    for t in range(WARMUP, len(s)):
        if not is_base_bar(s, t):
            continue
        fresh, last = t - last > BASE_GAP, t
        if not fresh or t + BASE_TO < len(s) and s.date[t + BASE_TO] < since:
            continue
        body, low, low_at = s.c[t] - s.o[t], float('inf'), t
        for x in range(t + 1, min(len(s), t + BASE_TO + 1)):
            if s.l[x] <= low:
                low, low_at = s.l[x], x
            if (x - t < BASE_FROM or (s.c[x] - s.o[t]) / body > -1.5 or not 2 <= x - low_at <= 20
                    or s.c[x] <= s.avg('c', x, 20) or s.c[x] / low - 1 >= 0.2
                    or s.avg('amount', x - 1, 20) < MIN_AVG_AMOUNT or s.jumped(t, x)):
                continue
            if s.date[x] >= since:
                m60, m112, m224 = (s.avg('c', t - 1, n) for n in (60, 112, 224))
                out.append(dict(group='bar', signalDate=s.date[x], signalClose=s.c[x], baseDate=s.date[t], baseAmount=s.amount[t],
                                daysAfterBase=x - t, reverse=m224 > m112 > m60, lowDate=s.date[low_at],
                                fromLowPct=round((s.c[x] / low - 1) * 100, 2)))
            break
    return out


def plain_signals(s, since):
    out, last = [], -99
    for x in range(WARMUP - 1, len(s)):
        if x - last < PLAIN_GAP or s.c[x] <= s.avg('c', x, 20) or s.avg('amount', x, 20) < MIN_PLAIN_AMOUNT:
            continue
        window = s.l[x - 119:x + 1]
        low = min(window)
        if (not 2 <= 119 - window.index(low) <= 20 or s.c[x] / low - 1 >= 0.2
                or s.c[x] / max(s.h[max(0, x - 249):x + 1]) - 1 > -0.3 or s.jumped(x - 119, x)):
            continue
        last = x
        if s.date[x] >= since:
            out.append(dict(group='plain', signalDate=s.date[x], signalClose=s.c[x], fromLowPct=round((s.c[x] / low - 1) * 100, 2)))
    return out


def settle(s, signal_date):
    """신호 하나의 지금까지 결과. 매수 전이면 waiting, 안 닿았으면 missed, 보유 중이면 open."""
    i = bisect.bisect_left(s.date, signal_date)
    if i >= len(s) or s.date[i] != signal_date:
        return None  # 결측을 결과로 바꾸지 않는다
    limit = s.c[i] * (1 - DIP)
    buy = next((j for j in range(i + 1, min(len(s), i + WAIT_DAYS + 1)) if s.l[j] <= limit), None)
    if s.jumped(i + 1, len(s) - 1 if buy is None else min(len(s), buy + HOLD_DAYS) - 1):
        return dict(status='excluded', reason='가격 단위 변경 의심')
    if buy is None:
        return dict(status='missed' if len(s) > i + WAIT_DAYS else 'waiting', limitPrice=round(limit, 2))
    entry, target = min(limit, s.o[buy]), min(limit, s.o[buy]) * (1 + TARGET)
    last = min(len(s), buy + HOLD_DAYS) - 1
    hit = next((j for j in range(buy + 1, last + 1) if s.h[j] >= target), None)
    end = last if hit is None else hit
    out = dict(limitPrice=round(limit, 2), entryDate=s.date[buy], entryPrice=round(entry, 2), days=end - buy + 1,
               lowPct=round((min(s.l[buy:end + 1]) / entry - 1) * 100, 2))
    if hit is None and last < buy + HOLD_DAYS - 1:
        return dict(out, status='open', lastDate=s.date[end], lastPrice=s.c[end], grossPct=round((s.c[end] / entry - 1) * 100, 3))
    price = s.c[end] if hit is None else max(target, s.o[hit])
    return dict(out, status='closed', exitReason='time' if hit is None else 'target', exitDate=s.date[end],
                exitPrice=round(price, 2), grossPct=round((price / entry - 1) * 100, 3))


def key_of(r):
    return r['group'], r['code'], r.get('baseDate') or r['signalDate']


def add_new(rows, found, calendar):
    """처음 보는 신호만 더한다. 비교군은 저장된 신호와 40거래일 안이면 넣지 않는다."""
    known = {key_of(r) for r in rows}
    place = {d: k for k, d in enumerate(calendar)}
    oldest = calendar[-LATE_DAYS] if len(calendar) >= LATE_DAYS else calendar[0]
    plain = {}
    for r in rows:
        if r['group'] == 'plain':
            plain[r['code']] = max(plain.get(r['code'], ''), r['signalDate'])
    for r in sorted(found, key=lambda r: (r['signalDate'], r['code'])):
        if key_of(r) in known or r['signalDate'] < oldest:
            continue
        if r['group'] == 'plain':
            before = place.get(plain.get(r['code']))
            if before is not None and place.get(r['signalDate'], 0) - before < PLAIN_GAP:
                continue
            plain[r['code']] = r['signalDate']
        known.add(key_of(r))
        rows.append(r)
    return rows


def summarize(rows, mature_until=None):
    """avgPct는 결과가 다 나올 시간이 지난 신호만 쓴다. 익절이 30일 종료보다 먼저 끝나 최근 신호는 성적이 좋게 치우친다.
    markPct는 산 것 전부를 넣고 보유 중인 것은 현재가로 친 참고값이다."""
    out = {}
    for name, mine in (('bar', [r for r in rows if r['group'] == 'bar']),
                       ('barReverse', [r for r in rows if r['group'] == 'bar' and r.get('reverse')]),
                       ('plain', [r for r in rows if r['group'] == 'plain'])):
        done = [r['grossPct'] - COST_PCT for r in mine if r['status'] == 'closed' and mature_until and r['signalDate'] <= mature_until]
        mark = [r['grossPct'] - COST_PCT for r in mine if r['status'] in ('closed', 'open')]
        s = dict({k: sum(r['status'] == k for r in mine) for k in ('waiting', 'open', 'closed', 'missed', 'excluded')},
                 signals=len(mine), mature=len(done), enough=len(done) >= MIN_SAMPLE)
        if mark:
            s['markPct'] = round(sum(mark) / len(mark), 2)
        if done:
            win, lose = [x for x in done if x > 0], [x for x in done if x <= 0]
            s.update(avgPct=round(sum(done) / len(done), 2), winPct=round(len(win) / len(done) * 100, 1),
                     avgWinPct=round(sum(win) / len(win), 2) if win else None, avgLossPct=round(sum(lose) / len(lose), 2) if lose else None)
        out[name] = s
    return out


def load_store(path):
    try:
        with open(path, encoding='utf-8') as f:
            data = json.load(f)
    except FileNotFoundError:
        return []
    if data.get('ruleVersion') != RULE_VERSION:
        raise ValueError('다른 규칙 버전의 기록 파일')  # 덮어쓰지 않는다
    return data['records']


def refresh(conn, basis, names, etfs, out=OUT_FILE, since=START_DATE):
    """basis(YYYY-MM-DD) 확정 일봉까지 신호를 더하고 진행 중인 기록을 갱신한다. DB는 읽기만 한다."""
    import pattern_detect
    calendar = [b['date'] for b in load_bars(conn, CALENDAR_CODE, upto=basis)]
    if not calendar or calendar[-1] != basis:
        raise RuntimeError('기준 일봉이 아직 없음')
    rows = load_store(out)
    waiting = {}
    for r in rows:
        if r['status'] not in FINAL:
            waiting.setdefault(r['code'], []).append(r)
    found, big, series, loaded, current = [], {}, {}, 0, 0
    for code, in conn.execute('SELECT DISTINCT code FROM daily_prices ORDER BY code').fetchall():
        code, name = str(code), names.get(str(code))
        common = bool(name) and len(code) == 6 and code.isdigit() and code[5] == '0' \
            and not pattern_detect.is_excluded_stock(dict(name=name, is_etf=name in etfs), None)
        if not common and code not in waiting:
            continue
        s = Series(clean_bars(load_bars(conn, code, upto=basis)))
        if not len(s):
            continue
        if common:
            loaded += 1
            current += s.date[-1] == basis
            for date, amount in rank_amounts(s, bisect.bisect_left(s.date, since) - BASE_TO):
                big.setdefault(date, []).append(amount)
            mine = [dict(r, code=code, name=name) for r in bar_signals(s, since) + plain_signals(s, since)]
            found += mine
        if code in waiting or common and mine:
            series[code] = s
    if not loaded or current < loaded / 2:
        raise RuntimeError('일봉 최신일 부족: %d/%d' % (current, loaded))
    ranked = []
    for r in found:
        if r['group'] == 'bar':
            r['baseRank'] = 1 + sum(a > r['baseAmount'] for a in big.get(r['baseDate'], ()))
            r['baseAmount'] = round(r['baseAmount'] / 1e8, 1)  # 억원
            if r['baseRank'] > BASE_RANK:
                continue
        ranked.append(dict(r, status='waiting'))
    rows = add_new(rows, ranked, calendar)
    for k, r in enumerate(rows):
        if r['status'] not in FINAL and r['code'] in series:
            result = settle(series[r['code']], r['signalDate'])
            rows[k] = dict({f: r[f] for f in SIGNAL_FIELDS if f in r}, **result) if result else dict(r, note='일봉 확인 필요')
    rows.sort(key=lambda r: (r['signalDate'], r['group'], r['code']))
    span = WAIT_DAYS + HOLD_DAYS
    summary = summarize(rows, calendar[-span] if len(calendar) >= span else None)
    atomic_json(out, dict(status='ok', ruleVersion=RULE_VERSION, orderAuthorized=False, startDate=since, dataDate=basis,
                          updatedAt=datetime.now(KST).isoformat(timespec='seconds'), coverage=dict(loaded=loaded, current=current),
                          rules=dict(dipPct=-DIP * 100, waitDays=WAIT_DAYS, targetPct=TARGET * 100, holdDays=HOLD_DAYS, stopPct=None,
                                     costPct=COST_PCT, minSample=MIN_SAMPLE),
                          research=RESEARCH, summary=summary, records=rows))
    return summary


def get_payload(path=OUT_FILE, limit=200):
    try:
        with open(path, encoding='utf-8') as f:
            data = json.load(f)
    except (OSError, ValueError):
        return dict(status='missing', ruleVersion=RULE_VERSION, orderAuthorized=False, startDate=START_DATE, records=[])
    data['records'] = data['records'][-limit:][::-1]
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
