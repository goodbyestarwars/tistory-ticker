# -*- coding: utf-8 -*-
"""종목별 투자자 일별 1년치(investor_daily.py): 페이지 잇기·저장분 재사용·막힌 시간 보충."""
import os
import sqlite3
import sys
import unittest
from datetime import date, datetime, timedelta
from unittest import mock

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm')))
import db_schema  # noqa: E402
import investor_daily as inv  # noqa: E402


def raw(day, close=1000, amount='5'):
    row = {'stck_bsop_date': day.strftime('%Y%m%d'), 'stck_clpr': str(close), 'prdy_vrss': '-10', 'prdy_ctrt': '-1.0', 'acml_vol': '100'}
    for spec in inv.INVESTORS:
        for field in spec[1:7]:
            row[field] = amount
    return row


class InvestorDailyTests(unittest.TestCase):
    def setUp(self):
        uri = 'file:inv%d?mode=memory&cache=shared' % id(self)
        self.keep = sqlite3.connect(uri, uri=True)
        self.keep.executescript(db_schema.SCHEMA)
        self.addCleanup(self.keep.close)
        self.first = date(2026, 1, 1)
        self.close = 1000
        self.calls = []
        for target, value in ((db_schema, {'get_conn': lambda *a, **k: sqlite3.connect(uri, uri=True)}),
                              (inv.kis_client, {'get_token': lambda *a: 't', 'fetch_investor_trade_daily': self.kis}),
                              (inv.time, {'sleep': lambda s: None})):
            patcher = mock.patch.multiple(target, **value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def kis(self, token, key, secret, code, cursor, market):
        self.calls.append(cursor)
        self.assertEqual(market, 'UN')
        day = datetime.strptime(cursor, '%Y%m%d').date()
        out = []
        while len(out) < 30 and day >= self.first:
            out.append(raw(day, self.close))
            day -= timedelta(days=1)
        return {}, out

    def get(self, days=252, now=datetime(2026, 12, 30, 20, 0)):
        return inv.fetch('012030', days, 'k', 's', lambda: self.fail('키움은 부르지 않는다'), now=now)

    def test_year_then_only_latest_page(self):
        self.assertEqual(len(self.get(30)['rows']), 30)
        self.assertEqual(len(self.calls), 1)
        full = self.get()
        self.assertEqual((len(full['rows']), full['complete']), (252, True))
        dates = [r['date'] for r in full['rows']]
        self.assertEqual(dates, sorted(set(dates), reverse=True))
        self.calls.clear()
        self.assertEqual(self.get(now=datetime(2026, 12, 31, 20, 0))['rows'][0]['date'], '2026-12-31')
        self.assertEqual(len(self.calls), 1)

    def test_short_history_is_complete(self):
        self.first = date(2026, 12, 1)
        result = self.get()
        self.assertEqual((len(result['rows']), result['complete']), (30, True))

    def test_split_rebuilds_history(self):
        self.get()
        self.close = 200
        self.assertEqual({r['close'] for r in self.get(now=datetime(2026, 12, 31, 20, 0))['rows']}, {200})

    def test_blocked_hours_use_store_and_kiwoom_new_days_only(self):
        self.get()
        row = {'dt': '20261231', 'cur_prc': '-990', 'pred_pre': '-10', 'flu_rt': '-101', 'acc_trde_qty': '7'}
        row.update({spec[7]: '3' for spec in inv.INVESTORS})
        with mock.patch.object(inv.kis_client, 'fetch_investor_trade_daily', side_effect=RuntimeError('TIME LIMIT')), \
                mock.patch.object(inv.kiwoom_client, 'call_tr', return_value={'stk_invsr_orgn': [row, dict(row, dt='20261230')]}):
            result = inv.fetch('012030', 252, 'k', 's', lambda: 't', now=datetime(2026, 12, 31, 11, 0))
        top, second = result['rows'][:2]
        self.assertEqual((top['date'], top['close'], top['change_pct'], top['provisional']), ('2026-12-31', 990, -1.01, True))
        self.assertEqual(top['v'][0][:2], [None, None])       # 장중 개인은 집계 전
        self.assertEqual(top['v'][1], [3, 3, None, None, None, None])
        self.assertNotIn('provisional', second)               # 확정 저장분을 잠정 값으로 덮지 않는다
        self.assertEqual(result['source'], 'kis-un-cache+kiwoom-krx')

    def test_missing_is_not_zero_and_no_data_raises(self):
        self.assertIsNone(inv.kis_row(raw(date(2026, 12, 30), amount=''))['v'][0][0])
        with mock.patch.object(inv.kis_client, 'fetch_investor_trade_daily', side_effect=RuntimeError('x')):
            with self.assertRaises(RuntimeError):
                inv.fetch('012030', 252, 'k', 's', mock.Mock(side_effect=RuntimeError('y')))


if __name__ == '__main__':
    unittest.main()
