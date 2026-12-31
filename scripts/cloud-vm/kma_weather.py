# -*- coding: utf-8 -*-
"""서울시청 현재 날씨: 기상청 초단기실황(자동기상관측장비 관측값).

2026-12-31 사용자 지시("기상청 api 쓰게"). 홈 날씨 뱃지의 기온·눈비만 관측값으로 맞추는 보조 자료다.
하늘 상태(맑음·흐림)는 실황에 없어 화면이 기존 Open-Meteo 값을 계속 쓴다. 키가 없거나 실패하면 화면은 Open-Meteo만 쓴다.
"""

import threading
import time
from datetime import datetime, timedelta, timezone

import public_data

URL = 'https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getUltraSrtNcst'
NX, NY = 60, 127                 # 서울시청(중구)이 들어 있는 5km 격자
KST = timezone(timedelta(hours=9))
RELEASE_MINUTE = 12              # 정시 관측은 매시 10분 이후 제공. 여유 2분
OK_TTL, FAIL_TTL = 600, 300
KINDS = {0: 'none', 1: 'rain', 2: 'sleet', 3: 'snow', 5: 'rain', 6: 'sleet', 7: 'snow'}

_lock = threading.Lock()
_cache = {'until': 0.0, 'data': None}


def _value(items, category):
    """결측(±900 이상)과 숫자가 아닌 값은 0으로 바꾸지 않고 None."""
    try:
        value = float(items[category])
    except (KeyError, TypeError, ValueError):
        return None
    return value if abs(value) < 900 else None


def parse(rows, base):
    items = {str(r.get('category')): r.get('obsrValue') for r in rows
             if str(r.get('baseDate')) == base.strftime('%Y%m%d') and str(r.get('baseTime')).zfill(4) == base.strftime('%H%M')}
    pty, temp = _value(items, 'PTY'), _value(items, 'T1H')
    kind = KINDS.get(int(pty)) if pty is not None else None
    if kind is None or temp is None:
        raise public_data.PublicDataUnavailable('기상청 실황에 기온·강수형태가 없습니다.')
    return {'available': True, 'source': '기상청 초단기실황', 'observedAt': base.isoformat(),
            'temperature': temp, 'precipitation': kind, 'rainMm1h': _value(items, 'RN1')}


def fetch(now=None):
    now = now or datetime.now(KST)
    base = (now - timedelta(minutes=RELEASE_MINUTE)).replace(minute=0, second=0, microsecond=0)
    payload = public_data._request_json(URL, {'dataType': 'JSON', 'numOfRows': 20, 'pageNo': 1, 'nx': NX, 'ny': NY,
                                              'base_date': base.strftime('%Y%m%d'), 'base_time': base.strftime('%H%M')}, 'weather')
    return parse(public_data._body_items(payload)[1], base)


def current():
    """방문자 수와 무관하게 10분에 한 번(실패하면 5분에 한 번)만 기상청을 부른다. 오류 원문은 밖으로 내보내지 않는다."""
    with _lock:
        if _cache['data'] is not None and time.time() < _cache['until']:
            return _cache['data']
        try:
            data, ttl = fetch(), OK_TTL
        except Exception as exc:
            public_data.logger.warning('KMA weather unavailable: %s', type(exc).__name__)
            data, ttl = {'available': False, 'source': '기상청 초단기실황'}, FAIL_TTL
        _cache.update(until=time.time() + ttl, data=data)
        return data
