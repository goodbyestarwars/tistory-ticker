# -*- coding: utf-8 -*-
"""거래량 폭발 뒤 눌림 매수 모의 기록 (2026-12-24 시작, 주문·자동매매 연결 없음).

매일 밤 이미 받아 두는 1분봉(/var/lib/minute_lab, kiwoom-minutedaily 20:30)만 읽는다. 외부 호출·상시 프로세스가 없고,
수집이 끝난 뒤 deploy_check.sh가 하루 한 번 실행한다. 장중 알림이 아니라 '그때 샀다면'을 다음 날부터 쌓는 기록이다.

규칙(RULE_VERSION, 2026년 1분봉 연구에서 고정. 기록 도중 바꾸지 않는다 - 바꾸려면 새 버전으로 따로 쌓는다):
- 신호: 09:05~09:29에 누적 거래량이 처음으로 전일 총거래량을 넘고, 그때 20일 평균 하루 거래량도 넘었으며, 현재가가 당일 평균가 위.
- 매수(dip): 신호 뒤 90분 안에 저가가 직전 분까지의 당일 평균가에 처음 닿은 분의 다음 분 시가. 안 닿으면 매수 없음.
- 비교군(now): 같은 거래량 신호를 확인한 다음 분 시가에 바로 매수(평균가 조건 없음).
- 청산: 손절 -8%(저가), 익절 +20%(고가), 3거래일째 마지막 분 종가. 같은 분이면 손절 우선, 갭은 시가 체결.
- 대상: 전일까지 20일 평균 거래대금 10억원 이상, 전일 종가 1,000원 이상, 전일 대비 +27% 미만에서만 매수.
끝난 기록은 다시 계산하지 않는다. 결측은 0으로 채우지 않고 unresolved로 남긴다.
사용: python volume_dip_shadow.py [--lab 폴더] [--out 파일] [--since YYYYMMDD --all]
"""
import argparse
import bisect
import gzip
import json
import os
import sys
from datetime import datetime, timedelta, timezone

from snapshot_io import atomic_json

KST = timezone(timedelta(hours=9))
HERE = os.path.dirname(os.path.abspath(__file__))
LAB = '/var/lib/minute_lab'
OUT_FILE = os.path.join(HERE, 'volume_dip_shadow.json')
RULE_VERSION = 'volume-dip-v1'
START_DATE = '20261224'
WINDOW_DAYS = 8          # 최근 거래일만 다시 본다(수집이 하루 이틀 빠져도 따라잡는다)
TAIL_CALENDAR_DAYS = 70  # 20일 평균 + WINDOW_DAYS + 연휴 여유
FIRST_MIN, LAST_MIN, CLOSE_MIN = 5, 30, 390
DIP_WAIT = 90
STOP, TARGET, HOLD_DAYS = 0.08, 0.20, 3
COST_PCT, COST_STRICT_PCT = 0.35, 0.7
MIN_SAMPLE = 30
# 규칙을 고른 자료의 성적. 새로 쌓는 기록과 절대 합치지 않는다.
RESEARCH = {'period': '2026-01-05~2026-12-23', 'costPct': COST_PCT, 'dip': {'count': 388, 'avgPct': 1.29, 'winPct': 44},
            'note': '여러 조건 중 고른 값. 상반기 +2.0%, 하반기 0.0%'}


def read_bars(path, since=None):
    """(날짜, 분, 시, 고, 저, 종, 거래량) 목록. 09:00~15:30만, 시간순."""
    out = []
    with gzip.open(path, 'rt', encoding='utf-8', newline='') as f:
        lines = f.read().splitlines()
    # 수집기가 날짜·시각순으로 저장하므로 필요한 날짜부터만 해석한다(종목당 13만 줄).
    first = bisect.bisect_left(lines, since, 1, key=lambda x: x[:8]) if since and lines else 1
    for line in lines[first:]:
        r = line.split(',')
        if len(r) != 7:
            continue
        minute = int(r[1][:2]) * 60 + int(r[1][2:4]) - 540
        if 0 <= minute <= CLOSE_MIN:
            out.append((r[0], minute, float(r[2]), float(r[3]), float(r[4]), float(r[5]), float(r[6])))
    out.sort(key=lambda x: (x[0], x[1]))
    return out


def split_days(bars):
    days, start = [], 0
    for i in range(1, len(bars) + 1):
        if i == len(bars) or bars[i][0] != bars[start][0]:
            days.append((bars[start][0], start, i))
            start = i
    return days


def clock(minute):
    return '%02d:%02d' % divmod(540 + minute, 60)


