# -*- coding: utf-8 -*-
"""검색기별 모의 계좌: 매수 시점·칸 수·매도 규칙 공유 금지·재실행·결측 계약."""
import json
import os
import sqlite3
import sys
import tempfile
import types
import unittest

try:
    import fcntl  # noqa: F401
except ImportError:
    sys.modules['fcntl'] = types.ModuleType('fcntl')  # Windows에는 없다. 이 시험은 잠금을 쓰지 않는다.

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'scripts', 'cloud-vm'))
import access_policy  # noqa: E402
import exit_plan  # noqa: E402
import paper_account as pa  # noqa: E402
import pattern_tracker  # noqa: E402

DAYS = ['2026-12-24', '2026-12-28', '2026-12-29', '2026-12-30', '2027-01-04', '2027-01-05']
FLAT = (10000, 10000, 10000, 10000)


class PaperAccountTests(unittest.TestCase):
    def setUp(self):
        self.conn = sqlite3.connect(':memory:')
        self.conn.execute('CREATE TABLE daily_prices (code TEXT, date TEXT, open REAL, high REAL, low REAL, close REAL, volume REAL)')
        pattern_tracker.ensure_schema(self.conn)
        self.dir = tempfile.TemporaryDirectory()
        self.out = os.path.join(self.dir.name, 'paper.json')
        self.conn.execute('CREATE TABLE future_chart (symbol TEXT, date TEXT, open REAL, high REAL, low REAL, close REAL)')
        self.prices(pa.CALENDAR_CODE, [FLAT] * len(DAYS))
        self.kospi([110] * len(DAYS))

    def tearDown(self):
        self.conn.close()
        self.dir.cleanup()

    def prices(self, code, rows):
        self.conn.executemany('INSERT INTO daily_prices VALUES (?,?,?,?,?,?,1000)', [(code, d) + tuple(r) for d, r in zip(DAYS, rows) if r])

    def kospi(self, closes):
        # 앞 60일은 100. 110이면 60일선 위, 90이면 아래, None은 그날 종가 없음.
        self.conn.execute('DELETE FROM future_chart')
        old = [('2026%02d%02d' % (m, d), 100) for m in (9, 10, 11) for d in range(1, 21)]
        self.conn.executemany("INSERT INTO future_chart VALUES ('KOSPI',?,1,1,1,?)", old + [(d.replace('-', ''), c) for d, c in zip(DAYS, closes) if c])

    def signal(self, code, date=DAYS[0], score=90):
        self.conn.execute('INSERT INTO pattern_tracks (scanner, code, name, detected_date, initial_score, created_at, updated_at) VALUES (?,?,?,?,?,?,?)',
                          ('pattern:edge:fanLeader', code, '종목' + code, date, score, date, date))

    def run_to(self, day):
        return pa.refresh(self.conn, DAYS[day], self.out)['fanLeader']

    def test_buys_next_open_with_one_slot(self):
        self.signal('000100')
        self.prices('000100', [FLAT, (10500, 11000, 10400, 10800)])
        first = self.run_to(0)
        self.assertEqual([s['code'] for s in first['nextBuys']], ['000100'])
        self.assertEqual(first['state']['positions'], [])
        p = self.run_to(1)['state']['positions'][0]
        self.assertEqual((p['entryDate'], p['entryPrice'], p['qty']), (DAYS[1], 10500, 95))  # 100만원 // 10,500
        self.assertEqual(p['sellLine'], 9660)  # 매수가 -8%

    def test_stop_and_trailing_sell(self):
        self.signal('000100'); self.signal('000200')
        self.prices('000100', [FLAT, FLAT, (9500, 9600, 9000, 9100)])
        self.prices('000200', [FLAT, FLAT, (12000, 14000, 12000, 13900), (13500, 13600, 11000, 11100)])
        t = {x['code']: x for x in self.run_to(3)['state']['trades']}
        self.assertEqual((t['000100']['reason'], t['000100']['exitDate'], t['000100']['netPct']), ('stopLoss', DAYS[2], -8.7))
        self.assertEqual((t['000200']['reason'], t['000200']['exitPrice']), ('trailStop', 11200))  # 14,000의 -20%

    def test_ma20_account_runs_beside_same_signals(self):
        # 20일선은 신호 전 일봉까지 써서 계산한다. 종가가 20일선 아래로 내려온 다음 거래일 시가에 판다.
        self.conn.executemany('INSERT INTO daily_prices VALUES (?,?,?,?,?,?,1000)', [('000100', '2026-11-%02d' % d) + FLAT for d in range(1, 26)])
        self.signal('000100')
        self.prices('000100', [FLAT, (10000, 10300, 9950, 10200), (10200, 10200, 9700, 9800), (9750, 9900, 9700, 9800)])
        both = lambda day: pa.refresh(self.conn, DAYS[day], self.out)
        first = both(1)
        self.assertEqual(first['fanLeader']['state']['positions'][0]['qty'], first['fanLeaderMa20']['state']['positions'][0]['qty'])
        waiting = both(2)
        self.assertTrue(waiting['fanLeaderMa20']['state']['positions'][0]['sellNext'])
        self.assertFalse(waiting['fanLeader']['state']['positions'][0]['sellNext'])
        done = both(3)
        t = done['fanLeaderMa20']['state']['trades'][0]
        self.assertEqual((t['reason'], t['exitDate'], t['exitPrice'], t['netPct']), ('protect', DAYS[3], 9750, -3.2))
        self.assertEqual(done['fanLeader']['state']['trades'], [])

    def test_new_account_joins_existing_file_without_touching_old(self):
        self.signal('000100'); self.prices('000100', [FLAT] * 6)
        old = dict(pa.ACCOUNTS); added = pa.ACCOUNTS.pop('fanLeaderMa20')
        try:
            before = json.dumps(pa.refresh(self.conn, DAYS[2], self.out), sort_keys=True)
        finally:
            pa.ACCOUNTS.clear(); pa.ACCOUNTS.update(old)
        after = pa.refresh(self.conn, DAYS[2], self.out)
        self.assertEqual(json.dumps({'fanLeader': after['fanLeader']}, sort_keys=True), before)
        self.assertEqual(after['fanLeaderMa20']['state']['lastDate'], DAYS[2])
        self.assertEqual(added['startDate'], pa.ACCOUNTS['fanLeader']['startDate'])

    def test_slots_take_highest_score_and_same_day_sale_is_not_reused(self):
        for n in range(12):
            self.signal('0010%02d' % n, score=90 - n)
            self.prices('0010%02d' % n, [FLAT, FLAT, (9000, 9000, 9000, 9000) if n == 0 else FLAT, FLAT])
        self.signal('000900', date=DAYS[1]); self.prices('000900', [FLAT] * 4)
        state = self.run_to(1)['state']
        self.assertEqual(sorted(p['code'] for p in state['positions']), ['0010%02d' % n for n in range(10)])
        self.assertEqual([s['reason'] for s in state['skipped']], ['빈 칸 없음'] * 2)
        state = self.run_to(2)['state']  # 이날 001000이 팔렸지만 아침 매수는 이미 지나갔다
        self.assertNotIn('000900', [p['code'] for p in state['positions']])
        self.assertEqual(len(state['positions']), 9)

    def test_weak_market_buys_only_three_slots(self):
        for n in range(5):
            self.signal('0010%02d' % n, score=90 - n); self.prices('0010%02d' % n, [FLAT] * 6)
        for closes, reason in (([90] * 6, '코스피 60일선 아래(3칸까지)'), ([None, 110, 110, 110, 110, 110], '코스피 확인 안 됨(3칸까지)')):
            self.out += 'x'; self.kospi(closes)
            first = self.run_to(0)
            self.assertEqual((first['buyLimit'], len(first['nextBuys'])), (3, 3))
            state = self.run_to(1)['state']
            self.assertEqual([p['code'] for p in state['positions']], ['001000', '001001', '001002'])
            self.assertEqual(state['positions'][0]['cost'], 1_000_000)  # 한 칸 금액은 그대로 1/10
            self.assertEqual([s['reason'] for s in state['skipped']], [reason] * 2)

    def test_turning_weak_keeps_holdings_and_uses_signal_day_market(self):
        for n in range(6):
            self.signal('0010%02d' % n, score=90 - n); self.prices('0010%02d' % n, [FLAT] * 6)
        for n in range(2):
            self.signal('0020%02d' % n, date=DAYS[1]); self.prices('0020%02d' % n, [FLAT] * 6)
        self.kospi([110, 90, 110, 110, 110, 110])  # 신호일은 위, 매수일에 아래로 바뀜
        first = self.run_to(1)
        self.assertEqual((len(first['state']['positions']), first['buyLimit'], first['nextBuys']), (6, 3, []))
        self.assertEqual(len(self.run_to(2)['state']['positions']), 6)  # 새로 사지 않고, 가진 종목도 팔지 않는다

    def test_missing_index_table_does_not_stop_account(self):
        self.conn.execute('DROP TABLE future_chart')
        self.assertEqual((self.run_to(0)['buyLimit'], self.run_to(0)['limitReason']), (3, '코스피 확인 안 됨'))

    def test_unbuyable_open_is_skipped(self):
        for code, row in (('000100', (13000, 13000, 13000, 13000)), ('000200', None)):
            self.signal(code); self.prices(code, [FLAT, row])
        self.signal('000300'); self.prices('000300', [(1200000,) * 4] * 2)
        state = self.run_to(1)['state']
        self.assertEqual({s['code']: s['reason'] for s in state['skipped']},
                         {'000100': '상한가 시작', '000200': '그날 거래 없음', '000300': '한 칸 금액보다 비싼 주식'})
        self.assertEqual(state['cash'], 10_000_000)

    def test_rerun_and_catch_up_give_same_result(self):
        self.signal('000100'); self.prices('000100', [FLAT, FLAT, (10000, 12000, 9900, 11800), (11000, 11000, 9000, 9100), FLAT, FLAT])
        for day in range(6):
            self.run_to(day)
        daily = self.run_to(5)
        self.out += '2'
        self.assertEqual(json.dumps(self.run_to(5), sort_keys=True), json.dumps(daily, sort_keys=True))

    def test_split_is_excluded_not_counted_as_loss(self):
        self.signal('000100'); self.prices('000100', [FLAT, FLAT, (2000, 2000, 2000, 2000)])
        a = self.run_to(2)
        self.assertEqual(a['state']['trades'][0]['reason'], 'excluded')
        self.assertEqual(a['summary']['closed'], 0)

    def test_missing_basis_or_other_version_never_overwrites(self):
        with self.assertRaises(RuntimeError):
            pa.refresh(self.conn, '2027-02-01', self.out)
        with open(self.out, 'w', encoding='utf-8') as f:
            f.write('{"version": "other"}')
        with self.assertRaises(ValueError):
            self.run_to(1)

    def test_rules_are_per_scanner_and_no_orders(self):
        self.assertIs(pa.ACCOUNTS['fanLeader']['rule'], exit_plan.THREE_RULES['exit-fl1'])
        rules = [a['rule']['version'] for a in pa.ACCOUNTS.values()]
        self.assertEqual(len(rules), len(set(rules)))
        self.assertIn('/paper-account', access_policy.RESTRICTED_PREFIXES)
        self.run_to(0)
        self.assertIs(pa.get_payload(self.out)['orderAuthorized'], False)
        self.assertEqual(pa.get_payload(self.out + 'x')['status'], 'missing')


if __name__ == '__main__':
    unittest.main()
