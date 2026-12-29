# -*- coding: utf-8 -*-
"""순환매 저녁 눌림: 다시 도는 업종 판정·종목 조건·미래 자료 미사용·시세 부족 시 실패·계산 시각 계약."""
import json
import os
import sqlite3
import sys
import tempfile
import types
import unittest
from datetime import date, datetime, timedelta
from unittest import mock

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'scripts', 'cloud-vm'))
try:
    import fcntl  # noqa: F401
except ImportError:
    sys.modules['fcntl'] = types.ModuleType('fcntl')  # Windows에는 없다. 이 시험은 잠금을 쓰지 않는다.
import theme_rotation_scan as trs  # noqa: E402

SECTORS = {c: 'A' if i < 4 else 'B' if i < 8 else 'C' for i, c in enumerate('%06d' % (n * 10) for n in range(1, 13))}
CODES = list(SECTORS)
A = CODES[:4]


def flat():
    return dict.fromkeys(CODES, 0.0)


def strong():
    return dict(flat(), **dict.fromkeys(A, 0.06))


def past(strong_ago=None):
    days = [flat() for _ in range(20)]
    if strong_ago:
        days[-strong_ago] = strong()
    return days


def rows(chg=0.06, amount=200e8, rest=0.0):
    out = {c: dict(name=c, price=1000.0, high=1000.0, low=900.0, chg=rest, amount=1e8, high250=5000.0) for c in CODES}
    for c in A:
        out[c].update(chg=chg, amount=amount)
    return out


class Rotation(unittest.TestCase):
    def test_sector_must_rest_then_return(self):
        for ago, hit in ((None, False), (1, False), (5, False), (6, True), (20, True)):
            got = trs.rotating_sectors(strong(), past(ago), SECTORS)
            self.assertEqual('A' in got, hit, ago)
        self.assertEqual(trs.rotating_sectors(strong(), past(6), SECTORS)['A']['lastStrongDaysAgo'], 6)
        self.assertEqual(trs.rotating_sectors(flat(), past(6), SECTORS), {})
        with self.assertRaises(ValueError):
            trs.rotating_sectors(strong(), past(6)[1:], SECTORS)

    def test_small_sector_is_ignored(self):
        small = dict(SECTORS, **{A[0]: 'D'})
        self.assertNotIn('A', trs.rotating_sectors(strong(), past(6), small))

    def test_stock_conditions(self):
        codes = lambda r: sorted(p['code'] for p in trs.select(r, past(6), SECTORS)[0])
        self.assertEqual(codes(rows()), sorted(A))
        self.assertEqual(codes(rows(amount=99e8)), [])
        self.assertEqual(codes(rows(chg=0.29)), [])
        r = rows()
        r[A[0]]['chg'] = 0.029
        self.assertNotIn(A[0], codes(r))
        self.assertEqual(trs.select(rows(), past(1), SECTORS)[0], [])

    def test_market_drop_blocks(self):
        picks, themes, market = trs.select(rows(rest=-0.08), past(6), SECTORS)
        self.assertLess(market, trs.MARKET_FLOOR)
        self.assertEqual(picks, [])
        self.assertIn('A', themes)


def raw(code, chg, dt, price=1060):
    return dict(stk_cd=code, stk_nm='종목' + code, cur_prc='+%d' % price, flu_rt='%+.2f' % chg, pred_pre='+1', trde_qty='100000',
                trde_prica='20000', high_pric='+%d' % price, low_pric='+990', open_pric='+1000', dt=dt)


