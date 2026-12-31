"""비회원 시장지표 5분 맛보기(2027-01-01 사용자 지시 "그냥 5분으로 해").

시작 시각을 서버가 서명한 쿠키에 담고, 남은 시간은 화면이 아니라 서버가 매 요청마다 계산한다.
하루(KST) 한 번이며, 쿠키를 지우고 다시 시작하는 것은 접속 주소당 하루 START_LIMIT번까지만 받는다
(통신사 공용 주소를 여러 사람이 쓰므로 1번으로 막지 않는다). 주소는 메모리에만 두고 저장·기록하지 않는다.
여는 것은 시장 전체 자료뿐이다. 종목 시세·검색기·종목 순위·실시간 소켓은 계속 닫혀 있다.
"""
import hashlib
import hmac
import threading
import time
from collections import OrderedDict
from datetime import datetime, timedelta, timezone

KST = timezone(timedelta(hours=9))
COOKIE = '__Host-ninepay_trial'
SCREEN = 'indicators'
TRIAL_SEC = 5 * 60
COOKIE_MAX_AGE = 24 * 60 * 60
START_LIMIT = 3
MAX_TRACKED = 5000
# 시장지표 화면이 쓰는 시장 전체 자료. /investor-trend 아래의 종목 순위는 넣지 않는다.
DATA_PATHS = ('/futures', '/investor-trend', '/investor-trend/history', '/market-participation', '/option-flow')
DATA_PREFIXES = ('/futures/',)

_lock = threading.Lock()
_starts = OrderedDict()   # (날짜, 접속 주소) -> 오늘 시작 횟수


def _day(ts):
    return datetime.fromtimestamp(ts, KST).strftime('%Y-%m-%d')


def _sign(secret, stamp):
    return hmac.new(secret.encode('utf-8'), ('trial.' + stamp).encode('ascii'), hashlib.sha256).hexdigest()


def issue(secret, now=None):
    stamp = str(int(time.time() if now is None else now))
    return stamp + '.' + _sign(secret, stamp)


def started_at(value, secret):
    """서명이 맞는 시작 시각(초). 없거나 고친 쿠키면 None."""
    stamp, _, signature = str(value or '').partition('.')
    if not secret or not stamp.isdigit() or len(stamp) > 12 or not signature.isascii():
        return None
    return int(stamp) if hmac.compare_digest(signature, _sign(secret, stamp)) else None


def status(value, secret, now=None):
    now = time.time() if now is None else now
    start = started_at(value, secret)
    remaining = 0 if start is None or start > now + 5 else max(0, int(start + TRIAL_SEC - now))
    if remaining:
        state = 'active'
    else:
        state = 'used' if start is not None and _day(start) == _day(now) else 'available'
    return {'state': state, 'remainingSec': min(remaining, TRIAL_SEC), 'minutes': TRIAL_SEC // 60}


def is_data_path(method, path):
    return method == 'GET' and (path in DATA_PATHS or str(path).startswith(DATA_PREFIXES))


def allows(value, secret, method, path, now=None):
    return is_data_path(method, path) and status(value, secret, now)['state'] == 'active'


def take_start(address, now=None):
    """이 접속 주소가 오늘 더 시작할 수 있으면 횟수를 올리고 True."""
    key = (_day(time.time() if now is None else now), str(address or 'unknown'))
    with _lock:
        count = _starts.get(key, 0)
        if count >= START_LIMIT:
            return False
        _starts[key] = count + 1
        _starts.move_to_end(key)
        while len(_starts) > MAX_TRACKED:
            _starts.popitem(last=False)
        return True
