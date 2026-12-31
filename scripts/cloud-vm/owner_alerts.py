"""운영자 본인용 텔레그램 알림 문구(2026-12-31 사용자 지시, 2027-01-01 구현).

이 서버는 문구만 만들고 텔레그램에는 접속하지 않는다. 봇 토큰은 Google VM에만 있으며, 봇이 서명한 조회(GET /owner-alerts)로
목록을 받아 보낸다. 같은 key는 봇 대기열이 한 번만 받는다. 새 상시 프로세스는 없고 봇이 부를 때만 뒤에서 한 번 계산한다.
보유 종목이 들어 있으므로 응답·상태 파일은 공개하지 않는다(관리자·서명 전용, .gitignore). 주문과는 연결하지 않는다.

  morning  거래일 08:00      직전 거래일 검색기 전체 현황 + 내 종목 오늘 일정
  holiday  휴장일 08:00      해외 증시·환율·유가, 주요 뉴스, 내 종목 다가오는 일정(2027-01-01 사용자 지시)
  yes      그때그때          검색기 조건에 새로 든 종목(장 마감 직후 저녁 검색기, 밤 전체 스캔)
  report   거래일 20:10      시장·거래대금 + 검색기 + 매매 + 내 종목
  move     08:00~20:00       내 종목 당일 등락률 5% 단위
  news     07:00~22:00       내 종목 뉴스·공시 제목(링크). 휴장일에도 보낸다. 장중 15분, 휴장일 30분, 그 밖 1시간마다 한 메시지로
  flow     09:30~16:00       내 종목 외국인+기관 순매수가 플러스에서 마이너스로 바뀐 때
  market   09:00~15:30       코스피 하락일 판정(하루 한 번)
  channel  09:00~15:30       하락 채널 돌파 대기 종목이 장중에 돌파 가격을 넘은 때(종목당 하루 한 번)
"""
import html
import json
import logging
import os
import subprocess
import threading
from datetime import datetime, timedelta, timezone

import market_clock
from snapshot_io import atomic_json

KST = timezone(timedelta(hours=9))
LOGGER = logging.getLogger('owner_alerts')
HERE = os.path.dirname(os.path.abspath(__file__))
PATH = os.path.join(HERE, 'owner_alerts_state.json')
SCAN_PATH = os.path.join(HERE, 'daily_scan_cache.json')
VERSION = 1
KEEP_SEC = 12 * 3600          # 봇이 잠시 꺼져 있어도 이 시간 안의 알림은 받는다
MOVE_STEP = 5
FLOW_CONFIRM = 2              # 잠정 집계가 한 번 튄 것으로 알리지 않는다
FLOW_MAX_PER_DAY = 2
CHANNEL_CONFIRM = 2           # 한 번 스친 가격으로 알리지 않는다
CHANNEL_PER_MESSAGE = 10
NEWS_PER_MESSAGE = 3
TURNOVER_REF = {'KOSPI': 150000, 'KOSDAQ': 60000}   # 억원. js/investor-flow.js TURNOVER_REF와 같은 값
# 화면에 보이는 검색기만(js/pattern-scan.js SCANNER_GROUPS + data/scanner-validation.js adopted). 사용자가 지운 검색기는 넣지 않는다.
SCANNERS = (('sectorRebound', '업종 급락 반등'), ('oversoldRebound', '낙폭과대 반등'), ('themeRotation', '순환매 저녁 눌림'),
            ('eveningDip', '저녁 눌림 종가배팅'), ('summitRest', '정상 앞 숨고르기'),
            ('channelBreakout', '하락 채널 돌파'), ('fanLeader', '부챗살 주도주'), ('bottomTurn', '바닥 반전'))
WORLD = (('SP500_INDEX', 'S&P500'), ('NASDAQ_INDEX', '나스닥'), ('DOW_INDEX', '다우'), ('SOX', '반도체지수'))
PRICES = (('USDKRW', '원/달러', '{:,.1f}원'), ('WTI', '국제유가(WTI)', '{:,.2f}달러'), ('BTC', '비트코인', '{:,.0f}원'))
MARKET_WORDS = ('증시', '코스피', '코스닥', '금리', '환율', '달러', '유가', '관세', '반도체', '연준', '물가', '수출', 'GDP', '고용', '나스닥', 'S&P')
EVENING = ('themeRotation', 'eveningDip')
EVERY = {'quotes': 60, 'flow': 300, 'news': 900, 'scan': 60, 'market': 60, 'channel': 50}

_run_lock = threading.Lock()
_state_lock = threading.Lock()


# ---- 표시 조각 ----
def esc(value):
    return html.escape('' if value is None else str(value), quote=True)


