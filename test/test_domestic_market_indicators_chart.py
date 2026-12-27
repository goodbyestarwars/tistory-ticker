# -*- coding: utf-8 -*-
"""코스피/코스닥 차트 소스 회귀 테스트.

2026-09-01 사용자 리포트로 두 가지가 드러났다:
1. 분봉 탭이 빈 화면 - KIS inquire-index-timeprice가 당일 장중만 주는 API라
   장 종료 후엔 빈 응답이었다. 네이버 폴백을 붙였다.
2. 그 폴백을 붙이려다 `_fetch_naver`가 **원래부터 깨져 있던 것**을 발견했다.
   네이버 fetch 함수들은 이미 open/high/low/close로 정규화해 주는데 `_sort_rows()`는
   공급자 원본 필드명(open_pric/stck_oprc/openPrice)을 찾아서 전 행이 버려졌다.
   KIS 단일 소스로 바뀐 뒤 이 경로가 안 쓰여 드러나지 않았다.
"""
import os
import sys
import unittest
from unittest import mock

CLOUD_VM_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))
if CLOUD_VM_DIR not in sys.path:
    sys.path.insert(0, CLOUD_VM_DIR)

import domestic_market_indicators as dmi  # noqa: E402


class SortNormalisedTest(unittest.TestCase):
    """네이버가 주는 '이미 정규화된' 행을 그대로 살려야 한다."""

    def test_keeps_already_normalised_minute_rows(self):
        rows = [
            {'ts': 100, 'open': 1.0, 'high': 2.0, 'low': 0.5, 'close': 1.5},
            {'ts': 200, 'open': 1.5, 'high': 2.5, 'low': 1.0, 'close': 2.0},
        ]
        got = dmi._sort_normalised(rows, 'ts', 600)
        self.assertEqual(len(got), 2, '정규화된 행이 버려지면 안 된다')
        self.assertEqual(got[0]['close'], 1.5)
        self.assertEqual(got[0]['volume'], 0, 'volume 누락 시 0으로 채운다')

    def test_normalises_naver_date_format_to_match_kis(self):
        """네이버는 '20260831', KIS 경로는 '2026-08-31'. 안 맞추면 since_date 비교와
        주봉 집계 strptime이 깨진다."""
        rows = [{'date': '20260831', 'open': 1, 'high': 2, 'low': 0, 'close': 1}]
        got = dmi._sort_normalised(rows, 'date', 600)
        self.assertEqual(got[0]['date'], '2026-08-31')

    def test_since_date_filter_uses_normalised_form(self):
        rows = [
            {'date': '20260101', 'open': 1, 'high': 1, 'low': 1, 'close': 1},
            {'date': '20260831', 'open': 2, 'high': 2, 'low': 2, 'close': 2},
        ]
        got = dmi._sort_normalised(rows, 'date', 600, since_date='2026-06-01')
        self.assertEqual([g['date'] for g in got], ['2026-08-31'])

    def test_rows_are_deduped_and_sorted(self):
        rows = [
            {'ts': 200, 'open': 1, 'high': 1, 'low': 1, 'close': 2},
            {'ts': 100, 'open': 1, 'high': 1, 'low': 1, 'close': 1},
            {'ts': 200, 'open': 1, 'high': 1, 'low': 1, 'close': 9},   # 같은 ts는 뒤엣것
        ]
        got = dmi._sort_normalised(rows, 'ts', 600)
        self.assertEqual([g['ts'] for g in got], [100, 200])
        self.assertEqual(got[-1]['close'], 9)


class MinuteFallbackContractTest(unittest.TestCase):
    def test_minute_falls_back_to_naver_but_daily_stays_kis_only(self):
        """KIS가 24시간 정상인 일봉·주봉은 단일 소스를 유지해 숫자 일관성을 지킨다."""
        with open(os.path.join(CLOUD_VM_DIR, 'domestic_market_indicators.py'),
                  encoding='utf-8') as fh:
            src = fh.read()
        start = src.index('def fetch_chart(')
        end = src.index('def _fetch_minute_via_naver')
        body = src[start:end]
        self.assertIn("if interval == 'minute':", body)
        self.assertIn('_fetch_minute_via_naver', body)
        # 일봉/주봉은 실패해도 다른 공급자를 부르지 않는다. 일봉은 저장해 둔 KIS 값만 쓴다.
        with mock.patch.object(dmi.kis_client, 'get_token', side_effect=RuntimeError('down')), \
                mock.patch.object(dmi.index_daily_history, 'peek', return_value={'rows': []}), \
                mock.patch.object(dmi, '_fetch_naver') as naver:
            for interval in ('day', 'week'):
                result = dmi._fetch_chart_uncached('k', 's', 'KOSPI', interval)
                self.assertEqual((result['source'], result['rows']), ('kis', []))
        naver.assert_not_called()

    def test_fallback_reports_which_source_was_used(self):
        with open(os.path.join(CLOUD_VM_DIR, 'domestic_market_indicators.py'),
                  encoding='utf-8') as fh:
            src = fh.read()
        self.assertIn("'source': 'naver'", src, '어느 소스가 쓰였는지 응답으로 알 수 있어야 한다')


if __name__ == '__main__':
    unittest.main()


