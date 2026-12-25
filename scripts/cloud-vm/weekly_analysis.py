# -*- coding: utf-8 -*-
"""휴장 화면의 주간 분석: "지수가 올라서 뭐?"에 답한다(2026-12-25).

숫자를 늘어놓지 않고 질문 → 답 → 근거 → 확인할 것 순서로 돌려준다. 문장은 저장된 자료에서 계산한 값으로만 만들고
외부 AI를 부르지 않는다. 과거 비교는 "평소보다 크게 움직인 같은 방향의 주"를 세어 평소 비율과 나란히 보이고,
차이가 우연 범위면 신호가 아니라고 적는다. 매매 권유나 예측이 아니다.

DB는 읽기만 한다. 시가총액(caps)은 호출부가 넘기고, 합산한 지수 변화가 실제와 어긋나면 기여도를 쓰지 않는다.
"""
import json
import logging
import os
import sqlite3
import statistics
import threading
import time
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path

import db_schema
import industry_classification
import market_clock
from snapshot_io import atomic_json

VERSION = 1
SNAPSHOT_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'weekly_analysis_cache.json')
RETRY_SEC = 600           # 자료가 덜 모인 결과는 저장하지 않고 이만큼만 붙들었다 다시 계산한다
MIN_SIMILAR = 20          # 비슷한 주가 이보다 적으면 비율을 말하지 않는다
MIN_MEMBERS = 5           # 업종 대표값(중앙값)을 낼 최소 종목 수
MIN_COVERAGE = .8         # 마지막 거래일 종가가 이만큼 모여야 '이번 주' 집계로 확정한다
NAMES = {'USDKRW': '원/달러', 'WTI': 'WTI 유가', 'GOLD': '금', 'US10Y': '미국 10년 금리', 'SOX': '미국 반도체(SOX)',
         'SP500_INDEX': 'S&P 500', 'NASDAQ_INDEX': '나스닥'}
US_SYMBOLS = ('SOX', 'SP500_INDEX', 'NASDAQ_INDEX', 'VIX', 'US10Y')


# ---- 표기 -------------------------------------------------------------------------------------------

def josa(word, pair):
    """받침에 맞는 조사. pair는 '이가'·'은는'·'을를'처럼 (받침 있음, 없음) 순서."""
    last = str(word).rstrip(')')[-1:]
    if '가' <= last <= '힣':
        closed = (ord(last) - 0xAC00) % 28 != 0
    else:
        closed = last in '013678lmnrLMNR'
    return '%s%s' % (word, pair[0] if closed else pair[1])


def pct(value, digits=1):
    return '%+.*f%%' % (digits, value)


def size(value, digits=1):
    return '%.*f%%' % (digits, abs(value))


def won(amount):
    """억원 → '1.9조원' / '3,200억원'(부호 없음)."""
    amount = abs(amount)
    return '%.1f조원' % (amount / 1e4) if amount >= 1e4 else '%s억원' % format(int(round(amount, -1 if amount >= 100 else 0)), ',')


def tone(value):
    return 'up' if value > 0 else 'down' if value < 0 else 'flat'


# ---- 주간 시계열 -------------------------------------------------------------------------------------

def monday(day):
    return day - timedelta(days=day.weekday())


def _day(text):
    text = str(text).replace('-', '')
    return date(int(text[:4]), int(text[4:6]), int(text[6:8]))


def load_archives(directory=None):
    """data/chart-history의 5년 일봉({심볼: {date: 종가}}). 파일이 없으면 DB에 쌓인 기간만 쓴다."""
    here = Path(__file__).resolve().parent
    folders = [Path(directory)] if directory else [here / 'data/chart-history', here / '../../data/chart-history']
    result = {}
    for name in ('domestic', 'global'):
        path = next((folder / (name + '.js') for folder in folders if (folder / (name + '.js')).is_file()), None)
        if path is None:
            continue
        text = path.read_text(encoding='utf-8')
        payload, _ = json.JSONDecoder().raw_decode(text[text.index('] = ') + 4:])
        for symbol, rows in (payload.get('series') or {}).items():
            result[symbol] = {_day(row[0]): float(row[-1]) for row in rows if row and row[-1]}
    return result


def load_series(conn, archives, symbols, last_kr, last_us):
    """보관 일봉 위에 수집 DB를 덮는다. 아직 끝나지 않은 장의 값은 뺀다."""
    result = {symbol: dict(archives.get(symbol) or {}) for symbol in symbols}
    marks = ','.join('?' * len(symbols))
    for symbol, day, close in conn.execute(
            'SELECT symbol, date, close FROM future_chart WHERE symbol IN (%s)' % marks, list(symbols)):
        if close:
            result[symbol][_day(day)] = float(close)
    for symbol, rows in result.items():
        limit = last_us if symbol in US_SYMBOLS else last_kr if symbol in ('KOSPI', 'KOSDAQ') else max(last_kr, last_us)
        result[symbol] = {day: value for day, value in rows.items() if day <= limit}
    return result


