# -*- coding: utf-8 -*-
"""주 시세 원천과 네이버 예비 전환 기록(2026-12-25). 시스템 상태 화면이 읽는다.

API 프로세스 메모리에만 남긴다(재시작하면 비고, 별도 배치 프로세스의 조회는 세지 않는다).
호출부는 주 원천을 시도한 뒤 record(키, 성공 여부)만 부른다.
"""
import threading
import time
from datetime import datetime

import market_clock

_lock = threading.Lock()
_state = {}

SOURCES = (
    ('domestic_quotes', '국내 현재가', '키움', '종목판·검색·호가·관심종목·증시온도', 'broker_quotes'),
    ('index_futures', '국내 지수·주간선물', 'KIS', '홈 지수 줄·주간선물 차트·시장지표', 'kis_index'),
)


def record(key, ok):
    with _lock:
        row = _state.setdefault(key, {'okAt': None, 'failAt': None, 'fails': 0, 'lastOk': True})
        row['lastOk'] = bool(ok)
        if ok:
            row['okAt'] = time.time()
        else:
            row['failAt'] = time.time()
            row['fails'] += 1


def _enabled(module):
    try:
        return bool(__import__(module).available())
    except Exception:
        return False


def rows(now=None, enabled=_enabled):
    now = now or datetime.now(market_clock.KST)
    out = []
    for key, name, provider, screens, module in SOURCES:
        with _lock:
            seen = dict(_state.get(key) or {})
        last = seen.get('failAt') if seen and not seen['lastOk'] else seen.get('okAt')
        if not enabled(module):
            state, note = '의도적 비활성화', '%s를 쓰지 않고 네이버로 받는 설정(또는 키 없음)' % provider
        elif not seen:
            state, note = '정보', '%s · 서버 시작 뒤 아직 조회 없음' % provider
        elif not seen['lastOk']:
            state, note = '주의', '%s를 못 받아 네이버 예비 사용 중 · 시작 뒤 %d번' % (provider, seen['fails'])
        else:
            state, note = '정상', provider + (' · 시작 뒤 네이버 예비 %d번' % seen['fails'] if seen['fails'] else '')
        out.append({'id': 'src_' + key, 'name': name, 'kind': '%s 우선' % provider, 'screens': screens,
                    'state': state, 'note': note,
                    'lastAt': datetime.fromtimestamp(last, market_clock.KST).isoformat(timespec='seconds') if last else None,
                    'ageSec': int(now.timestamp() - last) if last else None})
    return out
