"""2026-12-08 Google Apps Script(ticker-proxy) 웹앱 배포가 사라져(404) GAS 의존을 없앤다.

`gas/ticker-proxy.gs` 원본을 그대로 쓰고(응답 계약 동일), Node 런타임 `gas_shim.js`를
요청마다 한 번 실행한다(상시 프로세스 추가 없음). 화면은 GAS 주소 대신 `/gas`를 부른다.

- 공개 요청은 정해진 기능만 제공하고 내부 API 키의 사용 범위를 제한한다.
- doPost(marketComments, Groq)는 GAS에서도 비활성(callGroqJson_ → null)이라 열지 않는다.
- 같은 쿼리는 짧게 메모리 캐시하고, 동시에 도는 Node 프로세스 수를 제한한다.
"""
import json
import os
import subprocess
import threading
import time
from collections import OrderedDict

HERE = os.path.dirname(os.path.abspath(__file__))


def _first_existing(*paths):
    for p in paths:
        if os.path.exists(p):
            return p
    return paths[0]


# VM 배포는 scripts/cloud-vm/*.py만 앱 루트로 복사한다. JS/GS는 저장소 원위치에서 읽는다.
SHIM = _first_existing(os.path.join(HERE, 'scripts', 'cloud-vm', 'gas_shim.js'), os.path.join(HERE, 'gas_shim.js'))
SOURCE = _first_existing(os.path.join(HERE, 'gas', 'ticker-proxy.gs'), os.path.join(HERE, '..', '..', 'gas', 'ticker-proxy.gs'))
NODE = os.environ.get('GAS_SHIM_NODE') or 'node'
CACHE_DIR = os.environ.get('GAS_SHIM_CACHE_DIR') or os.path.join(HERE, '.gas_shim_cache')
TIMEOUT_SEC = 45
MAX_PARALLEL = 4
MEMO_TTL_SEC = 15
MEMO_MAX = 300

# GAS doGet이 실제로 처리하는 키만 넘긴다(그 밖의 쿼리·캐시버스터는 버린다).
ALLOWED_KEYS = ('codes', 'market', 'news', 'code', 'name', 'marketAnalysis', 'action', 'symbol',
                'marketTemp', 'marketTempBriefing', 'bubble', 'rankNews', 'patternScan', 'patternChart',
                'pattern', 'scanDate', 'investSignal', 'strategyScan')

_sem = threading.BoundedSemaphore(MAX_PARALLEL)
_memo = OrderedDict()
_memo_lock = threading.Lock()
_inflight = {}

_PUBLIC_FLAGS = frozenset(('market', 'news', 'rankNews', 'marketAnalysis'))
_PUBLIC_ACTIONS = frozenset(('kospiFuturesAnalysis', 'subIndexAnalysis', 'flowAiSummary', 'priceReason'))
_SELECTORS = frozenset(ALLOWED_KEYS) - {'code', 'name', 'symbol', 'pattern', 'scanDate'}


def scope(params):
    selectors = _SELECTORS.intersection(params)
    if not selectors:
        return 'public'
    if len(selectors) == 1:
        selector = next(iter(selectors))
        if (selector in _PUBLIC_FLAGS and params[selector] == '1') or (
            selector == 'action' and params[selector] in _PUBLIC_ACTIONS
        ):
            return 'public'
        if selector in ('marketTemp', 'marketTempBriefing') and params[selector] == '1':
            return 'member'
        if selector == 'action' and params[selector] in ('indexChart', 'domesticFundsAnalysis'):
            return 'member'
    return 'admin'


def clean_params(query):
    out = {}
    for key in ALLOWED_KEYS:
        value = query.get(key)
        if value is None:
            continue
        value = str(value)[:2000]
        out[key] = value
    return out


def _run(params, access):
    env = dict(os.environ)
    env['GAS_SHIM_CACHE_DIR'] = os.path.join(CACHE_DIR, 'access-v1', access)
    env['GAS_SHIM_SOURCE'] = SOURCE
    env['GAS_SHIM_ACCESS'] = access
    env.setdefault('GAS_SHIM_LOCAL_API', 'http://127.0.0.1:8080')
    with _sem:
        proc = subprocess.run([NODE, SHIM], input=json.dumps({'method': 'GET', 'params': params}).encode('utf-8'),
                              capture_output=True, timeout=TIMEOUT_SEC, env=env)
    text = proc.stdout.decode('utf-8', 'replace').strip()
    if not text:
        raise RuntimeError('gas shim empty output: ' + proc.stderr.decode('utf-8', 'replace')[-300:])
    json.loads(text)  # 계약: 항상 JSON. 아니면 실패로 본다.
    return text


def handle(params, access):
    """정리된 파라미터로 doGet 결과(JSON 문자열)를 돌려준다. 같은 요청은 합치고 짧게 캐시한다."""
    key = json.dumps((access, params), sort_keys=True, ensure_ascii=False)
    now = time.time()
    with _memo_lock:
        hit = _memo.get(key)
        if hit and now - hit[0] < MEMO_TTL_SEC:
            return hit[1]
        event = _inflight.get(key)
        owner = event is None
        if owner:
            event = _inflight[key] = threading.Event()
    if not owner:
        event.wait(TIMEOUT_SEC + 5)
        with _memo_lock:
            hit = _memo.get(key)
        if hit:
            return hit[1]
        return _run(params, access)
    try:
        text = _run(params, access)
        with _memo_lock:
            _memo[key] = (time.time(), text)
            _memo.move_to_end(key)
            while len(_memo) > MEMO_MAX:
                _memo.popitem(last=False)
        return text
    finally:
        with _memo_lock:
            _inflight.pop(key, None)
        event.set()