def weekly_changes(rows, diff=False):
    """{월요일: 앞 주 마지막 값 대비 변화}. 두 주 넘게 비면 잇지 않는다."""
    last = {}
    for day in sorted(rows):
        last[monday(day)] = rows[day]
    weeks = sorted(last)
    return {b: (last[b] - last[a]) if diff else (last[b] / last[a] - 1) * 100
            for a, b in zip(weeks, weeks[1:]) if (b - a).days <= 14 and last[a]}


def typical(changes, week):
    values = [abs(v) for k, v in changes.items() if k < week]
    return statistics.median(values) if len(values) >= 30 else None


def similar_weeks(changes, week):
    """이번 주와 방향이 같고 크기가 이번 주의 3/4 이상인 과거 주. 드문 급변이라 표본이 모자라면 평소 폭의 3/4까지 넓힌다."""
    now, usual = changes.get(week), typical(changes, week)
    if now is None or usual is None:
        return []
    past = [(k, v) for k, v in changes.items() if k < week and (v > 0) == (now > 0)]
    for floor in (max(usual, abs(now)) * .75, usual * .75):
        found = [k for k, v in past if abs(v) >= floor]
        if len(found) >= MIN_SIMILAR:
            return sorted(found)
    return []


def next_week_record(kospi, weeks, week):
    """비슷한 주 다음 주에 코스피가 오른 비율과 평소 비율. 차이가 우연 범위면 signal=False."""
    order = sorted(k for k in kospi if k <= week)
    after = {a: kospi[b] for a, b in zip(order, order[1:]) if b < week and (b - a).days <= 14}
    rows = [after[k] for k in weeks if k in after]
    if len(rows) < MIN_SIMILAR or not after:
        return None
    base = sum(v > 0 for v in after.values()) / len(after)
    up = sum(v > 0 for v in rows)
    rate = up / len(rows)
    z = (rate - base) / (base * (1 - base) / len(rows)) ** .5 if 0 < base < 1 else 0
    return {'n': len(rows), 'up': up, 'rate': round(rate * 100), 'base': round(base * 100), 'baseN': len(after),
            'signal': abs(rate - base) >= .08 and abs(z) >= 1.64, 'better': rate > base}


# ---- 종목·업종·수급 ----------------------------------------------------------------------------------

def stock_weeks(conn, mapping):
    """{코드: {월요일: (마지막 거래일, 종가)}}. 거래가 없던 날은 뺀다. 전 종목 일봉은 주별 마지막 값만 남긴다."""
    result = {}
    # 2024-01-01은 월요일이다. 주별 마지막 행을 SQLite가 고르게 해 160만 행을 파이썬으로 옮기지 않는다.
    for code, day, close in conn.execute(
            "SELECT code, MAX(date), close FROM daily_prices WHERE close > 0 AND volume > 0 "
            "GROUP BY code, CAST(julianday(date) - julianday('2024-01-01') AS INTEGER) / 7"):
        if code in mapping:
            day = _day(day)
            result.setdefault(code, {})[monday(day)] = (day, close)
    return result


def stock_changes(weeks):
    """{월요일: {코드: 주간 등락률}} - 바로 앞 주가 있는 종목만."""
    result = {}
    for code, rows in weeks.items():
        order = sorted(rows)
        for a, b in zip(order, order[1:]):
            if (b - a).days <= 14:
                result.setdefault(b, {})[code] = (rows[b][1] / rows[a][1] - 1) * 100
    return result


def sector_medians(changes, mapping):
    groups = {}
    for code, value in changes.items():
        groups.setdefault(industry_classification.label(mapping[code]), []).append(value)
    return {name: statistics.median(values) for name, values in groups.items() if name and len(values) >= MIN_MEMBERS}


def sector_habit(by_week, medians, weeks):
    """비슷한 주에 전체 종목보다 꾸준히 강했거나 약했던 업종.

    업종이 100개가 넘어 우연히 치우친 것이 섞인다. 동전 던지기에서 3시그마를 벗어난 업종만 남긴다."""
    score = {}
    for week in weeks:
        if week not in medians:
            continue
        market = statistics.median(by_week[week].values())
        for name, value in medians[week].items():
            score.setdefault(name, []).append(value - market)
    strong, weak = [], []
    for name, rows in score.items():
        if len(rows) < 15:
            continue
        rate = sum(v > 0 for v in rows) / len(rows)
        if abs(rate - .5) / (.25 / len(rows)) ** .5 >= 3:
            (strong if rate > .5 else weak).append((name, rate, statistics.median(rows)))
    strong.sort(key=lambda r: (-r[1], -r[2]))
    weak.sort(key=lambda r: (r[1], r[2]))
    return strong, weak


