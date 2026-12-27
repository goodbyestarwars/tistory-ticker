# -*- coding: utf-8 -*-
"""대동여지도 전종목 시세 묶음 - 한 번 받아 모든 방문자가 함께 쓴다(2026-12-27 사용자 지시 "종목표시 속도가 너무 느려").

화면이 300종목씩 10번 차례로 묻던 것을 한 번으로 줄인다. 타이머는 없고 요청이 있을 때만 키움에서 새로 받는다.
가진 값이 오래됐으면 그 값과 조회 시각을 먼저 주고 뒤에서 새로 받는다(refreshing=True면 화면이 다시 묻는다).
거래일 08시가 지나면 전 거래일 묶음은 버린다. 지난 값을 오늘 값으로 보이지 않기 위해서다.
domestic_quotes(5초·300종목 캐시, 52주 고저가 포함)와 달리 전종목을 한 묶음으로 보관하고 52주 값을 조회하지 않는다.
"""
import json
import logging
import os
import threading
import time
from datetime import datetime, timedelta

import broker_quotes
import market_calendar
from snapshot_io import atomic_json

KST = broker_quotes.KST
PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'market_atlas_quotes_cache.json')
OPEN_TTL = 20         # 초. 08~20시 거래일
CLOSED_TTL = 1800
RETRY_SEC = 15        # 실패 뒤 다시 시도하기까지
FIELDS = ['code', 'price', 'changeRate', 'marketCap', 'volume', 'market', 'time']
LOGGER = logging.getLogger('market_atlas_quotes')

_lock = threading.Lock()
_empty = {'session': '', 'rows': {}, 'asOf': '', 'complete': False, 'failed': 0}
_state = dict(_empty)
_flags = {'running': False, 'loaded': False, 'retry_at': 0.0}


def session_key(now):
    """지금 유효한 시세의 거래일. 거래일 08시 전이면 직전 거래일."""
    day = now if now.hour >= 8 else now - timedelta(days=1)
    while not market_calendar.is_kr_trading_day(day):
        day -= timedelta(days=1)
    return day.strftime('%Y-%m-%d')


def _ttl(now):
    return OPEN_TTL if market_calendar.is_kr_trading_day(now) and 8 <= now.hour < 20 else CLOSED_TTL


def _pack(row):
    return [row['code'], row['price'], row['changeRate'], row.get('marketCap'), row['volume'],
            row.get('market') or '', row['time']]


def _load():
    """재시작 뒤 첫 요청에서 저장본을 한 번 읽는다. 없거나 깨졌으면 새로 받는다."""
    if _flags['loaded']:
        return
    _flags['loaded'] = True
    try:
        with open(PATH, encoding='utf-8') as stream:
            saved = json.load(stream)
        datetime.fromisoformat(saved['asOf'])
        _state.update(session=saved['session'], asOf=saved['asOf'], failed=saved['failed'], complete=True,
                      rows={row[0]: row for row in saved['rows'] if len(row) == len(FIELDS)})
    except FileNotFoundError:
        pass
    except Exception:
        LOGGER.warning('atlas snapshot unreadable; refetching', exc_info=True)


def _refresh(session):
    failed = 0
    try:
        info = broker_quotes.listing()
        # NXT 거래 종목(대체로 큰 종목)을 앞에 두어 첫 화면이 빨리 찬다.
        codes = sorted(broker_quotes.listed_stocks(), key=lambda code: (not info[code][1], code))
        if not codes:
            raise RuntimeError('상장 종목 목록이 비어 있습니다.')
        size = broker_quotes.BATCH
        for start in range(0, len(codes), size):
            batch = codes[start:start + size]
            try:
                rows = broker_quotes.fetch_screen(batch, datetime.now(KST), ranges=False)
            except Exception:
                failed += len(batch)
                LOGGER.warning('atlas batch failed', exc_info=True)
                if failed >= size * 3 and failed == start + len(batch):
                    raise RuntimeError('키움 전종목 시세 조회 실패')
                continue
            with _lock:
                if _state['session'] != session:
                    return
                # 새 사전으로 바꿔 끼워, 읽는 쪽은 잠금 밖에서도 안전하다.
                _state['rows'] = {**_state['rows'], **{row['code']: _pack(row) for row in rows}}
                if not _state['complete']:
                    _state['asOf'] = datetime.now(KST).isoformat(timespec='seconds')
        with _lock:
            if _state['session'] != session:
                return
            _state.update(asOf=datetime.now(KST).isoformat(timespec='seconds'), complete=True, failed=failed)
            saved = {'session': session, 'asOf': _state['asOf'], 'failed': failed,
                     'rows': list(_state['rows'].values())}
        try:
            atomic_json(PATH, saved)
        except OSError:
            LOGGER.warning('atlas snapshot save failed', exc_info=True)
    except Exception:
        LOGGER.warning('atlas refresh failed', exc_info=True)
        _flags['retry_at'] = time.monotonic() + RETRY_SEC
    finally:
        _flags['running'] = False


def listed_shares():
    """{코드: 상장주식 수(보통주)}. 거의 변하지 않는 값이라 지난 묶음도 쓴다. 준비 전이면 받기 시작하고 빈 값을 준다."""
    try:
        with open(PATH, encoding='utf-8') as stream:
            rows = json.load(stream)['rows']
    except (OSError, ValueError, KeyError):
        try:
            current = snapshot()
        except RuntimeError:
            return {}
        rows = current['rows'] if current['complete'] else []
    return {row[0]: round(row[3] / row[1]) for row in rows if len(row) == len(FIELDS) and row[1] and row[3]}


def snapshot(now=None):
    """지금 가진 묶음을 즉시 돌려주고, 오래됐으면 뒤에서 새로 받기 시작한다."""
    now = now or datetime.now(KST)
    session = session_key(now)
    start = False
    with _lock:
        _load()
        if _state['session'] != session:
            _state.update(_empty, session=session, rows={})
        age = (now - datetime.fromisoformat(_state['asOf'])).total_seconds() if _state['asOf'] else None
        stale = not _state['complete'] or age is None or age >= _ttl(now)
        if stale and not _flags['running'] and time.monotonic() >= _flags['retry_at'] and broker_quotes.available():
            _flags['running'] = start = True
        result = {'fields': FIELDS, 'rows': _state['rows'], 'asOf': _state['asOf'] or None,
                  'complete': _state['complete'], 'failed': _state['failed'], 'refreshing': _flags['running']}
    if start:
        threading.Thread(target=_refresh, args=(session,), name='atlas-quotes', daemon=True).start()
    if not result['rows'] and not result['refreshing']:
        raise RuntimeError('전종목 시세를 준비하지 못했습니다.')
    result['rows'] = list(result['rows'].values())
    return result