def pct(value):
    return '-' if value is None else ('%+.2f%%' % value).replace('-', '−')


def tone(value):
    return '⚪' if not value else '🔴' if value > 0 else '🔵'


def eok(value):
    """억원 부호 표시."""
    return '-' if value is None else '{:+,.0f}억'.format(value).replace('-', '−')


def jo(value):
    return '-' if value is None else '%.1f조' % (value / 10000)


def won(value):
    return '-' if value is None else '{:,.0f}원'.format(value)


def head(icon, title):
    return '%s <b>%s</b>' % (icon, esc(title))


def stock(row):
    return '<b>%s</b>' % esc(row.get('name') or row.get('code'))


def day_label(day):
    d = datetime.strptime(day, '%Y-%m-%d')
    return '%d/%d(%s)' % (d.month, d.day, '월화수목금토일'[d.weekday()])


def link(item):
    url, title = str(item.get('link') or ''), esc(item.get('title'))
    return '<a href="%s">%s</a>' % (esc(url), title) if url.startswith(('https://', 'http://')) else title


# ---- 상태 ----
def load(path=None):
    try:
        with open(path or PATH, encoding='utf-8') as f:
            data = json.load(f)
        if data.get('version') == VERSION:
            return data
    except (OSError, ValueError):
        pass
    return {'version': VERSION, 'alerts': [], 'last': {}, 'day': None, 'moves': {}, 'flow': {}, 'news': {}, 'scan': {}, 'once': {}}


def roll(state, now):
    """날짜가 바뀌면 하루짜리 기록만 비운다."""
    today = now.strftime('%Y-%m-%d')
    if state.get('day') != today:
        state.update(day=today, moves={}, flow={}, channel={})
        state['once'] = {k: v for k, v in state['once'].items() if v >= (now - timedelta(days=10)).strftime('%Y-%m-%d')}
    cut = now.timestamp() - KEEP_SEC
    state['alerts'] = [a for a in state['alerts'] if a['at'] >= cut]


def push(state, now, key, text, category='general', level='info'):
    if any(a['key'] == key for a in state['alerts']):
        return False
    state['alerts'].append({'key': key, 'text': text, 'category': category, 'level': level, 'at': round(now.timestamp(), 1)})
    return True


def due(state, name, now, every=None):
    if now.timestamp() - state['last'].get(name, 0) < (every or EVERY[name]):
        return False
    state['last'][name] = now.timestamp()
    return True


# ---- 자료 ----
def holdings(control):
    """자동매매 계좌와 조회용 추가 계좌의 보유 종목을 코드로 합친다. 계좌 이름·번호는 쓰지 않는다."""
    snap = (control or {}).get('snapshot') or {}
    out = {}
    for account in [snap.get('account')] + list(snap.get('accounts') or []):
        for row in (account or {}).get('holdings') or []:
            code, qty = str(row.get('code') or ''), row.get('qty') or 0
            if not code or qty <= 0:
                continue
            seen = out.setdefault(code, {'code': code, 'name': row.get('name'), 'qty': 0, 'cost': 0, 'known': True})
            seen['qty'] += qty
            seen['name'] = seen['name'] or row.get('name')
            if row.get('avg'):
                seen['cost'] += qty * row['avg']
            else:
                seen['known'] = False
    for row in out.values():
        row['avg'] = row['cost'] / row['qty'] if row['known'] and row['cost'] else None
    return out


def quotes(codes, today, fetch=None):
    """{코드: {'price','chg'}}. 오늘 체결된 값만 쓴다(개장 전 전일 등락률로 알리지 않는다)."""
    import broker_quotes
    out = {}
    for raw in (fetch or broker_quotes._raw)(list(codes)):
        code = str(raw.get('stk_cd') or '').split('_')[0]
        price, chg = broker_quotes._number(raw.get('cur_prc')), broker_quotes._number(raw.get('flu_rt'))
        if code and price and chg is not None and raw.get('dt') == today.replace('-', ''):
            out[code] = {'price': abs(price), 'chg': chg}
    return out


def scan_groups(cache, evening):
    """{검색기: 종목 목록}, 야간 스캔 기준일, 저녁 검색기 기준일. 자료가 없는 검색기는 None(0건과 구분)."""
    shape = (cache or {}).get('shapeSelection') or {}
    groups = shape.get('groups') or {}
    out = {}
    for key, _label in SCANNERS:
        if key == 'themeRotation':
            rows = (evening or {}).get('items')
        elif key == 'eveningDip':
            rows = ((evening or {}).get('dip') or {}).get('items')
        else:
            rows = groups.get(key)
        if key == 'sectorRebound' and rows is not None:     # 급락 전환은 업종 급락 반등에 합쳐졌다
            have = {r.get('code') for r in rows}
            rows = list(rows) + [r for r in groups.get('sectorTurn') or [] if r.get('code') not in have]
        out[key] = rows
    return out, shape.get('dataDate'), (evening or {}).get('dataDate')


