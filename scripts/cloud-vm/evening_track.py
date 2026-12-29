# -*- coding: utf-8 -*-
"""저녁 검색기 두 개(순환매 저녁 눌림·저녁 눌림 종가배팅)의 날짜별 후보와 실제 결과(2026-12-29 사용자 "쌓이게 해", "실제 매매랑 똑같아").

가상 계좌가 아니다. 후보마다 '그 저녁 지정가에 체결됐는지, 규칙대로 팔면 얼마인지'만 남긴다. 주문은 내지 않는다.
- 후보: theme_rotation_scan.json이 하루 한 번 덮어써지므로 기존 예열 스레드가 보일 때마다 날짜별로 옮겨 적는다(같은 날짜·종목은 한 번).
- 매수: 그날 15:40~20:00 KRX+NXT 합산 1분봉(ka10080 '_AL') 저가가 지정가보다 낮아지면 체결. 지정가는 호가 단위로 내린다.
- 매도(순환매 exit-rot1): 다음 거래일부터 정규장(KRX) 1분봉으로 -7% 손절, +10%를 넘은 뒤 고점 -7%, 5거래일째 종가.
- 매도(종가배팅 exit-cbd1): 다음 거래일 09:00 시가.
- 비용 0.35%를 뺀다. 분봉을 못 받으면 체결·결과를 비워 두고 다음에 다시 확인한다(0이나 다른 값으로 채우지 않음).
새 프로세스·타이머 없이 평일 20:05~07:30과 휴장일에 한 번에 BATCH종목씩만 조회한다. 자동매매(autotrader-private evening_trade.py)와 같은 규칙이다.
"""
import json
import logging
import os
import threading
import time
from datetime import datetime, timedelta, timezone

import market_calendar
import snapshot_io
import theme_rotation_scan as scan

KST = timezone(timedelta(hours=9))
LOGGER = logging.getLogger('evening_track')
VERSION = 'evening-track-v1'
PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'evening_track.json')
COST_PCT = 0.35
STOP, ARM, TRAIL, HOLD_DAYS = 0.07, 0.10, 0.07, 5
OPEN_BY = '0905'            # 이 시각까지 첫 체결이 없으면 09:00 시가로 보지 않는다
MAX_JUMP = 0.40             # 기준가와 첫 분봉이 이보다 다르면 액면분할 등 단위 변경으로 본다
CLOSE_MATCH = 0.02          # 15:30 분봉 종가가 후보 종가와 이보다 다르면 권리 조정 등으로 단위가 바뀐 자료라 체결을 판정하지 않는다
GIVE_UP_DAYS = 10           # 거래정지 등으로 이 거래일 수 안에 결과가 안 나오면 '확인 불가'
BATCH, GAP_SEC, RETRY_SEC, RECENT = 8, 0.4, 1800, 40
RULES = {scan.KEY: scan.EXIT['version'], scan.DIP_KEY: scan.DIP_EXIT['version']}
DROP = {scan.KEY: scan.DIP, scan.DIP_KEY: scan.EVENING_DIP}
LIVE = ('waiting', 'holding')
_lock = threading.Lock()
_tried = {}                 # (scanner, date, code) → 마지막 조회 시각(epoch)


def tick_down(price):
    """KRX 호가 단위로 내림(지정가 매수는 이 값 이하로만 낼 수 있다)."""
    price = int(price + 1e-6)
    for top, unit in ((2000, 1), (5000, 5), (20000, 10), (50000, 50), (200000, 100), (500000, 500)):
        if price < top:
            return price // unit * unit
    return price // 1000 * 1000


def limit_price(scanner, close):
    return tick_down(round(close * (1 - DROP[scanner]), 6))


def load(path=None):
    """파일이 없으면 빈 기록. 깨졌으면 예외(쌓인 기록을 빈 파일로 덮어쓰지 않는다)."""
    try:
        with open(path or PATH, encoding='utf-8') as f:
            data = json.load(f)
    except FileNotFoundError:
        return {'version': VERSION, 'rows': []}
    if data.get('version') != VERSION or not isinstance(data.get('rows'), list):
        raise ValueError('저녁 검색기 기록 파일 형식 오류')
    return data


