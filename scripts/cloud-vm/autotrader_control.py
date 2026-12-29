"""자동매매 운영센터 제어 중계(Oracle 쪽).

브라우저 -> 이 서버(관리자 Google 세션) -> 명령 대기열 <- Google VM 에이전트가 주기적으로 가져감.
VM에는 들어오는 연결이 없다. 에이전트가 서버 간 비밀(HMAC)로 상태를 올리고 대기 명령을 받아 간다.
이 모듈은 주문·계좌·브로커를 호출하지 않으며 VM 서비스의 start/stop, 그리고 '오늘 신규 매수 보류'(hold/resume) 의도만 전달한다.
보류는 당일(KST) 날짜가 붙은 플래그로만 의미가 있고 자정 이후 자동으로 무효가 된다. 보류 여부의 원본은 에이전트가 올린 값이다.
상태는 에이전트가 올린 값만 쓰고, 오래됐거나 없으면 '미수신'으로 두며 정상·0으로 바꾸지 않는다.
"""
import hashlib
import hmac
import json
import os
import re
import threading
import time
from datetime import datetime, timedelta, timezone

import market_calendar
import snapshot_io

KST = timezone(timedelta(hours=9))
HERE = os.path.dirname(os.path.abspath(__file__))
STATE_PATH = os.path.join(HERE, 'autotrader_control_state.json')
AUDIT_PATH = os.path.join(HERE, 'autotrader_control_audit.jsonl')
AUDIT_MAX_BYTES = 1024 * 1024

TARGET_ACTIONS = ('target-add', 'target-cancel')
# 2026-11-19 보유 종목 수동 매도·PENDING 장부 정리. 에이전트가 capability를 올리기 전에는 접수하지 않는다(비활성).
# 2026-11-27 웹 주문: 지정가 매수(buy)·미체결 취소(cancel) 추가. 수동 주문 시간은 평일 09:00~15:00(자동매매 14:00 규칙과 별개).
# 2026-12-26 손절·익절 예약(bracket): 매수에 stopPrice·takePrice를 붙이거나 미체결 주문·기존 예약에 추가·수정·해제한다(주문 없음).
POSITION_ACTIONS = ('sell', 'position-drop', 'buy', 'cancel', 'bracket')
POSITION_CAPABILITY = {'sell': 'manual-sell-v1', 'position-drop': 'position-drop-v1',
                       'buy': 'manual-buy-v1', 'cancel': 'manual-cancel-v1', 'bracket': 'bracket-v1'}
BRACKET_CAPABILITY = 'bracket-v1'
BRACKET_LIVE = ('ARMING', 'WAIT', 'ACTIVE', 'SENDING', 'SENT')
BRACKET_STATES = BRACKET_LIVE + ('DONE', 'CANCELED', 'HALT')
MANUAL_CUTOFF_HOUR = 15
# 2026-11-20 주도주 조용한 눌림 전용 칸 켜기/끄기·금액·종목 수(에이전트가 설정 파일만 원자 저장, 주문 경로 아님).
LEADER_ACTION = 'leader-config'
LEADER_CAPABILITY = 'leader-pullback-v1'
# 2026-11-29 추가 계좌(일반·ISA 등) 수동 주문: 기본 읽기 전용, [주문 허용] 버튼으로 오늘(KST)만 켠다(에이전트가 날짜 기록, 자정 자동 해제).
ACCOUNT_ACTIONS = ('account-grant', 'account-revoke')
EXTRA_CAPABILITY = 'extra-account-orders-v1'
# 2026-12-26 사용자 지시: [주문 허용(오늘만)] 하나로 자동매매·일반·ISA의 수동 주문과 손절·익절을 함께 켜고 끈다.
# 이 값을 올리지 않는 예전 에이전트에는 기존 방식(추가 계좌별 허용, 자동매매 계좌는 허용 없이 주문)을 유지한다.
PERMIT_CAPABILITY = 'order-permit-all-v1'
PERMIT_ALL = '*'
ACTIONS = ('start', 'stop', 'hold', 'resume') + TARGET_ACTIONS + POSITION_ACTIONS + ACCOUNT_ACTIONS + (LEADER_ACTION,)
HOLD_SCOPE = 'buy'            # 신규 매수만 보류한다. 보유분 청산 점검은 막지 않는다.
HOLD_CAPABILITY = 'hold'      # 에이전트가 snapshot.capabilities에 이 값을 올려야 hold/resume을 접수한다.
STALE_AFTER_SEC = 90        # 에이전트는 20초 주기. 이보다 오래되면 미수신으로 본다.
ACTIVITY_MAX_ORDERS = 400     # 화면 "더 보기"가 볼 수 있는 최근 주문 수
ACTIVITY_MAX_CANDIDATES = 120
ACTIVITY_MAX_HISTORY_DATES = 20
COMMAND_TTL_SEC = 150       # 에이전트가 못 가져간 명령은 만료한다(뒤늦게 실행되지 않게).
MANUAL_RESULT_WAIT_SEC = 300   # 접수된 매도·기록 정리의 봇 결과를 기다리는 시간(봇은 180초 넘은 요청을 거부하고 결과를 남긴다).
SIGNATURE_WINDOW_SEC = 60
KNOWN_CALENDAR_YEARS = (2026,)   # 목표가 자동 매수와 화면 '오늘 거래일'이 쓰는 연도. 늘리면 자동 주문 판정이 바뀌므로 별도 승인이 필요하다.
# 사용자가 직접 내는 수동 주문은 휴장일 표가 있는 해(market_calendar.KNOWN_YEARS) 전부에서 접수한다(2026-12-26).