def names(rows, limit=15):
    text = [('일품 ' if r.get('prime') else '') + stock(r) + ' ' + pct(r.get('changeRate')) for r in rows[:limit]]
    return ', '.join(text) + (' 외 %d종목' % (len(rows) - limit) if len(rows) > limit else '')


def scan_lines(groups, keys=None):
    lines, empty, missing = [], [], []
    for key, label in SCANNERS:
        if keys and key not in keys:
            continue
        rows = groups.get(key)
        if rows is None:
            missing.append(label)
        elif rows:
            lines.append('▪ <b>%s</b> %d종목\n%s' % (label, len(rows), names(rows)))
        else:
            empty.append(label)
    if empty:
        lines.append('▫ 없음: ' + ', '.join(empty))
    if missing:
        lines.append('▫ 자료 없음: ' + ', '.join(missing))
    return lines


# ---- 1) 08:00 ----
def morning(state, now, held, groups, scan_date, evening_date, events):
    prev = market_clock.prev_kr_trading_day(now.date()).isoformat()
    lines = [head('☀️', '전날 검색기 현황 · %s' % day_label(prev)), '']
    night = scan_date == prev
    fresh = {k: (rows if (evening_date if k in EVENING else scan_date) == prev else None) for k, rows in groups.items()}
    if not night:
        lines += ['⚠️ 전날 밤 전체 스캔이 끝나지 않았습니다(마지막 완료 %s).' % (esc(scan_date) or '확인 불가'), '']
    lines += scan_lines(fresh)
    mine = [(label, r) for key, label in SCANNERS for r in fresh.get(key) or [] if r.get('code') in held]
    if mine:
        lines += ['', '<b>내 종목이 든 검색기</b>'] + ['▪ %s · %s' % (stock(r), label) for label, r in mine]
    if events:
        lines += ['', '<b>내 종목 오늘 일정</b>'] + ['▪ ' + esc(t) for t in events]
    push(state, now, 'owner:morning:' + now.strftime('%Y-%m-%d'), '\n'.join(lines))


def today_events(rows, held, today):
    out = []
    for e in rows or []:
        if (e.get('kstDate') or e.get('start')) == today and str(e.get('symbol') or '') in held and e.get('status') != 'reported':
            out.append(str(e.get('title') or '').lstrip('$'))
    return out[:10]


# ---- 1-2) 휴장일 08:00 ----
def _age_hours(row, now):
    try:
        at = datetime.fromisoformat(str(row.get('source_at') or row.get('updated_at')).replace('Z', '+00:00'))
    except ValueError:
        return None
    return (now - (at if at.tzinfo else at.replace(tzinfo=timezone.utc))).total_seconds() / 3600


def holiday(state, now, held, prices, items, events):
    """국내 장이 쉬는 날에도 볼 만한 것만 보낸다. 하루 넘은 값(일요일의 금요일 종가 등)은 넣지 않는다."""
    rows = {r.get('symbol'): r for r in prices or [] if r.get('price') is not None and 0 <= (_age_hours(r, now) or 99) <= 24}
    upcoming = market_clock.next_kr_trading_day(now.date()).isoformat()
    lines = [head('🌿', '휴장일 소식 · %s' % day_label(state['day'])), '다음 거래일 %s' % day_label(upcoming)]
    world = ['%s %s %s (%s)' % (tone(rows[k].get('change_rate')), esc(label), '{:,.2f}'.format(rows[k]['price']), pct(rows[k].get('change_rate')))
             for k, label in WORLD if k in rows]
    money = ['▪ %s %s (%s)' % (label, form.format(rows[k]['price']), pct(rows[k].get('change_rate'))) for k, label, form in PRICES if k in rows]
    if world:
        lines += ['', '<b>미국 증시</b>'] + world
    if money:
        lines += ['', '<b>환율·유가·코인</b>'] + money
    titles = [link(i) for i in items or [] if any(w in str(i.get('title') or '') for w in MARKET_WORDS)][:5]
    if titles:
        lines += ['', '<b>주요 뉴스</b>'] + ['▪ ' + t for t in titles]
    if events:
        lines += ['', '<b>내 종목 다가오는 일정</b>'] + ['▪ ' + esc(t) for t in events]
    push(state, now, 'owner:holiday:' + state['day'], '\n'.join(lines))


