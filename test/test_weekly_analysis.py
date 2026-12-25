"""휴장 화면 주간 분석: 문장이 자료의 방향과 맞는지, 모자란 자료를 정상처럼 내보내지 않는지."""
import json
import os
import sqlite3
import sys
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))
import weekly_analysis as wa  # noqa: E402

START, END, LAST = date(2026, 12, 21), date(2026, 12, 25), date(2026, 12, 24)
SECTORS = ['완성차', '반도체', '보험', '항공사', '정유', '음식료']


def fixture(kospi=2.0, stock=lambda i: 1.5, foreign=-100, fx=-.8, sox=-4.0, daily=True, sizes=None):
    """400주 지수(잔잔한 왕복)와 720종목. 마지막 주만 인자대로 움직인다."""
    mapping = {'%06d' % i: {'name': '종목%d' % i, 'market': 'KOSPI' if i < 360 else 'KOSDAQ', 'industry': SECTORS[i % 6]} for i in range(720)}
    week, archives = wa.monday(START), {}
    moves = {'KOSPI': (1.0, kospi), 'KOSDAQ': (1.0, -1.0), 'USDKRW': (.7, fx), 'SOX': (2.0, sox), 'SP500_INDEX': (1.0, 1.8),
             'NASDAQ_INDEX': (1.0, 1.2), 'WTI': (3.0, -.4), 'GOLD': (1.5, -.8), 'US10Y': (2.0, .5)}
    for symbol, (usual, final) in moves.items():
        rows, value = {}, 1000.0
        for back in range(200, -1, -1):
            day = week - timedelta(weeks=back) + timedelta(days=3)
            value *= 1 + (final if back == 0 else usual * (1 if (back // 2 + back) % 2 else -1)) / 100
            rows[day] = value
        archives[symbol] = rows
    conn = sqlite3.connect(':memory:')
    conn.executescript('CREATE TABLE future_chart(symbol,date,close);CREATE TABLE daily_prices(code,date,close,volume);'
                       'CREATE TABLE investor_trend_daily(date,market,ind_amt,frgn_amt,orgn_amt);'
                       'CREATE TABLE investor_flow_daily(code,date,foreign_net,inst_net,close);')
    before, caps = '2026-12-18', {}
    for i, code in enumerate(mapping):
        change = stock(i)
        conn.execute('INSERT INTO daily_prices VALUES(?,?,?,?)', (code, before, 10000, 5))
        if daily or i % 2:
            conn.execute('INSERT INTO daily_prices VALUES(?,?,?,?)', (code, LAST.isoformat(), 10000 * (1 + change / 100), 5))
        conn.execute('INSERT INTO investor_flow_daily VALUES(?,?,?,?,?)', (code, LAST.isoformat(), -1000 if i % 6 == 1 else 10, 5, 10000))
        caps[code] = (sizes(i) if sizes else 100) * (1 + change / 100)
    for back in range(3):
        day = (LAST - timedelta(weeks=back)).isoformat()
        conn.execute('INSERT INTO investor_trend_daily VALUES(?,?,?,?,?)', (day, 'KOSPI', 0, foreign, -foreign))
    return conn, archives, mapping, {c: v for c, v in caps.items() if mapping[c]['market'] == 'KOSPI'}


def run(caps=True, **options):
    conn, archives, mapping, values = fixture(**options)
    return wa.build(conn, START, END, LAST, LAST, values if caps else None, archives, mapping)


def card(result, key):
    return next(c for c in result['cards'] if c['key'] == key)


class WeeklyAnalysisTests(unittest.TestCase):
    def test_up_week_answers_so_what(self):
        result = run(kospi=1.5)
        self.assertEqual(result['status'], 'ok')
        self.assertTrue(result['complete'])
        self.assertEqual([c['key'] for c in result['cards']][:5], ['index', 'flow', 'drivers', 'fx', 'us'])
        self.assertIn('올랐습니다. 내 종목도', card(result, 'index')['question'])
        self.assertIn('대체로 같이 올랐', card(result, 'index')['answer'])
        self.assertIn('외국인 없이 오른 주', card(result, 'flow')['meaning'])
        self.assertIn('3주째 팔고', card(result, 'flow')['answer'])
        self.assertIn('반도체', card(result, 'flow')['note'])
        self.assertIn('이번 주는 아니었습니다', card(result, 'fx')['answer'])  # 달러 하락인데 외국인 매도
        self.assertIn('반도체만 4.0% 내렸', card(result, 'us')['question'])

    def test_down_week_changes_direction_everywhere(self):
        result = run(kospi=-1.5, stock=lambda i: -1.5, foreign=100, fx=.9)
        self.assertIn('내 종목만 빠진 걸까요', card(result, 'index')['question'])
        self.assertEqual(result['title'], '대부분 함께 내린 주')
        self.assertIn('내렸나요', card(result, 'drivers')['question'])
        self.assertIn('외국인은 샀습니다', card(result, 'flow')['meaning'])
        self.assertIn('올랐습니다', card(result, 'fx')['question'])
        self.assertIn('외국인 매수가 이어지나', result['watch'][0]['title'])

    def test_index_and_stocks_can_disagree(self):
        # 큰 종목 하나가 지수를 올리고 나머지는 내린 주
        result = run(kospi=1.5, stock=lambda i: 8.0 if i == 0 else -1.0, sizes=lambda i: 40000 if i == 0 else 100 if i < 360 else 1)
        self.assertEqual(result['title'], '지수만 오른 주')
        self.assertIn('내린 종목이 더 많았', card(result, 'index')['answer'])

    def test_contribution_is_dropped_when_it_does_not_match_the_index(self):
        result = run(kospi=6.0)  # 종목은 1.5%만 올랐으므로 합계가 지수와 맞지 않는다
        self.assertFalse(result['complete'])
        self.assertNotIn('포인트를', card(result, 'drivers')['answer'])
        self.assertEqual(card(result, 'drivers')['facts'], [])

    def test_incomplete_daily_prices_wait(self):
        self.assertEqual(run(daily=False), {'status': 'pending', 'reason': 'daily'})

    def test_missing_flow_is_omitted_not_zero(self):
        conn, archives, mapping, caps = fixture()
        conn.execute('DELETE FROM investor_trend_daily WHERE date=?', (LAST.isoformat(),))
        result = wa.build(conn, START, END, LAST, LAST, caps, archives, mapping)
        self.assertNotIn('flow', [c['key'] for c in result['cards']])
        self.assertFalse(result['complete'])

    def test_open_us_session_is_not_used(self):
        conn, archives, mapping, caps = fixture()
        archives['SOX'][LAST] *= 2  # 아직 끝나지 않은 24일 장의 값
        result = wa.build(conn, START, END, LAST, date(2026, 12, 23), caps, archives, mapping)
        self.assertNotIn('us', [c['key'] for c in result['cards']])

    def test_record_says_when_it_is_not_a_signal(self):
        weeks = [date(2024, 1, 1) + timedelta(weeks=i) for i in range(120)]
        kospi = {w: 1 if i % 2 else -1 for i, w in enumerate(weeks)}
        even = wa.next_week_record(kospi, weeks[:40], weeks[-1])
        self.assertFalse(even['signal'])
        self.assertIn('신호로 보기 어렵', wa.with_record({}, even, '비슷한 주')['record']['text'])
        self.assertTrue(wa.next_week_record(kospi, weeks[0:80:2], weeks[-1])['signal'])
        self.assertIsNone(wa.next_week_record(kospi, weeks[:10], weeks[-1]))

    def test_particles_and_units(self):
        self.assertEqual([wa.josa(w, '이가') for w in ('삼성전자', '기관', 'S&P 500', '금')], ['삼성전자가', '기관이', 'S&P 500이', '금이'])
        self.assertEqual([wa.won(v) for v in (-19529, 3570, 42)], ['2.0조원', '3,570억원', '42억원'])

    def test_result_is_saved_once_and_incomplete_is_not_saved(self):
        conn, archives, mapping, caps = fixture(kospi=1.5)
        calls = []

        def build(*args, **kwargs):
            calls.append(1)
            return {'status': 'ok', 'complete': len(calls) > 1}
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, 'a.json')
            with mock.patch.object(wa, 'SNAPSHOT_FILE', path), mock.patch.object(wa, 'build', build), \
                    mock.patch.object(wa.db_schema, 'DB_FILE', os.path.join(folder, 'x.db')), \
                    mock.patch.dict(wa._memory, {'key': None, 'until': 0, 'data': None}):
                sqlite3.connect(os.path.join(folder, 'x.db')).close()
                ask = lambda: wa.current(START, END, LAST, LAST, lambda codes: {})
                self.assertFalse(ask()['complete'])
                self.assertFalse(os.path.exists(path))
                ask()
                self.assertEqual(len(calls), 1)  # 다시 만들 시각 전에는 붙들고 있는다
                wa._memory['until'] = 0
                self.assertTrue(ask()['complete'])
                self.assertEqual(json.loads(Path(path).read_text(encoding='utf-8'))['key'], '2026-12-24/2026-12-24')
                wa._memory.update(key=None, until=0)
                ask()
                self.assertEqual(len(calls), 2)


if __name__ == '__main__':
    unittest.main()