def contributions(caps, weeks, week, mapping, index_base, index_change):
    """코스피 포인트 기여도 {코드: pt}. 합계가 실제 지수 변화와 0.4%p 넘게 다르면 None(지어내지 않는다)."""
    prior = {}
    for code, cap in (caps or {}).items():
        rows = weeks.get(code) or {}
        before = [k for k in rows if k < week]
        if code in mapping and mapping[code].get('market') == 'KOSPI' and cap and week in rows and before:
            prior[code] = cap * rows[max(before)][1] / rows[week][1]
    total = sum(prior.values())
    if len(prior) < 300 or not total:
        return None
    points = {code: (caps[code] - value) / total * index_base for code, value in prior.items()}
    return points if abs(sum(points.values()) / index_base * 100 - index_change) <= .4 else None


def investor_weeks(conn, market='KOSPI'):
    """{월요일: {'foreign','institution','individual','last'}} 억원 합계."""
    result = {}
    for day, person, foreign, institution in conn.execute(
            'SELECT date, ind_amt, frgn_amt, orgn_amt FROM investor_trend_daily WHERE market=?', (market,)):
        day = _day(day)
        row = result.setdefault(monday(day), {'foreign': 0, 'institution': 0, 'individual': 0, 'last': day})
        row['foreign'] += foreign or 0
        row['institution'] += institution or 0
        row['individual'] += person or 0
        row['last'] = max(row['last'], day)
    return result


def sector_flows(conn, start, end, mapping):
    """업종별 외국인·기관 순매수(억원) = 종목별 순매수 주식 수 × 그날 종가."""
    result = {}
    for code, foreign, institution, close in conn.execute(
            'SELECT code, foreign_net, inst_net, close FROM investor_flow_daily WHERE date BETWEEN ? AND ?',
            (start.isoformat(), end.isoformat())):
        if code in mapping and close:
            row = result.setdefault(industry_classification.label(mapping[code]), [0, 0])
            row[0] += (foreign or 0) * close / 1e8
            row[1] += (institution or 0) * close / 1e8
    return result


def streak(rows, week, key):
    """이번 주까지 같은 방향으로 이어진 주 수."""
    if week not in rows or not rows[week][key]:
        return 0
    side, count, cursor = rows[week][key] > 0, 0, week
    for item in sorted((k for k in rows if k <= week), reverse=True):
        if (cursor - item).days > 14 or (rows[item][key] > 0) != side:
            break
        count, cursor = count + 1, item
    return count


# ---- 카드 -------------------------------------------------------------------------------------------

def fact(label, value, change=None):
    return {'label': label, 'value': value, 'tone': tone(change) if change is not None else 'flat'}


def with_record(card, record, what):
    """카드에 과거 기록을 붙인다. 우연 범위면 신호가 아니라고 분명히 적는다."""
    if record:
        text = '%s %d번 중 다음 주 코스피가 오른 것은 %d번(%d%%), 평소에는 %d%%입니다.' % (
            what, record['n'], record['up'], record['rate'], record['base'])
        card['record'] = dict(record, text=text if record['signal'] else text + ' 차이가 작아 다음 주 방향을 알려 주는 신호로 보기 어렵습니다.')
    return card


def direction(value):
    return 0 if abs(value) < .5 else 1 if value > 0 else -1


def index_card(kospi, kosdaq, breadth, record=None):
    side, k, q = direction(kospi), breadth['KOSPI'], breadth['KOSDAQ']
    if side > 0:
        question = '코스피가 %s 올랐습니다. 내 종목도 올랐을까요?' % size(kospi)
        answer = ('코스피 종목은 대체로 같이 올랐습니다.' if k['up'] >= 60 else
                  '코스피 종목은 절반쯤만 올랐습니다. 지수만큼 좋은 주는 아니었습니다.' if k['up'] >= 45 else
                  '지수만 올랐습니다. 내린 종목이 더 많았습니다.')
    elif side < 0:
        question = '코스피가 %s 내렸습니다. 내 종목만 빠진 걸까요?' % size(kospi)
        answer = ('아닙니다. 종목 대부분이 같이 내렸습니다.' if k['up'] <= 40 else
                  '오른 종목도 적지 않았습니다. 종목마다 갈린 주였습니다.' if k['up'] <= 55 else
                  '지수만 내렸습니다. 오른 종목이 더 많았습니다.')
    else:
        question = '코스피는 거의 제자리였습니다. 종목들도 조용했을까요?'
        answer = ('아닙니다. 지수와 달리 오른 종목이 많았습니다.' if k['up'] >= 58 else
                  '아닙니다. 지수는 버텼지만 내린 종목이 많았습니다.' if k['up'] <= 42 else '오르내린 종목 수도 비슷했습니다.')
    if abs(k['up'] - q['up']) >= 12:
        answer += ' 코스닥은 오른 종목이 %d%%%s.' % (
            q['up'], '로 더 나았습니다' if q['up'] > k['up'] else '에 그쳤습니다' if q['up'] < 50 else '였습니다')
    card = {'key': 'index', 'label': '지수', 'question': question, 'answer': answer, 'lead': answer.replace('아닙니다. ', '', 1),
            'facts': [fact('코스피 지수', pct(kospi), kospi), fact('코스피 보통 종목', pct(k['median']), k['median']),
                      fact('코스닥 지수', pct(kosdaq), kosdaq), fact('코스닥 보통 종목', pct(q['median']), q['median'])],
            'note': '보통 종목은 등락률을 줄 세웠을 때 한가운데 종목입니다. 오른 종목은 코스피 %d%%, 코스닥 %d%%였습니다.' % (k['up'], q['up']),
            'meaning': '내 종목이 코스피에서 %s, 코스닥에서 %s보다 낮았다면 시장이 아니라 그 종목이나 업종의 이유를 찾아볼 때입니다.' % (
                pct(k['median']), pct(q['median']))}
    return with_record(card, record if side else None, '최근 5년 코스피가 비슷하게 %s 주' % ('오른' if side > 0 else '내린'))