def coming_events(rows, held, now, days=7):
    last = (now + timedelta(days=days)).strftime('%Y-%m-%d')
    found = {}
    for e in rows or []:
        day = e.get('kstDate') or e.get('start') or ''
        if now.strftime('%Y-%m-%d') <= day <= last and str(e.get('symbol') or '') in held and e.get('status') != 'reported':
            found['%s %s' % (day_label(day), str(e.get('title') or '').lstrip('$'))] = day
    return sorted(found, key=found.get)[:10]


# ---- 2) 조건 충족 ----
def newly_caught(state, now, groups, scan_date, evening_date):
    """직전 기록에 없던 종목만 알린다. 처음 보는 날은 기준만 잡는다(예전 결과를 새것처럼 보내지 않는다)."""
    for slot, date, keys in (('night', scan_date, [k for k, _ in SCANNERS if k not in EVENING]), ('evening', evening_date, EVENING)):
        if not date:
            continue
        old = state['scan'].get(slot)
        if old and old['date'] >= date:
            continue
        now_codes = {k: [r['code'] for r in groups.get(k) or [] if r.get('code')] for k in keys}
        state['scan'][slot] = {'date': date, 'codes': now_codes}
        if not old or date != now.strftime('%Y-%m-%d'):
            continue
        new = {k: [r for r in groups.get(k) or [] if r.get('code') not in old['codes'].get(k, [])] for k in keys}
        lines = ['▪ <b>%s</b> %s' % (label, names(new[key])) for key, label in SCANNERS if new.get(key)]
        if lines:
            push(state, now, 'owner:yes:%s:%s' % (slot, date), '\n'.join([head('✅', '검색기 조건 충족 · 새로 잡힌 종목'), ''] + lines))


# ---- 3) 20:10 ----
def market_lines(today, history):
    out = []
    for key, label in (('KOSPI', '코스피'), ('KOSDAQ', '코스닥')):
        rows = (history.get(key) or {}).get('rows') or []
        if len(rows) < 2 or rows[-1]['date'] != today:
            out.append('▪ %s 오늘 자료 없음' % label)
            continue
        last, prev = rows[-1], rows[-2]
        chg = (last['indexClose'] / prev['indexClose'] - 1) * 100 if last.get('indexClose') and prev.get('indexClose') else None
        out.append('%s <b>%s</b> %s (%s)' % (tone(chg), label, '-' if last.get('indexClose') is None else '{:,.2f}'.format(last['indexClose']), pct(chg)))
        past = [r['turnover'] for r in rows[:-1] if r.get('turnover')][-20:]
        amount = last.get('turnover')
        if amount:
            compare = ' · 20일 평균의 %.0f%%' % (amount / (sum(past) / len(past)) * 100) if len(past) == 20 else ''
            side = '이상' if amount >= TURNOVER_REF[key] else '미만'
            out.append('   거래대금 %s(기준 %s %s)%s' % (jo(amount), jo(TURNOVER_REF[key]).replace('.0', ''), side, compare))
        out.append('   외국인 %s · 기관 %s · 개인 %s' % tuple(eok(last.get(k)) for k in ('foreign', 'institution', 'individual')))
    return out


def trade_lines(control, today, now):
    snap, activity = (control or {}).get('snapshot') or {}, (control or {}).get('activity') or {}
    try:
        age = (now - datetime.fromisoformat(snap.get('receivedAt'))).total_seconds()
    except (TypeError, ValueError):
        age = None
    if age is None or age > 1800:
        return ['▪ 매매 서버 자료를 받지 못했습니다(확인 불가).']
    out = []
    rows = [o for o in activity.get('orders') or [] if str(o.get('ts') or '')[:10] == today]
    for side, label in (('BUY', '매수'), ('SELL', '매도')):
        mine = [o for o in rows if o.get('side') == side]
        if mine:
            out.append('▪ %s 주문 %d건: ' % (label, len(mine)) + ', '.join('%s %s주' % (stock(o), o.get('qty')) for o in mine[:10]))
    bots = [o for o in activity.get('botOrders') or [] if str(o.get('ts') or '')[:10] == today]
    if bots:
        out.append('▪ 손절·익절 봇 주문 %d건: ' % len(bots) + ', '.join(stock(o) for o in bots[:10]))
    if not out:
        out.append('▪ 오늘 주문 없음')
    realized = [a.get('realized') for a in [snap.get('account')] + list(snap.get('accounts') or []) if a and a.get('realized') is not None]
    if realized:
        out.append('▪ 오늘 실현손익 %s원' % '{:+,.0f}'.format(sum(realized)).replace('-', '−'))
    if (snap.get('flags') or {}).get('manualStop'):
        out.append('▪ 자동매매는 직접 중지한 상태입니다.')
    return out