_lock = threading.Lock()


class ControlError(Exception):
    def __init__(self, status, detail):
        super().__init__(detail)
        self.status = status
        self.detail = detail


def secret():
    return os.environ.get('AUTOTRADER_CONTROL_SECRET', '').strip()


def configured():
    return len(secret()) >= 32


def _now():
    return datetime.now(KST)


def _load():
    try:
        with open(STATE_PATH, encoding='utf-8') as stream:
            data = json.load(stream)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _save(state):
    snapshot_io.atomic_json(STATE_PATH, state)


def audit(account, action, result, reason=''):
    """시각·계정·결과만 남긴다. 비밀·토큰·계좌 값은 기록하지 않는다."""
    row = {'at': _now().isoformat(timespec='seconds'), 'account': account or '-',
           'action': action, 'result': result, 'reason': str(reason)[:200]}
    try:
        if os.path.exists(AUDIT_PATH) and os.path.getsize(AUDIT_PATH) > AUDIT_MAX_BYTES:
            os.replace(AUDIT_PATH, AUDIT_PATH + '.1')
        with open(AUDIT_PATH, 'a', encoding='utf-8') as stream:
            stream.write(json.dumps(row, ensure_ascii=False) + '\n')
    except OSError:
        pass   # 감사 기록 실패가 stop을 막아서는 안 된다.


def sign(ts, body, key=None):
    return hmac.new((key or secret()).encode(), ('%s.' % ts).encode() + body, hashlib.sha256).hexdigest()


def verify_agent(ts, signature, body, now=None):
    if not configured():
        raise ControlError(503, '제어 비밀값이 서버에 설정되지 않았습니다.')
    try:
        stamp = int(ts)
    except (TypeError, ValueError):
        raise ControlError(401, 'invalid signature') from None
    if abs((now or time.time()) - stamp) > SIGNATURE_WINDOW_SEC:
        raise ControlError(401, 'invalid signature')
    if not hmac.compare_digest(signature or '', sign(ts, body)):
        raise ControlError(401, 'invalid signature')


def _fresh(snapshot, now):
    at = (snapshot or {}).get('receivedAt')
    if not at:
        return None
    try:
        return max(0, int((now - datetime.fromisoformat(at)).total_seconds()))
    except ValueError:
        return None


def start_blockers(snapshot, now):
    """start를 막는 사유 목록. 확인하지 못한 값은 통과가 아니라 차단 사유다."""
    out = []
    age = _fresh(snapshot, now)
    if age is None or age > STALE_AFTER_SEC:
        return ['VM 상태 미수신(에이전트 응답 없음)']
    # Web start can re-arm tomorrow's timer outside market hours or on holidays.
    # The VM runner performs the actual calendar and <14:00 entry checks.
    unknown = (snapshot.get('ledger') or {}).get('unknownOrders')
    if unknown is None:
        out.append('UNKNOWN 주문 수 미수신')
    elif unknown > 0:
        out.append('UNKNOWN 주문 %d건' % unknown)
    procs = snapshot.get('runnerProcs')
    if procs is None:
        out.append('실행 중 runner 수 미수신')
    elif procs > 0 or snapshot.get('serviceState') in ('active', 'activating'):
        out.append('autotrader-live가 이미 실행 중(이중 실행 방지)')
    if snapshot.get('tgConflict'):
        out.append('다른 곳에서 같은 텔레그램 봇이 동작 중(PC 실행 흔적 의심)')
    flags = snapshot.get('flags') or {}
    manual = flags.get('manualStop')
    if not isinstance(manual, bool):
        out.append('수동 중지 상태 미수신(에이전트 버전 확인)')
    timer = snapshot.get('timerState')
    if timer not in ('enabled', 'disabled'):
        out.append('타이머 상태 확인 불가')
    elif timer == 'enabled' and manual is not True:
        out.append('타이머가 이미 켜져 있음')
    return out


def hold_supported(snapshot):
    caps = (snapshot or {}).get('capabilities')
    return isinstance(caps, list) and HOLD_CAPABILITY in caps


def hold_view(snapshot, now):
    """오늘 신규 매수 보류 상태. 원본은 에이전트가 올린 flags.hold이며 날짜가 오늘이 아니면 무효다."""
    today = now.strftime('%Y-%m-%d')
    raw = ((snapshot or {}).get('flags') or {}).get('hold')
    reported = isinstance(raw, dict)
    # 에이전트가 파일을 읽지 못하거나 깨졌다고 보고하면({'invalid': True}) 엔진은 안전 방향으로 보류로 본다. 화면도 같게 보여 준다.
    invalid = reported and raw.get('invalid') is True
    active = reported and (invalid or raw.get('day') == today)
    return {'supported': hold_supported(snapshot), 'active': bool(active), 'invalid': bool(invalid), 'day': today,
            'scope': HOLD_SCOPE, 'staleDay': raw.get('day') if reported and not active else None}