def settle(bars, days, d, i):
    """i번째 분 시가에 산 뒤의 결과. 3거래일이 안 지났고 손절·익절도 없으면 status=open."""
    entry = bars[i][2]
    stop, target = entry * (1 - STOP), entry * (1 + TARGET)
    last_day = min(d + HOLD_DAYS, len(days)) - 1
    for k in range(d, last_day + 1):
        date, a, b = days[k]
        if k > d and abs(bars[a][2] / bars[a - 1][5] - 1) > 0.305:
            return {'status': 'excluded', 'reason': '가격 단위 변경 의심'}
        for j in range(max(a, i), b):
            _, minute, o, h, low, _, _ = bars[j]
            price = reason = None
            if low <= stop:
                price, reason = min(o, stop), 'stop'
            elif h >= target:
                price, reason = max(o, target), 'target'
            if price is not None:
                return {'status': 'closed', 'exitReason': reason, 'exitDate': date, 'exitTime': clock(minute),
                        'exitPrice': round(price, 2), 'grossPct': round((price / entry - 1) * 100, 3)}
    if d + HOLD_DAYS > len(days):
        return {'status': 'open'}
    date, _, b = days[last_day]
    price = bars[b - 1][5]
    return {'status': 'closed', 'exitReason': 'time', 'exitDate': date, 'exitTime': clock(bars[b - 1][1]),
            'exitPrice': price, 'grossPct': round((price / entry - 1) * 100, 3)}


def signals(code, bars, since):
    """한 종목의 신호 기록. 신호·매수 판정은 그 분까지의 자료만 쓴다."""
    days = split_days(bars)
    volume = [sum(x[6] for x in bars[a:b]) for _, a, b in days]
    out = []
    for d in range(21, len(days)):
        date, a, b = days[d]
        if date < since or b - a < 200 or bars[a][1] > 5 or volume[d - 1] <= 0:
            continue
        prev_close = bars[a - 1][5]
        avg20 = sum(volume[d - 20:d]) / 20
        if prev_close < 1000 or avg20 * prev_close < 1e9:
            continue
        cum = value = 0.0
        hit = None
        for j in range(a, b):
            _, minute, _, h, low, c, v = bars[j]
            cum += v
            value += (h + low + c) / 3 * v
            if cum >= volume[d - 1]:
                hit = j
                break
        if hit is None or not FIRST_MIN <= bars[hit][1] < LAST_MIN or hit + 2 >= b or cum < avg20:
            continue
        close = bars[hit][5]
        if bars[hit + 1][2] / prev_close - 1 >= 0.27:
            continue
        base = {'date': date, 'code': code, 'signalTime': clock(bars[hit][1]), 'signalPrice': close,
                'changePct': round((close / prev_close - 1) * 100, 2), 'prevVolumeRatio': round(cum / volume[d - 1], 2),
                'avgVolumeRatio': round(cum / avg20, 2)}
        entries = [('now', hit + 1)]
        if close > value / max(cum, 1):
            for j in range(hit + 1, min(b - 1, hit + 1 + DIP_WAIT)):
                _, _, _, h, low, c, v = bars[j]
                if low <= value / max(cum, 1):  # 직전 분까지의 평균가(미리 알 수 있는 값)와 비교한다
                    entries.append(('dip', j + 1))
                    break
                cum += v
                value += (h + low + c) / 3 * v
        for group, i in entries:
            today = bars[i:b]
            entry = bars[i][2]
            out.append(dict(base, group=group, entryTime=clock(bars[i][1]), entryPrice=entry,
                            dayHighPct=round((max(x[3] for x in today) / entry - 1) * 100, 2),
                            dayLowPct=round((min(x[4] for x in today) / entry - 1) * 100, 2), **settle(bars, days, d, i)))
    return out


def merge(old, new, window_start):
    """끝난 기록은 그대로 두고 진행 중인 것만 갱신한다."""
    key = lambda r: (r['date'], r['code'], r['group'])
    rows = {key(r): r for r in old}
    for r in new:
        if rows.get(key(r), {}).get('status') not in ('closed', 'excluded'):
            rows[key(r)] = r
    for r in rows.values():
        if r['status'] == 'open' and r['date'] < window_start:
            r['status'] = 'unresolved'
    return [rows[k] for k in sorted(rows)]