def driver_card(kospi, points, medians, mapping):
    side = direction(kospi)
    ranked = sorted(medians.items(), key=lambda r: -r[1])
    top, bottom = ranked[:1], ranked[-1:]
    card = {'key': 'drivers', 'label': '주도', 'question': '무엇이 지수를 %s' % ('올렸나요?' if side > 0 else '내렸나요?' if side < 0 else '붙잡고 있었나요?'),
            'bars': [{'name': n, 'value': round(v, 1)} for n, v in ranked[:4] + ranked[-4:]]}
    if points:
        order = sorted(points.items(), key=lambda r: -r[1])
        name = lambda code: mapping[code]['name']
        (best, plus), (worst, minus) = order[0], order[-1]
        groups = {}
        for code, value in points.items():
            label = industry_classification.label(mapping[code])
            groups[label] = groups.get(label, 0) + value
        net = sorted(groups.items(), key=lambda r: -r[1])
        lead = net[0] if side >= 0 else net[-1]
        if plus > 0 > minus and min(plus, -minus) >= .6 * max(plus, -minus):
            card['answer'] = '%s %.0f포인트를 올리고 %s %.0f포인트를 깎%s. 업종으로 묶으면 %s(%+.0f포인트)의 몫이 가장 컸습니다.' % (
                josa(name(best), '이가'), plus, josa(name(worst), '이가'), -minus,
                '아 서로 지웠습니다' if min(plus, -minus) >= .85 * max(plus, -minus) else '았습니다', lead[0], lead[1])
        else:
            code, value = (best, plus) if side >= 0 else (worst, minus)
            card['answer'] = '%s 혼자 %.0f포인트를 %s. 업종으로 묶으면 %s(%+.0f포인트)의 몫이 가장 컸습니다.' % (
                josa(name(code), '이가'), abs(value), '올렸습니다' if value > 0 else '내렸습니다', lead[0], lead[1])
        shown = order[:3] + order[-3:]
        card['facts'] = [fact(name(code), '%+.1fpt' % value, value) for code, value in shown]
        card['note'] = '코스피 포인트에 보탠 몫입니다(시가총액과 주간 등락률로 계산한 추정치).'
        card['leadGroup'] = lead[0]
    else:
        card['answer'] = '%s 가장 강했고 %s 가장 약했습니다.' % (josa(top[0][0], '이가'), josa(bottom[0][0], '이가'))
        card['facts'] = []
        card['note'] = '업종 안 보통 종목의 주간 등락률입니다.'
    card['meaning'] = '같은 주에도 %s %s의 차이가 %d%%포인트를 넘었습니다. 지수보다 내 종목이 속한 업종을 먼저 보세요.' % (
        josa(top[0][0], '과와'), bottom[0][0], int(top[0][1] - bottom[0][1]))
    return card


def flow_card(kospi, rows, week, sectors):
    row, side = rows[week], direction(kospi)
    foreign, institution, person = row['foreign'], row['institution'], row['individual']
    run = streak(rows, week, 'foreign')
    buyers = [n for n, v in (('외국인', foreign), ('기관', institution), ('개인', person)) if v > 0]
    lead = max((('외국인', foreign), ('기관', institution), ('개인', person)), key=lambda r: r[1])
    if foreign < 0:
        answer = '%s 샀고 외국인은 팔았습니다.' % josa(lead[0], '이가')
    else:
        answer = '외국인이 %s어치 샀습니다.' % won(foreign)
    if run >= 2:
        answer += ' 외국인은 %d주째 %s.' % (run, '사고 있습니다' if foreign > 0 else '팔고 있습니다')
    sold = sorted(sectors.items(), key=lambda r: r[1][0])
    target = sold[0] if foreign < 0 else sold[-1] if sold else None
    note = ''
    if target and target[1][0] and (target[1][0] > 0) == (foreign > 0):
        note = '외국인이 가장 많이 %s 업종은 %s(약 %s)입니다.' % ('산' if foreign > 0 else '판', target[0], won(target[1][0]))
    if side > 0 and foreign < 0:
        meaning = '외국인 없이 오른 주입니다. %s 매수가 멈추면 지수를 받칠 쪽이 약해집니다.' % lead[0]
    elif side > 0:
        meaning = '외국인이 함께 산 상승입니다. 다음 주에도 이어지는지가 상승의 힘을 가릅니다.'
    elif side < 0 and foreign > 0:
        meaning = '지수는 내렸지만 외국인은 샀습니다. 파는 쪽이 누구였는지 함께 보세요.'
    elif side < 0:
        meaning = '외국인이 팔면서 내린 주입니다. 파는 규모가 줄기 시작하는지가 먼저 볼 신호입니다.'
    else:
        meaning = '지수는 제자리였지만 사고판 주체는 갈렸습니다. 다음 주에 어느 쪽이 멈추는지 보세요.'
    return {'key': 'flow', 'label': '수급', 'question': '누가 샀나요?', 'answer': answer, 'note': note, 'meaning': meaning,
            'facts': [fact(n, ('+' if v > 0 else '-') + won(v), v) for n, v in (('외국인', foreign), ('기관', institution), ('개인', person))],
            'buyers': buyers}


