import os
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))
import chart_history
import db_schema


class ChartHistoryTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.db_patch = mock.patch.object(db_schema, 'DB_FILE', os.path.join(self.tmp.name, 'prices.db'))
        self.db_patch.start()
        conn = db_schema.get_conn()
        db_schema.create_schema(conn)
        conn.close()
        self.calls = []
        self.today = datetime.now(timezone(timedelta(hours=9))).date()

    def tearDown(self):
        self.db_patch.stop()
        self.tmp.cleanup()

    def bars(self, count):
        return [{'date': (self.today - timedelta(days=count - i)).isoformat(),
                 'open': 100, 'high': 110, 'low': 90, 'close': 102, 'volume': 1000}
                for i in range(count)]

    def fetch(self, token, code, max_days=None, max_pages=1):
        self.calls.append(max_pages)
        return self.bars(1300 if max_pages > 1 else 500)

    def test_on_demand_extension_is_cached_and_survives_fetch_failure(self):
        with mock.patch.object(chart_history.kiwoom_market, 'fetch_daily_ohlc', side_effect=self.fetch):
            first = chart_history.get_daily('005930', token_getter=lambda: 'token')
            extended = chart_history.get_daily('005930', True, lambda: 'token')
            again = chart_history.get_daily('005930', True, lambda: 'token')
        self.assertEqual([1, 3], self.calls)
        self.assertEqual((500, 1300, 1300), (len(first), len(extended), len(again)))
        self.assertTrue(chart_history.history_attempted('005930'))
        with mock.patch.object(chart_history.kiwoom_market, 'fetch_daily_ohlc', side_effect=RuntimeError('down')):
            self.assertEqual(1300, len(chart_history.get_daily('005930', True, lambda: 'token')))

    def test_integrated_cache_is_isolated_and_requests_un(self):
        conn = db_schema.get_conn()
        conn.execute('INSERT INTO daily_prices VALUES (?,?,?,?,?,?,?)',
                     ('376900', self.today.isoformat(), 100, 110, 90, 100, 364240))
        conn.commit()
        conn.close()
        with mock.patch.object(chart_history.kiwoom_market, 'fetch_daily_ohlc', side_effect=RuntimeError('down')):
            self.assertEqual([], chart_history.get_daily('376900', token_getter=lambda: 'token', market='UN'))
        rows = [dict(self.bars(40)[-1], date=self.today.isoformat(), volume=417576)]
        with mock.patch.object(chart_history.kiwoom_market, 'fetch_daily_ohlc', return_value=rows) as fetch:
            result = chart_history.get_daily('376900', token_getter=lambda: 'token', market='UN')
            self.assertEqual(417576, result[-1]['volume'])
            self.assertEqual('UN', fetch.call_args.kwargs['market'])
        conn = db_schema.get_conn()
        try:
            self.assertEqual(364240, conn.execute('SELECT volume FROM daily_prices WHERE code=?', ('376900',)).fetchone()[0])
        finally:
            conn.close()

    def test_un_session_boundaries(self):
        day = datetime(2026, 11, 26, 8, 0, tzinfo=chart_history.KST)
        self.assertFalse(chart_history._un_recent(day, day - timedelta(minutes=1)))
        self.assertTrue(chart_history._un_recent(day + timedelta(minutes=4), day))
        self.assertFalse(chart_history._un_recent(day + timedelta(minutes=5), day))
        final = day.replace(hour=20, minute=10)
        self.assertFalse(chart_history._un_recent(final, final - timedelta(minutes=1)))
        self.assertTrue(chart_history._un_recent(final + timedelta(minutes=1), final))

    def test_cold_un_contention_is_not_a_missing_stock(self):
        with mock.patch.object(chart_history._gate, 'acquire', return_value=False) as gate:
            with self.assertRaises(chart_history.ChartHistoryBusy):
                chart_history.get_daily('376900', token_getter=lambda: 'token', market='UN')
        gate.assert_called_once_with(timeout=3)

    def test_bad_ohlc_is_rejected_and_short_listing_stays_short(self):
        rows = self.bars(80)
        rows.append(dict(rows[-1], date=self.today.isoformat(), low=200))
        with mock.patch.object(chart_history.kiwoom_market, 'fetch_daily_ohlc', return_value=rows):
            result = chart_history.get_daily('123456', True, lambda: 'token')
        self.assertEqual(80, len(result))
        self.assertEqual(80, len({row['date'] for row in result}))

    def test_todays_candle_refreshes_after_check_expires(self):
        today = self.today.isoformat()
        conn = db_schema.get_conn()
        conn.execute('INSERT INTO chart_daily_prices VALUES (?,?,?,?,?,?,?)',
                     ('011200', today, 100, 110, 90, 95, 1000))
        old_check = (datetime.now(chart_history.KST) - timedelta(hours=2)).isoformat()
        conn.execute('INSERT INTO chart_history_state(code,earliest,extended,checked_at) VALUES (?,?,?,?)',
                     ('011200', today, 0, old_check))
        conn.commit()
        conn.close()
        updated = [{'date': today, 'open': 100, 'high': 115, 'low': 90,
                    'close': 105, 'volume': 2000}]
        with mock.patch.object(chart_history.kiwoom_market, 'fetch_daily_ohlc', return_value=updated) as fetch:
            result = chart_history.get_daily('011200', token_getter=lambda: 'token')
            self.assertEqual(105, result[-1]['close'])
            self.assertEqual(2000, result[-1]['volume'])
            chart_history.get_daily('011200', token_getter=lambda: 'token')
            self.assertEqual(1, fetch.call_count)


