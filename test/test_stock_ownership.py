# -*- coding: utf-8 -*-
import os
import sys
import unittest

CLOUD_VM_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))
if CLOUD_VM_DIR not in sys.path:
    sys.path.insert(0, CLOUD_VM_DIR)

import stock_ownership as so  # noqa: E402


class OwnershipTests(unittest.TestCase):
    def test_major_numbers_and_date_cut(self):
        rows = [{'rcept_no': '2', 'rcept_dt': '2026-11-02', 'repror': '국민연금공단', 'stkqy': '17,271,400',
                 'stkqy_irds': '-3,141,824', 'stkrt': '5.64', 'stkrt_irds': '-1.02', 'report_resn': '단순\n 처분'},
                {'rcept_no': '1', 'rcept_dt': '2025-01-01', 'repror': '옛보고'}]
        items = so.normalize_major(rows, '2025-12-22')
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]['sharesChange'], -3141824.0)
        self.assertEqual(items[0]['ratioChange'], -1.02)
        self.assertEqual(items[0]['reason'], '단순 처분')

    def test_executives_skip_zero_change_and_summarize_by_person(self):
        def row(no, name, change):
            return {'rcept_no': no, 'rcept_dt': '2026-10-12', 'repror': name, 'isu_exctv_ofcps': '상무',
                    'isu_exctv_rgist_at': '비등기임원', 'isu_main_shrholdr': '-', 'sp_stock_lmp_irds_cnt': change}
        items = so.normalize_executives(
            [row('1', '가', '500'), row('2', '가', '-700'), row('3', '나', '10'), row('4', '다', '0')], '2025-12-22')
        self.assertEqual(len(items), 3)
        self.assertEqual(items[0]['role'], '상무 · 비등기임원')
        self.assertEqual(so.summarize_executives(items), {'increased': 1, 'decreased': 1, 'netShares': -190.0})


if __name__ == '__main__':
    unittest.main()
