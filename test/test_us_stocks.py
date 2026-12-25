import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(__file__)), 'scripts', 'cloud-vm'))

import us_stocks


class UsStockTests(unittest.TestCase):
    def setUp(self):
        us_stocks._search_cache.clear()
        us_stocks._quote_cache.clear()
        us_stocks._chart_cache.clear()
        us_stocks._symbol_cache.update(saved_at=0, rows=[], loading=False)
        us_stocks._symbol_exchange.clear()

    def test_search_uses_kiwoom_symbol_list(self):
        # 목록은 (symbol, name, exchange) 튜플로 들고 있다 - 19,222행을 dict로 쌓으면
        # e2-micro에서 7.1MB다. dict는 실제로 돌려주는 행에만 만든다.
        rows = [
            us_stocks._search_entry('AAPL', 'Apple Inc.', 'ND', False, ''),
            us_stocks._search_entry('MSFT', 'Microsoft Corporation', 'ND', False, ''),
            us_stocks._search_entry('7203.T', 'Toyota', 'TSE', False, ''),
        ]
        with mock.patch.object(us_stocks, 'symbol_list_for_search', return_value=rows):
            rows = us_stocks.search('apple')
        self.assertEqual([row['symbol'] for row in rows], ['AAPL'])
        self.assertEqual(rows[0]['code'], 'US:AAPL')
        self.assertEqual(rows[0]['exchange'], 'ND')
        self.assertEqual(rows[0]['market'], 'us')

    def test_search_supports_korean_alias_for_e_lilly(self):
        rows = [us_stocks._search_entry('LLY', '일라이 릴리', 'NY', False, 'ELI LILLY & CO')]
        with mock.patch.object(us_stocks, 'symbol_list_for_search', return_value=rows):
            result = us_stocks.search('일라이릴리')
        self.assertEqual([row['symbol'] for row in result], ['LLY'])

    def test_quote_prefers_kis(self):
        with mock.patch.object(us_stocks, '_kis_quote', return_value={
            'symbol': 'AAPL', 'price': 201.5, 'change': 1.5,
            'change_rate': 0.75, 'provider': 'kis',
        }) as kis, mock.patch.object(us_stocks, '_kiwoom_quote') as kiwoom:
            data = us_stocks.quote('US:AAPL')
        self.assertEqual(data['symbol'], 'AAPL')
        self.assertEqual(data['price'], 201.5)
        self.assertEqual(data['change'], 1.5)
        self.assertEqual(data['change_rate'], 0.75)
        kis.assert_called_once_with('AAPL')
        kiwoom.assert_not_called()

    def test_quote_falls_back_to_kiwoom(self):
        with (
            mock.patch.object(us_stocks, '_kis_quote', side_effect=RuntimeError('kis down')),
            mock.patch.object(us_stocks, '_kiwoom_quote', return_value={
                'symbol': 'MSFT', 'price': 500.0, 'provider': 'kiwoom',
            }) as kiwoom,
        ):
            data = us_stocks.quote('MSFT')
        self.assertEqual(data['provider'], 'kiwoom')
        kiwoom.assert_called_once_with('MSFT')

    def test_quote_falls_back_to_yahoo_when_brokers_fail(self):
        payload = {
            'chart': {'result': [{
                'meta': {
                    'regularMarketPrice': 201.5,
                    'previousClose': 200.0,
                    'exchangeName': 'NMS',
                    'shortName': 'Apple Inc.',
                },
            }]},
        }
        with mock.patch.object(us_stocks, '_kis_quote', side_effect=RuntimeError('kis down')), \
             mock.patch.object(us_stocks, '_kiwoom_quote', side_effect=RuntimeError('kiwoom down')), \
             mock.patch.object(us_stocks, '_get_yahoo_json', return_value=payload) as yahoo:
            data = us_stocks.quote('AAPL')
        self.assertEqual(data['price'], 201.5)
        self.assertEqual(data['change'], 1.5)
        self.assertEqual(data['change_rate'], 0.75)
        self.assertEqual(data['provider'], 'yahoo')
        yahoo.assert_called_once()

    def test_broker_quote_normalizes_fields(self):
        data = us_stocks._normalize_quote({
            'stk_nm': 'Apple Inc.', 'cur_prc': '+201.5000',
            'base_close_pric': '200.0000', 'high_pric': '-203.0000',
            'low_pric': '-198.0000', '52wk_hgst_pric': '-250.0000',
            '52wk_lwst_pric': '-150.0000', 'acc_trde_qty': '123456',
        }, 'AAPL', '키움증권 REST API', 'ND')
        self.assertEqual(data['price'], 201.5)
        self.assertEqual(data['change'], 1.5)
        self.assertEqual(data['change_rate'], 0.75)
        self.assertEqual(data['day_high'], 203.0)
        self.assertEqual(data['day_low'], 198.0)
        self.assertEqual(data['week52_high'], 250.0)
        self.assertEqual(data['week52_low'], 150.0)
        self.assertEqual(data['source'], '키움증권 REST API')

    def test_kis_quote_normalizes_overseas_high_low_fields(self):
        data = us_stocks._normalize_quote({
            'ovrs_item_name': 'Apple Inc.', 'ovrs_prpr': '201.5000',
            'prdy_vrss': '-1.50', 'prdy_ctrt': '-0.74',
            'ovrs_hgpr': '203.2500', 'ovrs_lwpr': '198.7500',
            'ovrs_oprc': '199.0000', 'mcap': '104815000000', 'tomv': '3210000000000', 'e_icod': '하드웨어', 'ovrs_vol': '123456',
        }, 'AAPL', '한국투자증권 Open API', 'NAS')
        self.assertEqual(data['price'], 201.5)
        self.assertEqual(data['day_high'], 203.25)
        self.assertEqual(data['day_low'], 198.75)
        self.assertEqual(data['open'], 199.0)
        self.assertEqual(data['market_cap'], 3210000000000.0)  # mcap은 자본금
        self.assertEqual(data['industry'], '하드웨어')
        self.assertEqual(data['volume'], 123456.0)
        self.assertEqual(data['change'], -1.5)
        self.assertEqual(data['change_rate'], -0.74)

    def test_extended_quote_gets_cap_and_industry_from_kis_listing(self):
        us_stocks._listing_cache.clear()
        us_stocks._listing_fail_cache.clear()
        row = {'last': '100', 'base': '99', 'tomv': '100000', 'shar': '1000', 'mcap': '5', 'e_icod': '반도체'}
        yahoo = {'symbol': 'NVDA', 'price': 110.0, 'provider': 'yahoo', 'market_cap': None, 'industry': None}
        with mock.patch.object(us_stocks, '_has_kis', return_value=True), \
                mock.patch.dict(us_stocks.os.environ, {'KIS_APPKEY': 'test', 'KIS_APPSECRET': 'test'}), \
                mock.patch.object(us_stocks.kis_client, 'get_token', return_value='t'), \
                mock.patch.object(us_stocks.kis_client, 'fetch_overseas_price', return_value=row) as fetch:
            data = us_stocks._with_listing(yahoo)
            us_stocks._with_listing(yahoo)
        self.assertEqual(fetch.call_count, 1)
        self.assertEqual(data['market_cap'], 110000.0)
        self.assertEqual(data['industry'], '반도체')

    def test_cap_that_disagrees_with_shares_is_dropped(self):
        us_stocks._listing_cache.clear()
        data = {'symbol': 'BAD', 'price': 10.0, 'market_cap': 5.0, 'shares_outstanding': 1000.0, 'industry': None}
        us_stocks._remember_listing(data)
        self.assertIsNone(data['market_cap'])

    def test_yahoo_fallback_keeps_week52_fields(self):
        data = us_stocks._normalize_quote({
            'price': 177.39, 'previous_close': 181.6,
            'week52_high': 243.37, 'week52_low': 164.27,
        }, 'NVDA', 'Yahoo Finance 현재가 폴백', 'NMS')
        self.assertEqual(data['week52_high'], 243.37)
        self.assertEqual(data['week52_low'], 164.27)

    def test_broker_quote_repairs_absolute_change_for_negative_rate(self):
        data = us_stocks._normalize_quote({
            'cur_prc': '142.22', 'base_close_pric': '146.23',
            'diff': '4.01', 'rate': '-2.74',
        }, 'SPCX', '한국투자증권 Open API', 'NAS')
        self.assertAlmostEqual(data['change'], -4.01, places=2)
        self.assertEqual(data['change_rate'], -2.74)

    def test_orderbook_maps_kiwoom_levels(self):
        response = {
            'stk_cd': 'AAPL',
            'sel_1bid': '202.10', 'sel_1bid_req': '100',
            'buy_1bid': '202.00', 'buy_1bid_req': '120',
        }
        with mock.patch.dict(os.environ, {'KIWOOM_APPKEY': 'key', 'KIWOOM_SECRETKEY': 'secret'}), \
             mock.patch.object(us_stocks.kiwoom_client, 'get_token', return_value='token'), \
             mock.patch.object(us_stocks.kiwoom_client, 'call_tr', return_value=response):
            data = us_stocks._kiwoom_orderbook('AAPL')
        self.assertEqual(data['asks'][0]['price'], 202.1)
        self.assertEqual(data['bids'][0]['size'], 120.0)

    def test_chart_maps_kiwoom_result_list(self):
        response = {'result_list': [
            {'bus_dt': '20260808', 'cntr_tm': '20260808143000', 'cur_prc': '201.5', 'trde_qty': '10'},
            {'bus_dt': '20260808', 'cntr_tm': '20260808143100', 'cur_prc': '202.7', 'trde_qty': '12'},
        ]}
        with mock.patch.dict(os.environ, {'KIWOOM_APPKEY': 'key', 'KIWOOM_SECRETKEY': 'secret'}), \
             mock.patch.object(us_stocks.kiwoom_client, 'get_token', return_value='token'), \
             mock.patch.object(us_stocks.kiwoom_client, 'call_tr', return_value=response) as call_tr:
            data = us_stocks.chart('AAPL', 'minute')
        self.assertEqual(len(data['points']), 2)
        self.assertEqual(data['points'][0]['price'], 201.5)
        self.assertEqual(call_tr.call_args.args[1:3], ('usa06011', '/api/us/chart'))

    def test_minute_chart_passes_requested_scope_to_kiwoom(self):
        response = {'result_list': [
            {'bus_dt': '20260808', 'cntr_tm': '20260808143000', 'cur_prc': '201.5', 'trde_qty': '10'},
        ]}
        with mock.patch.dict(os.environ, {'KIWOOM_APPKEY': 'key', 'KIWOOM_SECRETKEY': 'secret'}), \
             mock.patch.object(us_stocks.kiwoom_client, 'get_token', return_value='token'), \
             mock.patch.object(us_stocks.kiwoom_client, 'call_tr', return_value=response) as call_tr:
            us_stocks.chart('AAPL', 'minute', tic_scope='30')
        self.assertEqual(call_tr.call_args.args[3]['tic_scope'], '30')

    def test_daily_chart_uses_yahoo_directly_to_avoid_kiwoom_fallback_delay(self):
        expected = {
            'market': 'us', 'symbol': 'AAPL', 'code': 'US:AAPL', 'timeframe': 'daily',
            'points': [{'time': '2026-08-08', 'close': 201.5}], 'source': 'Yahoo Finance chart fallback',
        }
        with mock.patch.object(us_stocks, '_yahoo_chart', return_value=expected) as yahoo, \
             mock.patch.object(us_stocks.kiwoom_client, 'call_tr') as call_tr:
            data = us_stocks.chart('AAPL', 'daily')
        self.assertEqual(data, expected)
        yahoo.assert_called_once_with('AAPL', 'daily', tic_scope='1')
        call_tr.assert_not_called()

    def test_chart_falls_back_to_yahoo_when_kiwoom_fails(self):
        yahoo_payload = {
            'chart': {'result': [{
                'meta': {'exchangeName': 'NMS'},
                'timestamp': [1786109400],
                'indicators': {'quote': [{
                    'open': [313.0], 'high': [314.0], 'low': [312.5],
                    'close': [313.33], 'volume': [12345],
                }]},
            }]}
        }
        with mock.patch.dict(os.environ, {'KIWOOM_APPKEY': 'key', 'KIWOOM_SECRETKEY': 'secret'}), \
             mock.patch.object(us_stocks.kiwoom_client, 'get_token', return_value='token'), \
             mock.patch.object(us_stocks.kiwoom_client, 'call_tr', side_effect=RuntimeError('kiwoom chart down')), \
             mock.patch.object(us_stocks, '_get_yahoo_json', return_value=yahoo_payload) as yahoo:
            data = us_stocks.chart('AAPL', 'minute')
        self.assertEqual(data['source'], 'Yahoo Finance chart fallback')
        self.assertEqual(data['points'][0]['close'], 313.33)
        yahoo.assert_called_once()

    def test_daily_chart_is_cached_after_the_first_yahoo_response(self):
        yahoo_payload = {
            'chart': {'result': [{
                'meta': {'exchangeName': 'NMS'},
                'timestamp': [1723420800, 1723507200],
                'indicators': {'quote': [{
                    'open': [200, 201], 'high': [202, 203], 'low': [199, 200],
                    'close': [201, 202], 'volume': [100, 110],
                }]},
            }]}
        }
        with mock.patch.object(us_stocks, '_get_yahoo_json', return_value=yahoo_payload) as yahoo:
            data = us_stocks.chart('AAPL', 'daily')
            cached = us_stocks.chart('AAPL', 'daily')
        self.assertEqual(data['source'], 'Yahoo Finance chart fallback')
        self.assertEqual(len(data['points']), 2)
        yahoo.assert_called_once()
        self.assertEqual(cached, data)

    def test_invalid_symbol_is_rejected(self):
        with self.assertRaises(ValueError):
            us_stocks.normalize_symbol('AAPL/../../etc')


if __name__ == '__main__':
    unittest.main()
