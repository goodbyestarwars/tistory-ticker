"""23/5 boundaries and matched ETF observations, independent of live services."""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts/cloud-vm'))
import db_schema
import market_clock
import foreign_futures as ff
import home_session_chart as charts

# Launch, next trade date, holiday eve/holiday evening, early close and DST.
CASES = [
    ('2026-12-06T20:59:00-05:00', 'closed'),
    ('2026-12-06T21:00:00-05:00', 'night'),
    ('2026-12-07T00:00:00-05:00', 'night'),
    ('2026-12-07T03:54:59-05:00', 'night'),
    ('2026-12-07T03:55:00-05:00', 'handoff'),
    ('2026-12-07T04:00:00-05:00', 'pre'),
    ('2026-12-07T09:30:00-05:00', 'regular'),
    ('2026-12-07T16:00:00-05:00', 'after'),
    ('2026-12-07T20:00:00-05:00', 'maintenance'),
    ('2026-12-07T21:00:00-05:00', 'night'),
    ('2026-12-11T20:00:00-05:00', 'closed'),
    ('2026-12-11T21:00:00-05:00', 'closed'),
    ('2026-12-12T02:00:00-05:00', 'closed'),
    ('2026-12-13T21:00:00-05:00', 'night'),
    ('2026-12-24T13:00:00-05:00', 'after'),
    ('2026-12-24T17:00:00-05:00', 'closed'),
    ('2026-12-24T21:00:00-05:00', 'closed'),
    ('2026-12-25T01:00:00-05:00', 'closed'),
    ('2027-01-18T02:00:00-05:00', 'closed'),
    ('2027-01-18T21:00:00-05:00', 'night'),
    ('2027-03-15T20:00:00-04:00', 'maintenance'),
    ('2027-03-15T21:00:00-04:00', 'night'),
    ('2026-12-03T02:00:00-05:00', 'closed'),
]


class Sessions(unittest.TestCase):
    def test_frontend_backend_parity(self):
        source = (ROOT / 'js/skin-shell.js').read_text(encoding='utf-8')
        # Execute only the existing common calendar module, with no DOM/network.
        start = source.index('(function (global) {', source.index('기준 시간표(한국거래소'))
        end = source.index('})(window);', start) + len('})(window);')
        script = 'global.window=global;\n' + source[start:end] + '\nconsole.log(JSON.stringify(' + json.dumps([x[0] for x in CASES]) + '.map(x=>MarketHours.us(new Date(x)))));'
        front = json.loads(subprocess.check_output(['node', '-e', script], text=True))
        for (stamp, phase), js in zip(CASES, front):
            with self.subTest(stamp=stamp):
                back = market_clock.us_equity_session(datetime.fromisoformat(stamp))
                self.assertEqual((back['phase'], js['phase']), (phase, phase))
                self.assertEqual(js['trading'], back['trading'])
                self.assertEqual(js['open'], phase == 'regular')
                if phase == 'night':
                    self.assertEqual(js['tradeDate'], back['tradeDate'])
        self.assertEqual(front[1]['tradeDate'], '2026-12-07')
        self.assertIn('11:00', front[8]['label'])
        self.assertIn('10:00', front[20]['label'])


