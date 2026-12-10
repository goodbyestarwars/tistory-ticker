# -*- coding: utf-8 -*-
"""KIS/키움 실시간 체결 WebSocket을 브라우저 관심종목 화면으로 안전하게 중계한다.

브라우저에는 키움 Access Token을 절대 전달하지 않는다. 각 브라우저 연결은 자신이 요청한
최대 50종목만 구독한다. KIS 경로는 2026-09-14부터 브라우저 연결마다 KIS 세션을 새로 열지
않고 프로세스 공용 허브(kis_ws_hub.py)에 구독만 한다 - 연결마다 세션을 열던 구조에서 같은
앱키의 다른 세션과 충돌해 체결이 0건 들어왔다. 키움 폴백 경로는 예전 그대로다.
"""

import asyncio
import json
import logging
import os
import re

import kiwoom_client
import kis_client
import kis_ws_hub
import kiwoom_ws_hub
import toss_ws_hub
import rest_quote_fallback
import us_stocks

logger = logging.getLogger(__name__)

KIWOOM_WS_URL = 'wss://api.kiwoom.com:10000/api/dostk/websocket'
KIS_WS_URL = kis_client.WS_URL
_CODE_RE = re.compile(r'^[0-9A-Z]{6}$')
_MAX_CODES = 50
# 한 브라우저 연결이 요청할 수 있는 종목 수. KIS 허브 실시간 등록은 앞의 _MAX_CODES개까지만 하고
# 나머지는 REST 통합 시세 폴백으로 "지연" 갱신한다. 2026-09-14 라이브: 국내 주요종목 카드가
# 250종목을 여는데 여기서 50개로 잘려, 나머지 200종목은 소켓이 열린 동안 아무 갱신도 없었다.
MAX_REQUEST_CODES = 400
# 허브 쪽 상태를 브라우저에 알리는 주기. 틱이 없는 동안에만 보낸다(화면이 "지연"을 판단할 근거).
_RELAY_STATUS_INTERVAL_SEC = 15
# 등록 여부(coverage)를 다시 보는 주기와, 구독 직후 허브가 KIS에 등록할 틈.
_RELAY_TICK_SEC = 1.0
_COVERAGE_GRACE_SEC = 3.0
# 키움 허브 체결을 KIS 대기 사이사이에 꺼내 보내는 주기(키움 구독이 있는 연결만).
_KIWOOM_DRAIN_SEC = 0.25
# 키움 통합(_AL)·NXT(_NX) 종목코드 접미사.
_KIWOOM_SUFFIX_RE = re.compile(r'_(AL|NX)$')


def normalize_codes(raw_codes, limit=_MAX_CODES):
    """중복을 제거하면서 입력 순서를 보존하고 유효한 종목코드만 반환한다."""
    result = []
    seen = set()
    for raw in raw_codes:
        code = str(raw or '').strip().upper()
        if code in seen or not _CODE_RE.match(code):
            continue
        seen.add(code)
        result.append(code)
        if len(result) >= limit:
            break
    return result


def _number(value):
    text = str(value if value is not None else '').replace(',', '').strip()
    if not text:
        return None
    try:
        return float(text)
    except (TypeError, ValueError):
        return None


def _signed_change(change, change_rate):
    """Align an absolute broker change amount with the signed rate."""
    if change is None or change_rate in (None, 0):
        return change
    return abs(change) if change_rate > 0 else -abs(change)


