import inspect
import os
import sys
import tempfile
import unittest
from unittest import mock
from datetime import datetime
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(__file__)), 'scripts', 'cloud-vm'))

import market_board


class MarketBoardTests(unittest.TestCase):
    def setUp(self):
        # New independent rank is mocked in legacy regression tests too.
        patcher = mock.patch.object(market_board.kis_client, 'fetch_domestic_volume_power_rank', return_value=[])
        patcher.start()
        self.addCleanup(patcher.stop)
    def test_market_board_can_request_extra_candidates_for_etf_filter(self):
        with open(os.path.join(os.path.dirname(os.path.dirname(__file__)), 'scripts', 'cloud-vm', 'main.py'), encoding='utf-8') as handle:
            source = handle.read()
        self.assertIn("limit: int = Query(20, ge=6, le=40)", source)

    def test_session_labels_use_domestic_hours_and_us_dst_hours(self):
        self.assertEqual(market_board.DOMESTIC_SESSION_LABEL, '국내시장 · 오전 08:00~오후 08:00')
        self.assertIn('22:30~05:00', market_board.us_session_label(
            datetime(2026, 7, 1, tzinfo=ZoneInfo('America/New_York'))
        ))
        self.assertIn('23:30~06:00', market_board.us_session_label(
            datetime(2026, 12, 1, tzinfo=ZoneInfo('America/New_York'))
        ))
    def test_sections_sort_by_requested_metrics(self):
        rows = [
            {'code': 'A', 'trade_amount': 10, 'trade_volume': 300, 'change_rate': 4, 'market_cap': 100},
            {'code': 'B', 'trade_amount': 30, 'trade_volume': 100, 'change_rate': -7, 'market_cap': 300},
            {'code': 'C', 'trade_amount': 20, 'trade_volume': 200, 'change_rate': 2, 'market_cap': 200},
        ]

        sections = market_board._sections(rows)

        self.assertEqual([row['code'] for row in sections['tradeAmount']], ['B', 'C', 'A'])
        self.assertEqual([row['code'] for row in sections['tradeVolume']], ['A', 'C', 'B'])
        self.assertEqual([row['code'] for row in sections['rising']], ['A', 'C'])
        self.assertEqual([row['code'] for row in sections['falling']], ['B'])
        self.assertEqual([row['code'] for row in sections['marketCap']], ['B', 'C', 'A'])
        self.assertEqual(sections['volumeGrowth'], [])
        self.assertEqual(sections['turnover'], [])
        self.assertEqual(sections['amountTurnover'], [])

    def test_industry_top_aggregates_and_sorts_by_traded_value(self):
        rows = [
            {'code': 'A', 'name': 'A종목', 'industry': '반도체', 'change_rate': 4,
             'trade_amount': 100, 'trade_volume': 10},
            {'code': 'B', 'name': 'B종목', 'industry': '반도체', 'change_rate': 2,
             'trade_amount': 80, 'trade_volume': 8},
            {'code': 'C', 'name': 'C종목', 'industry': '자동차', 'change_rate': -1,
             'trade_amount': 500, 'trade_volume': 50},
        ]

        result = market_board._industry_top(rows)

        self.assertEqual([row['industry'] for row in result], ['자동차', '반도체'])
        self.assertEqual(result[1]['stock_count'], 2)
        self.assertEqual(result[1]['rising_count'], 2)
        self.assertAlmostEqual(result[1]['avg_change_rate'], 3)
        self.assertAlmostEqual(result[1]['rise_ratio'], 1)
        self.assertEqual(result[1]['leader_name'], 'A종목')

    def test_domestic_board_converts_trade_amount_and_preserves_name(self):
        rank = {
            'tradeVolume': [{
                'code': '005930', 'name': 'Samsung', 'price': 70000,
                'change_rate': 1.5, 'trade_volume': 1000, 'trade_amount': 7000,
            }],
            'upperLimit': [],
            'lowerLimit': [],
        }
        with mock.patch.object(market_board.market_rank, 'fetch_sidebar_rank', return_value=rank), \
                mock.patch.object(market_board, '_basic_info', return_value={}):
            result = market_board.fetch_domestic('token', limit=1)

        row = result['sections']['tradeAmount'][0]
        self.assertEqual(row['name'], 'Samsung')
        self.assertEqual(row['trade_amount'], 7_000_000_000)
        self.assertEqual(result['market'], 'domestic')

    def test_us_row_uses_quote_and_profile_units(self):
        quote = {'price': 100, 'change': 2, 'change_rate': 2, 'volume': 500}
        profile = {
            'name': 'Example Corp',
            'marketCapitalization': 123456,
            'finnhubIndustry': 'Technology',
        }
        with mock.patch.object(market_board.us_stocks, 'quote', return_value=quote), \
                mock.patch.object(market_board.us_analysis, 'get_profile', return_value=profile):
            row = market_board._us_row('AAPL', 'finnhub-key')

        self.assertEqual(row['name'], 'Example Corp')
        self.assertEqual(row['trade_amount'], 50_000)
        self.assertEqual(row['market_cap'], 123456)
        self.assertEqual(row['industry'], 'Technology')
        self.assertEqual(row['currency'], 'USD')

    def test_us_row_passes_through_week52_from_quote(self):
        # 2026-09-24 사용자 요청("미국주식도 52주 최고가 최저가 넣을까?") - us_stocks.quote()가
        # 이미 계산해 두던 값을 이 함수가 반환 dict에서 빠뜨리고 있었다.
        quote = {
            'price': 100, 'change': 2, 'change_rate': 2, 'volume': 500,
            'week52_high': 145.3, 'week52_low': 88.1,
        }
        with mock.patch.object(market_board.us_stocks, 'quote', return_value=quote), \
                mock.patch.object(market_board.us_analysis, 'get_profile', return_value={}):
            row = market_board._us_row('AAPL', 'finnhub-key')

        self.assertEqual(row['week52_high'], 145.3)
        self.assertEqual(row['week52_low'], 88.1)

    def test_us_row_week52_is_none_when_quote_lacks_it(self):
        # Yahoo 일봉 폴백(_yahoo_quote)처럼 52주 데이터가 없는 소스를 쓸 때도
        # KeyError 없이 조용히 None으로 빠져야 한다.
        quote = {'price': 100, 'change': 2, 'change_rate': 2, 'volume': 500}
        with mock.patch.object(market_board.us_stocks, 'quote', return_value=quote), \
                mock.patch.object(market_board.us_analysis, 'get_profile', return_value={}):
            row = market_board._us_row('AAPL', 'finnhub-key')

        self.assertIsNone(row['week52_high'])
        self.assertIsNone(row['week52_low'])

    def test_us_row_converts_foreign_profile_market_cap_to_usd(self):
        quote = {'price': 422, 'change': 2, 'change_rate': 0.5, 'volume': 500}
        profile = {
            'name': 'Taiwan Semiconductor Manufacturing Co Ltd',
            'currency': 'TWD',
            'marketCapitalization': 61_330_053,
            'finnhubIndustry': 'Semiconductors',
        }
        with mock.patch.object(market_board.us_stocks, 'quote', return_value=quote), \
                mock.patch.object(market_board.us_analysis, 'get_profile', return_value=profile), \
                mock.patch.object(market_board, '_currency_units_per_usd', return_value=32.257):
            row = market_board._us_row('TSM', 'finnhub-key')

        self.assertAlmostEqual(row['market_cap'], 1_901_294.4, places=1)

    def test_us_board_uses_kiwoom_trade_amount_rank(self):
        response = {
            'output': [
                {
                    'stk_cd': 'AAPL',
                    'stk_nm': 'Apple Inc.',
                    'cur_prc': '-201.50',
                    'pred_pre': '-2.50',
                    'flu_rt': '-1.22',
                    'acc_trde_qty': '1000',
                    'trde_prica': '250000',
                    'stex_tp': 'NAS',
                },
                {
                    'stk_cd': 'NVDA',
                    'stk_nm': 'NVIDIA Corporation',
                    'cur_prc': '120.00',
                    'pred_pre': '3.00',
                    'flu_rt': '2.56',
                    'acc_trde_qty': '2000',
                    'trde_prica': '180000',
                    'stex_tp': 'NAS',
                },
            ],
        }
        with mock.patch.object(market_board.kiwoom_client, 'call_tr', return_value=response) as call_tr, \
                mock.patch.object(market_board.us_analysis, 'get_profile', side_effect=[
                    {'name': 'Apple Inc.', 'finnhubIndustry': 'Technology'},
                    {'name': 'NVIDIA Corporation', 'finnhubIndustry': 'Technology'},
                ]):
            result = market_board.fetch_us('token', limit=2, finnhub_api_key='finnhub-key')

        call_tr.assert_called_once_with(
            'token',
            'usa20540',
            '/api/us/rkinfo',
            {
                'stex_tp': '0',
                'inds_cd': '000',
                'stk_tp': '1',
                'trde_qty_tp': '0',
                'stk_cnd': '0',
                'pric_cnd': '0',
                'trde_prica_cnd': '0',
            },
        )
        row = result['rows'][0]
        self.assertEqual(row['symbol'], 'AAPL')
        self.assertEqual(row['price'], 201.5)
        self.assertEqual(row['change'], -2.5)
        self.assertEqual(row['change_rate'], -1.22)
        self.assertEqual(row['trade_amount'], 250_000_000)
        self.assertEqual(row['currency'], 'USD')
        self.assertEqual(result['source'], 'Kiwoom usa20540 미국주식 거래대금 순위 + Finnhub profile2')

    def test_us_board_accepts_nested_rank_payload_and_skips_bad_rows(self):
        response = {
            'result': {
                'result_list': [
                    {'stk_cd': 'MSFT', 'cur_prc': '400', 'trde_prica': '100'},
                    {'cur_prc': '300', 'trde_prica': '90'},
                ],
            },
        }
        with mock.patch.object(market_board.kiwoom_client, 'call_tr', return_value=response), \
                mock.patch.object(market_board.us_analysis, 'get_profile', return_value={}):
            result = market_board.fetch_us('token', limit=2, finnhub_api_key='finnhub-key')

        self.assertEqual([row['symbol'] for row in result['rows']], ['MSFT'])

    def test_us_board_uses_fallback_quotes_when_rank_tr_fails(self):
        def fallback_row(symbol, _api_key):
            return {
                'market': 'us', 'code': 'US:' + symbol, 'symbol': symbol,
                'name': symbol, 'price': 100, 'change_rate': 1,
                'trade_volume': 1000, 'trade_amount': 100000,
                'market_cap': 1000, 'industry': 'Technology', 'currency': 'USD',
            }

        with mock.patch.object(market_board, '_fetch_us_trade_amount_rank', side_effect=RuntimeError('rank down')), \
                mock.patch.object(market_board, '_us_row', side_effect=fallback_row):
            result = market_board.fetch_us('token', limit=2, finnhub_api_key='finnhub-key')

        self.assertEqual(len(result['rows']), 2)
        self.assertIn('fallback', result['source'])

    def test_domestic_board_uses_fallback_quotes_when_rank_is_empty(self):
        fallback = [{
            'market': 'domestic', 'code': '005930', 'name': 'Samsung',
            'price': 70000, 'change_rate': 1, 'trade_volume': 1000,
            'trade_amount': 70000000, 'market_cap': 4000000,
            'industry': 'Technology', 'currency': 'KRW',
        }]
        with mock.patch.object(market_board.market_rank, 'fetch_sidebar_rank', side_effect=RuntimeError('rank down')), \
                mock.patch.object(market_board, '_fallback_domestic', return_value=fallback):
            result = market_board.fetch_domestic('token', limit=1)

        self.assertEqual([row['code'] for row in result['rows']], ['005930'])

    def test_domestic_kis_board_normalizes_rank_sources(self):
        def volume_rank(_token, _appkey, _secret, sort_code='3', limit=20):
            if sort_code == '3':
                return [{'mksc_shrn_iscd': '005930', 'hts_kor_isnm': '삼성전자',
                         'stck_prpr': '70000', 'acml_vol': '1000',
                         'acml_tr_pbmn': '9000000000'}]
            row = {'mksc_shrn_iscd': '000660', 'hts_kor_isnm': 'SK하이닉스',
                     'stck_prpr': '100000', 'acml_vol': '5000',
                     'acml_tr_pbmn': '5000000000'}
            if sort_code == '0':
                row.update({'vol_inrt': '120.0', 'vol_tnrt': '3.5', 'tr_pbmn_tnrt': '4.2',
                            'w52_hgpr': '120000', 'w52_lwpr': '70000'})
            return [row]

        with mock.patch.object(market_board.kis_client, 'get_token', return_value='kis-token'), \
                mock.patch.object(market_board.kis_client, 'fetch_domestic_volume_rank', side_effect=volume_rank), \
                mock.patch.object(market_board.kis_client, 'fetch_domestic_fluctuation_rank', return_value=[
                    {'mksc_shrn_iscd': '005930', 'stck_prpr': '70000', 'prdy_vrss': '700', 'prdy_ctrt': '1.0'},
                ]), \
                mock.patch.object(market_board.kis_client, 'fetch_domestic_market_cap_rank', return_value=[
                    {'mksc_shrn_iscd': '005930', 'stck_avls': '5000000'},
                ]), \
                mock.patch.object(market_board.kis_client, 'fetch_domestic_quote', return_value={
                    'd250_hgpr': '120000', 'd250_lwpr': '70000',
                }):
            result = market_board.fetch_domestic_kis('appkey', 'secret', limit=1)

        self.assertEqual(result['source'], 'KIS 국내 순위(거래금액·거래량·거래증가율·거래회전율·거래대금회전율·등락률·시가총액·체결강도)')
        self.assertEqual(result['rows'][0]['code'], '005930')
        self.assertEqual(result['rows'][0]['trade_amount'], 9_000_000_000)
        self.assertEqual(result['rows'][0]['market_cap'], 5_000_000)
        self.assertEqual(result['rows'][0]['week52_high'], 120000.0)
        self.assertEqual(result['rows'][0]['week52_low'], 70000.0)
        self.assertEqual(result['sections']['volumeGrowth'][0]['volume_growth_rate'], 120.0)
        self.assertEqual(result['sections']['turnover'][0]['turnover_rate'], 3.5)
        self.assertEqual(result['sections']['amountTurnover'][0]['amount_turnover_rate'], 4.2)
        self.assertEqual(result['sections']['tradeVolume'][0]['week52_high'], 120000.0)
        self.assertEqual(result['sections']['tradeVolume'][0]['week52_low'], 70000.0)
        for section in ('tradeVolume', 'volumeGrowth', 'turnover', 'amountTurnover', 'marketCap'):
            self.assertIn(section, result['sections'])

    def test_us_kis_board_merges_exchange_rankings(self):
        def trade_amount(_token, _appkey, _secret, exchange, limit=20):
            return [{
                'symb': 'AAPL' if exchange == 'NAS' else 'IBM',
                'hts_kor_isnm': '애플' if exchange == 'NAS' else 'IBM',
                'last': '200', 'diff': '2', 'rate': '1.0',
                'tvol': '1000', 'tamt': '300000' if exchange == 'NAS' else '100000',
                'excd': exchange,
            }]

        with mock.patch.object(market_board.kis_client, 'get_token', return_value='kis-token'), \
                mock.patch.object(market_board.kis_client, 'fetch_us_trade_amount_rank', side_effect=trade_amount), \
                mock.patch.object(market_board.kis_client, 'fetch_us_trade_volume_rank', return_value=[]), \
                mock.patch.object(market_board.kis_client, 'fetch_us_market_cap_rank', return_value=[]), \
                mock.patch.object(market_board.kis_client, 'fetch_us_updown_rank', return_value=[]), \
                mock.patch.object(market_board.kis_client, 'fetch_us_volume_surge_rank', return_value=[]), \
                mock.patch.object(market_board.kis_client, 'fetch_us_volume_power_rank', return_value=[]), \
                mock.patch.object(market_board.kis_client, 'fetch_us_new_highlow_rank', return_value=[]):
            result = market_board.fetch_us_kis('appkey', 'secret', limit=2)

        self.assertIn('KIS 미국 순위', result['source'])
        self.assertEqual([row['symbol'] for row in result['rows']], ['AAPL', 'IBM'])
        self.assertEqual(result['rows'][0]['trade_amount'], 300000)
        self.assertIn('marketCap', result['sections'])
        self.assertIn('volumeSurge', result['sections'])

    def test_us_kis_board_joins_market_cap_metadata_by_symbol(self):
        def trade_amount(_token, _appkey, _secret, exchange, limit=20):
            if exchange != 'NAS':
                return []
            return [{
                'symb': 'MRNA', 'hts_kor_isnm': '모더나', 'last': '170',
                'diff': '2', 'rate': '1.0', 'tvol': '1000', 'tamt': '300000',
                'excd': exchange,
            }]

        def market_cap(_token, _appkey, _secret, exchange, limit=20):
            if exchange != 'NAS':
                return []
            return [{
                'symb': 'MRNA', 'en_name': 'Moderna Inc', 'tomv': '25100',
                'last': '170', 'excd': exchange,
            }]

        with mock.patch.object(market_board.kis_client, 'get_token', return_value='kis-token'), \
                mock.patch.object(market_board.kis_client, 'fetch_us_trade_amount_rank', side_effect=trade_amount), \
                mock.patch.object(market_board.kis_client, 'fetch_us_market_cap_rank', side_effect=market_cap), \
                mock.patch.object(market_board.kis_client, 'fetch_us_trade_volume_rank', return_value=[]), \
                mock.patch.object(market_board.kis_client, 'fetch_us_updown_rank', return_value=[]), \
                mock.patch.object(market_board.kis_client, 'fetch_us_volume_surge_rank', return_value=[]), \
                mock.patch.object(market_board.kis_client, 'fetch_us_volume_power_rank', return_value=[]), \
                mock.patch.object(market_board.kis_client, 'fetch_us_new_highlow_rank', return_value=[]):
            result = market_board.fetch_us_kis('appkey', 'secret', limit=1)

        row = result['rows'][0]
        self.assertEqual(row['symbol'], 'MRNA')
        self.assertEqual(row['display_name'], 'Moderna Inc')
        self.assertEqual(row['market_cap'], 25100)

    def test_merge_us_kis_metadata_is_a_noop_when_market_cap_section_is_empty(self):
        # 2026-08-20: KIS 자체 marketCap 순위 응답이 빈 경우(레이트리밋/일시 실패 등)
        # fetch_us_kis() 안의 첫 병합 시도는 재료가 없어 아무것도 못 채운다 - 사용자가
        # "거래대금 탭은 시가총액이 -, 종목명도 티커뿐인데 거래량 탭은 정상"이라고 리포트한
        # 원인. 이 첫 시도가 안전하게 아무것도 안 건드리는지 확인(예외 없이 통과).
        sections = {
            'tradeAmount': [{'symbol': 'MRNA', 'name': 'MRNA', 'market_cap': None}],
            'marketCap': [],
        }
        market_board.merge_us_kis_metadata(sections)
        self.assertEqual(sections['tradeAmount'][0]['name'], 'MRNA')
        self.assertIsNone(sections['tradeAmount'][0]['market_cap'])

    def test_merge_us_kis_metadata_second_pass_fills_gap_after_kiwoom_backfill(self):
        # main.py의 /market-board 엔드포인트가 하는 일을 재현한다: 첫 병합 시도(위 테스트)가
        # 빈손으로 끝난 뒤, 키움 폴백으로 marketCap 섹션이 뒤늦게 채워지면 이 함수를 한 번 더
        # 호출해서 그제서야 tradeAmount 같은 KIS 원본 섹션에도 회사명·시가총액이 채워져야 한다
        # (같은 dict의 sections 자리에 marketCap만 나중에 채워 넣는 상황을 그대로 흉내냄).
        sections = {
            'tradeAmount': [{'symbol': 'MRNA', 'name': 'MRNA', 'market_cap': None}],
            'marketCap': [],
        }
        market_board.merge_us_kis_metadata(sections)  # 1차: 재료 없음, 그대로 통과

        sections['marketCap'] = [{'symbol': 'MRNA', 'name': 'Moderna Inc', 'market_cap': 25100}]
        market_board.merge_us_kis_metadata(sections)  # 2차: 키움 폴백으로 채워진 재료로 재시도

        self.assertEqual(sections['tradeAmount'][0]['name'], 'Moderna Inc')
        self.assertEqual(sections['tradeAmount'][0]['market_cap'], 25100)

    def test_us_kis_board_enriches_trade_amount_rows_with_industry_profiles(self):
        def trade_amount(_token, _appkey, _secret, exchange, limit=20):
            if exchange != 'NAS':
                return []
            return [{
                'symb': 'NVDA', 'hts_kor_isnm': '엔비디아', 'last': '180',
                'diff': '-4', 'rate': '-2.2', 'tvol': '1000', 'tamt': '300000',
                'excd': exchange,
            }]

        with mock.patch.object(market_board.kis_client, 'get_token', return_value='kis-token'), \
                mock.patch.object(market_board.kis_client, 'fetch_us_trade_amount_rank', side_effect=trade_amount), \
                mock.patch.object(market_board.kis_client, 'fetch_us_market_cap_rank', return_value=[]), \
                mock.patch.object(market_board.kis_client, 'fetch_us_updown_rank', return_value=[]), \
                mock.patch.object(market_board.kis_client, 'fetch_us_volume_surge_rank', return_value=[]), \
                mock.patch.object(market_board.kis_client, 'fetch_us_volume_power_rank', return_value=[]), \
                mock.patch.object(market_board.kis_client, 'fetch_us_new_highlow_rank', return_value=[]), \
                mock.patch.object(market_board.kis_client, 'fetch_us_trade_volume_rank', return_value=[]), \
                mock.patch.object(market_board.us_analysis, 'get_profile', return_value={
                    'finnhubIndustry': 'Technology',
                }) as profile:
            result = market_board.fetch_us_kis('appkey', 'secret', limit=1, finnhub_api_key='finnhub-key')

        self.assertEqual(result['rows'][0]['industry'], 'Technology')
        profile.assert_called_once_with('NVDA', 'finnhub-key')


