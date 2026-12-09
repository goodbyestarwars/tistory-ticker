# -*- coding: utf-8 -*-
"""홈 주요 ETF '지금' 열 추가 5종(2026-12-10): 시간외에 한 주기 1종목씩 번갈아 저장."""
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))
import foreign_futures as ff  # noqa: E402


class ExtraEtfTest(unittest.TestCase):
    def test_rotation_covers_all_five(self):
        ff._extra_etf_cursor['i'] = 0
        keys = [ff.next_extra_equity_etf()['key'] for _ in range(10)]
        self.assertEqual(keys[:5], ['DIA', 'IWM', 'SCHD', 'TLT', 'GLD'])
        self.assertEqual(keys[5:], keys[:5])

    def test_extended_cycle_fetches_core_plus_one_extra(self):
        ff._extra_etf_cursor['i'] = 0
        fetched, saved = [], []

        def quote(sym, now=None):
            fetched.append(sym['key'])
            return {'price': 1.0, 'change': 0.0, 'change_rate': 0.0, 'traded_at': '2026-12-10T07:00:00-05:00', 'phase': 'after'}

        conn = mock.MagicMock()
        with mock.patch.object(ff.db_schema, 'get_conn', return_value=conn), \
                mock.patch.object(ff.db_schema, 'upsert_future_price', side_effect=lambda c, key, *a, **k: saved.append(key)), \
                mock.patch.object(ff.market_clock, 'us_equity_session', return_value={'phase': 'after', 'tradeDate': '2026-12-09'}), \
                mock.patch.object(ff, 'fetch_realtime', return_value=None), \
                mock.patch.object(ff, 'fetch_equity_quote', side_effect=quote), \
                mock.patch.object(ff.home_session_chart, 'record_equity_observation') as rec, \
                mock.patch.object(ff.home_session_chart, 'record_korean_equity_observations'), \
                mock.patch.object(ff, 'commodity_kis', mock.MagicMock(front_brent_code=lambda: None)):
            try:
                ff.refresh_realtime_all()
            except Exception:
                pass
        self.assertEqual(fetched[:4], ['QQQ', 'SPY', 'SOXX', 'DIA'])
        self.assertIn('DIA', saved)
        self.assertEqual([c.args[1] for c in rec.call_args_list], ['QQQ', 'SPY', 'SOXX'])  # 추가 종목은 세션 차트 기록 안 함


if __name__ == '__main__':
    unittest.main()
