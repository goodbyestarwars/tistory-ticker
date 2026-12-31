# -*- coding: utf-8 -*-
import os
import sys
import unittest
from datetime import datetime
from unittest.mock import patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))

import broker_quotes  # noqa: E402
import domestic_quotes  # noqa: E402
import market_temp_data  # noqa: E402

KEYS = {'KIWOOM_APPKEY': 'a', 'KIWOOM_SECRETKEY': 'b', 'QUOTE_SOURCE': ''}


def raw(code, price='+183400', **extra):
    return dict({'stk_cd': code, 'stk_nm': '삼성전자', 'cur_prc': price, 'pred_pre': '+2600',
                 'flu_rt': '+1.44', 'trde_qty': '100', 'trde_prica': '1291347', 'stkcnt': '5846279',
                 'high_pric': '+184400', 'low_pric': '+181600'}, **extra)


class BrokerQuotesTest(unittest.TestCase):
    def test_signs_and_units_match_the_screen_contract(self):
        night = datetime(2026, 12, 24, 14, 0, tzinfo=broker_quotes.KST)
        with patch.object(broker_quotes, '_raw', return_value=[raw('005930', '-95100', pred_pre='-400')]), \
             patch.object(broker_quotes, 'listing', return_value={'005930': ('KOSPI', True)}), \
             patch.object(broker_quotes, 'week52', return_value={'005930': (200000, 50000)}):
            row = broker_quotes.fetch_screen(['005930'], night)[0]
        self.assertEqual((95100.0, -400.0, 'KOSPI', 'regular'),
                         (row['price'], row['change'], row['market'], row['market_state']))
        self.assertEqual(1291347000000, row['tradeAmount'])
        self.assertEqual(5846279000, row['listedShares'])
        self.assertEqual(95100.0 * 5846279000, row['marketCap'])
        self.assertEqual((200000, 50000), (row['week52High'], row['week52Low']))

    def test_day_open_high_low_only_for_todays_regular_session(self):
        def row(hour, **extra):
            with patch.object(broker_quotes, '_raw', return_value=[raw('005930', open_pric='-181000', **extra)]), \
                 patch.object(broker_quotes, 'listing', return_value={}), patch.object(broker_quotes, 'week52', return_value={}):
                return broker_quotes.fetch_screen(['005930'], datetime(2026, 12, 24, hour, 0, tzinfo=broker_quotes.KST))[0]
        live = row(14, dt='20261224')
        self.assertEqual((181000.0, 184400.0, 181600.0), (live['dayOpen'], live['dayHigh'], live['dayLow']))
        self.assertNotIn('dayOpen', row(14, dt='20261223'))              # 오늘 체결 전: 전날 값
        self.assertNotIn('dayOpen', row(17, dt='20261224'))              # 정규장 밖
        self.assertNotIn('dayOpen', row(14, dt='20261224', low_pric=''))  # 하나라도 비면 넣지 않음

    def test_after_market_price_overrides_only_with_a_real_trade(self):
        now = datetime(2026, 12, 24, 16, 0, tzinfo=broker_quotes.KST)
        row = {'price': 1.0, 'market_state': 'closed', 'quote_time': None}
        broker_quotes.apply_extended(row, {'stk_cd': '005930_NX', 'cur_prc': '', 'dt': '', 'cntr_tm': ''}, now)
        self.assertNotIn('price_session', row)
        broker_quotes.apply_extended(row, raw('005930_NX', dt='20261224', cntr_tm='155901'), now)
        self.assertEqual((183400.0, 'post', 'post', '2026-12-24T15:59:01+09:00'),
                         (row['price'], row['price_session'], row['market_state'], row['quote_time']))

    def test_share_float_is_fetched_once_a_day_and_failure_is_retried(self):
        now = datetime(2026, 12, 29, 10, 0)
        replies = [{'return_code': 3}, {'return_code': 0, 'dstr_stk': '88980', 'dstr_rt': '44.2'}]
        with patch.object(broker_quotes, '_floats', {}), patch.object(broker_quotes, '_wait'), \
                patch.object(broker_quotes, '_token', return_value='t'), \
                patch.object(broker_quotes.kiwoom_client, 'call_tr', side_effect=replies) as call:
            with self.assertRaises(RuntimeError):
                broker_quotes.share_float('012030', now)
            self.assertEqual((88980.0, 44.2), broker_quotes.share_float('012030', now))
            self.assertEqual((88980.0, 44.2), broker_quotes.share_float('012030', now))
            self.assertEqual(2, call.call_count)

    def test_share_float_blank_is_none(self):
        with patch.object(broker_quotes, '_floats', {}), patch.object(broker_quotes, '_wait'), \
                patch.object(broker_quotes, '_token', return_value='t'), \
                patch.object(broker_quotes.kiwoom_client, 'call_tr', return_value={'return_code': 0, 'dstr_stk': '', 'dstr_rt': ''}):
            self.assertEqual((None, None), broker_quotes.share_float('005935', datetime(2026, 12, 29, 10, 0)))

    def test_week52_is_filled_in_the_background_once_a_day(self):
        now = datetime(2026, 12, 24, 10, 0, tzinfo=broker_quotes.KST)
        payload = {'return_code': 0, '250hgst': '+10775', '250lwst': '-7850'}
        broker_quotes._ranges.clear()
        with patch.dict(os.environ, KEYS), patch.object(broker_quotes, '_token', return_value='t'), \
             patch.object(broker_quotes.kiwoom_client, 'call_tr', return_value=payload) as call, \
             patch.object(broker_quotes.threading, 'Thread') as thread:
            self.assertEqual({}, broker_quotes.week52(['0005A0'], now))
            thread.assert_called_once()
            broker_quotes._fill_ranges()
            self.assertEqual({'0005A0': (10775, 7850)}, broker_quotes.week52(['0005A0'], now))
            self.assertEqual(1, call.call_count)

    def test_both_callers_use_kiwoom_and_fall_back_to_naver(self):
        row = {'code': '005930', 'price': 1.0}
        with patch.dict(os.environ, KEYS):
            with patch.object(broker_quotes, 'fetch_basic', return_value=[row]), \
                 patch.object(market_temp_data, '_get_json') as naver:
                self.assertEqual([row], market_temp_data.fetch_quotes(['005930']))
                naver.assert_not_called()
            domestic_quotes._cache.clear()
            with patch.object(broker_quotes, 'fetch_screen', return_value=[row]), \
                 patch.object(market_temp_data, '_get_json') as naver:
                self.assertEqual([row], domestic_quotes.fetch_quotes(['005930']))
                naver.assert_not_called()
            with patch.object(broker_quotes, 'fetch_basic', side_effect=RuntimeError('down')), \
                 patch.object(market_temp_data, '_get_json', return_value={}) as naver:
                market_temp_data.fetch_quotes(['005930'])
                naver.assert_called()
        domestic_quotes._cache.clear()


if __name__ == '__main__':
    unittest.main()
