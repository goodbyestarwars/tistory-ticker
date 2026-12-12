"""관리자 > 계좌관리 화면의 2차 비밀번호 잠금(2026-12-04 사용자 지시).

Google 관리자 세션에 더해, 계좌 상태·명령 API(/autotrader/status, /autotrader/command)는
이 비밀번호로 잠금을 푼 브라우저에만 응답한다. 화면 표시 조건이 아니라 서버 판정이다.

- 비밀번호는 PBKDF2-SHA256(무작위 salt) 해시만 VM 비공개 파일(account_lock_state.json)에 저장한다. 원문은 저장·로그하지 않는다.
- 최초 1회는 화면에서 관리자가 직접 설정한다. 이후 변경은 현재 비밀번호가 필요하다.
- 5회 연속 틀리면 15분 동안 모든 시도를 거부한다(파일에 남아 재시작에도 유지).
- 잠금 해제 표시는 서명된 쿠키(30분 무사용 만료, 상태 조회마다 연장)이며 Google 계정 이메일에 묶인다.
  다시 잠그거나 비밀번호를 바꾸면 이전 해제를 모두 무효화한다.
- 비밀번호를 잊으면 VM에서 account_lock_state.json을 지우면 다음 접속 때 새로 설정한다.
"""
import hashlib
import hmac
import json
import os
import secrets
import threading
import time

import snapshot_io

HERE = os.path.dirname(os.path.abspath(__file__))
STATE_PATH = os.path.join(HERE, 'account_lock_state.json')
COOKIE = 'nine_acct_unlock'
UNLOCK_TTL_SEC = 30 * 60
MAX_FAILS = 5
LOCKOUT_SEC = 15 * 60
MIN_LEN = 4
MAX_LEN = 64
ITERATIONS = 200_000
_LOCK = threading.Lock()


class LockError(Exception):
    def __init__(self, status, detail):
        super().__init__(detail)
        self.status = status
        self.detail = detail


def _load():
    try:
        with open(STATE_PATH, encoding='utf-8') as stream:
            data = json.load(stream)
        return data if isinstance(data, dict) else {}
    except (OSError, ValueError):
        return {}


def _save(state):
    snapshot_io.atomic_json(STATE_PATH, state)


def _hash(password, salt_hex, iterations):
    return hashlib.pbkdf2_hmac('sha256', password.encode('utf-8'), bytes.fromhex(salt_hex), int(iterations)).hex()


def _valid_new(password):
    if not isinstance(password, str) or not (MIN_LEN <= len(password) <= MAX_LEN) or password != password.strip():
        raise LockError(400, f'비밀번호는 앞뒤 공백 없이 {MIN_LEN}~{MAX_LEN}자로 정해 주세요.')
    return password


def _fresh_secret(state, password, email, now):
    salt = secrets.token_hex(16)
    state.update({'salt': salt, 'hash': _hash(password, salt, ITERATIONS), 'iterations': ITERATIONS,
                  'tokenKey': secrets.token_hex(32), 'fails': 0, 'lockedUntil': 0,
                  'updatedAt': int(now), 'updatedBy': str(email or '')[:200]})
    return state


def configured(state=None):
    state = _load() if state is None else state
    return bool(state.get('hash') and state.get('salt') and state.get('tokenKey'))


def _locked_until(state, now):
    until = float(state.get('lockedUntil') or 0)
    return until if until > now else 0


def _check_password(state, password, now):
    """맞으면 실패 횟수를 0으로, 틀리면 1 올리고 한도에서 15분 잠근다. 호출자가 _LOCK을 잡는다."""
    if _locked_until(state, now):
        raise LockError(429, '비밀번호를 여러 번 틀려 잠시 잠겼습니다. 15분 뒤 다시 시도해 주세요.')
    ok = isinstance(password, str) and 0 < len(password) <= MAX_LEN and hmac.compare_digest(
        _hash(password, state['salt'], int(state.get('iterations') or ITERATIONS)), state['hash'])
    if ok:
        if state.get('fails') or state.get('lockedUntil'):
            state['fails'], state['lockedUntil'] = 0, 0
            _save(state)
        return
    fails = int(state.get('fails') or 0) + 1
    state['fails'] = 0 if fails >= MAX_FAILS else fails
    if fails >= MAX_FAILS:
        state['lockedUntil'] = int(now + LOCKOUT_SEC)
    _save(state)
    if fails >= MAX_FAILS:
        raise LockError(429, '비밀번호를 여러 번 틀려 15분 동안 잠겼습니다.')
    raise LockError(401, f'비밀번호가 맞지 않습니다. ({fails}/{MAX_FAILS})')


def _sign(key, email, exp):
    msg = f'{exp}.{hashlib.sha256(str(email or "").lower().encode("utf-8")).hexdigest()}'
    return f'{exp}.' + hmac.new(bytes.fromhex(key), msg.encode('utf-8'), hashlib.sha256).hexdigest()


def issue(email, now=None, state=None):
    state = _load() if state is None else state
    if not configured(state):
        raise LockError(423, '계좌관리 비밀번호가 아직 설정되지 않았습니다.')
    now = time.time() if now is None else now
    return _sign(state['tokenKey'], email, int(now + UNLOCK_TTL_SEC))


def is_unlocked(token, email, now=None, state=None):
    state = _load() if state is None else state
    if not (token and configured(state)):
        return False
    now = time.time() if now is None else now
    try:
        exp = int(str(token).split('.', 1)[0])
    except ValueError:
        return False
    return exp > now and hmac.compare_digest(_sign(state['tokenKey'], email, exp), str(token))


def view(token, email, now=None):
    state = _load()
    now = time.time() if now is None else now
    return {'configured': configured(state), 'unlocked': is_unlocked(token, email, now, state),
            'lockedUntil': _locked_until(state, now) or None, 'ttlSec': UNLOCK_TTL_SEC}


def revoke(token, email):
    with _LOCK:
        state = _load()
        if is_unlocked(token, email, state=state):
            state['tokenKey'] = secrets.token_hex(32)
            _save(state)


def renew(token, email):
    with _LOCK:
        state = _load()
        now = time.time()
        if is_unlocked(token, email, now, state):
            return issue(email, now, state)
        return None


def setup(password, email, now=None):
    now = time.time() if now is None else now
    _valid_new(password)
    with _LOCK:
        state = _load()
        if configured(state):
            raise LockError(409, '이미 비밀번호가 설정되어 있습니다. 현재 비밀번호로 잠금을 풀어 주세요.')
        _save(_fresh_secret(state, password, email, now))
        return issue(email, now, state)


def unlock(password, email, now=None):
    now = time.time() if now is None else now
    with _LOCK:
        state = _load()
        if not configured(state):
            raise LockError(423, '계좌관리 비밀번호가 아직 설정되지 않았습니다.')
        _check_password(state, password, now)
        return issue(email, now, state)


def change(current, password, email, now=None):
    now = time.time() if now is None else now
    _valid_new(password)
    with _LOCK:
        state = _load()
        if not configured(state):
            raise LockError(423, '계좌관리 비밀번호가 아직 설정되지 않았습니다.')
        _check_password(state, current, now)
        _save(_fresh_secret(state, password, email, now))
        return issue(email, now, state)