class ProgramTradingCacheTest(unittest.TestCase):
    """2026-09-01: 대시보드 7.25초 중 프로그램매매 한 호출이 4.37초로 가장 컸다.
    KIS에 400일 구간을 요청하는데 그중 오늘 하루 빼고는 확정된 과거 이력인데도
    60초마다 다시 받고 있었다."""

    def setUp(self):
        self._saved = dmi._program_trading_cache
        dmi._program_trading_cache = {'t': 0.0, 'data': None}

    def tearDown(self):
        dmi._program_trading_cache = self._saved

    def test_successful_result_is_reused_within_ttl(self):
        calls = []

        def fake(appkey, appsecret):
            calls.append(1)
            return {'available': True, 'source': 'kis', 'n': len(calls)}

        original = dmi._fetch_program_trading_uncached
        dmi._fetch_program_trading_uncached = fake
        try:
            first = dmi.fetch_program_trading('k', 's')
            second = dmi.fetch_program_trading('k', 's')
        finally:
            dmi._fetch_program_trading_uncached = original
        self.assertEqual(len(calls), 1, '400일 이력을 매번 다시 받으면 안 된다')
        self.assertEqual(first['n'], second['n'])

    def test_failed_result_is_not_cached_so_next_cycle_retries(self):
        calls = []

        def failing(appkey, appsecret):
            calls.append(1)
            return {'available': False, 'source': 'kis', 'message': '일시 실패'}

        original = dmi._fetch_program_trading_uncached
        dmi._fetch_program_trading_uncached = failing
        try:
            dmi.fetch_program_trading('k', 's')
            dmi.fetch_program_trading('k', 's')
        finally:
            dmi._fetch_program_trading_uncached = original
        self.assertEqual(len(calls), 2, '실패를 10분간 붙들고 있으면 안 된다')

    def test_first_call_does_not_raise_unbound_local(self):
        """global 선언이 빠지면 첫 읽기에서 UnboundLocalError가 난다(실제로 그랬다)."""
        original = dmi._fetch_program_trading_uncached
        dmi._fetch_program_trading_uncached = lambda a, b: {'available': True}
        try:
            dmi.fetch_program_trading(None, None)   # 예외 없이 통과해야 한다
        finally:
            dmi._fetch_program_trading_uncached = original


class ChartCacheTest(unittest.TestCase):
    """2026-09-01: 일봉은 370일(CHART_LOOKBACK_DAYS)을 한 번에 받는데 그중 오늘 봉
    하나만 움직인다. 대시보드가 60초마다 갱신하며 370일치를 매번 다시 받고 있었다."""

    def setUp(self):
        self._saved_cache = dict(dmi._chart_cache)
        self._saved_fn = dmi._fetch_chart_uncached
        dmi._chart_cache.clear()

    def tearDown(self):
        dmi._fetch_chart_uncached = self._saved_fn
        dmi._chart_cache.clear()
        dmi._chart_cache.update(self._saved_cache)

    def _stub(self, calls):
        def fake(appkey, appsecret, market, interval):
            calls.append((market, interval))
            return {'source': 'kis', 'rows': [{'date': '2026-08-31'}, {'date': '2026-08-28'}],
                    'errors': []}
        return fake

    def test_repeat_call_within_ttl_does_not_refetch(self):
        calls = []
        dmi._fetch_chart_uncached = self._stub(calls)
        dmi.fetch_chart('k', 's', 'KOSPI', 'day')
        dmi.fetch_chart('k', 's', 'KOSPI', 'day')
        self.assertEqual(calls, [('KOSPI', 'day')], '370일치를 매번 다시 받으면 안 된다')

    def test_markets_and_intervals_are_cached_separately(self):
        calls = []
        dmi._fetch_chart_uncached = self._stub(calls)
        dmi.fetch_chart('k', 's', 'KOSPI', 'day')
        dmi.fetch_chart('k', 's', 'KOSDAQ', 'day')
        dmi.fetch_chart('k', 's', 'KOSPI', 'minute')
        self.assertEqual(len(calls), 3, '시장·인터벌이 다르면 각각 조회해야 한다')

    def test_minute_ttl_is_shorter_than_daily(self):
        """분봉은 장중 계속 바뀌고, 일봉은 오늘 봉 하나만 움직인다."""
        self.assertLess(dmi._CHART_TTL['minute'], dmi._CHART_TTL['day'])

    def test_empty_result_is_not_cached(self):
        calls = []

        def failing(appkey, appsecret, market, interval):
            calls.append(1)
            return {'source': 'kis', 'rows': [], 'errors': ['일시 실패']}

        dmi._fetch_chart_uncached = failing
        dmi.fetch_chart('k', 's', 'KOSPI', 'day')
        dmi.fetch_chart('k', 's', 'KOSPI', 'day')
        self.assertEqual(len(calls), 2, '일시 실패를 TTL 내내 붙들고 있으면 안 된다')

    def test_cache_is_lock_free_so_parallel_markets_do_not_serialise(self):
        """build_dashboard가 KOSPI/KOSDAQ 차트를 병렬로 부른다. 공용 락을 쓰면
        둘이 직렬화돼 오히려 느려지므로 락을 두지 않는다."""
        with open(os.path.join(CLOUD_VM_DIR, 'domestic_market_indicators.py'),
                  encoding='utf-8') as fh:
            src = fh.read()
        start = src.index('def fetch_chart(')
        end = src.index('def _fetch_chart_uncached')
        self.assertNotIn('_lock', src[start:end])
