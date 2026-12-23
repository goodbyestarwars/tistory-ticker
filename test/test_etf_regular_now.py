# -*- coding: utf-8 -*-
"""홈 ETF '지금' 칸 정규장 값(2026-12-24): 정규장에만 KIS를 부르고 60초 캐시한다."""
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))
import us_stocks  # noqa: E402


class RegularEtfNowTest(unittest.TestCase):
    def setUp(self):
        us_stocks._etf_now_slot.update(at=0.0, data={}, seen={})

    def phase(self, value):
        return mock.patch.object(us_stocks.market_clock, 'us_equity_session', return_value={'phase': value})

    def test_outside_regular_session_calls_nothing(self):
        with self.phase('after'), mock.patch.object(us_stocks, '_kis_quote') as kis:
            self.assertIsNone(us_stocks.regular_etf_now(['SPY']))
        kis.assert_not_called()

    def test_regular_session_skips_failures_and_caches(self):
        def quote(symbol):
            if symbol == 'QQQ':
                raise us_stocks.UsStockUnavailable('x')
            return {'price': 10.0, 'change_rate': 1.234}
        with self.phase('regular'), mock.patch.object(us_stocks, '_kis_quote', side_effect=quote) as kis:
            first = us_stocks.regular_etf_now(['SPY', 'QQQ'])
            self.assertEqual(us_stocks.regular_etf_now(['SPY', 'QQQ']), first)
        self.assertEqual(first, {'SPY': {'price': 10.0, 'rate': 1.23}})
        self.assertEqual(kis.call_count, 3)  # QQQ는 한 번 더 시도한다

    def test_failure_keeps_recent_value(self):
        with self.phase('regular'), mock.patch.object(us_stocks, '_kis_quote', return_value={'price': 5.0, 'change_rate': 1.0}):
            us_stocks.regular_etf_now(['SPY'])
        us_stocks._etf_now_slot['at'] = 0.0
        with self.phase('regular'), mock.patch.object(us_stocks, '_kis_quote', side_effect=us_stocks.UsStockUnavailable('x')):
            self.assertEqual(us_stocks.regular_etf_now(['SPY']), {'SPY': {'price': 5.0, 'rate': 1.0}})


if __name__ == '__main__':
    unittest.main()
