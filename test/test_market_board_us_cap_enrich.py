# -*- coding: utf-8 -*-
"""미국 종목판 시총 보강: 시총순위 밖 종목·ETF는 KIS 현재가상세 상장주수로 채운다.

2026-12-02 사용자 지적: 거래대금 탭의 SOXX·MRVL·SGOV·CBRS·SMH 시총이 '-'.
"""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'scripts', 'cloud-vm'))

import kis_client  # noqa: E402
import market_board  # noqa: E402


class UsCapEnrichTests(unittest.TestCase):
    def setUp(self):
        market_board._us_shares_cache.clear()
        self.calls = []
        self._orig = kis_client.fetch_overseas_price

        def fake(token, appkey, appsecret, excd, symb):
            self.calls.append((symb, excd))
            data = {('SOXX', 'NAS'): (144.05, 255700000), ('SGOV', 'NYS'): (100.415, 1208000000),
                    ('BAD', 'NAS'): (10.0, 100)}
            if (symb, excd) not in data:
                return {}
            last, shar = data[(symb, excd)]
            tomv = last * shar * (1 if symb != 'BAD' else 1000)  # BAD: 단위 불일치
            return {'last': str(last), 'shar': str(shar), 'tomv': str(tomv)}

        kis_client.fetch_overseas_price = fake

    def tearDown(self):
        kis_client.fetch_overseas_price = self._orig

    def test_fills_missing_caps_only(self):
        soxx = {'symbol': 'SOXX', 'price': 144.15, 'market_cap': None, 'exchange': 'NAS'}
        sgov = {'symbol': 'SGOV', 'price': 100.42, 'market_cap': None, 'exchange': 'AMS'}
        aapl = {'symbol': 'AAPL', 'price': 350.0, 'market_cap': 5000000.0}
        bad = {'symbol': 'BAD', 'price': 10.0, 'market_cap': None, 'exchange': 'NAS'}
        soxx2 = {'symbol': 'SOXX', 'price': 144.15, 'market_cap': None}
        market_board.enrich_us_kis_market_caps('t', 'a', 'b', {
            'tradeAmount': [soxx, sgov, aapl, bad], 'rising': [soxx2]})
        self.assertAlmostEqual(soxx['market_cap'], 255700000 * 144.15 / 1e6)
        self.assertAlmostEqual(soxx2['market_cap'], soxx['market_cap'])
        self.assertAlmostEqual(sgov['market_cap'], 1208000000 * 100.42 / 1e6)
        self.assertEqual(aapl['market_cap'], 5000000.0)
        self.assertIsNone(bad['market_cap'])
        self.assertNotIn(('AAPL', 'NAS'), self.calls)
        self.assertEqual(self.calls.count(('SOXX', 'NAS')), 1)

    def test_query_exchange_kept(self):
        row = market_board._kis_us_row({'symb': 'SGOV', 'last': '100', '_query_excd': 'NYS'})
        self.assertEqual(row['exchange'], 'NYS')


if __name__ == '__main__':
    unittest.main()
