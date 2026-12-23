# -*- coding: utf-8 -*-
"""종목판을 서버가 미리 받아 두는 기능. 2026-11-11 로그인 검사 뒤 내부 호출이 401로 막힌 채
로그에도 안 남아 12-24에야 발견됐다 - 실제 미들웨어를 통과하는지까지 검사한다."""
import os
import sys
import unittest
from datetime import datetime, timezone
from unittest import mock

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'scripts', 'cloud-vm'))
os.environ.setdefault('API_TOKEN', 'test')

import main  # noqa: E402
import market_board  # noqa: E402
import market_clock  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402


def kst(text):
    return datetime.strptime(text, '%Y-%m-%d %H:%M').replace(tzinfo=market_clock.KST)


class WarmRequestTest(unittest.TestCase):
    def test_warm_request_passes_the_login_check(self):
        sent = {}

        class Response:
            def __enter__(self): return self
            def __exit__(self, *args): return False
            def read(self): return b''

        def fake_open(request, timeout):
            sent.update(url=request.full_url, headers=dict(request.header_items()))
            return Response()

        with mock.patch.dict(os.environ, {'API_TOKEN': 'server-key'}), \
                mock.patch.object(main.urllib.request, 'urlopen', fake_open), \
                mock.patch.dict(main._market_board_cache, {('domestic', 40): {'t': main.time.time(), 'data': {'rows': []}}}):
            main._warm_market_board('domestic')
            self.assertTrue(sent['url'].startswith('http://127.0.0.1:'))
            path = sent['url'].split('8080', 1)[-1]
            client = TestClient(main.app)
            self.assertEqual(client.get(path, headers=sent['headers']).status_code, 200)
            self.assertIn(client.get(path).status_code, (401, 503))  # 키 없는 외부 조회는 그대로 막힌다

    def test_loopback_is_not_counted_as_a_visit(self):
        before = main._market_board_last_real_hit
        main._note_market_board_real_hit(mock.Mock(client=mock.Mock(host='127.0.0.1')))
        self.assertEqual(main._market_board_last_real_hit, before)


class WarmScheduleTest(unittest.TestCase):
    def run_tick(self, due, failing, now, live=True, error=None):
        calls = []

        def warm(market):
            calls.append(market)
            if error:
                raise error

        with mock.patch.object(main, '_warm_market_board', warm), \
                mock.patch.object(market_board, 'ranking_live', return_value=live):
            main._market_board_warm_tick(due, failing, now=now)
        return calls

    def test_open_market_is_refreshed_faster_after_a_visit(self):
        due, failing = {}, set()
        with mock.patch.object(main, '_market_board_last_real_hit', 0.0):
            self.assertEqual(self.run_tick(due, failing, 10000), ['domestic', 'us'])
            self.assertEqual(self.run_tick(due, failing, 10059), [])
            self.assertEqual(self.run_tick(due, failing, 10060), ['domestic', 'us'])
        with mock.patch.object(main, '_market_board_last_real_hit', 10061.0):
            self.assertEqual(self.run_tick(due, failing, 10080), ['domestic', 'us'])

    def test_closed_market_is_refreshed_rarely_then_at_once_on_open(self):
        due, failing = {}, set()
        with mock.patch.object(main, '_market_board_last_real_hit', 10000.0):
            self.run_tick(due, failing, 10000, live=False)
            self.assertEqual(self.run_tick(due, failing, 10300, live=False), [])
            self.assertEqual(self.run_tick(due, failing, 10301, live=True), ['domestic', 'us'])

    def test_failure_is_logged_once_and_retried_later(self):
        due, failing = {}, set()
        with self.assertLogs('main', 'WARNING') as logs:
            self.run_tick(due, failing, 10000, error=RuntimeError('HTTP 401'))
            self.assertEqual(self.run_tick(due, failing, 10030, error=RuntimeError('HTTP 401')), [])
            self.assertEqual(self.run_tick(due, failing, 10060, error=RuntimeError('HTTP 401')), ['domestic', 'us'])
        self.assertEqual(len(logs.output), 2)  # 시장마다 한 번
        self.run_tick(due, failing, 10120)
        self.assertEqual(failing, set())

    def test_live_hours_and_ttl(self):
        self.assertTrue(market_board.ranking_live('domestic', kst('2026-12-24 09:30')))
        self.assertFalse(market_board.ranking_live('domestic', kst('2026-12-24 07:00')))
        self.assertFalse(market_board.ranking_live('domestic', kst('2026-12-25 09:30')))
        self.assertTrue(market_board.ranking_live('us', datetime(2026, 12, 23, 15, 0, tzinfo=timezone.utc)))
        self.assertFalse(market_board.ranking_live('us', datetime(2026, 12, 24, 3, 0, tzinfo=timezone.utc)))  # 한국 낮
        # 미리 받는 주기보다 캐시가 오래 살아야 방문자가 기다리지 않는다.
        self.assertGreater(market_board.WARMED_TTL_OPEN, market_board.WARM_IDLE_SEC)
        self.assertGreater(market_board.WARMED_TTL_CLOSED, market_board.WARM_CLOSED_SEC)


if __name__ == '__main__':
    unittest.main()