def _quote_events(message):
    """키움 REAL 응답에서 0B 체결가를 표준 형태로 변환한다.

    NXT 프리마켓/메인마켓 체결도 0B로 오며, 이때 거래소(9081)와 장구분(290)이
    함께 전달될 수 있다. 키움 응답의 data/type/values가 버전별로 리스트·문자열
    형태가 조금씩 달라질 수 있어 두 형태를 모두 허용한다.
    """
    if message.get('trnm') != 'REAL':
        return []
    rows = message.get('data') or []
    if isinstance(rows, dict):
        rows = [rows]
    events = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        row_type = row.get('type')
        if isinstance(row_type, (list, tuple, set)):
            is_quote = '0B' in row_type
        else:
            is_quote = str(row_type or '').upper() == '0B'
        if not is_quote:
            continue
        values = row.get('values') or row.get('value') or {}
        if not isinstance(values, dict):
            continue

        def value(*keys):
            for key in keys:
                if key in values and values[key] not in (None, ''):
                    return values[key]
            return None

        raw_code = str(row.get('item') or value('9001', 'code') or '').lstrip('A').upper()
        # 2026-12-08: 등록 표기로 체결 범위를 밝힌다. 허브가 _AL 등록 거절 뒤 접미사 없이 재등록하면
        # KRX 단독 체결만 오므로 화면이 통합(KRX+NXT) 흐름으로 섞어 읽지 않게 한다.
        suffix = _KIWOOM_SUFFIX_RE.search(raw_code)
        scope = suffix.group(1) if suffix else 'KRX'
        code = _KIWOOM_SUFFIX_RE.sub('', raw_code)
        if not _CODE_RE.match(code):
            continue
        price = _number(value('10', 'price'))
        change = _number(value('11', 'change'))
        change_rate = _number(value('12', 'changeRate', 'change_rate'))
        # Kiwoom official 0B schema: 13=cumulative volume, 16=open price.
        cumulative_volume = _number(value('13', 'acc_trde_qty', 'acml_vol', 'volume'))
        if price is None:
            continue
        event = {
            'type': 'quote',
            'code': code,
            'price': abs(price),
            'change': _signed_change(change, change_rate) or 0,
            'changeRate': change_rate or 0,
        }
        if cumulative_volume is not None:
            event['volume'] = abs(cumulative_volume)
        opening_price = _number(value('16'))
        if opening_price is not None and opening_price != 0:
            event['openPrice'] = abs(opening_price)
        exchange = value('9081', 'exchange', 'stex_tp')
        session = value('290', 'session', 'market_session')
        if exchange is not None:
            event['exchange'] = str(exchange).strip()
        if session is not None:
            event['marketSession'] = str(session).strip()
        # Kiwoom 0B FID 15: positive=buy execution, negative=sell execution.
        raw_qty = str(value('15') or '').replace(',', '').strip()
        qty = _number(raw_qty)
        tm = str(value('20') or '').strip()
        if qty is not None and abs(qty) > 0 and re.fullmatch(r'\d{6}', tm):
            direction = 'buy' if raw_qty.startswith('+') else 'sell' if raw_qty.startswith('-') else 'unknown'
            event['trade'] = {'time': tm, 'price': abs(price), 'qty': abs(qty),
                              'direction': direction,
                              'directionSource': 'provider' if direction != 'unknown' else 'unknown',
                              'market': str(exchange).strip() if exchange is not None else '',
                              'scope': scope}
        event['source'] = 'Kiwoom WebSocket'
        events.append(event)
    return events


def _kis_number(value):
    text = str(value if value is not None else '').replace(',', '').strip()
    if not text:
        return None
    try:
        return float(text)
    except (TypeError, ValueError):
        return None


def _forward_kiwoom_event(event, kiwoom_primary):
    """키움 0B 이벤트를 브라우저로 보낼지 정한다.

    2026-12-10 장중 실측: 상세 호가(단일 종목) 모드에서 KIS H0UNCNT0 등록만으로 키움 0B를
    끊었더니, NXT 미거래 종목(032820·010170 등)은 KIS 통합 체결이 오지 않아 실시간 체결이
    사라지고 REST 표본(방향 미제공)만 남았다. NXT 종목도 KIS 통합 체결 방향은 호가 기준
    추정뿐이다. 키움 0B FID 15 부호는 공급자 방향이므로 등록된 종목이면 항상 전달하고,
    공급자 선택은 브라우저(js/order-book.js)가 키움 우선으로 한다.
    """
    return bool(event) and event.get('code') in kiwoom_primary


