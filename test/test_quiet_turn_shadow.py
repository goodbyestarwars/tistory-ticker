# -*- coding: utf-8 -*-
"""횡보 뒤 전환(거래량 붙기 전) 모의 기록: 신호 판정·미래 자료 미사용·기간별 성적·비교군·기록 고정 계약."""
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
import quiet_turn_shadow as qts  # noqa: E402


def day(k):
    return (date(2026, 1, 1) + timedelta(days=k)).isoformat()


def bar(price, v=1_000_000, high=None, low=None, o=None):
    return dict(open=o or price, high=high or price * 1.005, low=low or price * 0.995, close=price, volume=v)


def series(rows):
    return qts.Series([dict(r, date=day(k)) for k, r in enumerate(rows)])


# 1만원 횡보 → 9,900원 10일 → 9,950원 10일(저점 높임) → 10,050원으로 10일 고점을 넘음, 거래량은 평균의 절반
BASE = [bar(10000) for _ in range(230)] + [bar(9900) for _ in range(10)] + [bar(9950) for _ in range(10)]
SHAPE = BASE + [bar(10050, 500_000)]
SIGNAL = len(SHAPE) - 1
CALENDAR = [day(k) for k in range(400)]


def index(n):
    """5일마다 -1%, 나머지는 조금씩 오르는 지수."""
    out = [3000.0]
    for k in range(1, n):
        out.append(out[-1] * (0.99 if k % 5 == 3 else 1.002))
    return out


def signal(rows, x=None, closes=None):
    s = series(rows)
    x = len(rows) - 1 if x is None else x
    spot = qts.in_place(s, x, CALENDAR, qts.index_drops(closes or index(len(rows)), x))
    return spot and qts.signal_at(s, x, spot)


