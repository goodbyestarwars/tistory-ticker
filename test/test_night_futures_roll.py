# -*- coding: utf-8 -*-
"""2026-12-01 야간선물 월물 교체: 최종거래일(둘째 목요일) 주간장이 끝나면 그날 18:00 야간장부터 다음 월물을 구독한다."""
import os
import sys
import unittest
from datetime import date, datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))
import night_futures_code  # noqa: E402

KST = timezone(timedelta(hours=9))
CONTRACTS = [{'code': 'A01612', 'expiry_yyyymm': 202612}, {'code': 'A01703', 'expiry_yyyymm': 202703},
             {'code': 'A01706', 'expiry_yyyymm': 202706}]


class NightFuturesRollTests(unittest.TestCase):
    def test_expiry_is_second_thursday(self):
        self.assertEqual(night_futures_code.expiry_date(202612), date(2026, 12, 10))
        self.assertEqual(night_futures_code.expiry_date(202703), date(2027, 3, 11))

    def test_roll_after_expiry_day_session(self):
        at = lambda *a: datetime(*a, tzinfo=KST)
        self.assertFalse(night_futures_code.is_rolled(202612, at(2026, 12, 10, 15, 44)))
        self.assertTrue(night_futures_code.is_rolled(202612, at(2026, 12, 10, 15, 45)))
        self.assertTrue(night_futures_code.is_rolled(202612, at(2026, 12, 11, 2, 0)))
        front = lambda now: night_futures_code.front_month(now, [dict(c) for c in CONTRACTS])['code']
        self.assertEqual(front(at(2026, 11, 30, 20, 0)), 'A01612')
        # 마스터 파일이 만기 당일에도 12월물을 싣고 있어도 그날 야간장은 3월물(예전 코드는 12월 말까지 12월물).
        self.assertEqual(front(at(2026, 12, 10, 18, 0)), 'A01703')
        self.assertEqual(front(at(2026, 12, 20, 18, 0)), 'A01703')
        # 전부 지난 목록(마스터 갱신 지연)이면 가장 가까운 것으로 계속 시도한다.
        self.assertEqual(night_futures_code.front_month(at(2027, 7, 1, 18, 0), [dict(c) for c in CONTRACTS])['code'], 'A01612')


if __name__ == '__main__':
    unittest.main()