class Observations(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.conn = db_schema.get_conn(os.path.join(self.tmp.name, 'test.db'))
        self.addCleanup(self.conn.close)
        db_schema.create_schema(self.conn)
        self.now = datetime.fromisoformat('2026-12-07T01:00:00-05:00')
        self.row = {'closePriceRaw': '9999', 'accumulatedTradingVolumeRaw': '999999',
            'overMarketPriceInfo': {'tradingSessionType': 'OVERNIGHT', 'overMarketStatus': 'OPEN',
                'overPrice': '649.38', 'compareToPreviousClosePrice': '-5.03',
                'fluctuationsRatio': '-0.77', 'localTradedAt': self.now.isoformat()}}

    def test_actual_night_fields_and_null_volume(self):
        q = ff.parse_equity_quote(self.row, self.now)
        self.assertEqual(q['price'], 649.38)
        self.assertIsNone(q['volume'])
        self.assertIsNone(q['high'])
        self.assertTrue(charts.record_equity_observation(self.conn, 'QQQ', q, self.now))
        self.assertTrue(charts.record_equity_observation(self.conn, 'QQQ', q, self.now))
        self.assertEqual(self.conn.execute('SELECT COUNT(*) FROM us_equity_observations').fetchone()[0], 1)
        view = charts.equity_monitor_view(self.conn, 'QQQ', self.now)
        self.assertEqual(view['tradeDate'], '2026-12-07')
        self.assertIsNone(view['volume'])
        self.assertEqual(view['session_chart']['session']['start'], '2026-12-06T21:00:00-05:00')
        self.assertEqual(view['session_chart']['rows'][0]['close'], 649.38)

    def test_stale_future_wrong_session_and_no_regular_close_fallback(self):
        for shift in (-1201, 1, -86400):
            self.row['overMarketPriceInfo']['localTradedAt'] = (self.now + timedelta(seconds=shift)).isoformat()
            self.assertIsNone(ff.parse_equity_quote(self.row, self.now))
        self.row['overMarketPriceInfo'] = {}
        self.assertIsNone(ff.parse_equity_quote(self.row, self.now))
        self.assertFalse(charts.equity_monitor_view(self.conn, 'QQQ', self.now)['available'])

    def test_matched_returns_require_two_same_minute_pairs(self):
        for minutes, us_price, kr_price in [(0, 100, 200), (2, 101, 204)]:
            moment = self.now + timedelta(minutes=minutes)
            charts._save_equity_observation(self.conn, 'QQQ', '2026-12-07', 'night', moment, moment, us_price, 'fixture')
            charts._save_equity_observation(self.conn, 'KOSPI', '2026-12-07', 'kr_regular', moment + timedelta(seconds=10), moment + timedelta(seconds=10), kr_price, 'fixture')
        view = charts.equity_monitor_view(self.conn, 'QQQ', self.now + timedelta(minutes=2))
        pair = view['comparisons'][0]
        self.assertEqual(pair['pairCount'], 2)
        self.assertAlmostEqual(pair['gapPp'], 1)
        self.assertEqual(view['comparisons'][1]['pairCount'], 0)
        self.assertIsNone(view['comparisons'][1]['gapPp'])
        # A different-minute quote cannot create an extra matched pair.
        moment = self.now + timedelta(minutes=3)
        charts._save_equity_observation(self.conn, 'QQQ', '2026-12-07', 'night', moment, moment, 105, 'fixture')
        pair2 = charts.equity_monitor_view(self.conn, 'QQQ', moment)['comparisons'][0]
        self.assertEqual(pair2['pairCount'], 2)

    def test_korean_samples_use_source_time_and_reject_old(self):
        for symbol, age in [('KOSPI', 10), ('KOSDAQ', 3600)]:
            self.conn.execute('INSERT INTO home_session_prices VALUES(?,?,?,?,?,?,?,?)',
                              (symbol, '2026-12-07', 10, 100, 100, 100, 100, int((self.now-timedelta(seconds=age)).timestamp())))
        self.conn.commit()
        charts.record_korean_equity_observations(self.conn, self.now)
        rows = self.conn.execute('SELECT symbol,ts FROM us_equity_observations').fetchall()
        self.assertEqual(rows, [('KOSPI', int(self.now.timestamp())-10)])

    def test_futures_api_preserves_etf_source_and_stored_only_contract(self):
        import main
        q = ff.parse_equity_quote(self.row, self.now)
        db_schema.upsert_future_price(self.conn, 'QQQ', '나스닥100 ETF · QQQ', q['price'], q['change'],
            q['change_rate'], None, None, self.now.isoformat(), source_at=q['traded_at'], source_status='night')
        charts.record_equity_observation(self.conn, 'QQQ', q, self.now)
        real_conn = db_schema.get_conn
        main._futures_cache.clear()
        with mock.patch.object(db_schema, 'get_conn', side_effect=lambda: real_conn(os.path.join(self.tmp.name, 'test.db'))), \
             mock.patch.object(main.foreign_futures, 'fetch_realtime', side_effect=AssertionError('unexpected provider call')):
            result = main._read_futures(None, 'day', 90, 'QQQ,SPY,SOXX', True)
        body = json.loads(result.body)
        quote = body['data'][0]
        self.assertEqual([r['symbol'] for r in body['data']], ['QQQ', 'SPY', 'SOXX'])
        self.assertEqual(quote['price'], 649.38)
        self.assertEqual(quote['source_at'], self.now.isoformat())
        self.assertEqual(quote['source_status'], 'night')
        self.assertTrue(quote['equity_monitor']['available'])
        self.assertIsNone(quote['equity_monitor']['volume'])
        self.assertEqual(result.headers['X-Market-Read-Mode'], 'stored')

    def test_poll_cycle_keeps_request_budget_and_existing_indices(self):
        with mock.patch.object(ff.db_schema, 'get_conn', return_value=mock.MagicMock()), \
             mock.patch.object(ff.market_clock, 'us_equity_session', return_value={'phase':'night'}), \
             mock.patch.object(ff, 'fetch_realtime', return_value=None) as index, \
             mock.patch.object(ff, 'fetch_equity_quote', return_value=None) as etf, \
             mock.patch.object(ff.home_session_chart, 'record_korean_equity_observations'), \
             mock.patch.object(ff.commodity_kis, 'front_brent_code', return_value=None):
            ff.refresh_realtime_all()
            self.assertLessEqual(index.call_count + etf.call_count, len(ff.SYMBOLS))
            # 핵심 3종 + 홈 '지금' 열 추가 5종 중 주기당 1종(2026-12-10)
            self.assertEqual(etf.call_count, 4)
            self.assertTrue(all(c.args[0]['category'] != 'index' for c in index.call_args_list))


if __name__ == '__main__':
    unittest.main()
