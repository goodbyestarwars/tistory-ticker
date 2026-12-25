import os
import sqlite3
import sys
import unittest
from datetime import datetime, timedelta
from unittest.mock import patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))
import commodity_kis
import db_schema


class CommodityKisTest(unittest.TestCase):
    def test_price_requires_recent_observation_and_valid_quote(self):
        now = datetime.now(commodity_kis.KST)
        sample = {'proc_date': now.strftime('%Y%m%d'), 'proc_time': now.strftime('%H%M%S'),
                  'last_price': '105.88', 'prev_price': '106.12', 'prev_diff_rate': '-0.23',
                  'high_price': '108.00', 'low_price': '104.00', 'exch_cd': 'ICE'}
        with patch.object(commodity_kis, '_request', return_value={'output1': sample}):
            quote = commodity_kis.fetch_price('BRNZ26')
            self.assertAlmostEqual(quote['price'], 105.88)
            self.assertAlmostEqual(quote['change'], -0.24)
        old = now - timedelta(minutes=30)
        sample.update(proc_date=old.strftime('%Y%m%d'), proc_time=old.strftime('%H%M%S'))
        with patch.object(commodity_kis, '_request', return_value={'output1': sample}):
            self.assertIsNone(commodity_kis.fetch_price('BRNZ26'))

    def test_cme_front_codes_pick_single_recent_contract_per_index(self):
        def line(code, name, recent, exchange='CME'):
            body = code.ljust(82) + name.ljust(25)
            return body.ljust(len(body) + 30) + exchange.ljust(10) + 'x' * 76 + recent + 'y' * 5
        lines = [line('NQH27', 'E-mini Nasdaq100-202703', '1'), line('NQM27', 'E-mini Nasdaq100-202706', '0'),
                 line('ESH27', 'E-mini S&P500-202703', '1'), line('ESGH27', 'E-mini S&P500 ESG Futures', '1'),
                 line('YMH27', 'Mini Dow($5)-202703', '1'), line('NQH27', 'E-mini Nasdaq100-202703', '1', 'ICE')]
        self.assertEqual(commodity_kis.parse_cme_front_codes(lines), {'NASDAQ100': 'NQH27', 'SP500': 'ESH27', 'DOW': 'YMH27'})

    def test_wti_uses_micro_contract_scaled_and_ignores_index_denial(self):
        now = datetime.now(commodity_kis.KST)
        sample = {'proc_date': now.strftime('%Y%m%d'), 'proc_time': now.strftime('%H%M%S'),
                  'last_price': '8406', 'prev_price': '8178', 'prev_diff_rate': '2.79',
                  'high_price': '8507', 'low_price': '8117', 'exch_cd': 'CME'}
        with patch.object(commodity_kis, 'front_cme_codes', return_value={'WTI': 'MCLG27'}), \
                patch.object(commodity_kis, '_cme_denied_until', [float('inf')]), \
                patch.object(commodity_kis, '_request', return_value={'output1': sample}):
            quote = commodity_kis.fetch_cme_quote('WTI')
        self.assertAlmostEqual(quote['price'], 84.06)
        self.assertAlmostEqual(quote['change'], 2.28)
        self.assertAlmostEqual(quote['change_rate'], 2.79)

    def test_gold_uses_micro_contract_and_finds_scale(self):
        raw = {'price': 36085.0, 'change': 120.0, 'change_rate': 0.33, 'high': 36200.0, 'low': 35900.0, 'observed_at': 'x'}
        with patch.object(commodity_kis, 'front_cme_codes', return_value={'GOLD': 'MGCG27'}), \
                patch.object(commodity_kis, '_cme_denied_until', [float('inf')]), \
                patch.object(commodity_kis, 'fetch_price', return_value=raw):
            quote = commodity_kis.fetch_cme_quote('GOLD')
        self.assertEqual((quote['price'], quote['change'], quote['change_rate']), (3608.5, 12.0, 0.33))

    def test_daily_falls_back_to_yahoo_and_skips_empty_days(self):
        import foreign_futures
        payload = {'chart': {'result': [{'meta': {'gmtoffset': -18000}, 'timestamp': [1797818400, 1797904800],
                   'indicators': {'quote': [{'open': [1.0, None], 'high': [3.0, None], 'low': [0.5, None],
                                             'close': [2.0, None]}]}}]}}
        with patch.object(foreign_futures, 'fetch_daily_chart', side_effect=OSError('down')), \
                patch.object(foreign_futures.us_stocks, '_get_yahoo_json', return_value=payload):
            rows = foreign_futures.fetch_daily_with_fallback({'key': 'GOLD'})
        self.assertEqual([(r['date'], r['close']) for r in rows], [('20261220', 2.0)])

    def test_cme_quote_requires_cme_exchange(self):
        now = datetime.now(commodity_kis.KST)
        sample = {'proc_date': now.strftime('%Y%m%d'), 'proc_time': now.strftime('%H%M%S'),
                  'last_price': '26630.75', 'prev_price': '26249', 'prev_diff_rate': '1.45',
                  'high_price': '26635.25', 'low_price': '26230', 'exch_cd': 'CME'}
        with patch.object(commodity_kis, 'front_cme_codes', return_value={'NASDAQ100': 'NQH27'}), \
                patch.object(commodity_kis, '_request', return_value={'output1': sample}):
            self.assertAlmostEqual(commodity_kis.fetch_cme_quote('NASDAQ100')['price'], 26630.75)
            self.assertIsNone(commodity_kis.fetch_cme_quote('DOW'))
        sample['exch_cd'] = 'ICE'
        with patch.object(commodity_kis, 'front_cme_codes', return_value={'NASDAQ100': 'NQH27'}), \
                patch.object(commodity_kis, '_request', return_value={'output1': sample}):
            self.assertIsNone(commodity_kis.fetch_cme_quote('NASDAQ100'))

    def test_yahoo_future_parse_uses_same_series_previous_close_and_rejects_old(self):
        import time
        import foreign_futures
        now = 1_800_000_000
        payload = {'chart': {'result': [{'meta': {'regularMarketPrice': 28120.25, 'chartPreviousClose': 28000.0,
                                                   'regularMarketTime': now - 600, 'regularMarketDayHigh': 28200.0,
                                                   'regularMarketDayLow': 27900.0}}]}}
        quote = foreign_futures.parse_yahoo_future(payload, now=now)
        self.assertAlmostEqual(quote['change'], 120.25)
        self.assertAlmostEqual(quote['change_rate'], 120.25 / 28000.0 * 100)
        self.assertEqual(quote['market_status'], 'OPEN')
        self.assertIsNone(foreign_futures.parse_yahoo_future(payload, now=now + 3600))
        payload['chart']['result'][0]['meta'].pop('chartPreviousClose')
        self.assertIsNone(foreign_futures.parse_yahoo_future(payload, now=now))

    def test_contract_roll_clears_old_chart(self):
        conn = sqlite3.connect(':memory:')
        conn.execute('CREATE TABLE future_chart (symbol TEXT, date TEXT)')
        db_schema.set_future_contract(conn, 'BRENT', 'BRNZ26')
        conn.execute('INSERT INTO future_chart VALUES (?, ?)', ('BRENT', '20261013'))
        db_schema.set_future_contract(conn, 'BRENT', 'BRNZ26')
        self.assertEqual(conn.execute('SELECT COUNT(*) FROM future_chart').fetchone()[0], 1)
        db_schema.set_future_contract(conn, 'BRENT', 'BRNF27')
        self.assertEqual(conn.execute('SELECT COUNT(*) FROM future_chart').fetchone()[0], 0)
        self.assertEqual(db_schema.load_future_contract(conn, 'BRENT'), 'BRNF27')
        conn.close()


    def test_weekend_last_verified_quote_is_displayed_not_live(self):
        from datetime import timezone
        now = datetime(2026, 10, 24, 11, 30, tzinfo=timezone.utc)
        quote = {'price': 103.4, 'change': 1.2, 'change_rate': 1.17,
                 'updated_at': '2026-10-23T02:00:00+00:00'}
        snap = commodity_kis.public_brent_snapshot(quote, now=now, weekend_closed=True)
        self.assertEqual(snap['price'], 103.4)
        self.assertTrue(snap['market_closed'])
        self.assertFalse(snap['stale'])
        self.assertEqual(snap['quote_status'], 'closed')
        self.assertEqual(snap['asof_date'], '2026-10-23')
        self.assertEqual(snap['price_kind'], 'last_quote')

        # A 5-minute-old quote during a declared closure must not say live.
        fresh = dict(quote, updated_at='2026-10-24T11:26:00+00:00')
        self.assertEqual(commodity_kis.public_brent_snapshot(
            fresh, now=now, weekend_closed=True)['quote_status'], 'closed')

    def test_exchange_holiday_shows_last_quote_as_closed(self):
        def at(text):
            return datetime.fromisoformat(text)
        quote = {'price': 87.97, 'change': -.29, 'change_rate': -.33, 'high': 88.5, 'low': 87.4, 'updated_at': '2026-12-24T19:00:00+00:00'}
        live = commodity_kis.public_brent_snapshot(quote, now=at('2026-12-24T19:10:00+00:00'))
        self.assertEqual(live['quote_status'], 'live')
        for now in ('2026-12-25T00:00:00+00:00', '2026-12-25T22:59:00+00:00', '2026-12-26T03:00:00+00:00'):
            closed = commodity_kis.public_brent_snapshot(quote, now=at(now))
            self.assertEqual((closed['price'], closed['quote_status'], closed['market_closed']), (87.97, 'closed', True), now)
        quote['updated_at'] = '2026-12-22T19:00:00+00:00'
        self.assertIsNone(commodity_kis.public_brent_snapshot(quote, now=at('2026-12-23T03:00:00+00:00'))['price'])   # 평일 지연은 그대로

    def test_only_closed_market_can_reuse_old_quote(self):
        from datetime import timezone
        now = datetime(2026, 10, 24, 11, 30, tzinfo=timezone.utc)
        quote = {'price': 103.4, 'change': 1.2, 'change_rate': 1.17,
                 'updated_at': '2026-10-23T02:00:00+00:00'}
        result = commodity_kis.public_brent_snapshot(quote, now=now, weekend_closed=False)
        self.assertIsNone(result['price'])
        self.assertTrue(result['stale'])
        self.assertEqual(result['quote_status'], 'delayed')
        old = dict(quote, updated_at='2026-10-15T02:00:00+00:00')
        result = commodity_kis.public_brent_snapshot(old, now=now, weekend_closed=True)
        self.assertIsNone(result['price'])
        self.assertTrue(result['stale'])

    def test_closed_market_falls_back_to_actual_recent_daily_close_only(self):
        from datetime import timezone
        now = datetime(2026, 10, 24, 11, 30, tzinfo=timezone.utc)
        rows = [{'date': '20261022', 'close': 101.1}, {'date': '20261023', 'close': 102.8}]
        result = commodity_kis.public_brent_snapshot(None, rows, now=now, weekend_closed=True)
        self.assertEqual(result['price'], 102.8)
        self.assertIsNone(result['change_rate'])
        self.assertIsNone(result['updated_at'])
        self.assertEqual(result['price_kind'], 'daily_close')
        self.assertEqual(result['asof_date'], '2026-10-23')
        self.assertFalse(result['stale'])
        result = commodity_kis.public_brent_snapshot(None, rows, now=now, weekend_closed=False)
        self.assertIsNone(result['price'])
        old = [{'date': '20261017', 'close': 104.0}]
        result = commodity_kis.public_brent_snapshot(None, old, now=now, weekend_closed=True)
        self.assertIsNone(result['price'])

if __name__ == '__main__':
    unittest.main()
