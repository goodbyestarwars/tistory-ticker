# -*- coding: utf-8 -*-
"""기준봉 되돌림 뒤 20일선 회복 모의 기록: 신호 판정·미래 자료 미사용·매수·매도·기록 고정 계약."""
import json
import os
import sqlite3
import sys
import tempfile
import unittest
from datetime import date, timedelta

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'scripts', 'cloud-vm'))
import access_policy  # noqa: E402
import bar_reclaim_shadow as brs  # noqa: E402


def day(k):
    return (date(2024, 1, 1) + timedelta(days=k)).isoformat()


def bar(o, h, low, c, v=1_000_000):
    return dict(open=o, high=h, low=low, close=c, volume=v)


def flat(price, n, v=1_000_000):
    return [bar(price, price * 1.005, price * 0.995, price, v) for _ in range(n)]


def series(rows):
    return [dict(r, date=day(k)) for k, r in enumerate(rows)]


# 0~239 횡보 1만원 → 240 기준봉(1만→1만1천) → 하락해 8,000원 바닥 → 8,450원으로 20일선 회복(봉 시가보다 몸통 1.55배 아래)
BASE = 240
SHAPE = (flat(10000, BASE) + [bar(10000, 11200, 9950, 11000, 5_000_000)]
         + [bar(p, p * 1.005, p * 0.995, p) for p in (10600, 10200, 9800, 9400, 9000, 8700, 8500, 8300, 8200, 8100)]
         + flat(8100, 24) + [bar(8000, 8050, 7900, 8000)] + flat(8050, 3) + [bar(8100, 8500, 8080, 8450)])
SIGNAL = len(SHAPE) - 1


def signals(rows, since='0'):
    return brs.bar_signals(brs.Series(series(rows)), since)


class SignalTest(unittest.TestCase):
    def test_first_reclaim_after_pullback(self):
        found = signals(SHAPE)
        self.assertEqual([(r['baseDate'], r['signalDate']) for r in found], [(day(BASE), day(SIGNAL))])
        self.assertEqual((found[0]['lowDate'], found[0]['daysAfterBase'], found[0]['reverse']), (day(SIGNAL - 4), SIGNAL - BASE, False))

    def test_signal_ignores_later_bars_and_counts_once(self):
        later = SHAPE + flat(9000, 5) + flat(7000, 25) + flat(8200, 5)
        self.assertEqual(signals(later), signals(SHAPE))

    def test_conditions_that_block_the_signal(self):
        self.assertEqual(signals(SHAPE[:-1]), [])                                           # 20일선 아래
        self.assertEqual(signals(SHAPE[:BASE] + flat(10000, 1) + SHAPE[BASE + 1:]), [])       # 기준봉 없음
        self.assertEqual(signals(SHAPE[:-1] + [bar(8100, 8650, 8080, 8600)]), [])             # 되돌림이 몸통 1.5배에 못 미침
        self.assertEqual(signals(SHAPE[:-5] + [bar(8000, 8050, 6900, 8000)] + SHAPE[-4:]), [])  # 바닥에서 +20% 넘음
        self.assertEqual(signals(SHAPE[:BASE + 1] + SHAPE[BASE + 11:BASE + 15] + SHAPE[-5:]), [])  # 기준봉 뒤 20일 안
        self.assertEqual(signals(SHAPE, since=day(SIGNAL + 1)), [])                         # 시작일 전 신호는 쌓지 않음

    def test_split_like_jump_blocks_the_signal(self):
        rows = [dict(r, **{k: r[k] / 5 for k in ('open', 'high', 'low', 'close')}) if i > BASE + 20 else r for i, r in enumerate(SHAPE)]
        self.assertEqual(signals(rows), [])

    def test_plain_group_waits_forty_days(self):
        rows = flat(15000, 230) + flat(9000, 1) + [bar(8800, 8850, 8700, 8800)] + flat(8850, 25) + [bar(8800, 8900, 8600, 8800)]
        rows += flat(8850, 3) + flat(9200, 30)
        found = brs.plain_signals(brs.Series(series(rows)), '0')
        places = [int((date.fromisoformat(r['signalDate']) - date(2024, 1, 1)).days) for r in found]
        self.assertTrue(places)
        self.assertTrue(all(b - a >= brs.PLAIN_GAP for a, b in zip(places, places[1:])))


class SettleTest(unittest.TestCase):
    def result(self, *after):
        return brs.settle(brs.Series(series(flat(10000, 5) + list(after))), day(4))

    def test_waiting_then_missed(self):
        self.assertEqual(self.result(*flat(10000, 4))['status'], 'waiting')
        self.assertEqual(self.result(*flat(10000, 5))['status'], 'missed')
        self.assertEqual(self.result(*flat(10000, 5), bar(9000, 9100, 8900, 9000))['status'], 'missed')

    def test_limit_price_and_gap_open(self):
        self.assertEqual(self.result(bar(9900, 9950, 9600, 9800))['entryPrice'], 9700)
        self.assertEqual(self.result(bar(9500, 9950, 9400, 9800))['entryPrice'], 9500)

    def test_entry_day_high_is_not_a_target(self):
        r = self.result(bar(9900, 12000, 9600, 11900))
        self.assertEqual((r['status'], r['days']), ('open', 1))
        r = self.result(bar(9900, 12000, 9600, 11900), bar(11700, 11800, 11500, 11700))
        self.assertEqual((r['status'], r['exitReason'], r['exitPrice'], r['days']), ('closed', 'target', 11700, 2))

    def test_no_stop_and_time_exit(self):
        r = self.result(bar(9900, 9950, 9600, 9800), *flat(7000, 29))
        self.assertEqual((r['status'], r['exitReason'], r['days'], r['exitPrice']), ('closed', 'time', 30, 7000))
        self.assertLess(r['lowPct'], -28)
        self.assertEqual(self.result(bar(9900, 9950, 9600, 9800), *flat(7000, 28))['status'], 'open')

    def test_unit_change_is_excluded_not_a_loss(self):
        self.assertEqual(self.result(bar(9900, 9950, 9600, 9800), *flat(1960, 3))['status'], 'excluded')
        self.assertIsNone(brs.settle(brs.Series(series(flat(10000, 5))), '2030-01-01'))