def capture(rows, snapshot):
    """오늘 계산 결과의 후보를 기록에 더한다. 새로 더한 건수를 돌려준다."""
    if not snapshot:
        return 0
    have = {(r['scanner'], r['date'], r['code']) for r in rows}
    groups = [(scan.KEY, snapshot.get('items') or [])]
    dip = snapshot.get('dip') or {}
    if dip.get('status') == 'ok':
        groups.append((scan.DIP_KEY, dip.get('items') or []))
    added = 0
    for scanner, items in groups:
        for rank, item in enumerate(items, 1):
            key = (scanner, item['date'], item['code'])
            if key in have or not item.get('price'):
                continue
            rows.append({'scanner': scanner, 'date': item['date'], 'code': item['code'], 'name': item.get('name'), 'rank': rank,
                         'close': item['price'], 'limit': limit_price(scanner, item['price']), 'rule': RULES[scanner], 'state': 'waiting'})
            added += 1
    return added


def fill(bars, limit):
    """저녁 분봉 [(HHMM, 시, 고, 저, 종)] → (체결 시각, 체결가) 또는 None. 저가가 지정가보다 낮아야 체결로 본다."""
    for t, o, _, low, _ in bars:
        if '1540' <= t < '2000' and low < limit:
            return t, min(limit, o)
    return None


def walk(row, day, bars):
    """순환매 매도 규칙을 하루치 정규장 분봉에 적용한다. 고점은 직전 봉까지만 쓴다(같은 봉 안의 순서를 모르므로)."""
    buy, peak = row['buy'], row.get('peak') or row['buy']
    bars = [b for b in bars if '0900' <= b[0] <= '1530']
    for t, o, high, low, _ in bars:
        stop = max(peak * (1 - TRAIL), buy * (1 - STOP)) if peak >= buy * (1 + ARM) else buy * (1 - STOP)
        if low <= stop:
            return close_row(row, day, t, min(o, stop), '고점 -7%' if stop > buy * (1 - STOP) else '손절 -7%')
        peak = max(peak, high)
    row['peak'], row['last'], row['seen'] = peak, bars[-1][4], day
    row['held'] = row.get('held', 0) + 1
    if row['held'] >= HOLD_DAYS:
        close_row(row, day, bars[-1][0], bars[-1][4], '5거래일')


def close_row(row, day, at, price, reason):
    row.update(state='closed', sellDate=day, sellTime=at, sell=round(price, 2), reason=reason,
               pct=round((price / row['buy'] - 1) * 100 - COST_PCT, 2))


def trading_days(after, until):
    """after 다음 날부터 until까지의 거래일 목록."""
    day, out = datetime.strptime(after, '%Y-%m-%d') + timedelta(days=1), []
    while day.strftime('%Y-%m-%d') <= until:
        if market_calendar.is_kr_trading_day(day):
            out.append(day.strftime('%Y-%m-%d'))
        day += timedelta(days=1)
    return out


def settle(row, done, fetch):
    """row를 done(마지막으로 끝난 거래일)까지 갱신한다. fetch(code, day, evening) → 그날 분봉 목록."""
    if row['date'] > done:
        return
    days = trading_days(row['date'], done)
    if row['state'] == 'waiting':
        bars = [b for b in fetch(row['code'], row['date'], True) if b[0] >= '0900']
        if not bars:
            if len(days) >= GIVE_UP_DAYS:
                row.update(state='unknown', reason='저녁 분봉 없음')
            return
        regular = [b for b in bars if b[0] <= '1530']
        if not regular or abs(regular[-1][4] / row['close'] - 1) > CLOSE_MATCH:
            row.update(state='unknown', reason='가격 단위 변경')
            return
        hit = fill(bars, row['limit'])
        if not hit:
            row['state'] = 'unfilled'
            return
        row.update(state='holding', buyTime=hit[0], buy=hit[1])
    pending = [d for d in days if d > (row.get('seen') or row['date'])]
    for day in pending:
        bars = [b for b in fetch(row['code'], day, False) if '0900' <= b[0] <= '1530']
        if not bars:
            if len(pending) >= GIVE_UP_DAYS:
                row.update(state='unknown', reason='정규장 분봉 없음')
            return                                  # 거래정지·수신 실패를 구분하지 못하므로 다음에 다시 본다
        if abs(bars[0][1] / row['buy'] - 1) > MAX_JUMP:
            row.update(state='unknown', reason='가격 단위 변경')
            return
        if row['scanner'] == scan.DIP_KEY:
            late = bars[0][0] > OPEN_BY
            close_row(row, day, bars[0][0], bars[0][1], '늦은 시가' if late else '다음 날 시가')
        else:
            walk(row, day, bars)
        if row['state'] != 'holding':
            return