def recent_log(limit=10):
    """화면용 최근 명령 기록(최신순). 감사 로그에서 시각·행동·결과·사유만 읽고 계정은 @ 앞부분만 보인다."""
    try:
        with open(AUDIT_PATH, 'rb') as stream:
            stream.seek(0, os.SEEK_END)
            size = stream.tell()
            stream.seek(max(0, size - 64 * 1024))
            lines = stream.read().decode('utf-8', 'replace').splitlines()
    except OSError:
        return []
    rows = []
    for line in reversed(lines):
        try:
            row = json.loads(line)
        except ValueError:
            continue
        if not isinstance(row, dict) or row.get('action') not in ACTIONS:
            continue
        rows.append({'at': _text(row.get('at'), 25), 'action': row['action'], 'result': _text(row.get('result'), 12),
                     'account': _text(str(row.get('account') or '-').split('@')[0], 24), 'reason': _text(row.get('reason'), 80)})
        if len(rows) >= limit:
            break
    return rows


def public_status(now=None):
    now = now or _now()
    state = _load()
    snapshot = state.get('snapshot') or {}
    age = _fresh(snapshot, now)
    received = age is not None and age <= STALE_AFTER_SEC
    keep = ('timerState', 'serviceState', 'lastResult', 'flags', 'ledger', 'feed', 'runnerProcs', 'tgConflict', 'liveStatus', 'capabilities', 'targetBuys')
    view = {key: snapshot.get(key) for key in keep} if received else {key: None for key in keep}
    pending = state.get('pending')
    if pending and (time.time() - pending.get('queuedAt', 0)) > COMMAND_TTL_SEC:
        pending = None
    blockers = start_blockers(snapshot, now)
    hold = hold_view(snapshot if received else {}, now)
    return {'configured': configured(), 'received': received, 'ageSec': age, 'staleAfterSec': STALE_AFTER_SEC,
            'checkedAt': now.isoformat(timespec='seconds'), 'tradingDay': (market_calendar.is_kr_trading_day(now)
                                                                           if now.year in KNOWN_CALENDAR_YEARS else None),
            'activity': state.get('activity') if received else None,
            'account': sanitize_account(snapshot.get('account'), now) if received else None,
            'accounts': sanitize_accounts(snapshot.get('accounts'), now) if received else [],
            'brackets': sanitize_brackets(snapshot.get('brackets')) if received else [],
            'vm': view, 'startBlockers': blockers, 'canStart': not blockers and not pending,
            'pending': dict({'id': pending['id'], 'action': pending['action']},
                            **({'code': pending['code']} if pending['action'] in POSITION_ACTIONS and pending.get('code') else {}))
                       if pending else None,
            'hold': hold, 'log': recent_log(),
            'lastCommand': {k: v for k, v in state['last'].items() if k not in ('id', 'acceptedAt')}
                           if isinstance(state.get('last'), dict) else state.get('last')}


def _manual_time_gate(now):
    if not (now.year in market_calendar.KNOWN_YEARS and market_calendar.is_kr_trading_day(now) and 9 <= now.hour < MANUAL_CUTOFF_HOUR):
        raise ControlError(409, '수동 주문은 평일 09:00~15:00에만 가능합니다.')


def _permit_gate(snapshot, now):
    """모든 계좌 공통 '오늘 주문 허용'. 에이전트가 오늘 날짜로 켜졌다고 보고했을 때만 통과한다."""
    if PERMIT_CAPABILITY not in (snapshot.get('capabilities') or []):
        return
    permit = (snapshot.get('flags') or {}).get('orderPermit')
    if not isinstance(permit, dict) or permit.get('on') is not True or permit.get('day') != now.date().isoformat():
        raise ControlError(409, '오늘 주문 허용이 꺼져 있습니다. 먼저 [주문 허용(오늘만)]을 누르세요.')


def _extra_account(snapshot, label, now):
    for row in sanitize_accounts(snapshot.get('accounts'), now):
        if row['label'] == label:
            return row
    return None


def _extra_ready(snapshot, now, capability):
    age = _fresh(snapshot, now)
    caps = snapshot.get('capabilities') or []
    if age is None or age > STALE_AFTER_SEC or EXTRA_CAPABILITY not in caps or (capability and capability not in caps):
        raise ControlError(409, '에이전트가 추가 계좌 기능을 지원하지 않거나 상태가 지연됐습니다.')


def _extra_grant_command(command, action, params, snapshot, now):
    """account-grant / account-revoke: 해당 계좌 오늘 주문 허용을 켜고 끈다. 끄는 쪽은 시간·상태와 무관하게 접수한다."""
    label = (params or {}).get('acct')
    if PERMIT_CAPABILITY in (snapshot.get('capabilities') or []):
        age = _fresh(snapshot, now)
        if age is None or age > STALE_AFTER_SEC:
            raise ControlError(409, '에이전트 상태가 지연됐습니다.')
        if label != PERMIT_ALL:
            raise ControlError(409, '주문 허용은 모든 계좌 공통으로 바뀌었습니다. 화면을 새로고침하세요.')
        command.update(acct=PERMIT_ALL, day=now.date().isoformat())
        return
    _extra_ready(snapshot, now, None)
    if not isinstance(label, str) or not _extra_account(snapshot, label, now):
        raise ControlError(409, '알 수 없거나 조회가 오래된 계좌입니다.')
    command.update(acct=label, day=now.date().isoformat())