def holding_lines(held, prices):
    out = []
    for code, row in sorted(held.items(), key=lambda kv: -((prices.get(kv[0]) or {}).get('chg') or -999)):
        q = prices.get(code)
        if not q:
            out.append('⚪ %s 오늘 시세 없음' % stock(row))
            continue
        gain = ' · 평가 ' + pct((q['price'] / row['avg'] - 1) * 100) if row.get('avg') else ''
        out.append('%s %s %s (%s)%s' % (tone(q['chg']), stock(row), won(q['price']), pct(q['chg']), gain))
    return out or ['▪ 보유 종목 없음']


def report(state, now, held, prices, groups, evening_date, history, control):
    today = now.strftime('%Y-%m-%d')
    evening = {k: (groups.get(k) if evening_date == today else None) for k in EVENING}
    lines = [head('📒', '오늘의 리포트 · %s' % day_label(today)), '', '<b>시장</b>'] + market_lines(today, history)
    lines += ['', '<b>검색기</b>(장 마감 직후 계산분)'] + scan_lines(evening, EVENING)
    lines += ['<i>나머지 검색기는 지금 밤 스캔 중입니다. 새로 잡히면 바로, 전체는 다음 거래일 08:00에 보냅니다.</i>']
    lines += ['', '<b>매매</b>'] + trade_lines(control, today, now)
    lines += ['', '<b>내 종목</b>'] + holding_lines(held, prices)
    push(state, now, 'owner:report:' + today, '\n'.join(lines))


# ---- 4) 5% 단위 ----
def moves(state, now, held, prices):
    for code, q in prices.items():
        if code not in held:
            continue
        step = int(abs(q['chg']) + 1e-9) // MOVE_STEP * MOVE_STEP
        side = 'up' if q['chg'] > 0 else 'down'
        mark = state['moves'].setdefault(code, {'up': 0, 'down': 0})
        if step <= mark[side]:
            continue
        mark[side] = step
        row = held[code]
        gain = '\n평가 %s' % pct((q['price'] / row['avg'] - 1) * 100) if row.get('avg') else ''
        text = '%s %s <b>%s%d%%</b> %s\n지금 %s (%s)%s' % ('🔺' if side == 'up' else '🔻', stock(row), '+' if side == 'up' else '−', step,
                                                         '돌파' if side == 'up' else '이탈', won(q['price']), pct(q['chg']), gain)
        push(state, now, 'owner:move:%s:%s:%s%d' % (state['day'], code, side, step), text, level='warn' if side == 'down' else 'info')


# ---- 5) 뉴스·공시 ----
def news(state, now, held, fetch_news, fetch_disclosures):
    """처음 보유한 종목은 그 시각 뒤에 나온 것만 보낸다. 같은 이야기는 언론사가 달라도 한 번만 보낸다."""
    import domestic_news as dn
    stamp = now.timestamp()
    state['news'] = {c: v for c, v in state['news'].items() if c in held}
    blocks = []         # 한 번에 나온 것은 종목이 여럿이어도 메시지 하나로 묶는다
    try:
        filings = fetch_disclosures(list(held), {c: r['name'] for c, r in held.items()})
    except Exception:  # noqa: BLE001 - 공시 조회 실패가 뉴스까지 막지 않게 한다
        LOGGER.warning('보유 종목 공시 조회 실패')
        filings = []
    for code, row in held.items():
        book = state['news'].setdefault(code, {'since': stamp, 'sent': []})
        book['sent'] = [s for s in book['sent'] if stamp - s[1] < 36 * 3600]
        try:
            items = [i for i in fetch_news(code, row['name']) if i.get('kind') == 'news' and i.get('relevance') == 'direct']
        except Exception:  # noqa: BLE001
            LOGGER.warning('보유 종목 뉴스 조회 실패')
            items = []
        picked = []
        for item in items + [f for f in filings if str(f.get('stockCode') or '') == code]:
            filing = item.get('kind') == 'disclosure'
            shape = dn._title_shape(item)
            if any(dn._same_title(shape, tuple(s[0])) for s in book['sent']):
                continue
            at = dn._parse_pub_date(item.get('pubDate'))
            at = at.timestamp() if hasattr(at, 'timestamp') else float(at or 0)
            if filing:      # 공시는 접수 날짜만 있을 때가 많아 오늘 것인지로 가린다. 첫 조회에서는 기준만 잡는다.
                fresh = dn._date_key(item.get('pubDate')) == now.strftime('%Y%m%d') and book.get('filings')
            else:
                fresh = book['since'] <= at <= stamp + 600 and stamp - at < 12 * 3600
            book['sent'].append([list(shape), stamp])
            if fresh:
                picked.append(('📄 공시 ' if filing else '') + link(item))
        book['filings'] = True
        if picked:
            more = '\n외 %d건' % (len(picked) - NEWS_PER_MESSAGE) if len(picked) > NEWS_PER_MESSAGE else ''
            blocks.append('📰 %s\n' % stock(row) + '\n'.join('▪ ' + p for p in picked[:NEWS_PER_MESSAGE]) + more)
    if blocks:
        push(state, now, 'owner:news:%d' % int(stamp), '\n\n'.join(blocks))


