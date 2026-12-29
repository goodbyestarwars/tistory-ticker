# -*- coding: utf-8 -*-
"""순환매 저녁 눌림 검색기(2026-12-29 사용자 승인 "만들어", 관찰 전용 - 주문·자동매매 연결 없음).

정규장이 끝난 직후(15:32~15:58) 하루 한 번, 며칠 쉬었다가 오늘 다시 강해진 업종의 종목을 고르고 애프터장에서 걸 가격(종가 -3%)을 보여 준다.
새 프로세스·타이머를 만들지 않고 main.py의 기존 예열 스레드가 refresh_due()를 부른다. 16시부터는 KRX 애프터마켓 거래가 현재가에 섞이므로 그 뒤에는 돌리지 않는다.
시세는 기존 broker_quotes(키움 ka10095, 100종목씩 약 9회)만 쓴다. 지난 거래일 값은 저장된 일봉(daily_prices)이다.

규칙(RULE_VERSION, 근거 docs/stock-search/studies/THEME_ROTATION_CLOSE_BET_2026-12-29.md):
- 대상: 직전 20거래일 평균 거래대금 상위 850개 보통주. 업종은 사이트 세부 업종(site-sector-map의 investorDisplay)이고 4종목 이상인 업종만 본다.
- 다시 도는 업종: 업종 평균 등락이 전체 업종 평균보다 +2%p 이상, 직전 5거래일에는 그런 날이 없고, 그 앞 15거래일에는 한 번 이상 있었다.
- 종목: 당일 +3% 이상 +28.5% 미만, 거래대금 100억 이상이면서 다음 중 하나 - 거래대금 100억 이상 종목 중 상승률 20위 / 거래대금 15위이면서 그날 고가 쪽 마감 / 1년 고점 -1% 안.
- 대상 종목 전체 평균이 -1.5% 이하로 무너진 날은 고르지 않는다.
- 매수: 15:40~20:00 종가 -3% 지정가. 매도: -7% 손절, +10%를 넘으면 고점 대비 -7%, 최대 5거래일(exit-rot1).
시세가 모자라면 0건으로 만들지 않고 실패로 남겨 다음 확인 때 다시 시도한다.

저녁 눌림 종가배팅(DIP_VERSION, 2026-12-29 사용자 "종가배팅만 하자", 관찰 전용): 같은 계산에서 업종 조건 없이 그날 강한 종목을 따로 고른다(결과 `dip`).
- 종목: 거래대금 100억 이상, +28.5% 미만이면서 다음 중 하나 - 상승률 20위이면서 +3% 이상 / 거래대금 15위이면서 상승·고가 쪽 마감 / 1년 고점 -1% 안이면서 +2% 이상.
- 대상 평균 -1.5% 이하인 날은 고르지 않는다. 매수: 15:40~20:00 종가 -5% 지정가. 매도: 다음 거래일 09:00 시가(exit-cbd1), 손절 없음.
- 근거 docs/stock-search/RESULTS.md "저녁 눌림 종가배팅": 1년 1분봉 -5% 체결 67건 거래당 +3.10/+4.22%(앞/뒤), 이김 82%. 1년뿐이라 확정 아님.
- 참고 표시(2026-12-29 팀 합의, 사용자 "ㅇㅋ 처리해"): 매수 조건이 아니다. '테마 동반'(업종 평균이 전체 업종보다 +2%p, 4종목 이상, +5% 2종목 이상),
  '외인·기관 둘 다 매도'(키움 ka10059 당일 누적, 15:35 KRX 확정 뒤 값이지만 NXT 포함 여부는 미확인). 값을 못 받으면 표시하지 않는다(0으로 채우지 않음).
"""
import logging
import os
import threading
from datetime import datetime, timedelta, timezone

import snapshot_io