def fx_card(changes, series, week, flows, record, us_change):
    now, usual = changes[week], typical(changes, week)
    level = series[max(d for d in series if monday(d) <= week)]
    down = now < 0
    quiet = usual is not None and abs(now) < usual * .6
    question = '달러가 %s %s습니다(%s원). 그래서요?' % (size(now), '내렸' if down else '올랐', format(int(round(level)), ','))
    facts = [fact('원/달러', pct(now), now)]
    parts = []
    if us_change is not None:
        real = ((1 + us_change / 100) * (1 + now / 100) - 1) * 100
        facts += [fact('S&P 500', pct(us_change), us_change), fact('원화로 바꾸면', pct(real), real)]
        parts.append('미국 주식을 갖고 있다면 S&P 500 기준 %s가 원화로는 %s입니다.' % (pct(us_change), pct(real)))
    same = [k for k in similar_weeks(changes, week) if k in flows]
    foreign = flows[week]['foreign'] if week in flows else None
    if quiet:
        answer = '평소 한 주 움직임(%s)보다 작습니다. 이번 주 주가를 환율로 설명하기는 어렵습니다.' % size(usual)
    elif foreign is not None and (foreign > 0) != down:
        answer = ('흔히 달러가 내리면 외국인이 들어온다고 하지만, 이번 주는 아니었습니다. 외국인은 %s어치 팔았습니다.' if down else
                  '흔히 달러가 오르면 외국인이 나간다고 하지만, 이번 주는 아니었습니다. 외국인은 %s어치 샀습니다.') % won(foreign)
    elif foreign is not None:
        answer = '달러가 %s 외국인은 %s어치 %s.' % ('내리고' if down else '오르고', won(foreign), '샀습니다' if foreign > 0 else '팔았습니다')
    else:
        answer = '환율만으로는 방향을 말하기 어렵습니다.'
    note = ''
    if len(same) >= 15 and not quiet:
        bought = sum(flows[k]['foreign'] > 0 for k in same)
        note = '수급 기록이 있는 최근 %d주 가운데 달러가 비슷하게 %s 주는 %d번이고, 외국인이 순매수한 것은 %d번이었습니다.' % (
            len(flows), '내린' if down else '오른', len(same), bought)
    card = {'key': 'fx', 'label': '환율', 'question': question, 'answer': answer, 'facts': facts, 'note': note, 'meaning': ' '.join(parts)}
    return with_record(card, None if quiet else record, '최근 5년 달러가 비슷하게 %s 주' % ('내린' if down else '오른'))


def us_card(all_changes, week, by_week, medians, records, pending):
    """미국 반도체가 평소보다 크게 움직였으면 그것을, 아니면 S&P 500을 다룬다."""
    sox, spx = all_changes['SOX'].get(week), all_changes['SP500_INDEX'].get(week)
    if sox is None or spx is None:
        return None
    usual = typical(all_changes['SOX'], week)
    symbol = 'SOX' if usual is not None and abs(sox) >= usual else 'SP500_INDEX'
    value, name = (sox, '미국 반도체') if symbol == 'SOX' else (spx, 'S&P 500')
    split = symbol == 'SOX' and (sox > 0) != (spx > 0) and abs(spx) >= .5
    question = ('미국 증시는 %s데 반도체만 %s %s습니다. 그래서요?' % ('올랐는' if spx > 0 else '내렸는', size(sox), '내렸' if sox < 0 else '올랐') if split else
                '%s %s %s습니다. 그래서요?' % (josa(name, '이가'), size(value), '내렸' if value < 0 else '올랐'))
    record = records.get(symbol)
    if record and record['signal']:
        answer = '지난 기록에서는 다음 주 국내 증시가 %s 때가 많았습니다.' % ('올랐던' if record['better'] else '약했던')
    else:
        answer = '지난 기록으로는 다음 주 국내 증시 방향과 뚜렷한 관계가 없었습니다.'
    card = {'key': 'us', 'label': '미국', 'question': question, 'answer': answer, 'facts': [
        fact('S&P 500', pct(spx), spx), fact('나스닥', pct(all_changes['NASDAQ_INDEX'].get(week, 0)), all_changes['NASDAQ_INDEX'].get(week, 0)),
        fact('미국 반도체', pct(sox), sox)], 'note': ''}
    with_record(card, record, '최근 5년 %s 비슷하게 %s 주' % (josa(name, '이가'), '내린' if value < 0 else '오른'))
    strong, weak = sector_habit(by_week, medians, similar_weeks(all_changes[symbol], week))
    parts = []
    if strong or weak:
        now, market = medians.get(week) or {}, statistics.median(by_week[week].values())
        exposed = weak[:4] if value < 0 else strong[:4]
        shelter = strong[:3] if value < 0 else weak[:3]
        if exposed:
            parts.append('이런 주에 국내에서 유독 %s 업종은 %s입니다.' % ('약했던' if value < 0 else '강했던', ', '.join(n for n, _, _ in exposed)))
            same = [n for n, _, _ in exposed if n in now and (now[n] > market) == (value > 0)]
            if len(same) == len(exposed):
                parts.append('이번 주도 같았습니다.')
            elif not same:
                parts.append('이번 주는 달랐습니다.')
        if shelter:
            parts.append('반대로 %s 업종은 %s입니다.' % ('잘 버틴' if value < 0 else '뒤처진', ', '.join(n for n, _, _ in shelter)))
    card['meaning'] = ' '.join(parts) or '국내 업종도 뚜렷하게 갈리지 않았습니다.'
    if pending:
        card['pending'] = pending
    return card


