"""외국계 증권사 창구 추이·순위 응답 정리(KIS FHKST644400C0, FHKST644100C0). 네트워크를 쓰지 않는다."""
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'scripts', 'cloud-vm'))

import access_policy
import kis_client


class ForeignBrokerFlowTests(unittest.TestCase):
    def test_flow_is_ascending_and_keeps_latest_value_of_a_minute(self):
        rows = kis_client.foreign_member_flow({'output': [
            {'bsop_hour': '100130', 'stck_prpr': '1010', 'frgn_shnu_vol': '30', 'frgn_seln_vol': '10', 'glob_ntby_qty': '20'},
            {'bsop_hour': '100105', 'stck_prpr': '1005', 'frgn_shnu_vol': '25', 'frgn_seln_vol': '10', 'glob_ntby_qty': '15'},
            {'bsop_hour': '093000', 'stck_prpr': '', 'frgn_shnu_vol': '5', 'frgn_seln_vol': '9', 'glob_ntby_qty': ''},
            {'bsop_hour': '092900', 'frgn_shnu_vol': '', 'frgn_seln_vol': '', 'glob_ntby_qty': ''},
        ]})
        self.assertEqual([(r['time'], r['netQty'], r['price']) for r in rows], [('09:30', -4, None), ('10:01', 20, 1010)])
        self.assertEqual(kis_client.foreign_member_flow({}), [])

    def test_rank_uses_buy_minus_sell_and_drops_the_other_side(self):
        item = {'stck_shrn_iscd': '005930', 'hts_kor_isnm': '삼성전자', 'stck_prpr': '100', 'glob_total_shnu_qty': '50', 'glob_total_seln_qty': '20'}
        other = dict(item, stck_shrn_iscd='000660', glob_total_shnu_qty='1')
        missing = dict(item, stck_shrn_iscd='035420', glob_total_shnu_qty='')
        data = {'output': [item, other, missing]}
        self.assertEqual(kis_client.foreign_member_rank(data, 'buy'), [{'code': '005930', 'name': '삼성전자', 'quantity': 30, 'amountEst': 3000}])
        self.assertEqual([r['quantity'] for r in kis_client.foreign_member_rank(data, 'sell')], [-19])

    def test_access_levels_follow_the_existing_screens(self):
        self.assertTrue(access_policy.is_restricted_path('/stock-members/005930/foreign-flow'))
        self.assertEqual(access_policy.is_restricted_path('/investor-trend/foreign-broker-ranks'),
                         access_policy.is_restricted_path('/investor-trend/stock-ranks'))


if __name__ == '__main__':
    unittest.main()