if __name__ == '__main__':
    unittest.main()


class MarketBoardConcurrencyTests(unittest.TestCase):
    """2026-09-12: /market-board 캐시 미스가 7.6~8.4초였다(적중은 0.36~1.0초).
    미스 비용의 큰 몫이 KIS 조회의 웨이브 수라서 동시 실행 폭을 고정한다."""

    def test_week52_enrichment_runs_wide_enough_to_halve_the_waves(self):
        # 보강 대상은 최대 query_limit(=40)종목이다. 워커 4면 10웨이브,
        # 8이면 5웨이브가 된다.
        self.assertGreaterEqual(market_board._WEEK52_ENRICH_WORKERS, 8)
        source = self._source()
        self.assertIn(
            'with ThreadPoolExecutor(max_workers=_WEEK52_ENRICH_WORKERS) as pool:',
            source,
        )

    def test_domestic_rank_fetches_run_in_one_wave(self):
        """국내 순위 7종은 서로 다른 TR이라 순서 의존이 없다. 워커를 작업 수에
        맞추면 가장 느린 1건의 시간만 남는다."""
        source = self._source()
        self.assertIn('with ThreadPoolExecutor(max_workers=len(tasks)) as pool:', source)

    def test_us_rank_concurrency_stays_capped_on_purpose(self):
        """미국 경로는 '지표 3 x 거래소 3 = 동시 9건'으로 의도적으로 묶여 있다.
        여기를 올리려면 KIS 유량 제한 근거가 먼저 필요하다 - 실수로 풀리지 않게 고정한다."""
        source = self._source()
        self.assertIn(
            '# 지표별 3개 거래소 조회를 동시에 하되, KIS 호출 폭주를 피하기 위해',
            source,
        )
        self.assertIn('with ThreadPoolExecutor(max_workers=3) as pool:', source)

    def _source(self):
        path = os.path.join(os.path.dirname(os.path.dirname(__file__)),
                            'scripts', 'cloud-vm', 'market_board.py')
        with open(path, encoding='utf-8') as handle:
            return handle.read()