# ---- 6) 순매수 전환 ----
def flows(state, now, held, prices, rows):
    for code, flow in rows.items():
        price = (prices.get(code) or {}).get('price')
        if code not in held or not price:
            continue
        total = flow['foreignNet'] + flow['instNet']
        mark = state['flow'].setdefault(code, {'plus': False, 'minus': 0, 'sent': 0})
        if total > 0:
            mark.update(plus=True, minus=0)
            continue
        if total == 0 or not mark['plus']:
            continue
        mark['minus'] += 1
        if mark['minus'] < FLOW_CONFIRM:
            continue
        mark.update(plus=False, minus=0, sent=mark['sent'] + 1)
        if mark['sent'] > FLOW_MAX_PER_DAY:
            continue
        amount = [v * price / 1e8 for v in (total, flow['foreignNet'], flow['instNet'])]
        push(state, now, 'owner:flow:%s:%s:%d' % (state['day'], code, mark['sent']),
             '🔄 %s 순매수가 <b>+ → −</b> 로 바뀌었습니다\n외국인+기관 약 %s\n외국인 약 %s · 기관 약 %s\n<i>장중 잠정 집계(수량×현재가)라 마감 뒤 바뀔 수 있습니다.</i>'
             % ((stock(held[code]),) + tuple(eok(v) for v in amount)), level='warn')


# ---- 7) 하락일 ----
def weak_market(state, now, day_info):
    if day_info and day_info.get('status') == 'ok' and day_info.get('weakDay') is True:
        key = 'owner:weak:' + state['day']
        if key not in state['once']:
            state['once'][key] = state['day']
            push(state, now, key, '⚠️ <b>오늘은 하락일입니다</b>\n코스피 %s(하락일 기준 %s)\n새로 사는 것은 쉬어 가는 날로 봅니다.'
                 % (pct(day_info.get('changePct')), pct(day_info.get('thresholdPct'))), level='warn')


# ---- 8) 하락 채널 장중 돌파 ----
def channel_quotes(codes, now, fetch=None):
    """{코드: {'price','chg','day'}}. 정규장에 오늘 체결이 있고 시가·고가·저가를 모두 받은 종목만."""
    import broker_quotes
    out = {}
    for raw in (fetch or broker_quotes._raw)(list(codes)):
        code = str(raw.get('stk_cd') or '').split('_')[0]
        price, day = abs(broker_quotes._number(raw.get('cur_prc')) or 0), broker_quotes.regular_day(raw, now)
        if code and price and day:
            out[code] = {'price': price, 'chg': broker_quotes._number(raw.get('flu_rt')),
                         'day': {'close': price, 'open': day['dayOpen'], 'high': day['dayHigh'], 'low': day['dayLow']}}
    return out


def channel_states(pairs):
    """화면·밤 스캔과 같은 판정식(js/auto-wave.js channelTrigger)을 node로 부른다."""
    repo = HERE if os.path.isdir(os.path.join(HERE, 'js')) else os.path.dirname(os.path.dirname(HERE))
    done = subprocess.run(['node', os.path.join(repo, 'scripts', 'cloud-vm', 'channel_trigger.js')], input=json.dumps(pairs),
                          capture_output=True, text=True, encoding='utf-8', timeout=20, check=True)
    return json.loads(done.stdout)


