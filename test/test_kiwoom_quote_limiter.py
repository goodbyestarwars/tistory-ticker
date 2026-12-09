# -*- coding: utf-8 -*-
"""kiwoom_client 시세·차트 공통 속도 제한(2026-12-09 키움 유량 초당 3회 감축 대응)."""
import json
import os
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))
import kiwoom_client as kc  # noqa: E402


class Clock:
    def __init__(self):
        self.t = 1000.0
        self.slept = []

    def now(self):
        return self.t

    def sleep(self, sec):
        self.slept.append(round(sec, 3))
        self.t += sec


class QuoteLimiterTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        self.path_patch = mock.patch.object(kc, '_quote_state_path', lambda: os.path.join(self.tmp, 'rate'))
        self.path_patch.start()
        kc._quote_last['t'] = 0.0

    def tearDown(self):
        self.path_patch.stop()

    def test_chart_calls_are_spaced(self):
        c = Clock()
        for _ in range(3):
            kc._wait_quote_slot('/api/dostk/chart', sleep=c.sleep, now=c.now)
        self.assertEqual(c.slept, [kc.QUOTE_MIN_GAP_SEC, kc.QUOTE_MIN_GAP_SEC])

    def test_mrkcond_shares_slot_with_chart(self):
        c = Clock()
        kc._wait_quote_slot('/api/dostk/chart', sleep=c.sleep, now=c.now)
        kc._wait_quote_slot('/api/dostk/mrkcond', sleep=c.sleep, now=c.now)
        self.assertEqual(c.slept, [kc.QUOTE_MIN_GAP_SEC])

    def test_other_categories_not_limited(self):
        c = Clock()
        for _ in range(3):
            kc._wait_quote_slot('/api/dostk/stkinfo', sleep=c.sleep, now=c.now)
        self.assertEqual(c.slept, [])

    def test_no_wait_after_gap(self):
        c = Clock()
        kc._wait_quote_slot('/api/dostk/chart', sleep=c.sleep, now=c.now)
        c.t += 1.0
        kc._wait_quote_slot('/api/dostk/chart', sleep=c.sleep, now=c.now)
        self.assertEqual(c.slept, [])

    def test_rate_limit_detection(self):
        self.assertTrue(kc.is_rate_limited(429))
        self.assertTrue(kc.is_rate_limited(None, {'return_code': 5, 'return_msg': '허용된 요청 개수를 초과하였습니다'}))
        self.assertFalse(kc.is_rate_limited(None, {'return_code': 0, 'return_msg': '정상적으로 처리되었습니다'}))
        self.assertFalse(kc.is_rate_limited(500, None, 'server error'))

    def test_call_tr_retries_once_on_rate_limit(self):
        replies = [{'return_code': 5, 'return_msg': '허용된 요청 개수를 초과하였습니다'}, {'return_code': 0, 'ok': 1}]

        class Res:
            def __init__(self, body):
                self.body = body

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def read(self):
                return json.dumps(self.body).encode('utf-8')

        calls = []

        def fake_open(req, timeout=15):
            calls.append(req.get_header('Api-id'))
            return Res(replies[len(calls) - 1])

        with mock.patch.object(kc.urllib.request, 'urlopen', fake_open), \
                mock.patch.object(kc.time, 'sleep', lambda s: None), \
                mock.patch.object(kc, '_wait_quote_slot', lambda p: None):
            out = kc.call_tr('tok', 'ka10081', '/api/dostk/chart', {})
        self.assertEqual(out.get('ok'), 1)
        self.assertEqual(len(calls), 2)

    def test_call_tr_gives_up_after_one_retry(self):
        def fake_open(req, timeout=15):
            class R:
                def __enter__(self): return self
                def __exit__(self, *a): return False
                def read(self): return json.dumps({'return_code': 5, 'return_msg': '허용된 요청 개수를 초과하였습니다'}).encode('utf-8')
            return R()

        with mock.patch.object(kc.urllib.request, 'urlopen', fake_open), \
                mock.patch.object(kc.time, 'sleep', lambda s: None), \
                mock.patch.object(kc, '_wait_quote_slot', lambda p: None):
            out = kc.call_tr('tok', 'ka10081', '/api/dostk/chart', {})
        self.assertEqual(out.get('return_code'), 5)   # 0이나 정상값으로 바꾸지 않는다


if __name__ == '__main__':
    unittest.main()