def macro_card(symbol, all_changes, week, by_week, medians, record):
    """유가·금리·금이 평소보다 크게 움직였고 국내 업종이나 지수와 관계가 확인될 때만 만든다. 아니면 None."""
    value = all_changes[symbol].get(week)
    rate = symbol == 'US10Y'
    amount = '%.2f%%포인트' % abs(value) if rate else size(value)
    name = NAMES[symbol]
    strong, weak = sector_habit(by_week, medians, similar_weeks(all_changes[symbol], week))
    if not strong and not weak and not (record and record['signal']):
        return None
    names = lambda rows: ', '.join(n for n, _, _ in rows[:3])
    answer = ('국내에서는 이런 주에 %s 업종이 강했던 때가 많았습니다.' % names(strong) if strong else
              '국내에서는 이런 주에 %s 업종이 약했던 때가 많았습니다.' % names(weak) if weak else
              '지난 기록에서는 다음 주 국내 증시가 %s 때가 많았습니다.' % ('올랐던' if record['better'] else '약했던'))
    now, market = medians.get(week) or {}, statistics.median(by_week[week].values())
    seen = ['%s(%s)' % (n, pct(now[n])) for n, _, _ in (strong or weak)[:3] if n in now]
    card = {'key': symbol.lower(), 'label': '금리' if rate else '유가' if symbol == 'WTI' else '금',
            'question': '%s %s %s습니다. 그래서요?' % (josa(name, '이가'), amount, '내렸' if value < 0 else '올랐'),
            'answer': answer, 'facts': [fact(name, ('%+.2f%%p' % value) if rate else pct(value), value)], 'note': '',
            'meaning': '이번 주에는 %s였습니다. 전체 종목 한가운데는 %s입니다.' % (', '.join(seen), pct(market)) if seen else ''}
    return with_record(card, record, '최근 5년 %s 비슷하게 %s 주' % (josa(name, '이가'), '내린' if value < 0 else '오른'))


# ---- 묶기 -------------------------------------------------------------------------------------------

def title_of(kospi, breadth):
    side, up, kosdaq = direction(kospi), breadth['KOSPI']['up'], breadth['KOSDAQ']['up']
    if side > 0:
        if up >= 60:
            return '코스피는 함께 올랐고, 코스닥은 빠져 있던 주' if kosdaq < 50 else '지수도 종목도 함께 오른 주'
        return '지수는 올랐지만, 종목은 갈린 주' if up >= 45 else '지수만 오른 주'
    if side < 0:
        return '대부분 함께 내린 주' if up <= 40 else '지수는 내렸지만, 종목은 갈린 주' if up <= 55 else '지수만 내린 주'
    return '지수는 제자리, 종목은 오른 주' if up >= 58 else '지수는 버텼지만, 종목은 내린 주' if up <= 42 else '방향을 정하지 못한 주'


def moving_average(rows, length):
    days = sorted(rows)
    return statistics.fmean(rows[d] for d in days[-length:]) if len(days) >= length else None


def next_week_days(end):
    """다음 주 국내·미국 거래일 수와 쉬는 날(date 목록)."""
    first = monday(end) + timedelta(days=7)
    days = [first + timedelta(days=i) for i in range(5)]
    kr = [d for d in days if market_clock.is_kr_trading_day(market_clock.datetime(d.year, d.month, d.day, tzinfo=market_clock.KST))]
    us = [d for d in days if market_clock.is_us_trading_day(d)]
    return days, kr, us


