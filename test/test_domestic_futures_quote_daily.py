# -*- coding: utf-8 -*-
"""2026-11-30 주간선물 날짜·지수 불일치 회귀.

네이버 FUT는 약 20분 늦은 시계(localTradedAt)로 오는데 서버 수신 시각만 저장했고, 일봉은 6시간마다만 다시 받아
오늘 봉이 비거나 장중 오래된 값으로 남았다. 공급자 시각을 따로 저장하고, 검증된 실시간 응답으로만 오늘 일봉을 갱신한다.
"""
import sqlite3
from datetime import datetime
import sys
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts' / 'cloud-vm'))

import db_schema  # noqa: E402
import domestic_futures  # noqa: E402


def quote(**overrides):
    base = {'price': 808.20, 'change': 51.05, 'change_rate': 6.74, 'high': 809.25, 'low': 768.45, 'open': 772.45,
            'traded_at': '2026-11-30T15:30:56+09:00', 'market_status': 'OPEN'}
    base.update(overrides)
    return base


class QuoteDailyRowTests(unittest.TestCase):
    def setUp(self):
        self.conn = sqlite3.connect(':memory:')
        db_schema.create_schema(self.conn)
        db_schema.upsert_future_chart_rows(self.conn, 'KOSPI200_DAY', [
            {'date': '20261126', 'open': 733.35, 'high': 743.3, 'low': 723.45, 'close': 726.75},
            {'date': '20261127', 'open': 727.5, 'high': 760.8, 'low': 720.85, 'close': 757.15},
        ])

    def tearDown(self):
        self.conn.close()

    def test_source_time_keeps_provider_clock_separate_from_server_time(self):
        self.assertEqual(domestic_futures.source_time(quote()), '2026-11-30T06:30:56+00:00')
        self.assertIsNone(domestic_futures.source_time(quote(traded_at='2026-11-30T15:30:56')))  # 시간대 없음
        self.assertIsNone(domestic_futures.source_time(quote(traded_at=None)))

    def test_today_bar_from_validated_quote(self):
        row = domestic_futures.quote_daily_row(self.conn, 'KOSPI200_DAY', quote())
        self.assertEqual(row, {'date': '20261130', 'open': 772.45, 'high': 809.25, 'low': 768.45, 'close': 808.20})

    def test_yesterday_content_under_today_clock_is_not_written(self):
        # 장 시작 직후: 지연 시계는 오늘이지만 내용은 금요일 시세(전일 기준값이 목요일 종가) - 오늘 날짜로 만들지 않는다.
        stale = quote(price=757.15, change=30.40, open=727.5, high=760.8, low=720.85, traded_at='2026-11-30T08:50:00+09:00')
        self.assertIsNone(domestic_futures.quote_daily_row(self.conn, 'KOSPI200_DAY', stale))
        # 전일 대비 0이라 기준값이 같아도 직전 봉과 네 값이 모두 같으면 어제 시세로 본다.
        flat = quote(price=757.15, change=0, open=727.5, high=760.8, low=720.85, traded_at='2026-11-30T08:50:00+09:00')
        self.assertIsNone(domestic_futures.quote_daily_row(self.conn, 'KOSPI200_DAY', flat))

    def test_outside_session_window_or_holiday_is_not_written(self):
        for at in ('2026-11-30T08:30:00+09:00', '2026-11-30T18:30:00+09:00', '2026-12-01T02:40:00+09:00',
                   '2026-11-28T10:00:00+09:00'):  # 개장 전 지연 시계 / 야간 세션 / 새벽 / 토요일
            self.assertIsNone(domestic_futures.quote_daily_row(self.conn, 'KOSPI200_DAY', quote(traded_at=at)), at)

    def test_invalid_numbers_or_missing_previous_close_are_not_written(self):
        self.assertIsNone(domestic_futures.quote_daily_row(self.conn, 'KOSPI200_DAY', quote(open=None)))
        self.assertIsNone(domestic_futures.quote_daily_row(self.conn, 'KOSPI200_DAY', quote(high=800.0)))  # 고가 < 현재가
        self.assertIsNone(domestic_futures.quote_daily_row(self.conn, 'USDKRW', quote()))  # 대상 심볼 아님
        self.assertIsNone(domestic_futures.quote_daily_row(self.conn, 'KOSPI200', quote()))  # 저장된 직전 종가 없음

    def test_cash_index_quote_replaces_the_preopen_placeholder(self):
        # 2026-12-28 실측: 06:37에 받은 오늘 봉이 직전 종가 네 값으로 저장돼 장중 홈 그래프 끝이 평평했다.
        flat = dict.fromkeys(('open', 'high', 'low', 'close'), 5246.43)
        for symbol in ('KOSPI', 'KOSDAQ'):
            db_schema.upsert_future_chart_rows(self.conn, symbol, [
                {'date': '20261224', 'open': 5293.32, 'high': 5297.6, 'low': 5230.48, 'close': 5246.43},
                dict(flat, date='20261228')])
            live = quote(price=5173.24, change=-73.19, open=5173.2, high=5179.22, low=5167.91,
                         traded_at='2026-12-28T09:04:42+09:00')
            with mock.patch.object(domestic_futures.home_session_chart, 'record', return_value=False):
                domestic_futures._store_quote(self.conn, symbol, symbol, live, '2026-12-28T00:04:42+00:00')
            rows = db_schema.load_future_chart(self.conn, symbol, limit_days=5)
            self.assertEqual([('20261224', 5246.43), ('20261228', 5173.24)], [(r['date'], r['close']) for r in rows])

    def test_store_quote_saves_source_time_and_today_bar(self):
        with mock.patch.object(domestic_futures.home_session_chart, 'record', return_value=False):
            domestic_futures._store_quote(self.conn, 'KOSPI200_DAY', '코스피200 주간선물', quote(),
                                          '2026-11-30T06:50:56+00:00')
        price = {p['symbol']: p for p in db_schema.load_all_future_prices(self.conn)}['KOSPI200_DAY']
        self.assertEqual(price['updated_at'], '2026-11-30T06:50:56+00:00')
        self.assertEqual(price['source_at'], '2026-11-30T06:30:56+00:00')
        rows = db_schema.load_future_chart(self.conn, 'KOSPI200_DAY', limit_days=5)
        self.assertEqual(rows[-1]['date'], '20261130')
        self.assertEqual(rows[-1]['close'], 808.20)
        self.assertEqual(rows[-2]['close'], 757.15)  # 이전 거래일 행은 그대로