KST = timezone(timedelta(hours=9))
LOGGER = logging.getLogger('theme_rotation_scan')
RULE_VERSION = 'theme-rotation-v1'
KEY = 'themeRotation'
PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'theme_rotation_scan.json')
UNIVERSE, MIN_MEMBERS, STRONG = 850, 4, 0.02
QUIET_DAYS, LOOKBACK_DAYS = 5, 15
MIN_CHG, MAX_CHG, MIN_AMOUNT, MARKET_FLOOR = 0.03, 0.285, 100e8, -0.015
TOP_CHG, TOP_AMOUNT, CLOSE_POS, NEAR_HIGH = 20, 15, 0.6, -0.01
DIP = 0.03
MIN_COVERAGE = 0.95
WINDOW = ((15, 32), (15, 58))
RETRY_SEC = 120
EXIT = {'version': 'exit-rot1', 'stopLossPct': -7, 'stopBasis': 'low', 'stopRule': '저가가 매입가 -7%에 닿으면 매도',
        'takeProfit': '+10%를 넘으면 매수 뒤 고점에서 -7% 밀릴 때 매도', 'maxHoldDays': 5,
        'entry': '당일 15:40~20:00 종가 -3% 지정가', 'observationOnly': True}
NOTE = '5일 넘게 쉬었다 오늘 다시 강해진 업종 · 당일 +3%↑ · 거래대금 100억↑'
HORIZON_NOTE = '저녁 종가 -3% 지정가 · 손절 -7% · +10% 넘으면 고점 -7% · 최대 5거래일'
DIP_VERSION, DIP_KEY, EVENING_DIP, DIP_NEAR_CHG = 'evening-dip-v1', 'eveningDip', 0.05, 0.02
DIP_EXIT = {'version': 'exit-cbd1', 'entry': '당일 15:40~20:00 종가 -5% 지정가', 'exitRule': '다음 거래일 09:00 시가에 전량 매도',
            'stopRule': '손절 없음(다음 날 시가에 무조건 매도)', 'maxHoldDays': 1, 'observationOnly': True}
DIP_NOTE = '그날 강한 종목 · 거래대금 100억↑ · 저녁에 종가 -5%로 받기'
DIP_HORIZON = '저녁 종가 -5% 지정가 · 다음 날 09:00 시가 매도'
_lock = threading.Lock()
_last_try = [None]


def sector_excess(changes, sectors):
    """{업종: (전체 업종 평균과의 차이, 종목 수)}. changes는 {코드: 등락률(0.01=1%)}. 4종목 미만 업종은 뺀다."""
    groups = {}
    for code, value in changes.items():
        name = sectors.get(code)
        if name and value is not None:
            groups.setdefault(name, []).append(max(-0.3, min(0.3, value)))
    means = {name: (sum(v) / len(v), len(v)) for name, v in groups.items() if len(v) >= MIN_MEMBERS}
    if not means:
        return {}
    market = sum(m for m, _ in means.values()) / len(means)
    return {name: (m - market, n) for name, (m, n) in means.items()}


def rotating_sectors(today, past, sectors):
    """오늘 다시 도는 업종. past는 오래된 날부터 직전 거래일까지의 {코드: 등락률} 목록(최소 20일)."""
    if len(past) < QUIET_DAYS + LOOKBACK_DAYS:
        raise ValueError('업종 이력 부족: %d일' % len(past))
    history = [sector_excess(day, sectors) for day in past[-(QUIET_DAYS + LOOKBACK_DAYS):]]
    strong = lambda day, name: name in day and day[name][0] >= STRONG
    out = {}
    for name, (excess, count) in sector_excess(today, sectors).items():
        if excess < STRONG or any(strong(day, name) for day in history[-QUIET_DAYS:]):
            continue
        ages = [i for i, day in enumerate(reversed(history), 1) if strong(day, name)]
        if ages:
            out[name] = {'excessPct': round(excess * 100, 2), 'members': count, 'lastStrongDaysAgo': ages[0]}
    return out