def channel_breakouts(state, now, waits, got, judge=channel_states):
    """대기 종목이 두 번 이어서 돌파로 판정되면 알린다. 종목당 하루 한 번, 같은 때 나온 것은 한 메시지로 묶는다."""
    book = state.setdefault('channel', {})
    # 아직 돌파 가격 아래인 종목은 판정식을 부를 필요가 없다. 시세가 없던 종목의 횟수는 그대로 둔다.
    near = [w for w in waits if w['code'] in got and got[w['code']]['price'] >= w['setup']['triggerPrice'] and book.get(w['code']) != 'sent']
    states = dict(zip([w['code'] for w in near], judge([{'setup': w['setup'], 'day': got[w['code']]['day']} for w in near]))) if near else {}
    new = []
    for w in waits:
        code = w['code']
        if code not in got or book.get(code) == 'sent':
            continue
        book[code] = book.get(code, 0) + 1 if states.get(code) in ('hit', 'prime') else 0
        if book[code] >= CHANNEL_CONFIRM:
            book[code] = 'sent'
            new.append(w)
    if not new:
        return
    new.sort(key=lambda w: states[w['code']] != 'prime')        # 일품(몸통 절반 이상이 윗선 위)을 먼저
    lines = ['▪ %s%s %s (%s) · 돌파 가격 %s' % ('<b>일품</b> ' if states[w['code']] == 'prime' else '', stock(w), won(got[w['code']]['price']), pct(got[w['code']]['chg']), won(w['setup']['triggerPrice']))
             for w in new[:CHANNEL_PER_MESSAGE]]
    if len(new) > CHANNEL_PER_MESSAGE:
        lines.append('외 %d종목' % (len(new) - CHANNEL_PER_MESSAGE))
    push(state, now, 'owner:channel:%s:%s' % (state['day'], now.strftime('%H%M%S')),
         '\n'.join([head('📈', '하락 채널 돌파 · 장중에 윗선을 넘은 종목'), ''] + lines
                   + ['', '<i>마감 전이라 확정이 아닙니다. 되밀리면 밤 스캔에서 빠집니다.</i>']))


# ---- 실행 ----
class Sources:
    """실제 자료 연결. 시험은 같은 이름의 대역을 넣는다."""
    def control(self):
        import autotrader_control
        return autotrader_control._load()

    def scan_cache(self):
        with open(SCAN_PATH, encoding='utf-8') as f:
            return json.load(f)

    def scan_stamp(self):
        return os.path.getmtime(SCAN_PATH)

    def evening(self):
        import theme_rotation_scan
        return theme_rotation_scan.load()

    def quotes(self, codes, today):
        return quotes(codes, today)

    def channel_quotes(self, codes, now):
        return channel_quotes(codes, now)

    def flows(self, codes, today):
        import theme_rotation_scan
        return theme_rotation_scan.investor_flows(codes, today)

    def news(self, code, name):
        import domestic_news
        return domestic_news.get_news(code, name, limit=20, item_kind='news', window_hours=24)['items']

    def disclosures(self, codes, names_by_code):
        import domestic_news
        return domestic_news.get_watchlist_disclosures(codes, days=1, names_by_code=names_by_code)

    def history(self, market):
        import investor_trend
        return investor_trend.get_history(market.lower(), days=25)

    def events(self, now):
        import earnings_calendar
        return earnings_calendar.read_month(now.year, now.month)

    def world_prices(self):
        import db_schema
        conn = db_schema.get_conn(read_only=True)
        try:
            return db_schema.load_all_future_prices(conn)
        finally:
            conn.close()

    def market_news(self):
        import domestic_news
        return domestic_news.get_news(limit=40, item_kind='news')['items']

    def market_day(self):
        import market_day
        return market_day.cached()


_scan_memo = {'stamp': None, 'cache': None}


def _scan(src):
    """수십 MB 스캔 파일은 바뀐 때만 읽고, 쓰는 부분만 들고 있는다."""
    stamp = src.scan_stamp()
    if _scan_memo['stamp'] != stamp:
        shape = src.scan_cache().get('shapeSelection') or {}
        keep = ('code', 'name', 'changeRate')
        prime = lambda r: {'prime': True} if ((r.get('patternDetail') or {}).get('channelBreakout') or {}).get('prime') else {}  # noqa: E731
        # 하락 채널 돌파의 대기 종목은 아직 조건에 든 것이 아니라 알림에서 뺀다.
        waiting = lambda r: ((r.get('patternDetail') or {}).get('channelBreakout') or {}).get('state') == 'wait'  # noqa: E731
        waits = [{'code': r['code'], 'name': r.get('name'), 'setup': {k: r['patternDetail']['channelBreakout'].get(k) for k in ('triggerPrice', 'ceilingPrice', 'topPrice')}}
                 for r in (shape.get('groups') or {}).get('channelBreakout') or [] if waiting(r)]
        waits = [w for w in waits if all(w['setup'].values())]
        groups = {k: [dict({f: r.get(f) for f in keep}, **prime(r)) for r in (shape.get('groups') or {}).get(k) or [] if not waiting(r)] if k in (shape.get('groups') or {}) else None
                  for k in [s for s, _ in SCANNERS if s not in EVENING] + ['sectorTurn']}
        _scan_memo.update(stamp=stamp, cache={'shapeSelection': {'dataDate': shape.get('dataDate'), 'groups': groups, 'channelWaits': waits}})
    return _scan_memo['cache']


