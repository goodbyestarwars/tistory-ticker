"""사이트 공통 색 설정(2026-12-27). 읽기는 공개, 쓰기는 main.py가 Google 관리자·허용 출처를 확인한다.

색 이름과 적용 위치는 js/skin-shell.js NineColors가 소유하고, 여기서는 이름·형식만 검증해 저장한다.
colors가 None이면 아무도 색을 정하지 않은 상태로, 사이트는 CSS에 적힌 원래 색을 쓴다.
mine은 관리자가 보관한 '내 스타일'이다. 다른 스타일을 적용하거나 기본 색으로 돌아가도 지워지지 않고, 저장한 적이 없으면 항목이 없다.
"""
import json
import os
import re
import threading
from contextlib import contextmanager
from datetime import datetime, timezone

import snapshot_io

STATE_PATH = os.environ.get('SITE_COLORS_PATH') or os.path.join(os.path.dirname(os.path.abspath(__file__)), 'site_colors_state.json')
_BOTH = ('page', 'card', 'inner', 'panel', 'line', 'strong', 'ink', 'sub', 'mute', 'accent', 'select', 'hover',
         'up', 'down', 'candleUp', 'candleDown')
# 뒤에 더한 색. 이름이 늘어나기 전 화면이나 저장값에는 없을 수 있고, 없으면 화면이 기본값을 쓴다.
_ADDED = ('link', 'ok', 'warn', 'bad', 'violet', 'teal', 'pink', 'infoBg', 'okBg', 'warnBg', 'badBg', 'violetBg')
KEYS = {'light': _BOTH + ('barUp', 'barDown'), 'dark': _BOTH}   # 다크의 막대는 상승·하락 숫자 색을 그대로 쓴다
HISTORY_LIMIT = 50
_HEX = re.compile(r'#[0-9A-Fa-f]{6}')
_lock = threading.Lock()


class Conflict(ValueError):
    pass


def normalize(colors):
    """None(원래 색) 또는 라이트·다크 전체 색. 일부만 온 값은 섞인 화면이 되므로 받지 않는다."""
    if colors is None:
        return None
    if not isinstance(colors, dict) or set(colors) != set(KEYS):
        raise ValueError('라이트·다크 색을 모두 보내 주세요.')
    result = {}
    for mode, keys in KEYS.items():
        values = colors[mode]
        if not isinstance(values, dict) or set(values) - set(_ADDED) != set(keys):
            raise ValueError('색 항목이 맞지 않습니다.')
        if any(not isinstance(v, str) or not _HEX.fullmatch(v) for v in values.values()):
            raise ValueError('색 번호는 #RRGGBB 형식이어야 합니다.')
        result[mode] = {key: values[key].upper() for key in keys + _ADDED if key in values}
    return result


def _load():
    try:
        with open(STATE_PATH, encoding='utf-8') as stream:
            state = json.load(stream)
    except FileNotFoundError:
        return {'colors': None, 'revision': 0, 'updatedAt': None, 'history': []}
    if (not isinstance(state, dict) or type(state.get('revision')) is not int or state['revision'] < 0
            or not isinstance(state.get('history'), list)):
        raise ValueError('저장된 색 설정을 읽을 수 없습니다.')
    state['colors'] = normalize(state.get('colors'))
    if state.get('mine') is not None:
        state['mine'] = normalize(state['mine'])
    return state


def _public(state):
    keys = ('colors', 'revision', 'updatedAt') + (('mine',) if state.get('mine') else ())
    return {key: state.get(key) for key in keys}


def view():
    return _public(_load())


@contextmanager
def _writing():
    with _lock:
        with open(STATE_PATH + '.lock', 'a') as handle:
            if os.name == 'posix':
                import fcntl
                fcntl.flock(handle, fcntl.LOCK_EX)
            try:
                yield
            finally:
                if os.name == 'posix':
                    fcntl.flock(handle, fcntl.LOCK_UN)


def update(body, actor):
    if not isinstance(body, dict) or not {'colors', 'mine'} & set(body) or type(body.get('revision')) is not int:
        raise ValueError('화면을 다시 열어 주세요.')
    changed = {key: normalize(body[key]) for key in ('colors', 'mine') if key in body}
    if 'mine' in changed and changed['mine'] is None:
        raise ValueError('내 스타일로 저장할 색을 보내 주세요.')
    with _writing():
        state = _load()   # 손상된 파일은 덮어쓰지 않는다
        if body['revision'] != state['revision']:
            raise Conflict('다른 곳에서 색을 바꿨습니다. 새로고침한 뒤 다시 저장해 주세요.')
        now, revision = datetime.now(timezone.utc).isoformat(), state['revision'] + 1
        entry = dict(changed, revision=revision, at=now, actor=actor)
        saved = {'colors': changed.get('colors', state['colors']), 'revision': revision, 'updatedAt': now,
                 'history': (state['history'] + [entry])[-HISTORY_LIMIT:]}
        mine = changed.get('mine') or state.get('mine')
        if mine:
            saved['mine'] = mine
        snapshot_io.atomic_json(STATE_PATH, saved)
        return _public(saved)
