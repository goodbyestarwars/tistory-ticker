"""비회원 5분 맛보기: 서명·만료·하루 한 번·접속 주소 한도·경로 범위와 실제 라우트."""
import ast
import json
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts/cloud-vm'))
import access_policy
import access_trial as T

NOW = 1798765200   # 2027-01-01 10:00 KST
KEY = 'k' * 32
ORIGIN = {'Origin': 'https://ghlee.tistory.com'}


class TrialTests(unittest.TestCase):
    def setUp(self):
        T._starts.clear()

    def test_five_minutes_then_used_until_next_day(self):
        cookie = T.issue(KEY, NOW)
        self.assertEqual(T.status(cookie, KEY, NOW), {'state': 'active', 'remainingSec': 300, 'minutes': 5})
        self.assertEqual(T.status(cookie, KEY, NOW + 299)['remainingSec'], 1)
        self.assertEqual(T.status(cookie, KEY, NOW + 300)['state'], 'used')
        self.assertEqual(T.status(cookie, KEY, NOW + 86400)['state'], 'available')

    def test_forged_or_edited_cookie_is_not_active(self):
        cookie = T.issue(KEY, NOW)
        for bad in (None, '', 'x', cookie[:-1] + ('0' if cookie[-1] != '0' else '1'), str(NOW + 100) + '.' + cookie.split('.')[1],
                    T.issue('other' * 8, NOW), T.issue(KEY, NOW + 3600), str(NOW) + '.한글'):
            self.assertNotEqual(T.status(bad, KEY, NOW)['state'], 'active', bad)
        self.assertNotEqual(T.status(T.issue('', NOW), '', NOW)['state'], 'active', '비밀값이 없으면 열지 않는다')

    def test_only_market_wide_reads(self):
        cookie = T.issue(KEY, NOW)
        for path in ('/futures', '/futures/investor-flow', '/investor-trend/history', '/market-participation', '/option-flow'):
            self.assertTrue(T.allows(cookie, KEY, 'GET', path, NOW), path)
            self.assertTrue(access_policy.is_member_data_path(path), path)
        for path in ('/quote', '/pattern-scan', '/investor-trend/stock-ranks', '/investor-trend/foreign-broker-ranks', '/order-book/005930',
                     '/market-board', '/autotrader/status', '/health/9pay', '/ohlc/005930', '/futures-x'):
            self.assertFalse(T.allows(cookie, KEY, 'GET', path, NOW), path)
        self.assertFalse(T.allows(cookie, KEY, 'PUT', '/futures/refresh-macro', NOW))
        self.assertFalse(T.allows(cookie, KEY, None, '/futures', NOW), '웹소켓에는 적용하지 않는다')

    def test_start_limit_per_address_and_day(self):
        self.assertEqual([T.take_start('a', NOW) for _ in range(4)], [True, True, True, False])
        self.assertTrue(T.take_start('b', NOW))
        self.assertTrue(T.take_start('a', NOW + 86400))


class RouteTests(unittest.TestCase):
    def setUp(self):
        T._starts.clear()
        self.tmp = tempfile.TemporaryDirectory()
        self.paths = patch.multiple(access_policy, MEMBERS_PATH=self.tmp.name + '/m.json', STATE_PATH=self.tmp.name + '/p.json')
        self.paths.start()
        users = {'admin': {'email': 'admin@example.com', 'provider': 'google'}}
        auth = SimpleNamespace(configured=True, session_secret=KEY, read_session=users.get, browser_cookie=lambda c: c.get('session'))
        app = FastAPI()
        ns = dict(app=app, Request=Request, HTTPException=HTTPException, JSONResponse=JSONResponse, GOOGLE_AUTH=auth, access_policy=access_policy,
                  access_trial=T, ALLOWED_BROWSER_ORIGINS={ORIGIN['Origin']}, _check_rate_limit=lambda *a, **k: None,
                  envelope=lambda d: {'data': d}, _site_admin=lambda s: bool(s))
        names = {'access_policy_get', 'access_trial_start', '_access_denied', '_trial_enabled'}
        tree = ast.parse((ROOT / 'scripts/cloud-vm/main.py').read_text(encoding='utf-8'))
        exec(compile(ast.Module(body=[n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in names], type_ignores=[]), 'routes', 'exec'), ns)

        @app.middleware('http')
        async def gate(request, call_next):
            denied = ns['_access_denied'](request) if access_policy.is_restricted_path(request.url.path) else None
            return denied or await call_next(request)

        @app.get('/futures')
        def futures():
            return {'ok': 1}

        @app.get('/quote')
        def quote():
            return {'ok': 1}
        self.client = TestClient(app, base_url='https://testserver')

    def tearDown(self):
        self.client.close(); self.paths.stop(); self.tmp.cleanup()

    def policy(self, **kw):
        return self.client.get('/access-policy', **kw).json()['data']

    def test_guest_flow(self):
        data = self.policy()
        self.assertEqual(data['trial']['state'], 'available')
        self.assertFalse(data['screens']['indicators']['allowed'])
        self.assertEqual(self.client.get('/futures').status_code, 401)
        self.assertEqual(self.client.post('/access-trial').status_code, 403, '다른 사이트 요청은 거절')
        started = self.client.post('/access-trial', headers=ORIGIN)
        self.assertEqual(started.json()['data']['state'], 'active')
        for part in ('HttpOnly', 'Secure', 'SameSite=none', 'Partitioned'):
            self.assertIn(part.lower(), started.headers['set-cookie'].lower())
        data = self.policy()
        self.assertTrue(data['screens']['indicators']['allowed'])
        self.assertFalse(data['authenticated'])
        self.assertFalse(data['screens']['home']['allowed'])
        self.assertEqual(self.client.get('/futures').status_code, 200)
        self.assertEqual(self.client.get('/quote').status_code, 401)
        again = self.client.post('/access-trial', headers=ORIGIN)
        self.assertNotIn('set-cookie', again.headers, '진행 중에 다시 눌러도 시간이 늘지 않는다')
        with patch.object(T.time, 'time', return_value=T.time.time() + 301):
            self.assertEqual(self.client.get('/futures').status_code, 401)
            if T._day(T.time.time()) == T._day(T.time.time() - 301):
                self.assertEqual(self.policy()['trial']['state'], 'used')
                self.assertEqual(self.client.post('/access-trial', headers=ORIGIN).json()['data']['state'], 'used')

    def test_admin_switch_and_login(self):
        self.assertNotIn('trial', self.policy(headers={'Cookie': 'session=admin'}))
        self.client.post('/access-trial', headers=ORIGIN)
        state = access_policy.default_state()
        state['roles']['indicators']['member'] = False
        Path(self.tmp.name, 'p.json').write_text(json.dumps(dict(state, schemaVersion=9)), encoding='utf-8')
        self.assertNotIn('trial', self.policy())
        self.assertEqual(self.client.get('/futures').status_code, 401)
        self.assertEqual(self.client.post('/access-trial', headers=ORIGIN).status_code, 503)


if __name__ == '__main__':
    unittest.main()