def select(rows, past, sectors):
    """rows: {코드: {chg, amount, price, high, low, high250}}. 반환 (후보 목록, 다시 도는 업종, 대상 평균 등락률)."""
    changes = {code: row['chg'] for code, row in rows.items()}
    market = sum(changes.values()) / len(changes)
    themes = rotating_sectors(changes, past, sectors)
    if market <= MARKET_FLOOR:
        return [], themes, market
    # 상승률 순위는 대상 전체에서 매긴 뒤 거래대금 조건을 본다(연구와 같은 순서).
    by_chg = {c: i for i, c in enumerate(sorted(rows, key=lambda c: (-rows[c]['chg'], c)), 1)}
    by_amount = {c: i for i, c in enumerate(sorted(rows, key=lambda c: (-rows[c]['amount'], c)), 1)}
    order = {}
    for code in sorted(rows, key=lambda c: (-rows[c]['chg'], c)):
        order.setdefault(sectors.get(code), []).append(code)
    picks = []
    for code, row in rows.items():
        name = sectors.get(code)
        if name not in themes or not MIN_CHG <= row['chg'] < MAX_CHG or row['amount'] < MIN_AMOUNT:
            continue
        spread = row['high'] - row['low']
        position = (row['price'] - row['low']) / spread if spread > 0 else 0
        why = []
        if by_chg[code] <= TOP_CHG:
            why.append('상승률 %d위' % by_chg[code])
        if by_amount[code] <= TOP_AMOUNT and position > CLOSE_POS:
            why.append('거래대금 %d위' % by_amount[code])
        if row.get('high250') and row['price'] / max(row['high250'], row['high']) - 1 >= NEAR_HIGH:
            why.append('1년 고점 근처')
        if why:
            picks.append({'code': code, 'sector': name, 'rank': order[name].index(code) + 1, 'why': why})
    picks.sort(key=lambda p: (p['rank'], -rows[p['code']]['chg'], p['code']))
    return picks, themes, market


def select_dip(rows, market):
    """업종 조건 없는 저녁 눌림 후보. rows는 select와 같다. 반환 후보 목록(상승률 높은 순)."""
    if market <= MARKET_FLOOR:
        return []
    by_chg = {c: i for i, c in enumerate(sorted(rows, key=lambda c: (-rows[c]['chg'], c)), 1)}
    by_amount = {c: i for i, c in enumerate(sorted(rows, key=lambda c: (-rows[c]['amount'], c)), 1)}
    picks = []
    for code, row in rows.items():
        if row['amount'] < MIN_AMOUNT or not 0 < row['chg'] < MAX_CHG:
            continue
        spread = row['high'] - row['low']
        position = (row['price'] - row['low']) / spread if spread > 0 else 0
        why = []
        if by_chg[code] <= TOP_CHG and row['chg'] >= MIN_CHG:
            why.append('상승률 %d위' % by_chg[code])
        if by_amount[code] <= TOP_AMOUNT and position > CLOSE_POS:
            why.append('거래대금 %d위' % by_amount[code])
        if row.get('high250') and row['chg'] >= DIP_NEAR_CHG and row['price'] / max(row['high250'], row['high']) - 1 >= NEAR_HIGH:
            why.append('1년 고점 근처')
        if why:
            picks.append({'code': code, 'why': why})
    picks.sort(key=lambda p: (-rows[p['code']]['chg'], p['code']))
    return picks


def dip_tags(theme=None, flow=None):
    """참고 표시 문구. theme: {'excessPct','up5'} 또는 None, flow: {'foreignNet','instNet'} 또는 None(값 없음)."""
    tags = []
    if theme:
        tags.append('테마 동반: 업종 평균 +%.1f%%p · +5%% 이상 %d종목' % (theme['excessPct'], theme['up5']))
    if flow and flow.get('bothSell'):
        tags.append('주의: 외인·기관 둘 다 매도(당일 잠정)')
    return tags


def theme_of(code, sectors, excess, changes):
    """그 종목 업종이 오늘 '테마 동반'이면 {'sector','excessPct','members','up5'}, 아니면 None."""
    name = sectors.get(code)
    if name not in excess or excess[name][0] < STRONG:
        return None
    up5 = sum(1 for c, v in changes.items() if sectors.get(c) == name and v is not None and v >= 0.05)
    if up5 < 2:
        return None
    return {'sector': name, 'excessPct': round(excess[name][0] * 100, 2), 'members': excess[name][1], 'up5': up5}