def _kis_trade_direction(tr_id, division, price, ask, bid):
    # KIS 공식 레거시 예제의 KRX CCLD_DVSN: 1=매수(+), 5=매도(-).
    # 통합/NXT CNTG_CLS_CODE의 값별 의미는 공식 예제에서 확인되지 않아
    # 동일 체결 프레임의 최우선 호가로만 보수적으로 추정한다.
    if tr_id == 'H0STCNT0' and division in ('1', '5'):
        return ('buy' if division == '1' else 'sell', 'provider')
    if division not in ('1', '5') or price is None or ask is None or bid is None:
        return ('unknown', 'unknown')
    if bid <= 0 or ask <= bid or (ask - bid) / bid > 0.03:
        return ('unknown', 'unknown')
    if price >= ask:
        return ('buy', 'estimate')
    if price <= bid:
        return ('sell', 'estimate')
    return ('unknown', 'unknown')


def _kis_quote_events(raw):
    """KIS 국내 체결·통합호가/미국 체결을 공통 이벤트로 변환한다.

    국내주식은 KRX/NXT를 따로 합치는 대신 KIS 통합 TR(H0UNCNT0/H0UNASP0)을
    사용한다. 통합 호가는 10단계 가격·잔량을 브라우저가 바로 사용할 수 있는
    asks/bids 배열로 내보낸다.
    """
    if isinstance(raw, bytes):
        raw = raw.decode('utf-8', 'ignore')
    if not isinstance(raw, str) or not raw.startswith('0|'):
        return []
    parts = raw.split('|', 3)
    if len(parts) != 4:
        return []
    tr_id, count_text, payload = parts[1], parts[2], parts[3]
    try:
        count = max(1, int(count_text))
    except (TypeError, ValueError):
        count = 1
    fields = payload.split('^')
    width = len(fields) // count if count and len(fields) % count == 0 else 0
    if width <= 0:
        return []
    events = []
    for index in range(count):
        row = fields[index * width:(index + 1) * width]
        if tr_id in ('H0STCNT0', 'H0NXCNT0', 'H0UNCNT0'):
            if len(row) < 15:
                continue
            code = str(row[0]).strip().lstrip('A').upper()
            price = _kis_number(row[2])
            change = _kis_number(row[4])
            change_rate = _kis_number(row[5])
            volume = _kis_number(row[13])
            event = {
                'type': 'quote', 'code': code, 'price': abs(price or 0),
                'change': _signed_change(change, change_rate) or 0,
                'changeRate': change_rate or 0,
                'source': 'KIS WebSocket',
            }
            cumulative_value = _kis_number(row[14])  # ACML_TR_PBMN, 원
            if cumulative_value is not None and cumulative_value >= 0:
                event['cumulativeValueKrw'] = cumulative_value
            # KIS 체결 프레임의 CNTG_VOL(12)은 개별 체결량, ACML_VOL(13)은
            # 당일 누적량이다. CCLD_DVSN/CNTG_CLS_CODE(21)는 체결구분이다.
            # 원본 식별자는 없으므로 동일 시각·가격·수량을 여기서 합치지 않는다.
            trade_qty = _kis_number(row[12])
            trade_time = str(row[1] or '').strip()
            division = str(row[21] or '').strip() if len(row) >= 22 else ''
            if len(row) >= 22 and trade_qty is not None and abs(trade_qty) > 0 and len(trade_time) == 6 and trade_time.isdigit():
                direction, direction_source = _kis_trade_direction(
                    tr_id, division, price, _kis_number(row[10]), _kis_number(row[11]))
                event['trade'] = {
                    'time': trade_time,
                    'date': str(row[33] or '').strip() if len(row) > 33 else '',
                    'price': abs(price or 0),
                    'qty': abs(trade_qty),
                    'direction': direction,
                    'directionSource': direction_source,
                    'market': tr_id,
                }
        elif tr_id == 'H0UNASP0':
            if len(row) < 43:
                continue
            code = str(row[0]).strip().lstrip('A').upper()
            if not _CODE_RE.match(code):
                continue

            def levels(start):
                result = []
                for offset in range(10):
                    price = _kis_number(row[start + offset])
                    qty = _kis_number(row[start + 20 + offset])
                    if price is not None or qty is not None:
                        result.append({'price': price, 'qty': qty})
                return result

            events.append({
                'type': 'orderbook',
                'code': code,
                'asks': levels(3),
                'bids': levels(13),
                'source': 'KIS WebSocket',
            })
            continue
        elif tr_id == 'HDFSCNT0':
            if len(row) < 21:
                continue
            symbol = str(row[1] or '').strip().upper()
            if not symbol:
                continue
            price = _kis_number(row[11])
            change = _kis_number(row[13])
            change_rate = _kis_number(row[14])
            volume = _kis_number(row[20])
            event = {
                'type': 'quote', 'code': 'US:' + symbol, 'symbol': symbol,
                'price': abs(price or 0),
                'change': _signed_change(change, change_rate) or 0,
                'changeRate': change_rate or 0, 'source': 'KIS WebSocket',
            }
        else:
            continue
        if volume is not None:
            event['volume'] = abs(volume)
        if event['price'] > 0:
            events.append(event)
    return events