class DayFuturesCadenceTests(unittest.TestCase):
    def test_one_minute_in_session_thirty_outside(self):
        # 2026-12-01 사용자 지시: 장중(거래일 08:45~16:10)만 1분, 다음 장중까지는 받지 않는다(None).
        at = lambda *a: datetime(*a, tzinfo=domestic_futures.KST)
        self.assertIsNone(domestic_futures.day_futures_poll_interval(at(2026, 12, 1, 8, 44)))
        self.assertEqual(domestic_futures.day_futures_poll_interval(at(2026, 12, 1, 8, 45)), 60)
        self.assertEqual(domestic_futures.day_futures_poll_interval(at(2026, 12, 1, 16, 9)), 60)
        self.assertIsNone(domestic_futures.day_futures_poll_interval(at(2026, 12, 1, 16, 10)))
        self.assertIsNone(domestic_futures.day_futures_poll_interval(at(2026, 12, 1, 23, 0)))
        self.assertIsNone(domestic_futures.day_futures_poll_interval(at(2026, 12, 5, 10, 0)))  # 토요일
        self.assertTrue(domestic_futures.day_futures_in_session(at(2026, 12, 1, 15, 55)))
        self.assertFalse(domestic_futures.day_futures_in_session(at(2026, 12, 1, 18, 0)))


if __name__ == '__main__':
    unittest.main()
