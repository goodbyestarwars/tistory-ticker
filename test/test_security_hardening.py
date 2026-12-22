"""2026-12-23 보안 점검 회귀: 본문 상한, 진단 API 인증, 서버 키 대입 차단, 외부 스크립트 무결성, 외부 링크 스킴."""
import ast
import json
import re
import time
import unittest
from collections import OrderedDict, deque
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
MAIN = (ROOT / 'scripts/cloud-vm/main.py').read_text(encoding='utf-8')


def load(names, scope):
    tree = ast.parse(MAIN)
    tree.body = [n for n in tree.body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) and n.name in names]
    assert len(tree.body) == len(names)
    exec(compile(tree, 'main.py', 'exec'), scope)
    return scope


class BodyLimitTests(unittest.TestCase):
    def setUp(self):
        app = FastAPI()
        scope = load({'_json_object'}, dict(HTTPException=HTTPException, json=json))

        @app.put('/x')
        async def put(request: Request):
            return await scope['_json_object'](request, 64)

        self.client = TestClient(app)

    def test_accepts_object_and_rejects_the_rest(self):
        self.assertEqual(self.client.put('/x', content='{"a":1}').json(), {'a': 1})
        self.assertEqual(self.client.put('/x', content='[1]').status_code, 400)
        self.assertEqual(self.client.put('/x', content='{').status_code, 400)
        self.assertEqual(self.client.put('/x', content=b'\xff\xfe\x00').status_code, 400)
        self.assertEqual(self.client.put('/x', content='{"a":"' + 'x' * 100 + '"}').status_code, 413)

    def test_no_route_reads_an_unbounded_json_body(self):
        self.assertNotIn('await request.json()', MAIN)


class ApiKeyGuessTests(unittest.TestCase):
    def setUp(self):
        self.good = 'right-key'
        self.scope = load({'_api_key_guess_blocked'}, dict(
            time=time, deque=deque, _api_key_failures=OrderedDict(), _API_KEY_FAIL_WINDOW_SEC=600, _API_KEY_FAIL_MAX=10,
            _RATE_LIMIT_MAX_TRACKED_KEYS=3, _has_server_api_key=lambda r: r.headers.get('x-api-key') == self.good))

    def call(self, key, ip='203.0.113.5'):
        request = type('R', (), {'headers': {'x-api-key': key} if key else {}, 'client': type('C', (), {'host': ip})()})()
        return self.scope['_api_key_guess_blocked'](request)

    def test_blocks_after_ten_wrong_keys_even_with_the_right_one(self):
        self.assertFalse(any(self.call('no') for _ in range(10)))
        self.assertTrue(self.call('no'))
        self.assertTrue(self.call(self.good))
        self.assertFalse(self.call(None))
        self.assertFalse(self.call(self.good, ip='203.0.113.9'))

    def test_loopback_and_correct_keys_are_never_counted(self):
        self.assertFalse(any(self.call('no', ip='127.0.0.1') for _ in range(50)))
        self.assertFalse(any(self.call(self.good) for _ in range(50)))
        for i in range(20):
            self.call('no', ip='198.51.100.%d' % i)
        self.assertLessEqual(len(self.scope['_api_key_failures']), 3)


class StaticContracts(unittest.TestCase):
    def test_overseas_probe_needs_admin_or_server_key(self):
        start = MAIN.index("@app.get('/health/overseas-quote')")
        body = MAIN[start:MAIN.index('def _volume_profile_board_codes', start)]
        self.assertIn('_autotrader_admin(request)', body)
        self.assertIn("_check_rate_limit('health_overseas_quote'", body)
        self.assertNotIn('str(exc)', body)

    def test_middleware_checks_key_guessing_first(self):
        body = MAIN[MAIN.index('async def restrict_stock_data'):]
        self.assertLess(body.index('_api_key_guess_blocked(request)'), body.index('is_restricted_path'))

    def test_runtime_state_is_not_tracked(self):
        self.assertIn('**/access_policy_state.json', (ROOT / '.gitignore').read_text(encoding='utf-8'))

    def test_cdn_chart_library_has_one_loader_with_integrity(self):
        users = [p.name for p in (ROOT / 'js').glob('*.js') if 'unpkg.com/' in p.read_text(encoding='utf-8')]
        self.assertEqual(sorted(users), ['chart-core.js', 'skin-shell.js'])
        hashes = {re.search(r"LWC_SRI = '(sha384-[^']+)'", (ROOT / 'js' / n).read_text(encoding='utf-8')).group(1) for n in users}
        self.assertEqual(len(hashes), 1)

    def test_feed_links_go_through_scheme_check(self):
        # escapeHtml은 javascript: 스킴을 막지 못한다. 외부 피드 링크는 NineUI.safeUrl을 거친다.
        bad = re.compile(r"href=\"' ?\+ ?(?:esc|escapeHtml|escapeAttr|escapeHomeHtml)\((?:item|it|a|event|disc|entry\.item|row)\.(?:link|url)\b(?!\.)")
        for path in (ROOT / 'js').glob('*.js'):
            hits = bad.findall(path.read_text(encoding='utf-8'))
            self.assertEqual(hits, [], path.name)


if __name__ == '__main__':
    unittest.main()