async def _relay_once(browser_ws, codes):
    """한 번의 키움 실시간 세션을 연결한다."""
    try:
        import websockets
    except ImportError as exc:
        raise RuntimeError('websockets 패키지가 설치되지 않았습니다.') from exc

    appkey = os.environ.get('KIWOOM_APPKEY')
    secretkey = os.environ.get('KIWOOM_SECRETKEY')
    if not appkey or not secretkey:
        raise RuntimeError('KIWOOM_APPKEY/KIWOOM_SECRETKEY가 설정되지 않았습니다.')

    token = await asyncio.to_thread(kiwoom_client.get_token, appkey, secretkey)
    async with websockets.connect(
        KIWOOM_WS_URL,
        open_timeout=10,
        close_timeout=5,
        ping_interval=20,
        ping_timeout=20,
        max_size=2 * 1024 * 1024,
    ) as upstream:
        await upstream.send(json.dumps({'trnm': 'LOGIN', 'token': token}))

        registered = False
        while True:
            raw = await upstream.recv()
            message = json.loads(raw)

            if message.get('trnm') == 'PING':
                await upstream.send(raw)
                continue

            if message.get('trnm') == 'LOGIN':
                if message.get('return_code') != 0:
                    raise RuntimeError('키움 실시간 로그인 실패')
                await upstream.send(json.dumps({
                    'trnm': 'REG',
                    'grp_no': '1',
                    'refresh': '1',
                    'data': [{'item': codes, 'type': ['0B']}],
                }))
                registered = True
                await browser_ws.send_json({'type': 'ready', 'codes': codes})
                continue

            if registered:
                for event in _quote_events(message):
                    await browser_ws.send_json(event)


def _kis_us_keys(symbols):
    """미국 종목을 KIS 실시간 키로 바꾼다.

    REST 시세에서 확인한 거래소가 있으면 종목당 한 키만 등록한다. 예전처럼 모든
    종목을 NAS/NYS/AMS 세 거래소에 중복 등록하면 국내 13 + 미국 24 관심종목에서
    KIS 50개 등록 상한을 넘어 뒤쪽 미국 종목이 WebSocket에서 빠진다.
    """
    keys = []
    prefixes = {
        'NAS': 'DNAS', 'ND': 'DNAS', 'NMS': 'DNAS', 'NASDAQ': 'DNAS',
        'NYS': 'DNYS', 'NY': 'DNYS', 'NYSE': 'DNYS',
        'AMS': 'DAMS', 'NA': 'DAMS', 'AMEX': 'DAMS',
    }
    for symbol in symbols:
        clean = str(symbol or '').strip().upper()
        if not clean:
            continue
        known = str(us_stocks._symbol_exchange.get(clean) or '').strip().upper()
        candidates = (prefixes[known],) if known in prefixes else ('DNAS', 'DNYS', 'DAMS')
        for prefix in candidates:
            keys.append((prefix + clean, 'HDFSCNT0'))
    return keys[:_MAX_CODES]