def investor_flows(codes, today):
    """{코드: {'foreignNet','instNet','bothSell'}}. 키움 ka10059 당일 누적(외국인·기관만 신뢰). 못 받은 종목은 넣지 않는다."""
    import broker_quotes
    import kiwoom_market
    out = {}
    for code in codes:
        try:
            broker_quotes._wait()
            row = kiwoom_market._live_investor_row_from(kiwoom_market._fetch_ka10059_rows(broker_quotes._token(), code, today.replace('-', '')),
                                                        today.replace('-', ''))
        except Exception:  # noqa: BLE001 - 표시용 참고값이라 실패하면 표시만 생략한다
            row = None
        if row and row.get('foreign_net') is not None and row.get('inst_net') is not None:
            out[code] = {'foreignNet': row['foreign_net'], 'instNet': row['inst_net'],
                         'bothSell': row['foreign_net'] < 0 and row['inst_net'] < 0, 'provisional': True}
    return out


def build_dip_item(pick, row, bars, today, at, sector=None, theme=None, flow=None):
    info = {'key': DIP_KEY, 'group': DIP_KEY, 'label': '저녁 눌림 종가배팅', 'horizon': '다음 날 아침', 'note': DIP_NOTE}
    text = '당일 %+.1f%% · 거래대금 %d억원 · %s' % (row['chg'] * 100, round(row['amount'] / 1e8), ' · '.join(pick['why']))
    reasons = [DIP_NOTE, text] + dip_tags(theme, flow) + [DIP_HORIZON]
    detail = {'status': 'SHAPE_PROMOTED', 'shapeLabel': info['label'], 'observationOnly': True, 'orderAuthorized': False,
              'selectionVersion': 'shape-selection-v1', 'strategyVersion': DIP_VERSION, 'listKind': 'primary', 'edgeOnly': False,
              'promotedEdge': True, 'stage': 'trigger', 'horizonNote': DIP_HORIZON, 'edgeSignals': [info],
              'signal': {'date': today, 'price': row['price']}, 'score': 80, 'reasons': reasons,
              'interpretation': info['label'] + ' · 관찰 후보(관찰 전용, 주문 신호 아님)', 'exitPlan': DIP_EXIT, 'scanned_at': at,
              DIP_KEY: {'why': pick['why'], 'sector': sector, 'limitPct': -EVENING_DIP * 100, 'theme': theme, 'flow': flow}}
    chart = [{'date': b[0], 'close': b[1]} for b in bars[-19:]] + [{'date': today, 'close': row['price']}]
    return {'code': pick['code'], 'name': row['name'], 'price': row['price'], 'changeRate': round(row['chg'] * 100, 2), 'date': today,
            'score': 80, 'edgeRank': 0, 'reasons': reasons, 'interpretation': detail['interpretation'], 'patternDetail': detail,
            'miniChart': chart, 'scannedAt': at, 'lastObservedAt': at, 'dataAsOf': today}


def sector_map():
    import industry_classification
    out = {}
    for code, row in industry_classification.load_map().items():
        out[code] = (row.get('investorDisplay') or {}).get('subsector') or row.get('industry')
    return out


def load_history(conn, before, days=QUIET_DAYS + LOOKBACK_DAYS):
    """before 전날까지의 (거래일 목록, {코드: [종가…]}, {코드: 20일 평균 거래대금}). 그날 거래가 없던 값은 None."""
    dates = [r[0] for r in conn.execute('SELECT date FROM daily_prices WHERE date<? GROUP BY date HAVING COUNT(*)>=1000 ORDER BY date DESC LIMIT ?',
                                        (before, days + 1))][::-1]
    if len(dates) < days + 1:
        raise ValueError('저장 일봉 부족: %d일' % len(dates))
    index = {d: i for i, d in enumerate(dates)}
    closes, value = {}, {}
    for code, date, close, volume in conn.execute('SELECT code,date,close,volume FROM daily_prices WHERE date>=? AND date<?', (dates[0], before)):
        i = index.get(date)
        if i is None or not close or not volume:
            continue
        closes.setdefault(code, [None] * len(dates))[i] = close
        if i > len(dates) - 21:
            value[code] = value.get(code, 0) + close * volume / 20
    return dates, closes, value