if __name__ == '__main__':
    unittest.main()


def test_stale_chart_history_filled_from_batch_daily_prices(tmp_path, monkeypatch):
    """2026-12-08 POSCO DX: refresh slot busy -> chart stuck at old date. Batch daily_prices fills the tail."""
    import sqlite3
    import chart_history
    import db_schema
    db = tmp_path / 'x.db'
    monkeypatch.setattr(db_schema, 'DB_FILE', str(db))
    conn = db_schema.get_conn()
    db_schema.create_schema(conn)
    old = [{'date': '2026-10-%02d' % d, 'open': 100, 'high': 110, 'low': 90, 'close': 100, 'volume': 1} for d in range(20, 30)]
    chart_history._save(conn, '022100', old)
    conn.executemany('INSERT INTO daily_prices(code,date,open,high,low,close,volume) VALUES (?,?,?,?,?,?,?)',
                     [('022100', r['date'], 100, 110, 90, 100, 1) for r in old] +
                     [('022100', '2026-12-08', 240, 260, 240, 258, 5)])
    conn.commit()
    rows = chart_history._fill_from_batch(conn, '022100', chart_history._load(conn, '022100'))
    assert rows[-1]['date'] == '2026-12-08' and rows[-1]['close'] == 258
    # mismatched adjusted prices must not be mixed
    conn.execute("UPDATE daily_prices SET close=50 WHERE code='022100' AND date<'2026-11-01'")
    conn.execute("INSERT INTO daily_prices(code,date,open,high,low,close,volume) VALUES ('022100','2026-12-09',1,1,1,1,1)")
    conn.commit()
    rows = chart_history._fill_from_batch(conn, '022100', chart_history._load(conn, '022100'))
    assert rows[-1]['date'] == '2026-12-08'
    conn.close()


def test_partial_last_chart_bar_replaced_by_confirmed_batch(tmp_path, monkeypatch):
    import chart_history
    import db_schema
    monkeypatch.setattr(db_schema, 'DB_FILE', str(tmp_path / 'y.db'))
    conn = db_schema.get_conn()
    db_schema.create_schema(conn)
    bars = [{'date': '2026-11-%02d' % d, 'open': 100, 'high': 110, 'low': 90, 'close': 100, 'volume': 1} for d in range(2, 8)]
    chart_history._save(conn, '107640', bars[:-1] + [dict(bars[-1], close=108, high=110)])  # intraday partial
    conn.executemany('INSERT INTO daily_prices(code,date,open,high,low,close,volume) VALUES (?,?,?,?,?,?,?)',
                     [('107640', r['date'], 100, 110, 90, 100, 1) for r in bars] + [('107640', '2026-12-08', 100, 110, 90, 105, 1)])
    conn.commit()
    rows = chart_history._fill_from_batch(conn, '107640', chart_history._load(conn, '107640'))
    assert rows[-1]['date'] == '2026-12-08'
    assert [r['close'] for r in rows if r['date'] == '2026-11-07'] == [100]
    conn.close()