class SignalTest(unittest.TestCase):
    def test_quiet_and_surge(self):
        r = signal(SHAPE)
        self.assertEqual((r['group'], r['signalDate'], r['volumeRatio']), ('quiet', day(SIGNAL), 0.5))
        self.assertEqual(signal(BASE + [bar(10050, 3_000_000)])['group'], 'surge')
        self.assertIsNone(signal(BASE + [bar(10050, 1_000_000)]))

    def test_signal_ignores_later_bars(self):
        later = SHAPE + [bar(20000, 9_000_000) for _ in range(10)]
        self.assertEqual(signal(later, SIGNAL), signal(SHAPE))

    def test_conditions_that_block_the_signal(self):
        self.assertIsNone(signal(BASE + [bar(9960, 500_000)]))                                                # 10일 고점을 못 넘음
        self.assertIsNone(signal(BASE[:-1] + [bar(10100), bar(10200, 500_000)]))                              # 이미 전날 넘음
        self.assertIsNone(signal(BASE[:-5] + [bar(9950, low=9700)] + BASE[-4:] + [SHAPE[-1]]))                 # 저점을 낮춤
        self.assertIsNone(signal(BASE[:200] + [bar(10000, high=13500)] + BASE[201:] + [SHAPE[-1]]))           # 횡보 폭 30% 초과
        self.assertIsNone(signal([dict(r, volume=r['volume'] // 1000) for r in SHAPE]))                       # 거래대금 부족
        self.assertIsNone(signal(SHAPE[60:]))                                                                 # 일봉 부족
        jump = BASE[:-15] + [bar(9300), bar(9900, 5_000_000)] + BASE[-13:] + [SHAPE[-1]]
        self.assertTrue(qts.surged(series(jump), len(BASE) - 14))
        self.assertIsNone(signal(jump))                                                                       # 20일 안에 이미 급증

    def test_fall_ratio(self):
        s = series([bar(100), bar(98), bar(99), bar(97.02)])
        drops = qts.index_drops([100.0] * 19 + [100, 95, 100, 95], 22)
        self.assertEqual([d[1] for d in drops], [20, 22])
        self.assertAlmostEqual(qts.fall_ratio(s, [day(k) for k in range(4)], [(0, 1, -.05), (2, 3, -.05)]), 0.4)
        gap = qts.Series([b for k, b in enumerate(s.bars) if k != 1])                                         # 거래가 없던 날은 0
        self.assertAlmostEqual(qts.fall_ratio(gap, [day(k) for k in range(4)], [(0, 1, -.05), (2, 3, -.05)]), 0.2)
        self.assertIsNone(qts.fall_ratio(s, CALENDAR, []))
        self.assertIsNone(qts.index_drops([100.0] * 10 + [None] + [100.0] * 12, 22))
        k = next(k for k in range(SIGNAL, SIGNAL - 5, -1) if k % 5 == 3)
        weak = [dict(r) for r in SHAPE]
        for j in range(k - 5, k + 1, 5):                                                                      # 지수가 내린 날마다 같이 내림
            weak[j].update(close=9850)
        self.assertGreater(qts.fall_ratio(series(weak), CALENDAR, qts.index_drops(index(len(weak)), SIGNAL)), 0.4)
        for j in range(k - 5, k + 1, 5):
            weak[j].update(close=9800)
        self.assertIsNone(signal(weak))


class SettleTest(unittest.TestCase):
    def result(self, *after):
        return qts.settle(series([bar(10000) for _ in range(25)] + list(after)), day(24))

    def test_returns_fill_only_when_the_period_ends(self):
        self.assertEqual(self.result(), dict(status='waiting'))
        first = bar(10100, o=10000)
        r = self.result(first, *[bar(11000)] * 18)
        self.assertEqual((r['status'], r['entryPrice'], r['returns'], r['days']), ('open', 10000, {}, 19))
        self.assertEqual(self.result(first, *[bar(11000)] * 19)['returns'], {'20': 10.0})
        r = self.result(first, *[bar(11000)] * 58, bar(12000), *[bar(13000)] * 60)
        self.assertEqual((r['status'], r['returns']), ('closed', {'20': 10.0, '60': 20.0, '120': 30.0}))
        self.assertEqual(self.result(first, *[bar(11000)] * 58, bar(12000), *[bar(13000)] * 60, *[bar(9000)] * 5), r)

    def test_volume_day_gap_and_unit_change(self):
        self.assertEqual(self.result(bar(10000), bar(10600, 3_000_000))['volumeCameDay'], 2)
        self.assertIsNone(self.result(*[bar(10000)] * 10, bar(10600, 3_000_000))['volumeCameDay'])
        self.assertEqual(self.result(bar(11600, o=11500))['status'], 'missed')
        self.assertEqual(self.result(bar(10000), bar(2000))['status'], 'excluded')
        self.assertIsNone(qts.settle(series(SHAPE), '2030-01-01'))

    def test_fixed_returns_are_kept(self):
        row = dict(code='1', group='quiet', signalDate=day(1), returns={'20': 5.0}, volumeCameDay=3)
        new = qts.keep(row, dict(status='open', returns={'20': 9.0, '60': 1.0}, volumeCameDay=None))
        self.assertEqual((new['returns'], new['volumeCameDay']), ({'20': 5.0, '60': 1.0}, 3))
        self.assertEqual(qts.keep(row, None)['note'], '일봉 확인 필요')


class RecordTest(unittest.TestCase):
    NAMES = {qts.CALENDAR_CODE: '삼성전자', '111110': '조용한전환', '222220': 'KODEX 전환', '333335': '전환우', '444440': '붙은날', '555550': '횡보만'}

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.out = os.path.join(self.dir.name, 'r.json')
        self.conn = sqlite3.connect(':memory:')
        self.addCleanup(self.conn.close)
        self.conn.execute('CREATE TABLE daily_prices (code TEXT, date TEXT, open REAL, high REAL, low REAL, close REAL, volume INTEGER)')
        self.conn.execute('CREATE TABLE future_chart (symbol TEXT, date TEXT, open REAL, high REAL, low REAL, close REAL)')

    def run_day(self, after=(), missing_index=()):
        self.conn.execute('DELETE FROM daily_prices')
        self.conn.execute('DELETE FROM future_chart')
        n = len(SHAPE) + len(after)
        for code in self.NAMES:
            data = {qts.CALENDAR_CODE: [bar(70000) if k % 5 else bar(50000) for k in range(n)], '444440': BASE + [bar(10050, 3_000_000)] + list(after),
                    '555550': BASE + [bar(9950)] * (n - len(BASE))}.get(code, SHAPE + list(after))
            self.conn.executemany('INSERT INTO daily_prices VALUES (?,?,?,?,?,?,?)',
                                  [(code, day(k), r['open'], r['high'], r['low'], r['close'], r['volume']) for k, r in enumerate(data)])
        self.conn.executemany('INSERT INTO future_chart VALUES (?,?,?,?,?,?)',
                              [('KOSPI', day(k).replace('-', ''), 1, 1, 1, c) for k, c in enumerate(index(n)) if k not in missing_index])
        qts.refresh(self.conn, day(n - 1), self.NAMES, {'KODEX 전환'}, self.out, since=day(SIGNAL))
        with open(self.out, encoding='utf-8') as f:
            return json.load(f)

    def test_records_both_groups_with_peers(self):
        data = self.run_day()
        self.assertEqual([(r['code'], r['group'], r['status']) for r in data['records']], [('111110', 'quiet', 'waiting'), ('444440', 'surge', 'waiting')])
        self.assertEqual(data['peers'][day(SIGNAL)]['codes'], ['111110', '444440', '555550'])
        self.assertIs(data['orderAuthorized'], False)
        again = self.run_day()
        self.assertEqual((again['records'], again['peers']), (data['records'], data['peers']))

    def test_periods_fill_and_freeze(self):
        self.run_day()
        after = [bar(10050)] + [bar(11055)] * 19
        for n in (5, 12, 20):
            data = self.run_day(after[:n])
        self.assertEqual([r['returns'] for r in data['records'] if r['signalDate'] == day(SIGNAL)], [{'20': 10.0}] * 2)
        self.assertEqual((data['peers'][day(SIGNAL)]['avgPct'], data['peers'][day(SIGNAL)]['used']), ({'20': 6.667}, {'20': 3}))
        h = data['summary']['quiet']['horizons']
        self.assertEqual((h['20']['mature'], h['20']['avgPct'], h['20']['diffPct'], h['20']['enough'], h['60']), (1, 9.65, 3.33, False, dict(mature=0, enough=False)))
        changed = self.run_day([bar(10050)] + [bar(12060)] * 19 + [bar(12060)])                              # 일봉이 고쳐져도 정해진 성적은 그대로
        self.assertEqual(changed['records'][0]['returns'], {'20': 10.0})
        self.assertEqual(changed['peers'][day(SIGNAL)]['avgPct'], {'20': 6.667})
        done = self.run_day([bar(10050)] + [bar(11055)] * 119)
        self.assertEqual((done['records'][0]['status'], done['peers'][day(SIGNAL)]['codes']), ('closed', []))
        shown = qts.get_payload(self.out)
        self.assertEqual((shown['records'][-1]['peerCount'], sorted(shown['records'][-1]['peerReturns']), 'peers' in shown), (3, ['120', '20', '60'], False))

    def test_missing_index_waits_then_catches_up(self):
        data = self.run_day(missing_index={SIGNAL})
        self.assertEqual((data['records'], data['coverage']['pendingDates']), ([], [day(SIGNAL)]))
        data = self.run_day([bar(10060)])
        self.assertEqual([(r['signalDate'], r['status']) for r in data['records'] if r['group'] == 'quiet'], [(day(SIGNAL), 'open')])

    def test_late_signals_are_not_backfilled(self):
        self.assertNotIn(day(SIGNAL), [r['signalDate'] for r in self.run_day([bar(10050)] * qts.LATE_DAYS)['records']])

    def test_other_version_and_missing_basis_stop(self):
        with open(self.out, 'w', encoding='utf-8') as f:
            json.dump(dict(ruleVersion='other', records=[], peers={}), f)
        with self.assertRaises(ValueError):
            self.run_day()
        with self.assertRaises(RuntimeError):
            qts.refresh(self.conn, day(len(SHAPE)), self.NAMES, set(), self.out)

    def test_payload_and_access(self):
        self.assertEqual(qts.get_payload(self.out)['status'], 'missing')
        self.assertIn('/quiet-turn-shadow', access_policy.RESTRICTED_PREFIXES)


if __name__ == '__main__':
    unittest.main()
