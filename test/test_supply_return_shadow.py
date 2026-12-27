# -*- coding: utf-8 -*-
"""매물대 돌파선 되돌림 모의 기록: 신호 판정·미래 자료 미사용·손절·종료·비교군·기록 고정 계약."""
import json
import os
import sqlite3
import sys
import tempfile
import types
import unittest
from datetime import date, timedelta

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'scripts', 'cloud-vm'))
try:
    import fcntl  # noqa: F401
except ImportError:
    sys.modules['fcntl'] = types.ModuleType('fcntl')  # Windows에는 없다. 이 시험은 잠금을 쓰지 않는다.
import access_policy  # noqa: E402
import supply_return_shadow as srs  # noqa: E402


def day(k):
    return (date(2024, 1, 1) + timedelta(days=k)).isoformat()


def bar(o, h, low, c, v=1_000_000):
    return dict(open=o, high=h, low=low, close=c, volume=v)


def near(price, n, v=1_000_000):
    return [bar(price, price * 1.005, price * 0.995, price, v) for _ in range(n)]


def series(rows):
    return srs.Series([dict(r, date=day(k)) for k, r in enumerate(rows)])


# 천천히 오르다(정배열) 1만원 부근 70일 횡보(매물대) → +9% 돌파 → 6일째 돌파선 바로 위로 되돌아옴
RISE = [bar(p, p * 1.005, p * 0.995, p) for p in (7000 + 3000 * k / 330 for k in range(330))]
BREAK = len(RISE) + 70
SHAPE = RISE + near(10000, 70) + [bar(10050, 11000, 10000, 10900, 5_000_000)] + near(10800, 5) + [bar(10500, 10550, 10150, 10200, 900_000)]
SIGNAL = len(SHAPE) - 1


def signal(rows, x=None):
    s = series(rows)
    return srs.signal_at(s, len(rows) - 1 if x is None else x)