def step(state, now, src):
    """한 번 돈다. 한 항목의 실패가 다른 항목을 막지 않는다."""
    roll(state, now)
    hm, today = now.hour * 60 + now.minute, state['day']
    trading = market_clock.is_kr_trading_day(now)
    control = src.control()
    held = holdings(control)
    prices = {}

    def guard(name, fn):
        try:
            fn()
        except Exception as exc:  # noqa: BLE001
            LOGGER.warning('알림 %s 계산 실패: %s', name, type(exc).__name__)

    def once(key, fn):
        """성공했을 때만 오늘 몫을 끝낸 것으로 적는다(실패하면 다음 조회에서 다시)."""
        if key not in state['once']:
            fn()
            state['once'][key] = today

    def scan_step():
        groups, scan_date, evening_date = scan_groups(_scan(src), src.evening())
        if due(state, 'scan', now):
            newly_caught(state, now, groups, scan_date, evening_date)
        if trading and 480 <= hm < 540:
            once('morning:' + today, lambda: morning(state, now, held, groups, scan_date, evening_date, today_events(src.events(now), held, today)))
        if trading and 1210 <= hm < 1320:
            def send():
                got = src.quotes(list(held), today) if held else {}
                report(state, now, held, got, groups, evening_date, {m: src.history(m) for m in TURNOVER_REF}, control)
            once('report:' + today, send)

    def holiday_step():
        if trading or not 480 <= hm < 600:
            return

        def send():
            later = now + timedelta(days=7)
            rows = list(src.events(now)) + (list(src.events(later)) if later.month != now.month else [])
            holiday(state, now, held, src.world_prices(), src.market_news(), coming_events(rows, held, now))
        once('holiday:' + today, send)

    def quote_step():
        if trading and held and 480 <= hm < 1200 and due(state, 'quotes', now):
            prices.update(src.quotes(list(held), today))
            moves(state, now, held, prices)

    def flow_step():
        if trading and held and 570 <= hm < 960 and due(state, 'flow', now):
            got = prices or src.quotes(list(held), today)
            flows(state, now, held, got, src.flows(list(held), today))

    def news_step():
        # 보유 종목 기사는 평일 하루 100건 안팎(2026-12-30 실측)이라 장중 15분, 그 밖에는 1시간마다 묶어 보낸다.
        every = 1800 if not trading else EVERY['news'] if 540 <= hm < 930 else 3600
        if held and 420 <= hm < 1320 and due(state, 'news', now, every):
            news(state, now, held, src.news, src.disclosures)

    def market_step():
        if trading and 540 <= hm < 930 and due(state, 'market', now):
            weak_market(state, now, src.market_day())

    def channel_step():
        if not (trading and 540 <= hm < 930 and due(state, 'channel', now)):
            return
        shape = _scan(src)['shapeSelection']
        # 돌파 가격은 직전 거래일 일봉으로 정한 값이라 스캔이 밀린 날에는 알리지 않는다.
        if shape['channelWaits'] and shape['dataDate'] == market_clock.prev_kr_trading_day(now.date()).isoformat():
            channel_breakouts(state, now, shape['channelWaits'], src.channel_quotes([w['code'] for w in shape['channelWaits']], now))

    for name, fn in (('scan', scan_step), ('holiday', holiday_step), ('quotes', quote_step), ('flow', flow_step), ('news', news_step), ('market', market_step), ('channel', channel_step)):
        guard(name, fn)
    return state


def run_once(now=None, src=None, path=None):
    now = now or datetime.now(KST)
    with _state_lock:
        state = step(load(path), now, src or Sources())
        atomic_json(path or PATH, state)
        return state


def snapshot(now=None, path=None):
    """봇이 받을 목록. 계산은 뒤에서 한 번만 돌리고, 지금까지 만들어진 것을 바로 돌려준다."""
    now = now or datetime.now(KST)
    if _run_lock.acquire(blocking=False):
        def work():
            try:
                run_once()
            except Exception:  # noqa: BLE001
                LOGGER.exception('운영자 알림 계산 실패')
            finally:
                _run_lock.release()
        try:
            threading.Thread(target=work, name='owner-alerts', daemon=True).start()
        except RuntimeError:
            _run_lock.release()
    cut = now.timestamp() - KEEP_SEC
    return {'version': VERSION, 'checkedAt': now.isoformat(timespec='seconds'), 'alerts': [a for a in load(path)['alerts'] if a['at'] >= cut]}