async def _relay_once_three_brokers(browser_ws, domestic_codes, us_symbols):
    """Share Kiwoom(200) + Toss(2 x 100) + spare KIS slots across the web.

    The 400 limit is a request capacity, not proof of 400 live feeds. Each
    supplier acknowledges its own registrations; only covered symbols are live.
    KIS remains first choice for the one-symbol orderbook and US market feed.
    Toss trades are LOSSY, so never send them to the trade-volume/PC signal path.
    """
    appkey = os.environ.get('KIS_APPKEY')
    appsecret = os.environ.get('KIS_APPSECRET')
    if not appkey or not appsecret:
        raise RuntimeError('KIS_APPKEY/KIS_APPSECRET가 설정되지 않았습니다.')
    kis_hub = kis_ws_hub.start(appkey, appsecret)
    if kis_hub is None:
        raise RuntimeError('KIS 공유 WebSocket 허브를 시작하지 못했습니다.')

    include_orderbook = len(domestic_codes) == 1
    # The existing detail chart needs the KIS trade + 10-level orderbook.
    # Bulk watchlists/boards are deterministic non-overlapping broker regions:
    # [0:200] Kiwoom, [200:400] Toss; KIS covers uncovered codes.
    kiwoom_primary = domestic_codes if include_orderbook else domestic_codes[:200]
    toss_primary = [] if include_orderbook else domestic_codes[200:400]
    kis_primary = domestic_codes if include_orderbook else []
    registrations = [
        ('H0UNCNT0', code, kis_ws_hub.PRIORITY_QUOTES)
        for code in kis_primary
    ]
    if include_orderbook:
        registrations += [
            ('H0UNASP0', code, kis_ws_hub.PRIORITY_ORDERBOOK)
            for code in domestic_codes
        ]
    registrations += [
        (tr_id, key, kis_ws_hub.PRIORITY_QUOTES)
        for key, tr_id in _kis_us_keys(us_symbols)
    ]

    subscription = kis_hub.subscribe(registrations) if registrations else None
    kiwoom_hub = kiwoom_ws_hub.start(
        os.environ.get('KIWOOM_APPKEY'), os.environ.get('KIWOOM_SECRETKEY')
    ) if kiwoom_primary else None
    kiwoom_sub = kiwoom_hub.subscribe(kiwoom_primary) if kiwoom_hub else None
    toss_hub = toss_ws_hub.start() if toss_primary else None
    toss_sub = toss_hub.subscribe(toss_primary) if toss_hub else None
    fallback = None
    fallback_codes = set()
    kis_fallback_codes = frozenset()
    delayed_sent = None
    last_fallback_at = {}
    loop = asyncio.get_running_loop()
    started = loop.time()
    last_message_at = started
    next_coverage_check = started + _COVERAGE_GRACE_SEC
    wanted = set(domestic_codes) | {'US:' + symbol for symbol in us_symbols}
    kiwoom_live = frozenset()
    toss_live = frozenset()
    kis_live = frozenset()
    try:
        await browser_ws.send_json({
            'type': 'ready',
            'codes': domestic_codes + ['US:' + symbol for symbol in us_symbols],
        })
        while True:
            # Fast enough to drain active quotes on small VM without extra WS.
            if subscription is not None:
                try:
                    raw = await asyncio.wait_for(subscription.queue.get(), timeout=0.2)
                except asyncio.TimeoutError:
                    raw = None
            else:
                await asyncio.sleep(0.2)
                raw = None
            now = loop.time()
            if raw is not None:
                for event in _kis_quote_events(raw):
                    code = event.get('code')
                    if code in wanted and (
                        code not in domestic_codes or include_orderbook
                        or code not in kiwoom_live | toss_live
                    ):
                        await browser_ws.send_json(event)
                        last_message_at = now
            if kiwoom_sub is not None:
                while not kiwoom_sub.queue.empty():
                    event = kiwoom_sub.queue.get_nowait()
                    if _forward_kiwoom_event(event, kiwoom_primary):
                        await browser_ws.send_json(event)
                        last_message_at = now
            if toss_sub is not None:
                while not toss_sub.queue.empty():
                    event = toss_sub.queue.get_nowait()
                    if event.get('code') in toss_primary:
                        await browser_ws.send_json(event)
                        last_message_at = now
            if domestic_codes and now >= next_coverage_check:
                next_coverage_check = now + _RELAY_TICK_SEC
                kiwoom_live = kiwoom_hub.live_codes() if kiwoom_hub else frozenset()
                toss_live = toss_hub.live_codes() if toss_hub else frozenset()
                kis_live = kis_hub.live_or_pending_keys()
                not_broker_live = [
                    c for c in domestic_codes
                    if c not in kiwoom_live and c not in toss_live
                    and ('H0UNCNT0', c) not in kis_live
                ]
                # Only a bounded KIS supplement; futures, VI and market-halt
                # events retain their existing priority. Avoid churn on every tick.
                extra = frozenset(not_broker_live[:24])
                if extra != kis_fallback_codes:
                    kis_fallback_codes = extra
                    needed = list(registrations) + [
                        ('H0UNCNT0', c, kis_ws_hub.PRIORITY_QUOTES)
                        for c in sorted(extra)
                    ]
                    if subscription is not None:
                        subscription.close()
                    subscription = kis_hub.subscribe(needed) if needed else None
                    kis_live = kis_hub.live_or_pending_keys()
                delayed = [
                    code for code in domestic_codes
                    if code not in kiwoom_live and code not in toss_live
                    and ('H0UNCNT0', code) not in kis_live
                ]
                if delayed != delayed_sent:
                    if delayed and fallback is None:
                        fallback = rest_quote_fallback.start(appkey, appsecret)
                    if fallback is not None:
                        changed = set(delayed)
                        if fallback_codes - changed:
                            fallback.release(fallback_codes - changed)
                        if changed - fallback_codes:
                            fallback.want(changed - fallback_codes)
                        fallback_codes = changed
                    await browser_ws.send_json({
                        'type': 'coverage',
                        'live': [c for c in domestic_codes if c not in set(delayed)],
                        'delayed': delayed,
                    })
                    delayed_sent = delayed
                    last_message_at = now
                if fallback is not None:
                    for code in delayed:
                        event = fallback.latest(code)
                        if event and event.get('fetchedAt') != last_fallback_at.get(code):
                            last_fallback_at[code] = event.get('fetchedAt')
                            await browser_ws.send_json(event)
                            last_message_at = now
            if now - last_message_at >= _RELAY_STATUS_INTERVAL_SEC:
                status = kis_hub.health()
                toss_status = toss_hub.health() if toss_hub else {}
                kiwoom_status = kiwoom_hub.health() if kiwoom_hub else {}
                ages = [a for a in (
                    status.get('lastTickAgeSec'),
                    toss_status.get('lastTickAgeSec'),
                    kiwoom_status.get('lastTickAgeSec'),
                ) if isinstance(a, (int, float))]
                await browser_ws.send_json({
                    'type': 'status',
                    'upstream': 'connected' if (
                        status.get('connected') or toss_status.get('connected')
                        or kiwoom_status.get('connected')
                    ) else 'retrying',
                    'lastTickAgeSec': min(ages) if ages else None,
                })
                last_message_at = now
    finally:
        if subscription is not None:
            subscription.close()
        if kiwoom_sub is not None:
            kiwoom_sub.close()
        if toss_sub is not None:
            toss_sub.close()
        if fallback is not None and fallback_codes:
            fallback.release(fallback_codes)

