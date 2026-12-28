# -*- coding: utf-8 -*-
import os
import sys
import unittest
from datetime import date, datetime
from unittest.mock import patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))

import domestic_futures  # noqa: E402
import kis_index  # noqa: E402

KEYS = {'KIS_APPKEY': 'a', 'KIS_APPSECRET': 'b', 'QUOTE_SOURCE': ''}


def at(month, day, hour, minute=0):
    return datetime(2026, month, day, hour, minute, tzinfo=kis_index.KST)


class KisIndexTest(unittest.TestCase):
    def setUp(self):
        self.auth = patch.object(kis_index, '_auth', return_value=('t', 'a', 'b'))
        self.auth.start()
        self.addCleanup(self.auth.stop)

    def test_index_quote_keeps_sign_and_labels_the_last_session(self):
        raw = {'bstp_nmix_prpr': '734.64', 'bstp_nmix_prdy_vrss': '-5.89', 'prdy_vrss_sign': '5',
               'bstp_nmix_prdy_ctrt': '-0.80', 'bstp_nmix_hgpr': '748.84', 'bstp_nmix_lwpr': '734.64',
               'bstp_nmix_oprc': '746.56'}
        with patch.object(kis_index.kis_client, 'fetch_index_price', return_value=raw):
            open_quote = kis_index.realtime('KOSDAQ', at(12, 23, 14, 6))
            early = kis_index.realtime('KOSDAQ', at(12, 23, 8, 0))
        self.assertEqual((-5.89, -0.8, 'OPEN'), (open_quote['change'], open_quote['change_rate'],
                                                 open_quote['market_status']))
        self.assertEqual(('2026-12-22T15:30:00+09:00', 'CLOSE'), (early['traded_at'], early['market_status']))

    def test_futures_time_comes_from_the_newest_minute_bar(self):
        head = {'futs_prpr': '795.30', 'futs_prdy_vrss': '5.10', 'prdy_vrss_sign': '2',
                'futs_prdy_ctrt': '0.65', 'futs_hgpr': '807.20', 'futs_lwpr': '794.25', 'futs_oprc': '803.00'}
        rows = [{'stck_bsop_date': '20261223', 'stck_cntg_hour': '140600'}]
        with patch.object(kis_index.kis_client, 'fetch_time_chart', return_value=(head, rows)):
            quote = kis_index.realtime('FUT', at(12, 23, 14, 6))
        self.assertEqual(('2026-12-23T14:06:00+09:00', 'OPEN'), (quote['traded_at'], quote['market_status']))

    def test_futures_daily_keeps_only_the_current_contract(self):
        self.assertEqual(date(2026, 12, 10), kis_index.previous_expiry(date(2026, 12, 24)))
        self.assertEqual(date(2026, 9, 10), kis_index.previous_expiry(date(2026, 12, 10)))
        self.assertEqual(date(2025, 12, 11), kis_index.previous_expiry(date(2026, 1, 5)))
        bar = {'futs_oprc': '1', 'futs_hgpr': '2', 'futs_lwpr': '1', 'futs_prpr': '2'}
        raw = [dict(bar, stck_bsop_date=day) for day in ('20261211', '20261210')]
        with patch.object(kis_index.kis_client, 'fetch_period_chart', return_value=({}, raw)):
            rows = kis_index.daily('FUT', '20261101', '20261224', today=date(2026, 12, 24))
        self.assertEqual(['20261211'], [row['date'] for row in rows])

    def test_daily_drops_todays_bar_until_the_session_opens(self):
        index = {'bstp_nmix_oprc': '1', 'bstp_nmix_hgpr': '2', 'bstp_nmix_lwpr': '1', 'bstp_nmix_prpr': '2'}
        futures = {'futs_oprc': '1', 'futs_hgpr': '2', 'futs_lwpr': '1', 'futs_prpr': '2'}
        days = ('20261228', '20261224')
        with patch.object(kis_index.kis_client, 'fetch_index_period_chart',
                          return_value=({}, [dict(index, stck_bsop_date=d) for d in days])), \
             patch.object(kis_index.kis_client, 'fetch_period_chart',
                          return_value=({}, [dict(futures, stck_bsop_date=d) for d in days])):
            for code, before, opened in (('KOSPI', (8, 59), (9, 0)), ('FUT', (8, 44), (8, 45))):
                get = lambda clock: [r['date'] for r in kis_index.daily(code, '20261201', '20261228', now=at(12, 28, *clock))]
                self.assertEqual(['20261224'], get(before))
                self.assertEqual(['20261224', '20261228'], get(opened))

    def test_front_contract_code_rolls_after_expiry(self):
        self.assertEqual('A01612', kis_index.contract_code(date(2026, 12, 10)))
        self.assertEqual('A01703', kis_index.contract_code(date(2026, 12, 11)))
        self.assertEqual('A01609', kis_index.contract_code(date(2026, 7, 1)))

    def test_collector_prefers_kis_and_falls_back_to_naver(self):
        with patch.dict(os.environ, KEYS):
            with patch.object(kis_index, 'realtime', return_value={'price': 1}), \
                 patch.object(domestic_futures, '_get_json') as naver:
                self.assertEqual({'price': 1}, domestic_futures.fetch_index_realtime('KOSPI'))
                naver.assert_not_called()
            with patch.object(kis_index, 'daily', side_effect=RuntimeError('down')), \
                 patch.object(domestic_futures, '_get_json', return_value=[]) as naver:
                self.assertEqual([], domestic_futures.fetch_domestic_index_chart('index', 'KOSPI'))
                naver.assert_called_once()


if __name__ == '__main__':
    unittest.main()