def fetch_bars(code, day, evening):
    """키움 ka10080 1분봉. evening이면 KRX+NXT 합산('_AL'), 아니면 KRX. 그날 행만 시각순으로."""
    import broker_quotes
    import kiwoom_client
    ymd = day.replace('-', '')
    pages = kiwoom_client.call_tr_pages(broker_quotes._token(), 'ka10080', '/api/dostk/chart',
                                        {'stk_cd': code + ('_AL' if evening else ''), 'tic_scope': '1', 'upd_stkpc_tp': '1', 'base_dt': ymd},
                                        max_pages=2, gap_sec=GAP_SEC)
    out = {}
    for page in pages:
        for raw in page.get('stk_min_pole_chart_qry') or []:
            stamp = str(raw.get('cntr_tm') or '')
            if stamp[:8] != ymd or len(stamp) < 12:
                continue
            bar = tuple(abs(broker_quotes._number(raw.get(k)) or 0) for k in ('open_pric', 'high_pric', 'low_pric', 'cur_prc'))
            if all(bar):
                out[stamp[8:12]] = (stamp[8:12],) + bar
    time.sleep(GAP_SEC)
    return [out[k] for k in sorted(out)]


def last_done_day(now):
    """20:05까지 끝난 마지막 거래일. 장중·저녁장에는 None(그 시간에는 조회하지 않는다)."""
    minute = now.hour * 60 + now.minute
    open_day = market_calendar.is_kr_trading_day(now)
    if open_day and 450 <= minute < 1205:
        return None
    day = now if open_day and minute >= 1205 else now - timedelta(days=1)
    while not market_calendar.is_kr_trading_day(day):
        day -= timedelta(days=1)
    return day.strftime('%Y-%m-%d')


def refresh_due(now=None, fetch=None, path=None, snapshot=None):
    """기존 예열 스레드가 주기적으로 부른다. 기록이 바뀌었으면 True."""
    now = now or datetime.now(KST)
    with _lock:
        data = load(path)
        rows = data['rows']
        before = json.dumps(rows, ensure_ascii=False, sort_keys=True)
        capture(rows, snapshot if snapshot is not None else scan.load())
        done, failed = last_done_day(now), 0
        if done:
            left = [r for r in rows if r['state'] in LIVE and r['date'] <= done and (r.get('checked') or '') < done
                    and now.timestamp() - _tried.get((r['scanner'], r['date'], r['code']), 0) >= RETRY_SEC][:BATCH]
            for row in left:
                _tried[(row['scanner'], row['date'], row['code'])] = now.timestamp()
                try:
                    settle(row, done, fetch or fetch_bars)
                except Exception as exc:  # noqa: BLE001 - 한 종목 실패는 남겨 두고 다음에 다시 확인한다
                    failed += 1
                    LOGGER.warning('저녁 검색기 결과 확인 실패 %s %s: %s', row['date'], row['code'], str(exc)[:120])
                    continue
                if row['state'] == 'holding' and row.get('seen') == done or row['state'] == 'holding' and row['date'] == done:
                    row['checked'] = done               # 오늘 몫은 끝났다. 다음 거래일에 이어서 본다
        if json.dumps(rows, ensure_ascii=False, sort_keys=True) == before:
            return False
        data['updatedAt'] = now.astimezone(timezone.utc).isoformat()
        snapshot_io.atomic_json(path or PATH, data)
        return True


def summary(path=None):
    """화면용 집계. exit_plan.track_summary와 같은 모양(rules.<규칙>.closed/winPct/avgPct/open/openAvgPct)에 체결 수와 최근 결과를 더한다."""
    try:
        rows = load(path)['rows']
    except (OSError, ValueError):
        return None
    out = {}
    for scanner, rule in RULES.items():
        mine = [r for r in rows if r['scanner'] == scanner]
        count = lambda *states: sum(r['state'] in states for r in mine)
        closed = [r['pct'] for r in mine if r['state'] == 'closed']
        opened = [(r['last'] / r['buy'] - 1) * 100 - COST_PCT for r in mine if r['state'] == 'holding' and r.get('last')]
        mean = lambda v: round(sum(v) / len(v), 2) if v else None
        recent = sorted(mine, key=lambda r: (r['date'], -r['rank']), reverse=True)[:RECENT]
        out[scanner] = {
            'version': VERSION, 'since': min((r['date'] for r in mine), default=None), 'signals': len(mine),
            'filled': count('holding', 'closed'), 'unfilled': count('unfilled'), 'waiting': count('waiting'), 'unknown': count('unknown'),
            'rules': {rule: {'closed': len(closed), 'open': count('holding'), 'winPct': round(sum(v > 0 for v in closed) / len(closed) * 100, 1) if closed else None,
                             'avgPct': mean(closed), 'openAvgPct': mean(opened)}},
            'recent': [{k: r.get(k) for k in ('date', 'code', 'name', 'close', 'limit', 'state', 'buyTime', 'buy', 'sellDate', 'sell', 'pct', 'reason')} for r in recent]}
    return out