def watch_list(end, kospi_rows, flows, week, pending, kospi):
    items = []
    if week in flows:
        run, foreign = streak(flows, week, 'foreign'), flows[week]['foreign']
        if foreign < 0:
            items.append({'title': '외국인이 파는 것을 멈추나', 'text': '%s코스피에서 %s어치 팔았습니다. 하루 순매수보다 며칠 이어지는지를 보세요.' % (
                '%d주째 팔고 있고 이번 주도 ' % run if run >= 2 else '이번 주 ', won(foreign))})
        else:
            items.append({'title': '외국인 매수가 이어지나', 'text': '이번 주 코스피에서 %s어치 샀습니다%s.' % (won(foreign), ' (%d주째)' % run if run >= 2 else '')})
    if pending:
        moved = ', '.join('%s %s' % (p['name'], pct(p['value'])) for p in pending['moves'])
        items.append({'title': '첫날, 밀린 미국 움직임을 어떻게 받나', 'text': '국내 장이 끝난 뒤 미국은 %s로 마쳤습니다. 아직 국내 가격에 들어가지 않은 움직임입니다.' % moved})
    last, average = kospi_rows[max(kospi_rows)], moving_average(kospi_rows, 60)
    if average:
        gap = (last / average - 1) * 100
        items.append({'title': '코스피 60일 평균 %s' % format(int(round(average)), ','),
                      'text': ('지금 지수는 그보다 %s 아래입니다. 올라서기 전까지는 내려온 뒤의 반등으로 보는 편이 안전합니다.' if gap < 0 < kospi else
                               '지금 지수는 그보다 %s 아래입니다. 이 선 아래에 있는 동안은 내리는 흐름이 끝났다고 보기 이릅니다.' if gap < 0 else
                               '지금 지수는 그보다 %s 위입니다. 이 선을 지키는 동안은 오르는 흐름이 살아 있습니다.') % size(gap)})
    days, kr, us_days = next_week_days(end)
    if len(kr) < 5 or len(us_days) < 5:
        off = lambda keep: ', '.join('%d/%d' % (d.month, d.day) for d in days if d not in keep) or '없음'
        items.append({'title': '거래일이 국내 %d일, 미국 %d일뿐' % (len(kr), len(us_days)),
                      'text': '쉬는 날은 국내 %s, 미국 %s입니다. 거래가 얇은 주에는 작은 주문에도 가격이 크게 움직일 수 있습니다.' % (off(kr), off(us_days))})
    return items


def pending_us(series, last_kr, last_us):
    """마지막 국내 장이 열릴 때 이미 알던 미국 종가 이후의 움직임(아직 국내 가격에 없음)."""
    moves = []
    for symbol in ('SP500_INDEX', 'SOX'):
        rows = series[symbol]
        known = [d for d in rows if d < last_kr]
        if last_us in rows and known and last_us >= last_kr:
            moves.append({'name': NAMES[symbol], 'value': round((rows[last_us] / rows[max(known)] - 1) * 100, 2)})
    return {'date': last_us.isoformat(), 'moves': moves} if len(moves) == 2 else None


