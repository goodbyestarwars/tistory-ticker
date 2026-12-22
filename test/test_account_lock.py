"""계좌관리 비밀번호 잠금(2026-12-04): account_lock 모듈과 /autotrader/lock·status·command 서버 판정."""
import ast
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts/cloud-vm'))
import account_lock  # noqa: E402

ORIGIN = {'origin': 'https://ghlee.tistory.com'}


class Module(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.p = patch.object(account_lock, 'STATE_PATH', self.temp.name + '/lock.json')
        self.p.start()
        self.it = patch.object(account_lock, 'ITERATIONS', 1000)
        self.it.start()

    def tearDown(self):
        self.it.stop(); self.p.stop(); self.temp.cleanup()

    def test_setup_stores_only_hash_and_unlocks(self):
        token = account_lock.setup('pass-1234', 'a@x.com', now=1000)
        raw = Path(account_lock.STATE_PATH).read_text(encoding='utf-8')
        self.assertNotIn('pass-1234', raw)
        self.assertTrue(account_lock.is_unlocked(token, 'a@x.com', now=1001))
        self.assertFalse(account_lock.is_unlocked(token, 'b@x.com', now=1001))   # 다른 계정에 재사용 불가
        self.assertFalse(account_lock.is_unlocked(token, 'a@x.com', now=1000 + account_lock.UNLOCK_TTL_SEC + 1))
        self.assertFalse(account_lock.is_unlocked(token[:-1] + ('0' if token[-1] != '0' else '1'), 'a@x.com', now=1001))
        with self.assertRaises(account_lock.LockError) as ctx:
            account_lock.setup('other-1234', 'a@x.com')
        self.assertEqual(ctx.exception.status, 409)

    def test_short_or_padded_password_rejected(self):
        for bad in ('abc', ' abcd', 'x' * 65, None):
            with self.assertRaises(account_lock.LockError):
                account_lock.setup(bad, 'a@x.com')
        self.assertFalse(account_lock.configured())

    def test_unlock_wrong_password_locks_out_after_five(self):
        account_lock.setup('pass-1234', 'a@x.com', now=1000)
        for i in range(4):
            with self.assertRaises(account_lock.LockError) as ctx:
                account_lock.unlock('nope', 'a@x.com', now=2000 + i)
            self.assertEqual(ctx.exception.status, 401)
        with self.assertRaises(account_lock.LockError) as ctx:
            account_lock.unlock('nope', 'a@x.com', now=2005)
        self.assertEqual(ctx.exception.status, 429)
        with self.assertRaises(account_lock.LockError) as ctx:   # 맞는 비밀번호도 잠금 중엔 거부
            account_lock.unlock('pass-1234', 'a@x.com', now=2010)
        self.assertEqual(ctx.exception.status, 429)
        token = account_lock.unlock('pass-1234', 'a@x.com', now=2005 + account_lock.LOCKOUT_SEC + 1)
        self.assertTrue(account_lock.is_unlocked(token, 'a@x.com', now=2005 + account_lock.LOCKOUT_SEC + 2))

    def test_change_requires_current_and_revokes_old_unlocks(self):
        old = account_lock.setup('pass-1234', 'a@x.com', now=1000)
        with self.assertRaises(account_lock.LockError):
            account_lock.change('wrong', 'new-5678', 'a@x.com', now=1001)
        new = account_lock.change('pass-1234', 'new-5678', 'a@x.com', now=1002)
        self.assertFalse(account_lock.is_unlocked(old, 'a@x.com', now=1003))
        self.assertTrue(account_lock.is_unlocked(new, 'a@x.com', now=1003))
        with self.assertRaises(account_lock.LockError):
            account_lock.unlock('pass-1234', 'a@x.com', now=1004)
        account_lock.unlock('new-5678', 'a@x.com', now=1005)


class Auth:
    configured = True
    def browser_cookie(self, cookies):
        return cookies.get('session')
    def read_session(self, token):
        return {'email': 'admin@example.com', 'token': token} if token else None
    def is_admin(self, session):
        return session.get('token') == 'admin'


class Routes(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.p = patch.object(account_lock, 'STATE_PATH', self.temp.name + '/lock.json')
        self.p.start()
        self.it = patch.object(account_lock, 'ITERATIONS', 1000)
        self.it.start()
        self.commands = []

        class Control:
            @staticmethod
            def public_status():
                return {'configured': True, 'secret': 'account-data'}

            @staticmethod
            def queue_command(action, email, params=None):
                self.commands.append(action)
                return {'queued': action}

            class ControlError(Exception):
                pass

        app = FastAPI()
        scope = dict(app=app, Request=Request, HTTPException=HTTPException, json=json, account_lock=account_lock,
                     autotrader_control=Control, GOOGLE_AUTH=Auth(), ALLOWED_BROWSER_ORIGINS={'https://ghlee.tistory.com'},
                     _check_rate_limit=lambda *a, **k: None, envelope=lambda d: dict(success=True, data=d),
                     logging=__import__('logging'))
        tree = ast.parse((ROOT / 'scripts/cloud-vm/main.py').read_text(encoding='utf-8'))
        names = ('_autotrader_admin', '_acct_unlock_cookie', '_account_unlocked', 'autotrader_lock_view', '_json_object',
                 'autotrader_lock_action', 'autotrader_status', 'autotrader_command')
        tree.body = [n for n in tree.body if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) and n.name in names]
        self.assertEqual(len(tree.body), len(names))
        exec(compile(tree, 'main.py', 'exec'), scope)
        self.client = TestClient(app, base_url='https://testserver')
        self.client.cookies.set('session', 'admin')

    def tearDown(self):
        self.it.stop(); self.p.stop(); self.temp.cleanup()

    def post_lock(self, body):
        return self.client.post('/autotrader/lock', json=body, headers=ORIGIN)

    def test_account_data_requires_unlock(self):
        self.assertEqual(self.client.get('/autotrader/lock').json()['data']['configured'], False)
        status = self.client.get('/autotrader/status')
        self.assertEqual(status.status_code, 423)
        self.assertNotIn('account-data', status.text)
        self.assertEqual(self.client.post('/autotrader/command', json={'action': 'stop'}, headers=ORIGIN).status_code, 423)
        self.assertEqual(self.commands, [])

        setup = self.post_lock({'action': 'setup', 'password': 'pass-1234'})
        self.assertEqual(setup.status_code, 200)
        cookie = setup.headers['set-cookie']
        self.assertIn('HttpOnly', cookie); self.assertIn('Secure', cookie); self.assertIn('Partitioned', cookie)
        self.assertEqual(self.client.get('/autotrader/status').json()['data']['secret'], 'account-data')
        self.assertEqual(self.client.post('/autotrader/command', json={'action': 'stop'}, headers=ORIGIN).status_code, 200)

        previous_token = self.client.cookies.get(account_lock.COOKIE)
        self.assertEqual(self.post_lock({'action': 'lock'}).status_code, 200)
        self.assertFalse(account_lock.is_unlocked(previous_token, 'admin@example.com'))
        self.assertIsNone(account_lock.renew(previous_token, 'admin@example.com'))
        self.client.cookies.delete(account_lock.COOKIE)
        self.assertEqual(self.client.get('/autotrader/status').status_code, 423)
        self.assertEqual(self.post_lock({'action': 'unlock', 'password': 'bad'}).status_code, 401)
        self.assertEqual(self.post_lock({'action': 'unlock', 'password': 'pass-1234'}).status_code, 200)
        self.assertEqual(self.client.get('/autotrader/status').status_code, 200)

    def test_non_admin_and_foreign_origin_rejected(self):
        self.assertEqual(self.client.post('/autotrader/lock', json={'action': 'setup', 'password': 'pass-1234'},
                                          headers={'origin': 'https://evil.example'}).status_code, 403)
        self.client.cookies.set('session', 'member')
        self.assertEqual(self.client.get('/autotrader/lock').status_code, 403)
        self.assertEqual(self.post_lock({'action': 'setup', 'password': 'pass-1234'}).status_code, 403)
        self.assertFalse(account_lock.configured())


if __name__ == '__main__':
    unittest.main()