def sanitize_brackets(raw):
    """에이전트의 손절·익절 예약 목록을 허용 필드만 남긴다. 상태를 모르는 행은 버린다."""
    out = []
    for row in (raw if isinstance(raw, list) else [])[:40]:
        if isinstance(row, dict) and _CODE_RE.match(str(row.get('code') or '')) and row.get('state') in BRACKET_STATES:
            out.append(dict({key: _int(row.get(key)) for key in ('qty', 'price', 'stop', 'take', 'filled')},
                            acct=_text(row.get('acct'), 12), code=row['code'], state=row['state'],
                            note=_text(row.get('note'), 80), updated=_text(row.get('updated'), 19)))
    return out


def _bracket_prices(params, snapshot, entry=None):
    """손절가·익절가(0=쓰지 않음) 검증. 지원하지 않는 에이전트로 보내 보호 없는 매수가 되는 일이 없도록 여기서 거부한다."""
    stop, take = params.get('stopPrice', 0), params.get('takePrice', 0)
    if type(stop) is not int or type(take) is not int or not 0 <= stop <= 10_000_000 or not 0 <= take <= 10_000_000:
        raise ControlError(400, '손절가와 익절가는 양의 정수여야 합니다.')
    if (stop or take) and BRACKET_CAPABILITY not in (snapshot.get('capabilities') or []):
        raise ControlError(409, '에이전트가 손절·익절 예약을 아직 지원하지 않습니다.')
    if stop and take and stop >= take:
        raise ControlError(400, '손절가는 익절가보다 낮아야 합니다.')
    if entry and ((stop and stop >= entry) or (take and take <= entry)):
        raise ControlError(400, '손절가는 매수가보다 낮고 익절가는 매수가보다 높아야 합니다.')
    return {'stopPrice': stop, 'takePrice': take}


def _bracket_command(command, params, snapshot, acct, label):
    """예약 추가·수정·해제. 미체결 매수 주문이나 기존 예약이 있는 종목만 받는다. 주문이 아니므로 시간 제한은 없다."""
    code = command['code']
    prices = _bracket_prices(params, snapshot)
    known = any(r['acct'] == label and r['code'] == code and r['state'] in BRACKET_LIVE + ('HALT',)
                for r in sanitize_brackets(snapshot.get('brackets')))
    if not known and not any(o.get('code') == code for o in acct['pending']):
        raise ControlError(409, '이 종목의 미체결 매수 주문이나 손절·익절 예약이 없습니다.')
    command.update(prices)


def _extra_order_command(command, action, params, snapshot, now):
    """추가 계좌의 지정가 매수·시장가 매도·미체결 취소. 그 계좌의 증권사 조회값으로만 검증하고 오늘 주문 허용이 켜진 계좌만 접수한다."""
    if action == 'position-drop':
        raise ControlError(400, '추가 계좌에는 사용할 수 없는 명령입니다.')
    _extra_ready(snapshot, now, POSITION_CAPABILITY[action])
    if action != 'bracket':
        _manual_time_gate(now)
    params = params or {}
    acct = _extra_account(snapshot, params.get('acct'), now)
    if not acct or (acct['stale'] and action != 'bracket'):
        raise ControlError(409, '이 계좌의 증권사 조회가 최근 값이 아닙니다.')
    if action != 'bracket':
        _permit_gate(snapshot, now)
    if action != 'bracket' and PERMIT_CAPABILITY not in (snapshot.get('capabilities') or []) and not acct.get('granted'):
        raise ControlError(409, '이 계좌는 오늘 주문 허용이 꺼져 있습니다(읽기 전용). 먼저 [주문 허용]을 누르세요.')
    code = params.get('code')
    if not isinstance(code, str) or not re.fullmatch(r'[0-9]{6}', code):
        raise ControlError(400, '종목코드는 숫자 6자리여야 합니다.')
    command.update(acct=acct['label'], code=code, day=now.date().isoformat())
    if action == 'bracket':
        _bracket_command(command, params, snapshot, acct, acct['label'])
    elif action == 'buy':
        price, qty = params.get('price'), params.get('qty')
        if type(price) is not int or type(qty) is not int or not 1 <= price <= 10_000_000 or not 1 <= qty <= 100_000:
            raise ControlError(400, '가격과 수량은 양의 정수여야 합니다(지정가 매수만 가능).')
        if acct['orderable'] is None or price * qty > acct['orderable']:
            raise ControlError(409, '주문가능금액을 초과하거나 확인되지 않았습니다.')
        command.update(_bracket_prices(params, snapshot, price), price=price, qty=qty)
    elif action == 'sell':
        qty = params.get('qty')
        broker = [h for h in acct['holdings'] if h.get('code') == code]
        if not broker or type(qty) is not int or not 1 <= qty <= (broker[0].get('sellable') or 0):
            raise ControlError(400, '매도 수량은 이 계좌의 매도가능 수량 이내의 양의 정수여야 합니다.')
        command.update(qty=qty)
    elif not any(o.get('code') == code for o in acct['pending']):
        raise ControlError(409, '이 종목의 미체결 주문이 없습니다.')


