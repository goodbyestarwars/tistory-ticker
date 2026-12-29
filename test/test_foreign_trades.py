import os
import re
import sys
import unittest
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VM = os.path.join(ROOT, 'scripts', 'cloud-vm')
sys.path.insert(0, VM)

import access_policy
import kis_client
import market_clock

KST = timezone(timedelta(hours=9))


def row(**over):
    base = {'bsop_hour': '153018', 'mbcr_name': '모간서울', 'hts_kor_isnm': '리노공업', 'stck_prpr': '52300',
            'prdy_vrss': '300', 'prdy_vrss_sign': '2', 'cntg_vol': '28', 'acml_ntby_qty': '15655',
            'glob_ntby_qty': '14468', 'frgn_ntby_qty_icdc': '28'}
    base.update(over)
    return base


def date_of():
    """main.py 전체를 불러오지 않고 거래일 판정 함수만 꺼낸다."""
    src = open(os.path.join(VM, 'main.py'), encoding='utf-8').read()
    body = re.search(r'def _foreign_trades_date\(.*?(?=\n\n\n)', src, re.S).group(0)
    scope = {'market_clock': market_clock}
    exec(body, scope)
    return scope['_foreign_trades_date']


class ForeignTradesTests(unittest.TestCase):
    def test_signed_quantity_code_and_estimated_amount(self):
        out = kis_client.foreign_member_trades({'output2': [row(), row(cntg_vol='-40', prdy_vrss_sign='5')]}, {'리노공업': '058470'})
        first, second = out['rows']
        self.assertEqual((first['time'], first['code'], first['qty'], first['memberNet']), ('15:30:18', '058470', 28, 15655))
        self.assertEqual(first['amountEst'], 15655 * 52300)
        self.assertEqual(first['rate'], round(300 * 100 / 52000, 2))
        self.assertEqual(second['qty'], -40)
        self.assertLess(second['rate'], 0)
        self.assertIsNone(out['total'])

    def test_missing_values_stay_unknown(self):
        out = kis_client.foreign_member_trades({'output2': [row(hts_kor_isnm='새이름', acml_ntby_qty='', stck_prpr='', prdy_vrss='')]}, {})
        only = out['rows'][0]
        for key in ('code', 'price', 'rate', 'memberNet', 'amountEst'):
            self.assertIsNone(only[key], key)

    def test_broken_rows_are_dropped_and_empty_response_is_safe(self):
        out = kis_client.foreign_member_trades({'output2': [row(bsop_hour=''), row(cntg_vol='0'), None]})
        self.assertEqual(out['rows'], [])
        self.assertEqual(kis_client.foreign_member_trades(None), {'rows': [], 'total': None})

    def test_stock_total(self):
        out = kis_client.foreign_member_trades({'output1': [{'total_seln_qty': '1452', 'total_shnu_qty': '15920'}], 'output2': [row()]}, code='058470')
        self.assertEqual(out['total'], {'sellQty': 1452, 'buyQty': 15920, 'netQty': 14468})
        self.assertEqual(out['rows'][0]['code'], '058470')

    def test_date_follows_latest_trade_time(self):
        date = date_of()
        rows = [{'time': '17:55:48'}]
        self.assertEqual(date(rows, datetime(2026, 12, 30, 2, 50, tzinfo=KST)), '2026-12-29')
        self.assertEqual(date(rows, datetime(2026, 12, 30, 18, 0, tzinfo=KST)), '2026-12-30')
        self.assertEqual(date(rows, datetime(2026, 12, 31, 18, 0, tzinfo=KST)), '2026-12-30')
        self.assertIsNone(date([], datetime(2026, 12, 30, 18, 0, tzinfo=KST)))

    def test_endpoint_is_admin_only(self):
        self.assertTrue(access_policy.is_restricted_path('/foreign-trades'))
        self.assertFalse(access_policy.is_member_data_path('/foreign-trades'))


if __name__ == '__main__':
    unittest.main()
