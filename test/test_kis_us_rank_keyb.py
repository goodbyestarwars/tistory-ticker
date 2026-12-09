# -*- coding: utf-8 -*-
"""KIS 해외주식 순위 요청은 KEYB(다음 페이지 키)를 항상 보낸다(2026-12-09 OPSQ2001 [KEYB] 거절 대응)."""
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))
import kis_client as k  # noqa: E402


class UsRankKeybTest(unittest.TestCase):
    def capture(self, fn, *args, **kwargs):
        sent = []

        def fake(token, appkey, appsecret, path, tr_id, params):
            sent.append((tr_id, dict(params)))
            return {'output2': [{'symb': 'AAA'}]}

        with mock.patch.object(k, '_get_overseas_rank', fake):
            rows = fn('tok', 'key', 'sec', 'NAS', *args, **kwargs)
        return sent, rows

    def test_failing_ranks_now_send_keyb(self):
        for fn in (k.fetch_us_updown_rank, k.fetch_us_new_highlow_rank, k.fetch_us_trade_volume_rank,
                   k.fetch_us_volume_surge_rank, k.fetch_us_volume_power_rank):
            sent, rows = self.capture(fn)
            self.assertEqual(sent[0][1].get('KEYB'), '', fn.__name__)
            self.assertEqual(sent[0][1].get('EXCD'), 'NAS', fn.__name__)
            self.assertEqual(rows, [{'symb': 'AAA'}])

    def test_existing_keyb_kept(self):
        sent, _ = self.capture(k.fetch_us_market_cap_rank)
        self.assertEqual(sent[0][1].get('KEYB'), '')


if __name__ == '__main__':
    unittest.main()