def build(conn, start, end, last_trading_day, last_us, caps=None, archives=None, mapping=None):
    """주간 분석. 마지막 거래일 자료가 덜 모였으면 {'status': 'pending'}."""
    mapping = mapping if mapping is not None else industry_classification.load_map()
    archives = load_archives() if archives is None else archives
    week, last_us = monday(start), min(last_us, end)
    symbols = ('KOSPI', 'KOSDAQ', 'USDKRW', 'SOX', 'SP500_INDEX', 'NASDAQ_INDEX', 'WTI', 'GOLD', 'US10Y')
    series = load_series(conn, archives, symbols, last_trading_day, last_us)
    changes = {symbol: weekly_changes(series[symbol], diff=symbol == 'US10Y') for symbol in symbols}
    if week not in changes['KOSPI'] or week not in changes['KOSDAQ'] or last_trading_day not in series['KOSPI']:
        return {'status': 'pending', 'reason': 'index'}
    weeks = stock_weeks(conn, mapping)
    fresh = sum(1 for rows in weeks.values() if week in rows and rows[week][0] == last_trading_day)
    if fresh < MIN_COVERAGE * sum(1 for rows in weeks.values() if max(rows) >= week - timedelta(days=7)):
        return {'status': 'pending', 'reason': 'daily'}
    by_week = stock_changes(weeks)
    medians = {key: sector_medians(values, mapping) for key, values in by_week.items()}
    breadth = {}
    for market in ('KOSPI', 'KOSDAQ'):
        values = [v for code, v in by_week[week].items() if mapping[code].get('market') == market]
        if len(values) < 20:
            return {'status': 'pending', 'reason': 'breadth'}
        breadth[market] = {'median': round(statistics.median(values), 2), 'up': round(sum(v > 0 for v in values) / len(values) * 100), 'n': len(values)}
    kospi, kosdaq = changes['KOSPI'][week], changes['KOSDAQ'][week]
    base = series['KOSPI'][max(d for d in series['KOSPI'] if d < start)]
    points = contributions(caps, weeks, week, mapping, base, kospi)
    flows = investor_weeks(conn)
    has_flow = week in flows and flows[week]['last'] == last_trading_day
    records = {symbol: next_week_record(changes['KOSPI'], similar_weeks(changes[symbol], week), week)
               for symbol in ('KOSPI', 'USDKRW', 'SOX', 'SP500_INDEX', 'WTI', 'GOLD', 'US10Y')}
    pending = pending_us(series, last_trading_day, last_us)

    drivers = driver_card(kospi, points, medians[week], mapping)
    cards = [index_card(kospi, kosdaq, breadth, records['KOSPI'])]
    if has_flow:
        cards.append(flow_card(kospi, flows, week, sector_flows(conn, start, end, mapping)))
    cards.append(drivers)
    if week in changes['USDKRW']:
        cards.append(fx_card(changes['USDKRW'], series['USDKRW'], week, flows if has_flow else {}, records['USDKRW'],
                             changes['SP500_INDEX'].get(week)))
    us = us_card(changes, week, by_week, medians, records, pending)
    if us:
        cards.append(us)
    quiet = []
    for symbol in ('WTI', 'US10Y', 'GOLD'):
        value, usual = changes[symbol].get(week), typical(changes[symbol], week)
        if value is None or usual is None:
            continue
        large = abs(value) >= usual
        card = macro_card(symbol, changes, week, by_week, medians, records[symbol]) if large else None
        if card:
            cards.append(card)
        else:
            unit = '%+.2f%%p' if symbol == 'US10Y' else '%+.1f%%'
            last = max(d for d in series[symbol] if monday(d) == week)
            quiet.append({'name': NAMES[symbol], 'date': last.isoformat(), 'value': unit % value, 'usual': (unit % usual).lstrip('+'),
                          'reason': '크게 움직였지만 국내 지수·업종과 뚜렷한 관계가 없었습니다' if large else '평소 폭 안에서 움직였습니다'})

    lead = [cards[0].pop('lead'), drivers['answer']]
    if has_flow:
        lead.append(next(c['answer'] for c in cards if c['key'] == 'flow'))
    return {
        'status': 'ok', 'version': VERSION,
        'week': {'start': start.isoformat(), 'end': end.isoformat(), 'lastTradingDay': last_trading_day.isoformat(),
                 'next': (week + timedelta(days=7)).isoformat()},
        'asOf': {'domestic': last_trading_day.isoformat(), 'us': last_us.isoformat()},
        'title': title_of(kospi, breadth), 'lead': lead,
        'cards': cards, 'quiet': quiet, 'watch': watch_list(end, series['KOSPI'], flows if has_flow else {}, week, pending, kospi),
        'complete': bool(has_flow and points),
        'basis': '9Pay가 모은 일봉·투자자별 매매와 5년 지수 기록으로 계산했습니다. 과거 횟수는 예측이 아니며, 매매를 권하지 않습니다.',
    }


# ---- 저장·조회 ---------------------------------------------------------------------------------------

_lock = threading.Lock()
_memory = {'key': None, 'until': 0, 'data': None}


def current(start, end, last_trading_day, last_us, fetch_caps):
    """이번 휴장 화면에 쓸 분석. 거래일이 바뀔 때 한 번만 계산해 파일로 남기고, 덜 모인 결과는 잠시 뒤 다시 만든다."""
    key = '%s/%s' % (last_trading_day.isoformat(), min(last_us, end).isoformat())
    with _lock:
        if _memory['key'] == key and time.time() < _memory['until']:
            return _memory['data']
        try:
            saved = json.loads(Path(SNAPSHOT_FILE).read_text(encoding='utf-8'))
        except (OSError, ValueError):
            saved = {}
        if saved.get('version') == VERSION and saved.get('key') == key:
            _memory.update(key=key, until=float('inf'), data=saved['data'])
            return saved['data']
        try:
            mapping = industry_classification.load_map()
            try:
                caps = fetch_caps(sorted(c for c, row in mapping.items() if row.get('market') == 'KOSPI'))
            except Exception as exc:
                logging.getLogger('main').warning('weekly analysis caps failed: %s', type(exc).__name__)
                caps = None
            with closing(sqlite3.connect('file:%s?mode=ro' % Path(db_schema.DB_FILE).as_posix(), uri=True, timeout=10)) as conn:
                data = build(conn, start, end, last_trading_day, last_us, caps)
        except Exception as exc:
            logging.getLogger('main').warning('weekly analysis failed: %s', type(exc).__name__, exc_info=True)
            data = {'status': 'error'}
        done = data.get('status') == 'ok' and data.get('complete')
        if done:
            try:
                atomic_json(SNAPSHOT_FILE, {'version': VERSION, 'key': key, 'data': data})
            except OSError as exc:
                logging.getLogger('main').warning('weekly analysis snapshot failed: %s', type(exc).__name__)
        _memory.update(key=key, until=float('inf') if done else time.time() + RETRY_SEC, data=data)
        return data
