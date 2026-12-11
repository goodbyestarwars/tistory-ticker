# -*- coding: utf-8 -*-
"""2026-12-11: 시장 전체 데이터는 허용목록 회원에게, 종목 단위는 관리자만."""
import os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))
import access_policy as ap


class MemberMarketData(unittest.TestCase):
    def test_market_paths_open_to_members(self):
        for p in ('/market-temp', '/market-temp/trend', '/futures', '/investor-trend', '/us-quotes'):
            self.assertTrue(ap.is_restricted_path(p) or p == '/us-quotes')
            self.assertTrue(ap.is_member_data_path(p), p)

    def test_stock_paths_stay_admin_only(self):
        for p in ('/quote', '/order-book', '/ohlc', '/market-board', '/theme-stocks', '/money-picks',
                  '/invest-signal', '/strategy-scan', '/futures-x', '/market-temperature'):
            self.assertFalse(ap.is_member_data_path(p), p)

    def test_middleware_checks_member(self):
        src = open(os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm', 'main.py'), encoding='utf-8').read()
        self.assertIn('access_policy.is_member_data_path(path) and access_policy.is_member(session)', src)


if __name__ == '__main__':
    unittest.main()