# Keep the battle-tested KIS-first relay if Toss credentials are not yet
# provisioned on the VM. Only the explicit three-broker path changes defaults.
async def _relay_once_kis(browser_ws, domestic_codes, us_symbols):
    if os.environ.get('TOSS_CLIENT_ID') and os.environ.get('TOSS_CLIENT_SECRET'):
        return await _relay_once_three_brokers(browser_ws, domestic_codes, us_symbols)
    return await _relay_once_kis_legacy(browser_ws, domestic_codes, us_symbols)


async def _relay_once_kis_legacy(browser_ws, domestic_codes, us_symbols):
    """KIS 공용 허브에 구독해 이 브라우저 연결이 원한 종목의 체결·호가만 넘긴다."""
    appkey = os.environ.get('KIS_APPKEY')
    appsecret = os.environ.get('KIS_APPSECRET')
    if not appkey or not appsecret:
        raise RuntimeError('KIS_APPKEY/KIS_APPSECRET가 설정되지 않았습니다.')
    hub = kis_ws_hub.start(appkey, appsecret)
    if hub is None:
        raise RuntimeError('KIS 공유 WebSocket 허브를 시작하지 못했습니다.')

    registrations = []
    # 호가(orderbook) 메시지를 쓰는 화면은 한 종목짜리 호가창(js/order-book.js)뿐이다. 종목판·
    # 카드·관심종목처럼 여러 종목을 여는 연결까지 호가를 등록하면 KIS 세션 등록 자리(40)를
    # 두 배로 먹어, 2026-09-14 라이브에서 국내 주요종목 한 페이지만으로 103건이 밀려났다.
    include_orderbook = len(domestic_codes) == 1
    # 실시간 등록은 앞 _MAX_CODES개만. 그 뒤 종목은 아래 coverage에서 delayed로 잡혀 REST로 채워진다.
    for code in domestic_codes[:_MAX_CODES]:
        # KIS 통합 TR 하나로 KRX와 NXT를 함께 받는다. 호가는 REST 폴링도 있으므로 등록 자리가
        # 모자라면 체결보다 먼저 빠지게 우선순위를 낮춘다.
        registrations.append(('H0UNCNT0', code, kis_ws_hub.PRIORITY_QUOTES))
        if include_orderbook:
            registrations.append(('H0UNASP0', code, kis_ws_hub.PRIORITY_ORDERBOOK))
    for key, tr_id in _kis_us_keys(us_symbols):
        registrations.append((tr_id, key, kis_ws_hub.PRIORITY_QUOTES))
    if not registrations:
        raise RuntimeError('KIS 실시간 구독 종목이 없습니다.')

    wanted = set(domestic_codes) | {'US:' + symbol for symbol in us_symbols}
    subscription = hub.subscribe(registrations)
    loop = asyncio.get_running_loop()
    started = loop.time()
    last_message_at = started
    next_coverage_check = started + _COVERAGE_GRACE_SEC
    # 2026-09-14: 허브 등록 자리(40)에 못 들어간 종목은 체결이 오지 않는데 화면은 그걸 몰라
    # 멈춘 가격을 실시간처럼 보여줬다. 등록 여부를 `coverage`로 알려주고, 빠진 종목은 REST
    # 통합 시세를 `delayed: true` quote로 대신 보낸다(rest_quote_fallback.py).
    fallback = None
    fallback_codes = set()
    delayed_sent = None
    last_fallback_at = {}
    # 2026-09-15 사용자 결정("적용해 1,2번"): KIS 자리에 못 들어간 종목은 먼저 키움 실시간(공용 허브
    # kiwoom_ws_hub.py)으로 받고, 키움도 받지 못하는 종목만 위 REST 폴백("지연")으로 채운다.
    kiwoom_hub = None
    kiwoom_unavailable = False
    kiwoom_sub = None
    kiwoom_codes = frozenset()
    try:
        await browser_ws.send_json({
            'type': 'ready',
            'codes': domestic_codes + ['US:' + symbol for symbol in us_symbols],
        })
        while True:
            wait_sec = _KIWOOM_DRAIN_SEC if kiwoom_sub is not None else _RELAY_TICK_SEC
            try:
                raw = await asyncio.wait_for(subscription.queue.get(), timeout=wait_sec)
            except asyncio.TimeoutError:
                raw = None
            now = loop.time()
            if raw is not None:
                for event in _kis_quote_events(raw):
                    if event.get('code') in wanted:
                        await browser_ws.send_json(event)
                        last_message_at = now
            if kiwoom_sub is not None:
                while not kiwoom_sub.queue.empty():
                    event = kiwoom_sub.queue.get_nowait()
                    if event.get('code') in kiwoom_codes:
                        await browser_ws.send_json(event)
                        last_message_at = now
            if domestic_codes and now >= next_coverage_check:
                next_coverage_check = now + _RELAY_TICK_SEC
                live_keys = hub.live_or_pending_keys()
                kis_missing = [code for code in domestic_codes if ('H0UNCNT0', code) not in live_keys]
                if (kis_missing or include_orderbook) and kiwoom_hub is None and not kiwoom_unavailable:
                    kiwoom_hub = kiwoom_ws_hub.start(
                        os.environ.get('KIWOOM_APPKEY'), os.environ.get('KIWOOM_SECRETKEY'))
                    kiwoom_unavailable = kiwoom_hub is None
                kiwoom_live = frozenset()
                if kiwoom_hub is not None:
                    missing_set = frozenset(kis_missing + (domestic_codes[:1] if include_orderbook else []))
                    if missing_set != kiwoom_codes:
                        if kiwoom_sub is None:
                            kiwoom_sub = kiwoom_hub.subscribe(missing_set)
                        else:
                            kiwoom_sub.update(missing_set)
                        kiwoom_codes = missing_set
                    kiwoom_live = kiwoom_hub.live_codes()
                delayed = [code for code in kis_missing if code not in kiwoom_live]
                if delayed != delayed_sent:
                    if delayed and fallback is None:
                        fallback = rest_quote_fallback.start(appkey, appsecret)
                    if fallback is not None:
                        delayed_set = set(delayed)
                        if fallback_codes - delayed_set:
                            fallback.release(fallback_codes - delayed_set)
                        if delayed_set - fallback_codes:
                            fallback.want(delayed_set - fallback_codes)
                        fallback_codes = delayed_set
                    await browser_ws.send_json({
                        'type': 'coverage',
                        'live': [code for code in domestic_codes if code not in set(delayed)],
                        'delayed': delayed,
                    })
                    delayed_sent = delayed
                    last_message_at = now
                if fallback is not None:
                    for code in delayed:
                        event = fallback.latest(code)
                        if event and event.get('fetchedAt') != last_fallback_at.get(code):
                            last_fallback_at[code] = event.get('fetchedAt')
                            await browser_ws.send_json(event)
                            last_message_at = now
            if now - last_message_at >= _RELAY_STATUS_INTERVAL_SEC:
                status = hub.health()
                await browser_ws.send_json({
                    'type': 'status',
                    'upstream': 'connected' if status.get('connected') else 'retrying',
                    'lastTickAgeSec': status.get('lastTickAgeSec'),
                })
                last_message_at = now
    finally:
        subscription.close()
        if kiwoom_sub is not None:
            kiwoom_sub.close()
        if fallback is not None and fallback_codes:
            fallback.release(fallback_codes)




async def relay_quotes(browser_ws, codes, us_symbols=None):
    """선택한 상류가 끊겨도 브라우저 WebSocket은 유지하고 자동 재접속한다."""
    us_symbols = us_symbols or []
    while True:
        try:
            use_kis = (
                os.environ.get('MARKET_BOARD_SOURCE', 'kis').strip().lower() == 'kis'
                and os.environ.get('KIS_APPKEY')
                and os.environ.get('KIS_APPSECRET')
            )
            if use_kis:
                await _relay_once_kis(browser_ws, codes, us_symbols)
            else:
                # 키움 폴백 경로는 예전과 같이 50종목까지만 등록한다.
                await _relay_once(browser_ws, codes[:_MAX_CODES])
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning('실시간 상류 연결 종료, %ss 후 재접속: %s', 5, exc)
            await asyncio.sleep(5)
