"""2026-12-23 보안 점검 회귀: 본문 상한, 진단 API 인증, 서버 키 대입 차단, 외부 스크립트 무결성, 외부 링크 스킴."""
import ast
import json
import re
import sys
import tempfile
import time
import unittest
from collections import OrderedDict, deque
from email.utils import formatdate
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / 'scripts'), str(ROOT / 'scripts/cloud-vm')]

import domestic_news  # noqa: E402
import industry_classification  # noqa: E402
import krx_map_io  # noqa: E402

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


class PublicNewsInputTests(unittest.TestCase):
    """방문자가 정한 이름·검색어·fresh로 저장된 뉴스나 외부 호출 한도를 바꾸지 못한다(2026-12-27)."""

    def setUp(self):
        self.calls = []

        def get_news(*args, **kwargs):
            self.calls.append((args, kwargs))
            return {'items': []}

        self.refreshed = []
        scope = dict(
            HTTPException=HTTPException, Request=Request, Query=Query, GOOGLE_AUTH=SimpleNamespace(configured=False),
            _has_server_api_key=lambda r: r.headers.get('x-api-key') == 'k', _check_rate_limit=lambda *a, **k: None,
            _note_domestic_news_real_hit=lambda r: None, envelope=lambda data: data,
            industry_classification=SimpleNamespace(listed_names=lambda: {'000020': '동화약품'}),
            domestic_news=SimpleNamespace(get_news=get_news, get_disclosures=lambda limit, fresh: self.calls.append(('dart', fresh)) or []),
            news_window=SimpleNamespace(recent_items=lambda items, *a, **k: items),
            news_aggregator=SimpleNamespace(rss_source_status=lambda m: [], get_official_news=lambda m: [],
                                            get_general_news=lambda **k: []),
            os=SimpleNamespace(environ={}), _GLOBAL_NEWS_LIMIT=1, _GENERAL_NEWS_WARM_AHEAD_TTL_SEC=1, _DOMESTIC_DART_LIMIT=1,
            _build_flash_items=lambda *a: [], _domestic_market_indicators_cache={'t': 0, 'data': 'saved'},
            _refresh_domestic_market_indicators=lambda: self.refreshed.append(1) or 'new')
        app = FastAPI()
        scope['app'] = app
        load({'_trusted_caller', 'domestic_news_endpoint', 'domestic_market_indicators_endpoint'}, scope)
        self.client = TestClient(app)
        self.local = TestClient(app, client=('127.0.0.1', 1))

    def test_stock_name_comes_from_the_listing_not_the_visitor(self):
        self.assertEqual(self.client.get('/domestic-news?code=000020&name=아무말').status_code, 200)
        args, kwargs = self.calls[-1]
        self.assertEqual(args[:3], ('000020', '동화약품', ''))
        self.assertTrue(kwargs['visitor'])
        self.client.get('/domestic-news?code=999999&name=아무말')
        self.assertEqual(self.calls[-1][0][:3], ('999999', '', ''))

    def test_free_text_search_is_for_the_server_and_admin_only(self):
        self.assertEqual(self.client.get('/domestic-news?query=아무말').status_code, 403)
        self.assertEqual(self.client.get('/domestic-news?name=아무말').status_code, 400)
        self.assertEqual(self.calls, [])
        self.assertEqual(self.client.get('/domestic-news?name=동화약품').status_code, 200)
        self.assertEqual(self.client.get('/domestic-news?query=아무말', headers={'x-api-key': 'k'}).status_code, 200)
        self.assertFalse(self.calls[-1][1]['visitor'])

    def test_fresh_is_ignored_for_visitors_and_kept_for_the_warmer(self):
        self.client.get('/domestic-news?fresh=1')
        self.assertEqual(self.calls[-1], ('dart', False))
        self.local.get('/domestic-news?fresh=1')
        self.assertEqual(self.calls[-1], ('dart', True))
        self.assertEqual(self.client.get('/domestic-market-indicators?fresh=1').json(), 'saved')
        self.assertEqual(self.refreshed, [])
        self.assertEqual(self.local.get('/domestic-market-indicators?fresh=1').json(), 'new')
        self.assertIn('fresh = fresh and _trusted_caller(request)', MAIN.split('def weekly_report_endpoint')[1][:1500])


class StockNewsStorageTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.searched = []
        for target, name, value in (
                (domestic_news, 'CACHE_DB_FILE', str(Path(folder.name) / 'n.db')),
                (domestic_news.naver_news, 'search_news', self.search),
                (domestic_news, '_naver_stock_news_items', lambda *a: []),
                (domestic_news, '_disclosure_items', lambda *a, **k: [])):
            patch = mock.patch.object(target, name, value)
            patch.start()
            self.addCleanup(patch.stop)
        patch = mock.patch.dict('os.environ', NAVER_APIHUB_CLIENT_ID='i', NAVER_APIHUB_CLIENT_SECRET='s')
        patch.start()
        self.addCleanup(patch.stop)

    def search(self, query, *args, **kwargs):
        self.searched.append(query)
        name = query.replace(' 주식', '')
        return [{'title': '%s 소식 %d' % (name, i), 'link': 'https://n.example/%s/%d' % (name, i), 'description': '',
                 'pubDate': formatdate(time.time() - 60 * i), 'source': 't'} for i in range(12)]

    def test_rows_saved_under_another_name_are_not_shown_for_the_stock(self):
        domestic_news.get_news('000020', '아무말')
        titles = [row['title'] for row in domestic_news.get_news('000020', '동화약품')['items']]
        self.assertTrue(titles)
        self.assertTrue(all(title.startswith('동화약품') for title in titles), titles)
        self.assertEqual(domestic_news.get_news('000020', '동화약품')['source'], 'cache')

    def test_unknown_code_does_not_spend_a_search(self):
        domestic_news.get_news('999999', '')
        self.assertEqual(self.searched, [])


class ListedNameTests(unittest.TestCase):
    def test_matches_the_browser_listing(self):
        data = krx_map_io.parse((ROOT / 'data/krx_map.js').read_text(encoding='utf-8'))
        expected = {code: name for name, code in list(data.map.items()) + [tuple(row) for row in data.etn]}
        self.assertEqual(industry_classification.listed_names(), expected)


if __name__ == '__main__':
    unittest.main()