def summarize(rows, mature_until=None):
    """mature_until까지 산 것만 성적에 넣는다. 보유 기간이 덜 지난 날은 손절이 먼저 끝나 평균이 낮게 치우친다."""
    out = {}
    for group in ('dip', 'now'):
        mine = [r for r in rows if r['group'] == group]
        late = [r for r in mine if mature_until and r['date'] > mature_until]
        done = [r['grossPct'] for r in mine if r['status'] == 'closed' and r not in late]
        s = {'signals': len(mine), 'closed': len(done), 'open': sum(r['status'] == 'open' or r in late for r in mine),
             'unresolved': sum(r['status'] in ('unresolved', 'excluded') for r in mine), 'enough': len(done) >= MIN_SAMPLE}
        if done:
            net = [x - COST_PCT for x in done]
            win, lose = [x for x in net if x > 0], [x for x in net if x <= 0]
            s.update(avgPct=round(sum(net) / len(net), 2), avgStrictPct=round(sum(done) / len(done) - COST_STRICT_PCT, 2),
                     winPct=round(len(win) / len(net) * 100, 1),
                     avgWinPct=round(sum(win) / len(win), 2) if win else None,
                     avgLossPct=round(sum(lose) / len(lose), 2) if lose else None,
                     profitFactor=round(sum(win) / -sum(lose), 2) if lose and sum(lose) < 0 else None)
        out[group] = s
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


def get_payload(path=OUT_FILE, limit=60):
    try:
        with open(path, encoding='utf-8') as f:
            data = json.load(f)
    except (OSError, ValueError):
        return {'status': 'missing', 'ruleVersion': RULE_VERSION, 'startDate': START_DATE, 'records': []}
    data['records'] = data['records'][-limit:][::-1]
    return data


def run(lab=LAB, out=OUT_FILE, since=START_DATE, full=False):
    with open(os.path.join(lab, 'daily_status.json'), encoding='utf-8') as f:
        source = json.load(f)
    data_date = source['date']
    if not source.get('finished'):
        raise RuntimeError('분봉 수집이 끝나지 않음')
    tail = None if full else (datetime.strptime(data_date, '%Y%m%d') - timedelta(days=TAIL_CALENDAR_DAYS)).strftime('%Y%m%d')
    old = [] if full else load_store(out)
    found, failed, stale, calendar = [], [], 0, set()
    folder = os.path.join(lab, 'data')
    loaded = 0
    for name in sorted(os.listdir(folder)):
        if not name.endswith('.csv.gz'):
            continue
        try:
            bars = read_bars(os.path.join(folder, name), tail)
        except (OSError, ValueError, EOFError) as exc:
            failed.append('%s: %s' % (name[:-7], type(exc).__name__))
            continue
        if not bars:
            continue
        loaded += 1
        stale += bars[-1][0] < data_date
        calendar.update(x[0] for x in split_days(bars))
        found += signals(name[:-7], bars, since)
    if not loaded or stale > loaded / 2:
        raise RuntimeError('분봉 최신일 부족: %d/%d' % (loaded - stale, loaded))
    recent = sorted(calendar)[-WINDOW_DAYS:]
    window, mature = recent[0], recent[-HOLD_DAYS] if len(recent) >= HOLD_DAYS else '0'
    rows = merge(old, found if full else [r for r in found if r['date'] >= window], window)
    atomic_json(out, {'status': 'ok', 'ruleVersion': RULE_VERSION, 'orderAuthorized': False, 'startDate': since,
                      'dataDate': data_date, 'updatedAt': datetime.now(KST).isoformat(timespec='seconds'),
                      'coverage': {'loaded': loaded, 'stale': stale, 'failed': failed[:20], 'collectorFailed': len(source.get('failed') or {})},
                      'rules': {'signal': '09:05~09:29 전일 총거래량과 20일 평균 하루 거래량을 모두 넘김, 당일 평균가 위', 'dip': '90분 안 당일 평균가 첫 접촉 다음 분 시가',
                                'now': '거래량 확인 다음 분 시가(비교군)', 'stopPct': -STOP * 100, 'targetPct': TARGET * 100, 'holdDays': HOLD_DAYS,
                                'costPct': COST_PCT, 'costStrictPct': COST_STRICT_PCT, 'minSample': MIN_SAMPLE},
                      'research': RESEARCH, 'summary': summarize(rows, mature), 'records': rows})
    return rows


def main(argv=None):
    p = argparse.ArgumentParser()
    p.add_argument('--lab', default=LAB)
    p.add_argument('--out', default=OUT_FILE)
    p.add_argument('--since', default=START_DATE)
    p.add_argument('--all', action='store_true', help='전 기간 재계산(연구 대조용). 운영 파일에는 쓰지 못한다')
    a = p.parse_args(argv)
    if a.all and os.path.abspath(a.out) == OUT_FILE:
        p.error('--all은 --out을 따로 지정해야 한다')
    if not a.all and a.since < START_DATE:
        p.error('운영 기록은 %s부터만 쌓는다' % START_DATE)
    rows = run(a.lab, a.out, a.since, a.all)
    with open(a.out, encoding='utf-8') as f:
        print(datetime.now(KST).isoformat(timespec='seconds'), RULE_VERSION, 'records', len(rows), json.dumps(json.load(f)['summary'], ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
