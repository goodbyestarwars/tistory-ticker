# -*- coding: utf-8 -*-
"""검색기별 모의 계좌 (2026-12-26 시작, 실주문·증권사 연결 없음).

밤 검색(shape_scan)이 신호를 pattern_tracks에 남긴 직후 한 번 돈다. 저장된 일봉만 읽어 외부 호출·상시 프로세스가 없다.
계좌마다 자기 매도 규칙(exit_plan)을 하나씩 갖는다. 검색기끼리 손절·익절을 공유하지 않는다(2026-12-26 사용자 지시).
weakSlots가 있는 계좌는 신호일 코스피 종가가 60일선 위가 아니면(모르는 날 포함) 그 칸 수까지만 새로 산다(2026-12-29 사용자 승인).
이미 보유한 종목은 줄이지 않고 매도 규칙대로 둔다. 한 칸 금액은 언제나 평가금액 / slots 그대로다.
fanLeaderMa20은 fanLeader와 같은 신호·시작일·칸 수로 매도만 바꾼 비교 계좌다(2026-12-28 사용자 지시).

하루 처리 순서(미리 알 수 없는 값은 쓰지 않는다):
1) 전 거래일 밤 신호를 점수순으로, 비어 있는 칸만큼 그날 시가에 산다. 한 칸 = 전일 평가금액 / 칸 수, 1주 단위.
2) 그날 고가·저가로 매도를 판정한다. 장중에 판 자리는 다음 거래일부터 쓴다.
매도 계산은 exit_plan.simulate 하나만 쓴다(비용 0.7% 포함). 끝난 매매는 다시 계산하지 않는다.
사용: python paper_account.py [--out 파일]
"""
import argparse
import json
import os
import sys
from datetime import datetime, timedelta, timezone

import exit_plan
from pattern_tracker import load_bars
from snapshot_io import atomic_json

KST = timezone(timedelta(hours=9))
HERE = os.path.dirname(os.path.abspath(__file__))
OUT_FILE = os.path.join(HERE, 'paper_account.json')
VERSION = 'paper-account-v1'
CALENDAR_CODE = '005930'
LIMIT_UP_OPEN = 0.29  # 시가가 상한가 근처면 살 수 없다고 본다
MAX_GAP = 0.305       # 하루 가격제한폭을 넘는 변화는 액면·병합 등 단위 변경으로 본다
ACCOUNTS = {
    'fanLeader': dict(
        label='부챗살 주도주', scanner='pattern:edge:fanLeader', rule=exit_plan.THREE_RULES['exit-fl1'],
        startDate='2026-12-24', capital=10_000_000, slots=10, weakSlots=3,
        # 규칙을 고른 과거 자료의 값. 새로 쌓는 기록과 합치지 않는다. scripts/research/five_paper_check.py
        research=dict(period='2021-01~2026-11-18', costPct=0.7, slots=10, trades=328, avgPct=4.65, winPct=28,
                      multiple=3.18, maxDrawdownPct=-26, maxLossStreak=21, note='시총 3,000억원 이상, 약세장 3칸 적용. 현재 상장 종목만 있는 자료')),
    'fanLeaderMa20': dict(
        label='부챗살 주도주 · 20일선 매도 비교', scanner='pattern:edge:fanLeader', rule=exit_plan.FAN_COMPARE_RULES['exit-fl2'],
        startDate='2026-12-24', capital=10_000_000, slots=10, weakSlots=3,
        # scripts/research/five_paper_check.py
        research=dict(period='2021-01~2026-11-18', costPct=0.7, slots=10, trades=428, avgPct=4.10, winPct=29,
                      multiple=3.66, maxDrawdownPct=-34, maxLossStreak=19, note='시총 3,000억원 이상, 약세장 3칸 적용. 현재 상장 종목만 있는 자료')),
}


def new_state(cfg):
    return dict(startDate=cfg['startDate'], lastDate=cfg['startDate'], capital=cfg['capital'], cash=float(cfg['capital']),
                positions=[], trades=[], skipped=[], equity=[dict(date=cfg['startDate'], value=cfg['capital'])])


def value_of(state):
    return state['cash'] + sum(p['cost'] * (1 + p['ret']) for p in state['positions'])


def sell_line(bars, i, rule):
    """다음 거래일에 걸 매도 가격과 매수 뒤 최고가."""
    entry = float(bars[i + 1]['open'])
    peak = max([entry] + [float(b['high']) for b in bars[i + 1:]])
    line = entry * (1 + rule['stopLossPct'] / 100.0)
    if rule.get('trailPct'):
        line = max(line, peak * (1 + rule['trailPct'] / 100.0))
    return round(line, 2), peak