def queue_command(action, account, now=None, params=None):
    now = now or _now()
    if action not in ACTIONS:
        raise ControlError(400, '허용되지 않는 명령')
    if not configured():
        audit(account, action, 'REFUSED', '제어 비밀값 미설정')
        raise ControlError(503, '제어 비밀값이 서버에 설정되지 않았습니다.')
    with _lock:
        state = _load()
        pending = state.get('pending')
        if pending and (time.time() - pending.get('queuedAt', 0)) <= COMMAND_TTL_SEC:
            if action in ('stop', 'hold') and pending.get('action') in TARGET_ACTIONS:
                audit(pending.get('account'), pending['action'], 'REFUSED', '중지·보류 요청 우선')
            else:
                audit(account, action, 'REFUSED', '대기 중인 명령 있음')
                raise ControlError(409, '이전 명령이 아직 처리 중입니다.')
        if action == 'start':
            blockers = start_blockers(state.get('snapshot'), now)
            if blockers:
                audit(account, action, 'REFUSED', '; '.join(blockers))
                raise ControlError(409, '시작할 수 없음: ' + '; '.join(blockers))
        # stop·hold·resume은 상태·시간과 무관하게 접수한다(더 안전한 방향의 명령). hold는 대상 에이전트가 지원할 때만.
        if action in ('hold', 'resume') and not hold_supported(state.get('snapshot')):
            audit(account, action, 'REFUSED', '에이전트 보류 기능 미지원')
            raise ControlError(409, '에이전트가 아직 보류 기능을 지원하지 않습니다.')
        command = {'id': '%d-%s' % (int(time.time()), os.urandom(4).hex()), 'action': action,
                   'queuedAt': time.time(), 'account': account}
        if action in TARGET_ACTIONS:
            snapshot = state.get('snapshot') or {}
            age = _fresh(snapshot, now)
            if age is None or age > STALE_AFTER_SEC or 'target-buy-v1' not in (snapshot.get('capabilities') or []):
                raise ControlError(409, '목표가 매수가 비활성이거나 에이전트 상태가 지연됐습니다.')
            if now.hour >= 14 or now.year not in KNOWN_CALENDAR_YEARS or not market_calendar.is_kr_trading_day(now):
                raise ControlError(409, '당일 등록 시간이 지났거나 휴장입니다.')
            params = params or {}
            code = params.get('code')
            if not isinstance(code, str) or not re.fullmatch(r'[0-9]{6}', code):
                raise ControlError(400, '종목코드는 숫자 6자리여야 합니다.')
            command.update(code=code, day=now.date().isoformat())
            if action == 'target-add':
                price, qty = params.get('price'), params.get('qty')
                if type(price) is not int or type(qty) is not int or not 1 <= price <= 10_000_000 or not 1 <= qty <= 100_000:
                    raise ControlError(400, '가격과 수량은 양의 정수여야 합니다.')
                command.update(price=price, qty=qty)
        extra = bool((params or {}).get('acct')) and action in POSITION_ACTIONS
        if action in ACCOUNT_ACTIONS:
            _extra_grant_command(command, action, params, state.get('snapshot') or {}, now)
        elif extra:
            _extra_order_command(command, action, params, state.get('snapshot') or {}, now)
        if not extra and action in ('buy', 'cancel', 'bracket'):
            # 2026-11-27 웹 주문: 증권사 기준 계좌 조회(account)가 최근 값일 때만 접수한다. 한도는 주문가능금액이다.
            snapshot = state.get('snapshot') or {}
            age = _fresh(snapshot, now)
            if age is None or age > STALE_AFTER_SEC or POSITION_CAPABILITY[action] not in (snapshot.get('capabilities') or []):
                raise ControlError(409, '에이전트가 이 기능을 지원하지 않거나 상태가 지연됐습니다.')
            if action != 'bracket':
                _manual_time_gate(now)
                _permit_gate(snapshot, now)
            acct = sanitize_account(snapshot.get('account'), now)
            if not acct or (acct['stale'] and action != 'bracket'):
                raise ControlError(409, '증권사 계좌 조회가 최근 값이 아닙니다(장 시간 중 엔진이 갱신).')
            params = params or {}
            code = params.get('code')
            if not isinstance(code, str) or not re.fullmatch(r'[0-9]{6}', code):
                raise ControlError(400, '종목코드는 숫자 6자리여야 합니다.')
            command.update(code=code, day=now.date().isoformat())
            if action == 'bracket':
                _bracket_command(command, params, snapshot, acct, '')
            elif action == 'buy':
                price, qty = params.get('price'), params.get('qty')
                if type(price) is not int or type(qty) is not int or not 1 <= price <= 10_000_000 or not 1 <= qty <= 100_000:
                    raise ControlError(400, '가격과 수량은 양의 정수여야 합니다(지정가 매수만 가능).')
                if acct['orderable'] is None or price * qty > acct['orderable']:
                    raise ControlError(409, '주문가능금액을 초과하거나 확인되지 않았습니다.')
                command.update(_bracket_prices(params, snapshot, price), price=price, qty=qty)
            elif not any(o.get('code') == code for o in acct['pending']):
                raise ControlError(409, '이 종목의 미체결 주문이 없습니다.')
        if not extra and action in ('sell', 'position-drop'):
            snapshot = state.get('snapshot') or {}
            age = _fresh(snapshot, now)
            if age is None or age > STALE_AFTER_SEC or POSITION_CAPABILITY[action] not in (snapshot.get('capabilities') or []):
                raise ControlError(409, '에이전트가 이 기능을 지원하지 않거나 상태가 지연됐습니다.')
            params = params or {}
            code = params.get('code')
            if not isinstance(code, str) or not re.fullmatch(r'[0-9]{6}', code):
                raise ControlError(400, '종목코드는 숫자 6자리여야 합니다.')
            held = [p for p in ((state.get('activity') or {}).get('positions') or []) if p.get('code') == code]
            if not held and action == 'sell':
                # 장부 밖(사용자가 직접 산) 증권사 보유 종목: 증권사 기준 잔고의 매도가능 수량 이내만 접수한다.
                _manual_time_gate(now)
                _permit_gate(snapshot, now)
                acct = sanitize_account(snapshot.get('account'), now)
                broker = [h for h in ((acct or {}).get('holdings') or []) if h.get('code') == code]
                if not acct or acct['stale'] or not broker:
                    raise ControlError(409, '증권사 잔고에서 확인되지 않는 종목입니다.')
                qty = params.get('qty')
                if type(qty) is not int or not 1 <= qty <= (broker[0].get('sellable') or 0):
                    raise ControlError(400, '매도 수량은 매도가능 수량 이내의 양의 정수여야 합니다.')
                command.update(code=code, day=now.date().isoformat(), qty=qty)
            elif not held:
                raise ControlError(409, '장부에 없는 종목입니다.')
            else:
                command.update(code=code, day=now.date().isoformat())
                if action == 'sell':
                    if held[0].get('state') != 'OPEN':
                        raise ControlError(409, '체결이 확인된 보유(OPEN)만 매도할 수 있습니다.')
                    qty = params.get('qty')
                    if type(qty) is not int or not 1 <= qty <= (held[0].get('qty') or 0):
                        raise ControlError(400, '매도 수량은 보유 수량 이내의 양의 정수여야 합니다.')
                    _manual_time_gate(now)
                    _permit_gate(snapshot, now)
                    if qty != held[0].get('qty'):
                        raise ControlError(400, '엔진 장부 종목은 전량만 매도할 수 있습니다.')
                    command.update(qty=qty)
                elif held[0].get('state') != 'PENDING':
                    raise ControlError(409, 'PENDING 기록만 정리할 수 있습니다.')
        if action == LEADER_ACTION:
            snapshot = state.get('snapshot') or {}
            age = _fresh(snapshot, now)
            if age is None or age > STALE_AFTER_SEC or LEADER_CAPABILITY not in (snapshot.get('capabilities') or []):
                raise ControlError(409, '에이전트가 이 기능을 지원하지 않거나 상태가 지연됐습니다.')
            params = params or {}
            on, per, mx = params.get('on'), params.get('perStock'), params.get('maxStocks')
            if type(on) is not bool or type(per) is not int or type(mx) is not int:
                raise ControlError(400, '설정 값 형식 오류')
            if not 100_000 <= per <= 2_000_000 or per % 10_000 or not 1 <= mx <= 3:
                raise ControlError(400, '종목당 상한은 10만~200만 원(1만 원 단위), 종목 수는 1~3개입니다.')
            command.update(on=on, perStock=per, maxStocks=mx)
        if action == 'hold':
            command['day'] = now.strftime('%Y-%m-%d')    # 에이전트는 이 날짜의 플래그만 쓴다(자정 이후 자동 무효).
            command['scope'] = HOLD_SCOPE
        state['pending'] = command
        _save(state)
    audit(account, action, 'QUEUED', command['id'])
    return {'id': command['id'], 'action': action}