class RecordTest(unittest.TestCase):
    NAMES = {brs.CALENDAR_CODE: '삼성전자', '111110': '되돌림', '222220': 'KODEX 되돌림', '333335': '되돌림우'}

    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.out = os.path.join(self.dir.name, 'r.json')
        self.conn = sqlite3.connect(':memory:')
        self.addCleanup(self.conn.close)
        self.conn.execute('CREATE TABLE daily_prices (code TEXT, date TEXT, open REAL, high REAL, low REAL, close REAL, volume INTEGER)')

    def fill(self, rows, skip=()):
        self.conn.execute('DELETE FROM daily_prices')
        for code in self.NAMES:
            data = flat(70000, len(rows)) if code == brs.CALENDAR_CODE else rows
            self.conn.executemany('INSERT INTO daily_prices VALUES (?,?,?,?,?,?,?)',
                                  [(code, r['date'], r['open'], r['high'], r['low'], r['close'], r['volume']) for r in series(data)
                                   if (code, r['date']) not in skip])

    def run_day(self, rows, **kw):
        self.fill(rows)
        brs.refresh(self.conn, day(len(rows) - 1), self.NAMES, {'KODEX 되돌림'}, self.out, since=day(SIGNAL), **kw)
        with open(self.out, encoding='utf-8') as f:
            return json.load(f)

    def test_records_common_stock_only_and_follows_it_to_the_end(self):
        data = self.run_day(SHAPE)
        # 그날 거래대금은 삼성전자(700억)가 더 커서 2위다. ETF와 우선주는 순위에도 기록에도 없다.
        self.assertEqual([(r['code'], r['status'], r['baseRank']) for r in data['records'] if r['group'] == 'bar'], [('111110', 'waiting', 2)])
        self.assertIs(data['orderAuthorized'], False)
        held = SHAPE + [bar(8400, 8500, 8100, 8300)]
        r = [x for x in self.run_day(held)['records'] if x['group'] == 'bar'][0]
        self.assertEqual((r['status'], r['entryPrice']), ('open', 8196.5))
        done = held + [bar(9000, 10200, 8900, 10100)]
        r = [x for x in self.run_day(done)['records'] if x['group'] == 'bar'][0]
        self.assertEqual((r['status'], r['exitReason'], 'lastPrice' in r), ('closed', 'target', False))
        # 끝난 기록은 일봉이 나중에 고쳐져도 바꾸지 않는다.
        changed = held + [bar(9000, 9100, 8900, 9000), bar(9000, 9100, 8900, 9000)]
        self.assertEqual([x for x in self.run_day(changed)['records'] if x['group'] == 'bar'], [r])

    def test_same_day_rerun_changes_nothing(self):
        first, second = self.run_day(SHAPE), self.run_day(SHAPE)
        self.assertEqual(first['records'], second['records'])

    def test_low_rank_base_bar_is_not_recorded(self):
        old, brs.BASE_RANK = brs.BASE_RANK, 0
        self.addCleanup(setattr, brs, 'BASE_RANK', old)
        self.assertEqual([r for r in self.run_day(SHAPE)['records'] if r['group'] == 'bar'], [])

    def test_late_signals_are_not_backfilled(self):
        rows = SHAPE + flat(8450, brs.LATE_DAYS)
        self.assertEqual([r for r in self.run_day(rows)['records'] if r['group'] == 'bar'], [])

    def test_missing_basis_and_other_version_stop(self):
        self.fill(SHAPE)
        with self.assertRaises(RuntimeError):
            brs.refresh(self.conn, day(len(SHAPE)), self.NAMES, set(), self.out)
        with open(self.out, 'w', encoding='utf-8') as f:
            json.dump(dict(ruleVersion='other', records=[]), f)
        with self.assertRaises(ValueError):
            self.run_day(SHAPE)

    def test_average_waits_until_every_exit_is_possible(self):
        row = dict(group='bar', code='1', reverse=True, status='closed', grossPct=20.0)
        out = brs.summarize([dict(row, signalDate='2027-01-05'), dict(row, signalDate='2027-02-05', status='open', grossPct=-10.0)], '2027-01-04')
        self.assertEqual((out['bar']['mature'], out['bar']['markPct'], 'avgPct' in out['bar']), (0, 4.65, False))
        out = brs.summarize([dict(row, signalDate='2027-01-05')], '2027-01-05')
        self.assertEqual((out['barReverse']['avgPct'], out['barReverse']['enough']), (19.65, False))

    def test_payload_and_access(self):
        self.assertEqual(brs.get_payload(self.out)['status'], 'missing')
        self.assertIn('/bar-reclaim-shadow', access_policy.RESTRICTED_PREFIXES)


if __name__ == '__main__':
    unittest.main()