def broken_unit(bars, i):
    return any(abs(float(bars[k]['open']) / float(bars[k - 1]['close']) - 1) > MAX_GAP for k in range(i + 2, len(bars)))


def index_of(bars, date):
    return next((k for k, b in enumerate(bars) if b['date'] == date), None)


def slot_limit(cfg, up):
    """(새로 살 때의 칸 수, 줄인 이유). up: 신호일 코스피가 60일선 위인지, 모르면 None."""
    if not cfg.get('weakSlots') or up is True:
        return cfg['slots'], None
    return cfg['weakSlots'], '코스피 60일선 아래' if up is False else '코스피 확인 안 됨'


def buy(state, cfg, date, signals, bars_of, up=None):
    held = {p['code'] for p in state['positions']}
    limit, weak = slot_limit(cfg, up)
    budget = value_of(state) / cfg['slots']
    for s in signals:
        if len(state['positions']) >= limit:
            reason = '%s(%d칸까지)' % (weak, limit) if weak and len(state['positions']) < cfg['slots'] else '빈 칸 없음'
            state['skipped'].append(dict(date=date, code=s['code'], name=s['name'], reason=reason))
            continue
        if s['code'] in held:
            continue
        bars = bars_of(s['code'], date)
        i = index_of(bars, s['date'])
        reason = None
        if i is None or i + 1 >= len(bars) or bars[i + 1]['date'] != date or not bars[i + 1]['open'] or not bars[i + 1]['volume']:
            reason = '그날 거래 없음'
        else:
            price = float(bars[i + 1]['open'])
            qty = int(min(budget, state['cash']) // price)
            if price / float(bars[i]['close']) - 1 >= LIMIT_UP_OPEN:
                reason = '상한가 시작'
            elif qty < 1:
                reason = '한 칸 금액보다 비싼 주식'
        if reason:
            state['skipped'].append(dict(date=date, code=s['code'], name=s['name'], reason=reason))
            continue
        cost = qty * price
        state['cash'] -= cost
        held.add(s['code'])
        state['positions'].append(dict(code=s['code'], name=s['name'], signalDate=s['date'], entryDate=date, entryPrice=price,
                                       qty=qty, cost=cost, ret=0.0, days=0))


def settle(state, cfg, date, bars_of):
    keep = []
    for p in state['positions']:
        bars = bars_of(p['code'], date)
        i = index_of(bars, p['signalDate'])
        if i is None or i + 1 >= len(bars):
            keep.append(dict(p, note='일봉 확인 필요'))  # 결측을 0이나 매도로 바꾸지 않는다
            continue
        if broken_unit(bars, i):
            r = dict(status='closed', ret=p['ret'], days=p['days'], reason='excluded', exitDate=date)
        else:
            r = exit_plan.simulate(bars, i, cfg['rule'])
        if r['status'] == 'closed':
            state['cash'] += p['cost'] * (1 + r['ret'])
            state['trades'].append(dict(code=p['code'], name=p['name'], signalDate=p['signalDate'], entryDate=p['entryDate'],
                                        entryPrice=p['entryPrice'], qty=p['qty'], exitDate=r['exitDate'], days=r['days'],
                                        exitPrice=round(p['entryPrice'] * (1 + r['ret'] + exit_plan.COST), 2), reason=r['reason'],
                                        netPct=round(r['ret'] * 100, 2), pnl=round(p['cost'] * r['ret'])))
            continue
        line, peak = sell_line(bars, i, cfg['rule'])
        p = {k: v for k, v in p.items() if k != 'note'}
        keep.append(dict(p, ret=r['ret'], days=r['days'], lastPrice=float(bars[-1]['close']), lastDate=bars[-1]['date'],
                         sellLine=line, peak=peak, sellNext=r.get('reason') == 'pendingExit'))
    state['positions'] = keep


def advance(state, cfg, calendar, signals_on, bars_of, trend=None):
    """calendar: 시작일 이후까지의 거래일 오름차순. 처리하지 않은 날만 하루씩 진행한다. trend: {날짜: 코스피가 60일선 위인지}."""
    for k, date in enumerate(calendar):
        if date <= state['lastDate']:
            continue
        previous = calendar[k - 1] if k else None
        if previous and previous >= cfg['startDate']:
            buy(state, cfg, date, signals_on(previous), bars_of, (trend or {}).get(previous))
        settle(state, cfg, date, bars_of)
        state['equity'].append(dict(date=date, value=round(value_of(state))))
        state['lastDate'] = date
    return state


def summarize(state):
    done = [t['netPct'] for t in state['trades'] if t['reason'] != 'excluded']
    win = [x for x in done if x > 0]
    lose = [x for x in done if x <= 0]
    peak, drawdown, streak, worst = 0.0, 0.0, 0, 0
    for e in state['equity']:
        peak = max(peak, e['value'])
        drawdown = min(drawdown, e['value'] / peak - 1)
    for x in done:
        streak = streak + 1 if x <= 0 else 0
        worst = max(worst, streak)
    value = value_of(state)
    out = dict(value=round(value), cash=round(state['cash']), returnPct=round((value / state['capital'] - 1) * 100, 2),
               maxDrawdownPct=round(drawdown * 100, 2), closed=len(done), open=len(state['positions']), lossStreak=streak, maxLossStreak=worst)
    if done:
        out.update(avgPct=round(sum(done) / len(done), 2), winPct=round(len(win) / len(done) * 100, 1),
                   avgWinPct=round(sum(win) / len(win), 2) if win else None, avgLossPct=round(sum(lose) / len(lose), 2) if lose else None)
    return out


def load_store(path):
    try:
        with open(path, encoding='utf-8') as f:
            data = json.load(f)
    except FileNotFoundError:
        return {}
    if data.get('version') != VERSION:
        raise ValueError('다른 버전의 모의 계좌 파일')  # 덮어쓰지 않는다
    return data['accounts']


def load_trend(conn):
    try:
        import shape_scan
        return shape_scan.kospi_trend(conn)
    except Exception as error:
        import logging
        logging.getLogger('paper_account').warning('kospi trend failed: %s', type(error).__name__)
        return {}  # 모르는 날은 weakSlots까지만 산다


def refresh(conn, basis, out=OUT_FILE):
    """basis(YYYY-MM-DD) 확정 일봉까지 모든 모의 계좌를 진행한다. DB는 읽기만 한다."""
    old = load_store(out)
    calendar = [b['date'] for b in load_bars(conn, CALENDAR_CODE, upto=basis)]
    if not calendar or calendar[-1] != basis:
        raise RuntimeError('기준 일봉이 아직 없음')
    accounts, trend = {}, load_trend(conn)
    for key, cfg in ACCOUNTS.items():
        state = (old.get(key) or {}).get('state') or new_state(cfg)
        cache = {}

        def bars_of(code, date):
            if code not in cache:
                cache[code] = [b for b in load_bars(conn, code, upto=basis) if b['open'] and b['high'] and b['low']]
            return [b for b in cache[code] if b['date'] <= date]

        def signals_on(date):
            rows = conn.execute('SELECT code, name, detected_date FROM pattern_tracks WHERE scanner=? AND detected_date=? '
                                'ORDER BY initial_score DESC, code', (cfg['scanner'], date)).fetchall()
            return [dict(code=str(r[0]), name=str(r[1]), date=str(r[2])) for r in rows]

        advance(state, cfg, [d for d in calendar if d >= cfg['startDate']], signals_on, bars_of, trend)
        limit, weak = slot_limit(cfg, trend.get(basis))
        held = {p['code'] for p in state['positions']}
        waiting = [s for s in signals_on(basis) if s['code'] not in held][:max(0, limit - len(state['positions']))]
        accounts[key] = dict(label=cfg['label'], slots=cfg['slots'], weakSlots=cfg.get('weakSlots'), buyLimit=limit, limitReason=weak, rule=cfg['rule'], costPct=exit_plan.COST * 100,
                             research=cfg['research'], summary=summarize(state), nextBuys=waiting, state=state)
    atomic_json(out, dict(version=VERSION, status='ok', orderAuthorized=False, dataDate=basis,
                          updatedAt=datetime.now(KST).isoformat(timespec='seconds'), accounts=accounts))
    return accounts


def get_payload(path=OUT_FILE, limit=60):
    try:
        with open(path, encoding='utf-8') as f:
            data = json.load(f)
    except (OSError, ValueError):
        return dict(version=VERSION, status='missing', orderAuthorized=False, accounts={})
    for a in data['accounts'].values():
        a['state']['trades'] = a['state']['trades'][-limit:][::-1]
        a['state']['skipped'] = a['state']['skipped'][-limit:][::-1]
        a['state']['equity'] = a['state']['equity'][-250:]
    return data


def main(argv=None):
    import db_schema
    p = argparse.ArgumentParser()
    p.add_argument('--out', default=OUT_FILE)
    a = p.parse_args(argv)
    conn = db_schema.get_conn()
    try:
        basis = load_bars(conn, CALENDAR_CODE)[-1]['date']
        result = refresh(conn, basis, a.out)
    finally:
        conn.close()
    print(basis, json.dumps({k: v['summary'] for k, v in result.items()}, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main())
