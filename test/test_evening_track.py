# -*- coding: utf-8 -*-
"""저녁 검색기 결과 기록: 후보 누적, 저녁 지정가 체결 판정, 두 매도 규칙, 휴장일 건너뛰기, 결측을 값으로 만들지 않기."""
import json
import os
import sys
import tempfile
import types
import unittest
from datetime import datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'scripts', 'cloud-vm'))
try:
    import fcntl  # noqa: F401
except ImportError:
    sys.modules['fcntl'] = types.ModuleType('fcntl')
import evening_track as et  # noqa: E402

B = lambda t, o, h=None, l=None, c=None: (t, o, h or o, l or o, c or o)


def snap(date='2026-12-30', rot=(('000010', 10000),), dip=(('000020', 10000),)):
    item = lambda code, price: {'code': code, 'name': 'N' + code, 'price': price, 'date': date}
    return {'items': [item(*x) for x in rot], 'dip': {'status': 'ok', 'items': [item(*x) for x in dip]}}


def when(day, h, m=0):
    return datetime.strptime(day, '%Y-%m-%d').replace(hour=h, minute=m, tzinfo=et.KST)


class Track(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = os.path.join(self.tmp.name, 't.json')
        self.bars, self.calls = {}, []
        et._tried.clear()

    def tearDown(self):
        self.tmp.cleanup()

    def fetch(self, code, day, evening):
        self.calls.append((code, day, evening))
        value = self.bars.get((code, day, evening), [])
        if isinstance(value, Exception):
            raise value
        return value

    def run_at(self, now, s=None):
        et._tried.clear()
        return et.refresh_due(now, self.fetch, self.path, s or {})

    def row(self, code):
        return next(r for r in et.load(self.path)['rows'] if r['code'] == code)

    def test_limit_uses_tick(self):
        self.assertEqual(et.limit_price('eveningDip', 10000), 9500)
        self.assertEqual(et.limit_price('eveningDip', 470500), 446500)      # 446,975 → 500원 단위 내림
        self.assertEqual(et.limit_price('themeRotation', 470500), 456000)   # 456,385
        self.assertEqual(et.tick_down(1999.9), 1999)
        self.assertEqual(et.tick_down(612345), 612000)

    def test_capture_once_and_keep_days(self):
        self.assertTrue(self.run_at(when('2026-12-29', 15, 40), snap('2026-12-29')))
        self.assertFalse(self.run_at(when('2026-12-29', 16, 0), snap('2026-12-29')))
        self.assertTrue(self.run_at(when('2026-12-30', 15, 40), snap()))
        self.assertEqual(len(et.load(self.path)['rows']), 4)
        self.assertEqual(self.calls, [])                                    # 장중·저녁장에는 조회하지 않는다

    def test_fill_needs_lower_price_in_evening(self):
        self.assertIsNone(et.fill([B('1530', 9000), B('1535', 9000), B('1600', 9500)], 9500))
        self.assertEqual(et.fill([B('1540', 9600, l=9490)], 9500), ('1540', 9500))
        self.assertEqual(et.fill([B('1700', 9300)], 9500), ('1700', 9300))
        self.assertIsNone(et.fill([B('2000', 9000)], 9500))

    def test_dip_sells_next_trading_day_open_over_holiday(self):
        self.run_at(when('2026-12-30', 15, 40), snap(rot=()))
        self.bars[('000020', '2026-12-30', True)] = [B('1530', 10000), B('1810', 9600, l=9450)]
        self.run_at(when('2026-12-30', 20, 10))
        self.assertEqual((self.row('000020')['state'], self.row('000020')['buy']), ('holding', 9500))
        self.run_at(when('2026-12-31', 21))                                 # 휴장일: 새로 볼 거래일이 없다
        self.assertEqual(self.row('000020')['state'], 'holding')
        self.bars[('000020', '2027-01-04', False)] = [B('0900', 9880), B('0901', 9000)]
        self.run_at(when('2027-01-04', 20, 10))
        r = self.row('000020')
        self.assertEqual((r['state'], r['sellDate'], r['sell']), ('closed', '2027-01-04', 9880))
        self.assertAlmostEqual(r['pct'], round((9880 / 9500 - 1) * 100 - .35, 2))
        s = et.summary(self.path)['eveningDip']
        self.assertEqual((s['signals'], s['filled'], s['rules']['exit-cbd1']['closed'], s['rules']['exit-cbd1']['winPct']), (1, 1, 1, 100.0))

    def test_unfilled_and_missing_bars(self):
        self.run_at(when('2026-12-28', 15, 40), snap('2026-12-28', rot=(('000010', 10000),)))
        self.bars[('000010', '2026-12-28', True)] = [B('1530', 10000), B('1700', 9800)]
        self.bars[('000020', '2026-12-28', True)] = RuntimeError('x')
        self.run_at(when('2026-12-28', 20, 10))
        self.assertEqual(self.row('000010')['state'], 'unfilled')
        self.assertEqual(self.row('000020')['state'], 'waiting')            # 실패를 미체결로 만들지 않는다
        self.assertIsNone(et.summary(self.path)['eveningDip']['rules']['exit-cbd1']['avgPct'])

    def rotation(self, days):
        row = dict(scanner='themeRotation', date='2026-12-21', code='000010', close=10000, limit=9700, state='holding', buy=10000)
        bars = {('000010', d, False): b for d, b in days.items()}
        et.settle(row, max(days), lambda c, d, e: bars.get((c, d, e), []))
        return row

    def test_rotation_stop_trail_and_five_days(self):
        r = self.rotation({'2026-12-22': [B('0900', 10000), B('1000', 9400, l=9250)]})
        self.assertEqual((r['reason'], r['sell'], r['pct']), ('손절 -7%', 9300, -7.35))
        r = self.rotation({'2026-12-22': [B('0900', 9000)]})
        self.assertEqual(r['sell'], 9000)                                   # 갭 하락은 시가에 판다
        r = self.rotation({'2026-12-22': [B('0900', 10000, h=11000), B('0901', 10800, l=10200)]})
        self.assertEqual((r['reason'], r['sell']), ('고점 -7%', 10230))
        r = self.rotation({'2026-12-22': [B('0900', 10000, h=11000, l=9900)]})
        self.assertEqual(r['state'], 'holding')                             # 같은 봉의 고점으로는 팔지 않는다
        flat = {d: [B('0900', 10000), B('1530', 10100)] for d in ('2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28')}
        r = self.rotation(flat)
        self.assertEqual((r['state'], r['held']), ('holding', 4))
        r = self.rotation(dict(flat, **{'2026-12-29': [B('0900', 10000), B('1530', 10300)]}))
        self.assertEqual((r['reason'], r['sell'], r['sellDate']), ('5거래일', 10300, '2026-12-29'))

    def test_split_is_not_a_result(self):
        r = self.rotation({'2026-12-22': [B('0900', 2000)]})
        self.assertEqual((r['state'], r.get('pct')), ('unknown', None))
        self.run_at(when('2026-12-28', 15, 40), snap('2026-12-28', dip=()))
        self.bars[('000010', '2026-12-28', True)] = [B('1530', 8330), B('1540', 8320)]
        self.run_at(when('2026-12-28', 20, 10))
        self.assertEqual(self.row('000010')['state'], 'unknown')            # 종가부터 다르면 체결로 보지 않는다

    def test_broken_file_is_not_overwritten(self):
        with open(self.path, 'w') as f:
            f.write('{')
        with self.assertRaises(ValueError):
            self.run_at(when('2026-12-30', 15, 40), snap())
        self.assertIsNone(et.summary(self.path))
        with open(self.path) as f:
            self.assertEqual(f.read(), '{')


if __name__ == '__main__':
    unittest.main()