_CODE_RE = re.compile(r'^[0-9A-Z]{6}$')


def _int(value):
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _float(value):
    try:
        number = float(value)
        return number if number == number and abs(number) != float('inf') else None
    except (TypeError, ValueError):
        return None


def _text(value, limit):
    return str(value or '').strip()[:limit]


def _candidate_rows(rows):
    out = []
    for row in (rows or [])[:ACTIVITY_MAX_CANDIDATES]:
        if isinstance(row, dict) and _CODE_RE.match(str(row.get('code') or '')):
            reasons = [_text(item, 160) for item in (row.get('reasons') or [])[:5]] if isinstance(row.get('reasons'), list) else []
            out.append({'scanner': _text(row.get('scanner'), 24), 'code': row['code'], 'name': _text(row.get('name'), 24),
                        'score': _float(row.get('score')), 'basePrice': _float(row.get('basePrice')), 'reasons': reasons})
    return out


# 2026-11-20: 주도주 조용한 눌림 전용 칸(비공개 에이전트 PR #4, 기본 꺼짐) 판단 로그 표시용.
# 2026-12-02: 역배열 끝 옆배열 돌파 칸(비공개 에이전트 PR #21, 사용자 승인 실계좌 연결).
_DECISION_SCANNERS = {'pullback', 'doubleBottom', 'invHeadShoulders', 'maCloudBreakout', '9Pay intraday', 'quietLeaderPullback',
                      'revSideBreakout', 'bottomTurn', 'themeRotation', 'eveningDip'}
_DECISION_INTS = ('rank', 'ranked_total', 'slots_used', 'candidates', 'confirm_hits')
_DECISION_NUMBERS = ('base', 'entry_vs_base_pct', 'avg', 'gain_pct', 'net_gain_pct',
                     'peak_gain_pct', 'signal_price', 'checked_price')
_DECISION_SCORE = ('traded_value_eok', 'avg_value_eok', 'volatility_penalty', 'trend_vs_20d')