def past_changes(closes, codes, count):
    """날짜별 {코드: 등락률}. ±31%를 넘는 값은 권리락·병합으로 보고 뺀다."""
    out = []
    for i in range(1, count):
        day = {}
        for code in codes:
            row = closes.get(code)
            if row and row[i] and row[i - 1] and abs(row[i] / row[i - 1] - 1) <= 0.31:
                day[code] = row[i] / row[i - 1] - 1
        out.append(day)
    return out


def universe(value, allowed):
    codes = [c for c in value if c in allowed]
    return sorted(codes, key=lambda c: (-value[c], c))[:UNIVERSE]


def quote_rows(raws, today):
    """ka10095 원본 → 계산 입력. 거래대금(trde_prica)은 백만원 단위다. 오늘(dt) 거래가 없는 종목은 뺀다."""
    import broker_quotes
    out = {}
    for raw in raws:
        base = broker_quotes.base_row(raw)
        number = lambda key: abs(broker_quotes._number(raw.get(key)) or 0)
        if not base or str(raw.get('dt') or '') != today.replace('-', '') or not base['volume'] or not number('high_pric') or not number('low_pric'):
            continue
        out[base['code']] = {'name': base['name'], 'price': base['price'], 'chg': base['changeRate'] / 100, 'amount': number('trde_prica') * 1e6,
                             'high': number('high_pric'), 'low': number('low_pric')}
    return out


def build_item(pick, row, theme, bars, today, at):
    text = '%s 업종 평균이 시장보다 +%.1f%%p · %d거래일 만에 다시 강함 · 업종 안 상승률 %d위 · %s' % (
        pick['sector'], theme['excessPct'], theme['lastStrongDaysAgo'], pick['rank'], ' · '.join(pick['why']))
    info = {'key': KEY, 'group': KEY, 'label': '순환매 저녁 눌림', 'horizon': '최대 5거래일', 'note': NOTE}
    reasons = [NOTE, text, HORIZON_NOTE]
    detail = {'status': 'SHAPE_PROMOTED', 'shapeLabel': info['label'], 'observationOnly': True, 'orderAuthorized': False,
              'selectionVersion': 'shape-selection-v1', 'strategyVersion': RULE_VERSION, 'listKind': 'primary', 'edgeOnly': False,
              'promotedEdge': True, 'stage': 'trigger', 'horizonNote': HORIZON_NOTE, 'edgeSignals': [info],
              'signal': {'date': today, 'price': row['price']}, 'score': 90 - min(pick['rank'], 9), 'reasons': reasons,
              'interpretation': info['label'] + ' · 관찰 후보(관찰 전용, 주문 신호 아님)', 'exitPlan': EXIT, 'scanned_at': at,
              KEY: dict(theme, sector=pick['sector'], rank=pick['rank'], limitPct=-DIP * 100)}
    chart = [{'date': b[0], 'close': b[1]} for b in bars[-19:]] + [{'date': today, 'close': row['price']}]
    return {'code': pick['code'], 'name': row['name'], 'price': row['price'], 'changeRate': round(row['chg'] * 100, 2), 'date': today,
            'score': detail['score'], 'edgeRank': 0, 'reasons': reasons, 'interpretation': detail['interpretation'], 'patternDetail': detail,
            'miniChart': chart, 'scannedAt': at, 'lastObservedAt': at, 'dataAsOf': today}