class SignalTest(unittest.TestCase):
    def test_return_to_the_break_line(self):
        r = signal(SHAPE)
        self.assertEqual((r['breakDate'], r['signalDate'], r['daysAfterBreak']), (day(BREAK), day(SIGNAL), 6))
        self.assertTrue(10000 < r['breakLine'] < 10200)

    def test_signal_ignores_later_bars(self):
        self.assertEqual(signal(SHAPE + near(20000, 10), SIGNAL), signal(SHAPE))

    def test_conditions_that_block_the_signal(self):
        last = SHAPE[-1]
        self.assertIsNone(signal(SHAPE[:-2] + [last]))                                             # 돌파 뒤 5일
        self.assertIsNone(signal(SHAPE[:-1] + near(10800, 1)))                                     # 돌파선에서 멂
        self.assertIsNone(signal(SHAPE[:-1] + [bar(10100, 10150, 9900, 9950)]))                    # 돌파선 아래
        self.assertIsNone(signal(SHAPE[:-2] + [bar(10500, 10600, 9400, 10500), last]))             # 그사이 -5% 이탈
        self.assertIsNone(signal(SHAPE[:BREAK] + [bar(10050, 10450, 10000, 10400)] + SHAPE[BREAK + 1:]))  # +5% 미만 돌파
        self.assertIsNone(signal(SHAPE[:-1] + [dict(last, high=11500)]))                           # 1년 고점 -10% 밖
        self.assertIsNone(signal([dict(r, volume=r['volume'] // 100) for r in SHAPE]))             # 거래대금 부족

    def test_only_the_latest_break_counts(self):
        s = series(SHAPE)
        lines = {(SIGNAL - a, w): None for a in range(1, 21) for w in srs.WINDOWS}
        lines[SIGNAL - 10, 60] = 10100
        self.assertEqual(srs.signal_at(s, SIGNAL, dict(lines))['daysAfterBreak'], 10)
        lines[SIGNAL - 3, 60] = 10100
        self.assertIsNone(srs.signal_at(s, SIGNAL, dict(lines)))


class SettleTest(unittest.TestCase):
    def result(self, *after):
        return srs.settle(series(near(10000, 5) + list(after)), day(4))

    def test_next_open_and_stop(self):
        self.assertEqual(self.result(), dict(status='waiting'))
        r = self.result(bar(10100, 10200, 9900, 10000))
        self.assertEqual((r['status'], r['entryPrice'], r['days']), ('open', 10100, 1))
        r = self.result(bar(10000, 12000, 8400, 11900))
        self.assertEqual((r['status'], r['exitReason'], r['exitPrice']), ('closed', 'stop', 8500))
        r = self.result(bar(10000, 10100, 9900, 10000), bar(8000, 8100, 7900, 8000))
        self.assertEqual((r['exitPrice'], r['grossPct'], r['days']), (8000, -20.0, 2))

    def test_no_target_and_time_exit(self):
        self.assertEqual(self.result(bar(10000, 10100, 9900, 10000), *near(12500, 58))['status'], 'open')
        r = self.result(bar(10000, 10100, 9900, 10000), *near(12500, 59))
        self.assertEqual((r['status'], r['exitReason'], r['days'], r['grossPct']), ('closed', 'time', 60, 25.0))
        self.assertEqual(self.result(bar(10000, 10100, 9900, 10000), *near(12500, 59), *near(5000, 3)), r)

    def test_gap_up_and_unit_change(self):
        self.assertEqual(self.result(bar(11500, 11600, 11400, 11500))['status'], 'missed')
        self.assertEqual(self.result(bar(10000, 10100, 9900, 10000), *near(2000, 3))['status'], 'excluded')
        self.assertIsNone(srs.settle(series(near(10000, 5)), '2030-01-01'))


class RecordTest(unittest.TestCase):
    NAMES = {srs.CALENDAR_CODE: '삼성전자', '111110': '되돌림', '222220': 'KODEX 되돌림', '333335': '되돌림우', '444440': '같은위치'}

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.out = os.path.join(self.dir.name, 'r.json')
        self.conn = sqlite3.connect(':memory:')
        self.addCleanup(self.conn.close)
        self.conn.execute('CREATE TABLE daily_prices (code TEXT, date TEXT, open REAL, high REAL, low REAL, close REAL, volume INTEGER)')
        self.conn.execute('CREATE TABLE future_chart (symbol TEXT, date TEXT, open REAL, high REAL, low REAL, close REAL)')

    def run_day(self, rows, index=lambda k: 3000 + k, index_until=None):
        self.conn.execute('DELETE FROM daily_prices')
        self.conn.execute('DELETE FROM future_chart')
        steady = [bar(p, p * 1.005, p * 0.995, p) for p in (7000 + 10 * k for k in range(len(rows)))]
        for code in self.NAMES:
            data = near(70000, len(rows)) if code == srs.CALENDAR_CODE else steady if code == '444440' else rows
            self.conn.executemany('INSERT INTO daily_prices VALUES (?,?,?,?,?,?,?)',
                                  [(code, day(k), r['open'], r['high'], r['low'], r['close'], r['volume']) for k, r in enumerate(data)])
        for k in range(len(rows) if index_until is None else index_until):
            self.conn.execute('INSERT INTO future_chart VALUES (?,?,?,?,?,?)', ('KOSPI', day(k).replace('-', ''), 1, 1, 1, index(k)))
        srs.refresh(self.conn, day(len(rows) - 1), self.NAMES, {'KODEX 되돌림'}, self.out, since=day(SIGNAL))
        with open(self.out, encoding='utf-8') as f:
            return json.load(f)

    def test_records_signal_with_peers_and_freezes_the_end(self):
        data = self.run_day(SHAPE)
        self.assertEqual([(r['code'], r['status']) for r in data['records']], [('111110', 'waiting')])
        self.assertEqual(sorted(data['peers'][day(SIGNAL)]), ['111110', '444440'])
        self.assertIs(data['orderAuthorized'], False)
        held = SHAPE + [bar(10200, 10300, 10100, 10250)]
        self.assertEqual(self.run_day(held)['records'][0]['status'], 'open')
        done = held + [bar(9000, 9100, 8000, 8100)]
        data = self.run_day(done)
        r = data['records'][0]
        self.assertEqual((r['status'], r['exitReason'], 'lastPrice' in r), ('closed', 'stop', False))
        self.assertEqual((data['peers'][day(SIGNAL)]['111110'][0], data['peers'][day(SIGNAL)]['444440'][0]), ('closed', 'open'))
        self.assertEqual(self.run_day(held + near(10300, 3))['records'], [r])   # 일봉이 고쳐져도 끝난 기록은 그대로
        shown = srs.get_payload(self.out)
        self.assertEqual((shown['records'][0]['peerCount'], 'peers' in shown), (2, False))

    def test_same_day_rerun_changes_nothing(self):
        a, b = self.run_day(SHAPE), self.run_day(SHAPE)
        self.assertEqual((a['records'], a['peers']), (b['records'], b['peers']))

    def test_index_below_average_blocks_and_missing_index_waits(self):
        self.assertEqual(self.run_day(SHAPE, index=lambda k: 5000 - k)['records'], [])
        data = self.run_day(SHAPE, index_until=SIGNAL)
        self.assertEqual((data['records'], data['coverage']['pendingDates'], data['coverage']['kospiAbove60']), ([], [day(SIGNAL)], None))
        data = self.run_day(SHAPE + [bar(10200, 10300, 10100, 10250)])
        self.assertEqual([(r['signalDate'], r['status']) for r in data['records']], [(day(SIGNAL), 'open')])

    def test_late_signals_are_not_backfilled(self):
        self.assertNotIn(day(SIGNAL), [r['signalDate'] for r in self.run_day(SHAPE + near(11200, srs.LATE_DAYS))['records']])

    def test_same_stock_waits_twenty_days(self):
        days = [day(k) for k in range(60)]
        rows = srs.add_new([], [dict(code='1', signalDate=days[k]) for k in (0, 5, 20, 21, 30)], days)
        self.assertEqual([r['signalDate'] for r in rows], [days[0], days[21]])

    def test_other_version_and_missing_basis_stop(self):
        with open(self.out, 'w', encoding='utf-8') as f:
            json.dump(dict(ruleVersion='other', records=[], peers={}), f)
        with self.assertRaises(ValueError):
            self.run_day(SHAPE)
        with self.assertRaises(RuntimeError):
            srs.refresh(self.conn, day(len(SHAPE)), self.NAMES, set(), self.out)

    def test_average_uses_finished_periods_only(self):
        row = dict(code='1', status='closed', grossPct=-15.0)
        rows = [dict(row, signalDate='2027-01-05', grossPct=20.0), dict(row, signalDate='2027-02-05')]
        peers = {'2027-01-05': {'1': ['closed', 20.0], '2': ['closed', 10.0], '3': ['missed', None]}}
        out = srs.summarize(rows, peers, '2027-01-31')
        self.assertEqual((out['mature'], out['avgPct'], out['peerPct'], out['diffPct'], out['enough']), (1, 19.65, 14.65, 5.0, False))
        self.assertNotIn('avgPct', srs.summarize(rows, peers, None))

    def test_payload_and_access(self):
        self.assertEqual(srs.get_payload(self.out)['status'], 'missing')
        self.assertIn('/supply-return-shadow', access_policy.RESTRICTED_PREFIXES)


if __name__ == '__main__':
    unittest.main()