def _safe_decision(raw):
    """주문 note 원문 대신 화면 복기에 필요한 비식별 수치만 허용한다."""
    if not isinstance(raw, dict):
        return {}
    out = {}
    if isinstance(raw.get('scanner'), str) and raw['scanner'] in _DECISION_SCANNERS:
        out['scanner'] = raw['scanner']
    scan_day = str(raw.get('scan_date') or '')
    if re.fullmatch(r'\d{4}-\d{2}-\d{2}', scan_day):
        out['scan_date'] = scan_day
    for key in _DECISION_INTS:
        val = _int(raw.get(key))
        if val is not None and 0 <= val <= 1000000:
            out[key] = val
    for key in _DECISION_NUMBERS:
        val = _float(raw.get(key))
        if val is not None and abs(val) < 1e10:
            out[key] = val
    if isinstance(raw.get('score'), dict):
        score = {}
        for key in _DECISION_SCORE:
            val = _float(raw['score'].get(key))
            if val is not None and abs(val) < 1e10:
                score[key] = val
        if score:
            out['score'] = score
    return out


ACCOUNT_STALE_SEC = 600
ACCOUNT_ROWS = 100


def sanitize_account(raw, now):
    """에이전트의 ACCOUNT_VIEW(잔고·미체결·주문가능금액)를 허용 필드만 남겨 화면용으로 만든다. 읽기 전용.
    계좌번호·주문번호·원문은 받아도 버린다. 모르는 값은 None(0 아님). asOf가 오래되면 stale."""
    if not isinstance(raw, dict):
        return None
    as_of = _text(raw.get('asOf'), 19)
    age = None
    try:
        parsed = datetime.strptime(as_of, '%Y-%m-%d %H:%M:%S').replace(tzinfo=now.tzinfo)
        age = max(0, int((now - parsed).total_seconds()))
    except ValueError:
        pass
    def rows(key, fields):
        out = []
        for item in (raw.get(key) or [])[:ACCOUNT_ROWS]:
            if isinstance(item, dict):
                out.append({name: (_int(item.get(name)) if kind == 'i' else _text(item.get(name), 40) or None)
                            for name, kind in fields})
        return out
    return {'asOf': as_of or None, 'ageSec': age, 'stale': age is None or age > ACCOUNT_STALE_SEC,
            'orderable': _int(raw.get('orderable')),
            'realized': _int(raw.get('realized')), 'estAsset': _int(raw.get('estAsset')),
            'holdings': rows('holdings', (('code', 's'), ('name', 's'), ('qty', 'i'), ('sellable', 'i'), ('avg', 'i'), ('price', 'i'))),
            'pending': rows('pending', (('code', 's'), ('name', 's'), ('side', 's'), ('qty', 'i'), ('remain', 'i'), ('price', 'i'),
                                        ('status', 's'), ('time', 's')))}


ACCOUNTS_MAX = 4


def sanitize_accounts(raw, now):
    """조회 전용 추가 계좌 목록(최대 4개). 각 항목은 sanitize_account 와 같은 허용 필드에 표시 이름(label)만 더한다.
    주문·취소 검증(주문가능금액·보유·미체결 대조)은 자동매매 계좌(`account`)만 쓰므로 여기 값은 어떤 명령 판단에도 쓰이지 않는다."""
    out = []
    for item in (raw if isinstance(raw, list) else [])[:ACCOUNTS_MAX]:
        view = sanitize_account(item, now)
        label = _text(item.get('label'), 12) if isinstance(item, dict) else ''
        if view and label:
            view['label'] = label
            view['granted'] = bool(item.get('granted')) and not view['stale']
            out.append(view)
    return out


def sanitize_activity(raw):
    """에이전트가 올린 주문·보유·후보 목록을 화면용 필드만 남기고 걸러 저장한다.

    주문번호·상세·비고·계좌·잔고 같은 필드는 아예 받지 않는다(허용 목록 방식). 모양이 틀린 행은 버린다.
    """
    raw = raw if isinstance(raw, dict) else {}
    orders, positions, cands = [], [], []
    for row in (raw.get('orders') or [])[:ACTIVITY_MAX_ORDERS]:
        if not isinstance(row, dict) or not _CODE_RE.match(str(row.get('code') or '')):
            continue
        side = str(row.get('side') or '').upper()
        side = 'BUY' if side == 'MBUY' else side     # 웹 수동 매수·저녁 검색기 매수(장부에서는 엔진 BUY 와 구분)
        if side not in ('BUY', 'SELL'):
            continue
        orders.append({'no': _int(row.get('no')), 'ts': _text(row.get('ts'), 32), 'code': row['code'], 'name': _text(row.get('name'), 24), 'side': side,
                       'qty': _int(row.get('qty')), 'price': _int(row.get('price')),
                       'state': _text(row.get('state'), 12), 'reason': _text(row.get('reason'), 24),
                       'decision': _safe_decision(row.get('decision'))})
    for row in (raw.get('positions') or [])[:100]:
        if isinstance(row, dict) and _CODE_RE.match(str(row.get('code') or '')):
            positions.append({'code': row['code'], 'name': _text(row.get('name'), 24), 'qty': _int(row.get('qty')),
                              'state': _text(row.get('state'), 12), 'buyDay': _text(row.get('buyDay'), 10),
                              'avg': _int(row.get('avg'))})
    block = raw.get('candidates') if isinstance(raw.get('candidates'), dict) else {}
    cands = _candidate_rows(block.get('rows'))
    skips = []
    for row in (raw.get('skips') or [])[:200]:
        if not isinstance(row, dict):
            continue
        day, code = str(row.get('day') or ''), str(row.get('code') or '')
        if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', day) or (code != '*' and not _CODE_RE.fullmatch(code)):
            continue
        skips.append({'day': day, 'code': code, 'reason': _text(row.get('reason'), 48),
                      'count': _int(row.get('count'))})
    bot_orders = []
    for row in (raw.get('botOrders') or [])[:200]:
        if not isinstance(row, dict) or not _CODE_RE.fullmatch(str(row.get('code') or '')):
            continue
        bot_orders.append({'ts': _text(row.get('ts'), 32), 'code': row['code'], 'name': _text(row.get('name'), 24),
                           'qty': _int(row.get('qty')), 'reason': _text(row.get('reason'), 48),
                           'status': _text(row.get('status'), 16)})
    result = {'orders': orders, 'positions': positions, 'skips': skips, 'botOrders': bot_orders,
              'candidates': {'scanDate': _text(block.get('scanDate'), 10), 'rows': cands}}
    if isinstance(block.get('history'), list):
        result['candidates']['history'] = [{'scanDate': _text(day.get('scanDate'), 10), 'rows': _candidate_rows(day.get('rows'))}
                                           for day in block['history'][:ACTIVITY_MAX_HISTORY_DATES] if isinstance(day, dict)]
    return result