class UsWeeklyRankTests(unittest.TestCase):
    """2026-10-18: 주간 리포트 후보 풀용 KIS 5거래일 상승/하락률 순위."""

    def test_weekly_rank_uses_n_rate_and_requests_five_day_window(self):
        calls = []

        def updown(_token, _appkey, _secret, exchange, gubn='1', limit=20, nday='0'):
            calls.append((exchange, gubn, nday))
            if exchange != 'NAS':
                return []
            if gubn == '1':
                return [{'symb': 'UP', 'last': '10', 'diff': '1', 'rate': '-2.0', 'n_rate': '35.5', 'tvol': '200000', 'tamt': '2000000', 'excd': 'NAS'},
                        {'symb': 'NOBASE', 'last': '10', 'rate': '1.0', 'tvol': '1', 'excd': 'NAS'}]
            return [{'symb': 'DN', 'last': '5', 'diff': '1', 'rate': '1.0', 'n_rate': '-40.2', 'tvol': '200000', 'tamt': '1000000', 'excd': 'NAS'}]

        with mock.patch.object(market_board.kis_client, 'get_token', return_value='t'), \
                mock.patch.object(market_board.kis_client, 'fetch_us_updown_rank', side_effect=updown):
            result = market_board.fetch_us_weekly_rank('k', 's')

        self.assertTrue(all(nday == '3' for _e, _g, nday in calls))
        self.assertEqual([r['symbol'] for r in result['weeklyRising']], ['UP'])       # n_rate 없는 행은 뺀다
        self.assertEqual(result['weeklyRising'][0]['change_rate'], 35.5)             # 당일 -2.0 이 아니라 5일 등락
        self.assertEqual(result['weeklyFalling'][0]['change_rate'], -40.2)

    def test_close_board_is_saved_once_at_night_and_replaces_only_empty_boards(self):
        def board(volume):
            rows = [{'code': '%06d' % i, 'trade_volume': volume} for i in range(30)]
            return {'market': 'domestic', 'rows': rows, 'sections': {'tradeAmount': rows}, 'updated_at': 1}

        def at(text):
            return datetime.strptime(text, '%Y-%m-%d %H:%M').replace(tzinfo=market_board.market_clock.KST)

        with tempfile.TemporaryDirectory() as folder, \
                mock.patch.object(market_board, 'CLOSE_BOARD_FILE', os.path.join(folder, 'close.json')):
            empty, traded = board(0), board(5)
            self.assertIs(market_board.with_last_close(empty, 20), empty)  # 저장본이 없으면 그대로
            self.assertIsNone(market_board.close_board_due(at('2026-12-23 19:59')))
            self.assertEqual(market_board.close_board_due(at('2026-12-23 20:05')), '2026-12-23')
            self.assertEqual(market_board.close_board_due(at('2026-12-24 05:00')), '2026-12-23')
            self.assertIsNone(market_board.close_board_due(at('2026-12-24 06:10')))
            self.assertIsNone(market_board.close_board_due(at('2026-12-25 21:00')))  # 성탄절
            self.assertFalse(market_board.save_close_board(empty, '2026-12-23'))
            self.assertTrue(market_board.save_close_board(traded, '2026-12-23'))
            self.assertIsNone(market_board.close_board_due(at('2026-12-23 20:30')))
            shown = market_board.with_last_close(empty, 20)
            self.assertEqual((shown['basis_date'], len(shown['rows']), len(shown['sections']['tradeAmount'])),
                             ('2026-12-23', 20, 20))
            self.assertIs(market_board.with_last_close(traded, 20), traded)  # 거래가 시작되면 오늘 순위

    def test_scanners_never_receive_the_saved_close_board(self):
        source = inspect.getsource(market_board.fetch_domestic_kis)
        self.assertNotIn('with_last_close', source)

    def test_non_finite_supplier_numbers_become_missing(self):
        # 2026-12-24: 순위 응답의 nan 하나로 국내 종목판 전체가 500이 됐다.
        import json
        for bad in ('nan', 'NaN', 'inf', '-inf', float('nan')):
            self.assertIsNone(market_board._number(bad))
            self.assertIsNone(market_board._positive_number(bad))
        row = market_board._kis_domestic_row({
            'mksc_shrn_iscd': '005930', 'stck_prpr': '70000', 'prdy_ctrt': 'nan', 'acml_vol': '10',
            'acml_tr_pbmn': '700000', 'vol_inrt': 'nan', 'vol_tnrt': 'nan', 'stck_avls': 'nan'})
        json.dumps(row, allow_nan=False)
        self.assertIsNone(row['volume_growth_rate'])
        self.assertIsNone(row['turnover_rate'])

    def test_rank_requests_never_send_empty_vol_rang(self):
        path = os.path.join(os.path.dirname(os.path.dirname(__file__)), 'scripts', 'cloud-vm', 'kis_client.py')
        with open(path, encoding='utf-8') as handle:
            source = handle.read()
        self.assertNotIn("'VOL_RANG': ''", source)     # KIS 해외 순위의 필수값 - 빈 값이면 응답이 비어 폴백으로 떨어졌다