class Scan(unittest.TestCase):
    now = datetime(2026, 12, 29, 15, 35, tzinfo=trs.KST)

    def setUp(self):
        self.conn = sqlite3.connect(':memory:')
        self.conn.execute('CREATE TABLE daily_prices(code TEXT,date TEXT,open REAL,high REAL,low REAL,close REAL,volume REAL)')
        # 20거래일 앞까지의 등락만 쓰므로 6거래일 전 하루만 A업종이 +6%였다.
        fill = ['%06d' % (n * 10) for n in range(200, 1300)]
        for k in range(1, 26):
            day = (date(2026, 12, 29) - timedelta(days=k)).isoformat()
            for c in CODES + fill:
                price = 1000.0 if c in A and k <= 6 else 1000 / 1.06 if c in A else 1000.0
                self.conn.execute('INSERT INTO daily_prices VALUES(?,?,?,?,?,?,?)', (c, day, price, price, price, price, 1e6 if c in CODES else 1))

    def run_scan(self, dt='20261229', drop=0):
        fetch = lambda codes: [raw(c, 6.0 if c in A else 0.0, dt, 1060 if c in A else 1000) for c in codes[drop:]]
        return trs.scan(self.conn, self.now, fetch=fetch, allowed=set(CODES), sectors=SECTORS, flows=getattr(self, 'flows', lambda codes, today: {}))

    def test_snapshot_contract(self):
        s = self.run_scan()
        self.assertEqual((s['dataDate'], s['status'], s['orderAuthorized'], s['coverage']['previousDate']), ('2026-12-29', 'ok', False, '2026-12-28'))
        self.assertEqual([t['sector'] for t in s['themes']], ['A'])
        self.assertEqual(sorted(i['code'] for i in s['items']), sorted(A))
        d = s['items'][0]['patternDetail']
        self.assertEqual((d['selectionVersion'], d['observationOnly'], d['orderAuthorized'], d['promotedEdge']), ('shape-selection-v1', True, False, True))
        self.assertEqual(s['items'][0]['price'], 1060)
        json.dumps(s, ensure_ascii=False, allow_nan=False)

    def test_dip_tags_from_same_scan(self):
        seen = []
        def flows(codes, today):
            seen.append((sorted(codes), today))
            return {A[0]: {'foreignNet': -10, 'instNet': -5, 'bothSell': True, 'provisional': True}}
        self.flows = flows
        s = self.run_scan()
        dip = {i['code']: i for i in s['dip']['items']}
        self.assertTrue(seen and seen[0][1] == '2026-12-29' and set(seen[0][0]) == set(dip))
        d = dip[A[0]]['patternDetail']['eveningDip']
        self.assertEqual((d['theme']['sector'], d['theme']['up5']), ('A', 4))
        self.assertTrue(d['flow']['bothSell'])
        self.assertIn('주의: 외인·기관 둘 다 매도(당일 잠정)', dip[A[0]]['reasons'])
        self.assertEqual(dip[A[1]]['patternDetail']['eveningDip']['flow'], None, '못 받은 수급은 지어내지 않는다')
        self.assertEqual(dip[A[0]]['reasons'][-1], trs.DIP_HORIZON)

    def test_today_bar_in_db_does_not_change_result(self):
        before = self.run_scan()
        for c in CODES:   # 밤에 저장되는 당일 일봉이 있어도 지난 거래일 자료로 쓰지 않는다.
            self.conn.execute('INSERT INTO daily_prices VALUES(?,?,?,?,?,?,?)', (c, '2026-12-29', 9e9, 9e9, 9e9, 9e9, 1e6))
        self.assertEqual(self.run_scan(), before)

    def test_missing_or_old_quotes_fail(self):
        for kwargs in ({'dt': '20261228'}, {'drop': 1}):
            with self.assertRaises(RuntimeError):
                self.run_scan(**kwargs)


class Schedule(unittest.TestCase):
    def test_window_holiday_once_and_retry(self):
        at = lambda d, h, m: datetime(2026, 12, d, h, m, tzinfo=trs.KST)
        calls = []

        def fake(conn, now):
            calls.append(now)
            if len(calls) == 1:
                raise RuntimeError('시세 부족')
            return {'version': trs.RULE_VERSION, 'status': 'ok', 'dataDate': now.strftime('%Y-%m-%d'), 'items': [], 'themes': []}
        import broker_quotes
        import db_schema
        with tempfile.TemporaryDirectory() as tmp, mock.patch.object(trs, 'PATH', os.path.join(tmp, 'x.json')), \
                mock.patch.object(trs, 'scan', fake), mock.patch.object(broker_quotes, 'available', lambda: True), \
                mock.patch.object(db_schema, 'get_conn', lambda: sqlite3.connect(':memory:')):
            trs._last_try[0] = None
            for t in (at(29, 15, 31), at(29, 15, 59), at(29, 16, 5), at(26, 15, 35), at(31, 15, 35)):
                self.assertFalse(trs.refresh_due(t), t)
            self.assertEqual(calls, [])
            with self.assertRaises(RuntimeError):
                trs.refresh_due(at(29, 15, 32))
            self.assertIsNone(trs.load(trs.PATH))
            self.assertFalse(trs.refresh_due(at(29, 15, 33)))          # 2분 안에는 다시 부르지 않는다
            self.assertTrue(trs.refresh_due(at(29, 15, 34)))
            self.assertFalse(trs.refresh_due(at(29, 15, 40)))          # 하루 한 번
            self.assertEqual(len(calls), 2)
        trs._last_try[0] = None


