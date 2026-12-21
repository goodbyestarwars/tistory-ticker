# -*- coding: utf-8 -*-
import os
import sys
import unittest

CLOUD_VM_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))
if CLOUD_VM_DIR not in sys.path:
    sys.path.insert(0, CLOUD_VM_DIR)

import stock_disclosures as sd  # noqa: E402


class TitleTests(unittest.TestCase):
    def test_friendly_titles_for_common_filings(self):
        cases = {
            '주요사항보고서(자기주식처분결정)': ('자기주식 안내', '자기주식처분결정'),
            '단일판매ㆍ공급계약체결': ('단일판매/공급계약 안내', ''),
            '주주명부폐쇄기간또는기준일설정': ('명의개서정지 안내', ''),
            '풍문 또는 보도에 대한 해명(미확정)': ('해명공시 안내', ''),
            '분기보고서 (2026.09)': ('정기보고서 제출', ''),
        }
        for name, (title, detail) in cases.items():
            self.assertEqual(sd.friendly_title(name), title, name)
        self.assertEqual(sd.normalize_rows([{'rcept_no': '1', 'rcept_dt': '20261221',
                                             'report_nm': '주요사항보고서(자기주식처분결정)'}])[0]['detail'], '자기주식처분결정')

    def test_unknown_title_keeps_original_and_correction_flag(self):
        row = {'rcept_no': '20261201000001', 'rcept_dt': '20261201', 'report_nm': '[기재정정]특수관계인과의내부거래',
               'flr_nm': '한화오션'}
        item = sd.normalize_rows([row])[0]
        self.assertEqual(item['title'], '특수관계인과의내부거래')
        self.assertTrue(item['corrected'])
        self.assertEqual(item['date'], '2026-12-01')
        self.assertTrue(item['url'].endswith('20261201000001'))

    def test_sorted_newest_first_and_bad_rows_skipped(self):
        rows = [{'rcept_no': 'a', 'rcept_dt': '20261110', 'report_nm': '주주총회소집결의'},
                {'rcept_no': 'b', 'rcept_dt': '20261221', 'report_nm': '자기주식취득결정'},
                {'rcept_no': '', 'rcept_dt': '20261222', 'report_nm': 'x'},
                {'rcept_no': 'c', 'rcept_dt': 'bad', 'report_nm': 'y'}]
        items = sd.normalize_rows(rows)
        self.assertEqual([i['receiptNo'] for i in items], ['b', 'a'])


if __name__ == '__main__':
    unittest.main()