def scan(conn, now, fetch=None, allowed=None, sectors=None, flows=None):
    import broker_quotes
    today = now.strftime('%Y-%m-%d')
    if allowed is None:
        allowed = {c for c in broker_quotes.listed_stocks() if c.endswith('0')}   # 끝자리 0 = 보통주
    if not allowed:
        raise RuntimeError('상장 종목 목록 없음')
    dates, closes, value = load_history(conn, today)
    codes = universe(value, allowed)
    sectors = sectors or sector_map()
    rows = quote_rows((fetch or broker_quotes._raw)(codes), today)
    if len(rows) < len(codes) * MIN_COVERAGE:
        raise RuntimeError('시세 부족: %d/%d' % (len(rows), len(codes)))
    for code, row in rows.items():
        if row['amount'] >= MIN_AMOUNT and row['chg'] >= min(MIN_CHG, DIP_NEAR_CHG):   # 저녁 눌림의 1년 고점 조건은 +2%부터
            found = conn.execute('SELECT MAX(high) FROM (SELECT high FROM daily_prices WHERE code=? AND date<? ORDER BY date DESC LIMIT 250)', (code, today)).fetchone()
            row['high250'] = found[0] if found else None
    picks, themes, market = select(rows, past_changes(closes, codes, len(dates)), sectors)
    at = now.astimezone(timezone.utc).isoformat()
    items = [build_item(p, rows[p['code']], themes[p['sector']],
                        [(d, c) for d, c in zip(dates, closes.get(p['code']) or []) if c], today, at) for p in picks]
    dip_picks = select_dip(rows, market)
    changes = {code: row['chg'] for code, row in rows.items()}
    excess = sector_excess(changes, sectors)
    flow = (flows or investor_flows)([p['code'] for p in dip_picks], today) if dip_picks else {}
    dip = [build_dip_item(p, rows[p['code']], [(d, c) for d, c in zip(dates, closes.get(p['code']) or []) if c], today, at, sectors.get(p['code']),
                          theme_of(p['code'], sectors, excess, changes), flow.get(p['code']))
           for p in dip_picks]
    return {'version': RULE_VERSION, 'status': 'ok', 'orderAuthorized': False, 'dataDate': today, 'scannedAt': at, 'items': items,
            'themes': [dict(v, sector=k) for k, v in sorted(themes.items(), key=lambda kv: -kv[1]['excessPct'])],
            'marketPct': round(market * 100, 2), 'marketBlocked': market <= MARKET_FLOOR,
            'coverage': {'universe': len(codes), 'quoted': len(rows), 'previousDate': dates[-1]},
            'dip': {'version': DIP_VERSION, 'status': 'ok', 'orderAuthorized': False, 'items': dip, 'marketBlocked': market <= MARKET_FLOOR}}


def load(path=None):
    import json
    try:
        with open(path or PATH, encoding='utf-8') as f:
            data = json.load(f)
    except (OSError, ValueError):
        return None
    return data if data.get('version') == RULE_VERSION and data.get('status') == 'ok' else None


def refresh_due(now=None):
    """기존 예열 스레드가 주기적으로 부른다. 거래일 15:32~15:58에 오늘 결과가 없을 때만 한 번 계산한다. 새로 저장했으면 True."""
    import market_calendar
    now = now or datetime.now(KST)
    if not WINDOW[0] <= (now.hour, now.minute) <= WINDOW[1] or not market_calendar.is_kr_trading_day(now):
        return False
    with _lock:
        if (load() or {}).get('dataDate') == now.strftime('%Y-%m-%d'):
            return False
        if _last_try[0] and (now - _last_try[0]).total_seconds() < RETRY_SEC:
            return False
        _last_try[0] = now
        import broker_quotes
        import db_schema
        if not broker_quotes.available():
            raise RuntimeError('키움 시세 사용 불가')
        conn = db_schema.get_conn()
        try:
            snapshot = scan(conn, now)
        finally:
            conn.close()
        snapshot_io.atomic_json(PATH, snapshot)
        LOGGER.info('순환매 저녁 눌림: 업종 %d · 종목 %d · 저녁 눌림 %d', len(snapshot['themes']), len(snapshot['items']), len((snapshot.get('dip') or {}).get('items') or []))
        return True