def _apply_manual_result(state, result, now):
    """접수(ACCEPTED)된 매도·기록 정리를 봇의 처리 결과로 확정한다. 결과가 오지 않으면 일정 시간 뒤 EXPIRED."""
    last = state.get('last')
    if not isinstance(last, dict) or last.get('result') != 'ACCEPTED':
        return
    if isinstance(result, dict) and result.get('id') and result.get('id') == last.get('id'):
        final = 'DONE' if result.get('ok') is True else 'FAILED'
        last.update(result=final, at=now.isoformat(timespec='seconds'), reason=_text(result.get('reason'), 120))
        audit('agent', last['action'], final, last['reason'])
        # 기록 정리가 끝나면 저장된 활동에서도 해당 PENDING 행을 바로 뺀다(다음 동기화가 다시 보고하면 그대로 표시).
        if final == 'DONE' and last['action'] == 'position-drop' and isinstance(state.get('activity'), dict):
            rows = state['activity'].get('positions') or []
            state['activity']['positions'] = [r for r in rows
                                              if not (r.get('code') == last.get('code') and r.get('state') == 'PENDING')]
    elif time.time() - float(last.get('acceptedAt') or 0) > MANUAL_RESULT_WAIT_SEC:
        last.update(result='EXPIRED', at=now.isoformat(timespec='seconds'), reason='봇 처리 결과 미수신')
        audit('agent', last['action'], 'EXPIRED', last['reason'])


def agent_sync(payload, now=None):
    """에이전트가 올린 상태를 저장하고, 대기 중인 명령(있으면 1건)을 돌려준다."""
    now = now or _now()
    snapshot = payload.get('snapshot')
    ack = payload.get('ack')
    if not isinstance(snapshot, dict):
        raise ControlError(400, 'snapshot 형식 오류')
    with _lock:
        state = _load()
        snapshot['receivedAt'] = now.isoformat(timespec='seconds')
        state['snapshot'] = snapshot
        if 'activity' in payload:
            fresh = sanitize_activity(payload.get('activity'))
            # 과거 후보(history)는 드물게만 오므로 이번에 없으면 이전 값을 유지한다.
            old_hist = ((state.get('activity') or {}).get('candidates') or {}).get('history')
            if 'history' not in fresh['candidates'] and old_hist is not None:
                fresh['candidates']['history'] = old_hist
            state['activity'] = fresh
        pending = state.get('pending')
        if isinstance(ack, dict) and pending and ack.get('id') == pending.get('id'):
            # 매도·기록 정리는 에이전트가 요청 파일만 쓰고 봇이 처리한다. ack ok는 '접수'일 뿐이므로 ACCEPTED로 두고
            # 봇 결과(snapshot.manualResult)가 같은 id로 올라오면 DONE/FAILED로 확정한다.
            result = ('ACCEPTED' if pending['action'] in POSITION_ACTIONS else 'DONE') if ack.get('ok') else 'FAILED'
            state['last'] = {'action': pending['action'], 'result': result, 'at': now.isoformat(timespec='seconds'),
                             'reason': str(ack.get('reason') or '')[:200]}
            if pending['action'] in POSITION_ACTIONS and pending.get('code'):
                state['last'].update(code=pending['code'], id=pending['id'], acceptedAt=time.time())
            if pending.get('acct'):
                state['last']['acct'] = _text(pending['acct'], 12)
            audit(pending.get('account'), pending['action'], result, ack.get('reason') or '')
            state['pending'] = pending = None
        _apply_manual_result(state, snapshot.get('manualResult'), now)
        command = None
        if pending:
            if (time.time() - pending.get('queuedAt', 0)) > COMMAND_TTL_SEC:
                audit(pending.get('account'), pending['action'], 'EXPIRED', pending.get('id'))
                state['last'] = {'action': pending['action'], 'result': 'EXPIRED',
                                 'at': now.isoformat(timespec='seconds'), 'reason': '에이전트가 시간 안에 가져가지 못함'}
                if pending['action'] in POSITION_ACTIONS and pending.get('code'):
                    state['last']['code'] = pending['code']
                state['pending'] = None
            else:
                command = {key: pending[key] for key in ('id', 'action', 'day', 'scope', 'code', 'price', 'qty', 'on', 'perStock', 'maxStocks', 'acct', 'stopPrice', 'takePrice') if key in pending}
        _save(state)
    return {'command': command}