class EveningDip(unittest.TestCase):
    """저녁 눌림 종가배팅: 업종 조건 없이 그날 강한 종목. 조건 세 가지와 제외 규칙."""
    def base(self):
        return {c: dict(name=c, price=1000.0, high=1000.0, low=900.0, chg=0.0, amount=1e8, high250=5000.0) for c in CODES}

    def test_no_theme_needed_and_three_reasons(self):
        r = self.base()
        r[CODES[0]].update(chg=0.10, amount=200e8)                                  # 상승률 1위, +3%↑
        r[CODES[5]].update(chg=0.01, amount=900e8, price=990.0)                     # 거래대금 1위, 상승·고가 쪽 마감
        r[CODES[9]].update(chg=0.025, amount=150e8, high250=1000.0)                 # 1년 고점 안, +2%↑
        got = {p['code']: p['why'] for p in trs.select_dip(r, 0.0)}
        self.assertIn('상승률 1위', got[CODES[0]])
        self.assertEqual(got[CODES[5]], ['거래대금 1위'])
        self.assertIn('1년 고점 근처', got[CODES[9]])

    def test_exclusions(self):
        r = self.base()
        r[CODES[0]].update(chg=0.10, amount=50e8)        # 거래대금 100억 미만
        r[CODES[1]].update(chg=0.29, amount=500e8)       # 상한가 근처
        r[CODES[2]].update(chg=-0.02, amount=900e8)      # 하락 종목
        r[CODES[3]].update(chg=0.015, amount=200e8, high250=1000.0, price=920.0)  # +2% 미만·저가 쪽 마감이라 세 조건 모두 아님
        self.assertEqual(trs.select_dip(r, 0.0), [])
        r[CODES[4]].update(chg=0.10, amount=200e8)
        self.assertEqual([p['code'] for p in trs.select_dip(r, 0.0)], [CODES[4]])
        self.assertEqual(trs.select_dip(r, -0.016), [], '시장 평균 -1.5% 이하인 날은 고르지 않는다')

    def test_item_contract(self):
        row = dict(name='가', price=10000.0, chg=0.12, amount=300e8, high=10000.0, low=9000.0)
        it = trs.build_dip_item({'code': '000010', 'why': ['상승률 1위']}, row, [('2026-12-28', 9000.0)], '2026-12-29', 'T', '은행')
        d = it['patternDetail']
        self.assertEqual((d['orderAuthorized'], d['observationOnly'], d['strategyVersion']), (False, True, 'evening-dip-v1'))
        self.assertEqual(d['exitPlan']['version'], 'exit-cbd1')
        self.assertEqual(d['eveningDip']['limitPct'], -5.0)
        self.assertEqual(it['miniChart'][-1], {'date': '2026-12-29', 'close': 10000.0})
        self.assertEqual(it['reasons'][-1], trs.DIP_HORIZON)
        self.assertEqual((d['eveningDip']['theme'], d['eveningDip']['flow']), (None, None))

    def test_tags(self):
        self.assertEqual(trs.dip_tags(), [])
        self.assertEqual(trs.dip_tags(flow={'bothSell': False}), [], '한쪽만 팔면 표시하지 않는다')
        self.assertEqual(trs.dip_tags({'excessPct': 3.2, 'up5': 3}, {'bothSell': True}),
                         ['테마 동반: 업종 평균 +3.2%p · +5% 이상 3종목', '주의: 외인·기관 둘 다 매도(당일 잠정)'])
        ch = dict.fromkeys(CODES, 0.0); ch.update({A[0]: 0.06, A[1]: 0.06, A[2]: 0.01, A[3]: 0.01})
        ex = trs.sector_excess(ch, SECTORS)
        self.assertEqual(trs.theme_of(A[0], SECTORS, ex, ch)['up5'], 2)
        ch[A[1]] = 0.04
        self.assertIsNone(trs.theme_of(A[0], SECTORS, trs.sector_excess(ch, SECTORS), ch), '+5% 종목이 2개 미만이면 아님')


if __name__ == '__main__':
    unittest.main()
