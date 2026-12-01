# -*- coding: utf-8 -*-
"""관리자 시험 데이터(lab_hf_reentry) 회귀 검사: 판정 조건·뒤 데이터 미사용·변경 내역·읽기 전용 스냅샷."""
import os
import sqlite3
import sys
import tempfile
import unittest
from datetime import date, datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))
import lab_hf_reentry as lab  # noqa: E402

KST = timezone(timedelta(hours=9))


def rows_from(closes, flows, start=date(2026, 6, 1)):
    out = []
    for i, (c, f) in enumerate(zip(closes, flows)):
        out.append({'date': (start + timedelta(days=i)).strftime('%Y%m%d'), 'frgn': f, 'index': c, 'updated_at': 'x'})
    return out


def falling_then_rebound():
    # 40일 하락(내린 날 매도), 이어 6일 반등(오른 날 매수)
    closes, flows = [1000.0], [0.0]
    for i in range(40):
        closes.append(closes[-1] * (0.98 if i % 3 else 1.01))
        flows.append(-5000.0 if i % 3 else 1000.0)
    for i in range(6):
        closes.append(closes[-1] * 1.02)
        flows.append(12000.0)
    return closes, flows


class LabHfReentryTests(unittest.TestCase):
    def test_liquidation_then_early_reentry(self):
        closes, flows = falling_then_rebound()
        hist = lab.evaluate(rows_from(closes, flows))
        self.assertEqual(hist[30]['verdict'], '청산 진행')
        last = hist[-1]
        self.assertTrue(last['conditions']['netPositive'])
        self.assertTrue(last['conditions']['buyOnUp'])
        self.assertIn(last['verdict'], ('재진입 초기', '재진입 확정'))
        self.assertAlmostEqual(last['stop'], last['peak']['close'] * 0.9, places=1)

    def test_past_verdicts_do_not_use_later_rows(self):
        closes, flows = falling_then_rebound()
        rows = rows_from(closes, flows)
        full = lab.evaluate(rows)
        cut = lab.evaluate(rows[:30])
        self.assertEqual(full[:len(cut)], cut)

    def test_missing_flow_rows_are_skipped_not_zeroed(self):
        closes, flows = falling_then_rebound()
        rows = rows_from(closes, flows)
        rows[20]['frgn'] = None
        hist = lab.evaluate(rows)
        self.assertNotIn(rows[20]['date'][:4] + '-' + rows[20]['date'][4:6] + '-' + rows[20]['date'][6:], [h['date'] for h in hist])

    def test_changes_only_record_verdict_switches(self):
        hist = [{'date': 'd%d' % i, 'verdict': v, 'close': 1, 'net10': 0} for i, v in enumerate(['중립', '중립', '청산 진행', '청산 진행', '재진입 초기'])]
        ch = lab.changes(hist)
        self.assertEqual([c['to'] for c in ch], ['중립', '청산 진행', '재진입 초기'])
        self.assertIsNone(ch[0]['from'])

    def test_snapshot_reads_db_read_only(self):
        closes, flows = falling_then_rebound()
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, 'ohlc.db')
            conn = sqlite3.connect(path)
            conn.execute('CREATE TABLE investor_trend_daily (market TEXT, date TEXT, ind_amt REAL, frgn_amt REAL, orgn_amt REAL, updated_at TEXT, index_close REAL, PRIMARY KEY(market,date))')
            for r in rows_from(closes, flows):
                conn.execute('INSERT INTO investor_trend_daily VALUES (?,?,?,?,?,?,?)', ('KOSPI', r['date'], 0, r['frgn'], 0, '2026-07-20T00:00:00+00:00', r['index']))
            conn.commit(); conn.close()
            snap = lab.snapshot(path, now=datetime(2026, 7, 20, 20, 0, tzinfo=KST))
        self.assertEqual(snap['unit'], '억원')
        self.assertEqual(snap['latest']['date'], snap['history'][-1]['date'])
        self.assertFalse(snap['provisional'])
        self.assertEqual(snap['futures'], [])          # 선물 테이블이 없어도 실패하지 않는다
        self.assertTrue(snap['fss']['months'])


if __name__ == '__main__':
    unittest.main()
