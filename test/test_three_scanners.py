# -*- coding: utf-8 -*-
"""2026-12-23 3종 검색기: 업종 평균 계산과 매도 기준(고가 익절·저가 손절·최고가 추적) 회귀."""
import json
import os
import sqlite3
import sys
import tempfile
import types
import unittest
from datetime import date, timedelta
from unittest.mock import patch

try:
    import fcntl  # noqa: F401
except ImportError:  # Windows
    sys.modules['fcntl'] = types.ModuleType('fcntl')

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'scripts', 'cloud-vm'))
import exit_plan as E  # noqa: E402
import shape_scan as S  # noqa: E402


def B(*rows):
    return [dict(date='d%02d' % i, open=o, high=h, low=l, close=c) for i, (o, h, l, c) in enumerate(rows)]


class Exits(unittest.TestCase):
    def run_rule(self, key, *rows):
        r = E.simulate(B((100, 100, 100, 100), *rows), 0, E.THREE_RULES[key])
        return r['status'], r.get('reason'), round(r['ret'] + E.COST, 4), r['days']

    def test_take_profit_and_stop(self):
        self.assertEqual(self.run_rule('exit-sr1', (100, 121, 99, 110)), ('closed', 'takeProfit', .2, 1))
        self.assertEqual(self.run_rule('exit-sr1', (100, 121, 91, 110)), ('closed', 'stopLoss', -.08, 1))
        self.assertEqual(self.run_rule('exit-sr1', (100, 101, 99, 100), (85, 90, 80, 88)), ('closed', 'stopLoss', -.15, 2))
        self.assertEqual(self.run_rule('exit-sr1', *[(100, 105, 95, 103)] * 5), ('closed', 'maxHold', .03, 3))
        self.assertEqual(self.run_rule('exit-st1', *[(100, 105, 95, 103)] * 5)[0], 'open')

    def test_trailing_from_prior_high(self):
        # 첫날 고가 150 → 다음 봉부터 매도선 120. 같은 봉의 저가로는 팔지 않는다.
        self.assertEqual(self.run_rule('exit-fl1', (100, 150, 100, 140), (140, 145, 119, 125)), ('closed', 'trailStop', .2, 2))
        self.assertEqual(self.run_rule('exit-fl1', (100, 150, 100, 140), (110, 112, 105, 108)), ('closed', 'trailStop', .1, 2))
        self.assertEqual(self.run_rule('exit-fl1', (100, 105, 91, 95))[1:3], ('stopLoss', -.08))


class Sector(unittest.TestCase):
    def rows(self, last, close=10000.0, volume=1e6):
        r = [dict(date='x%02d' % i, close=close, volume=volume) for i in range(30)]
        r[-1] = dict(date='B', close=close * (1 + last), volume=volume)
        return r

    def test_mean_and_gates(self):
        t = {}
        S.add_sector_return(t, '은행', self.rows(-.1), 'B')
        S.add_sector_return(t, '은행', self.rows(-.2), 'B')
        S.add_sector_return(t, '은행', self.rows(-.5), 'other')          # 기준일이 다른 종목
        S.add_sector_return(t, '은행', self.rows(-.5, volume=10), 'B')    # 거래대금 부족
        S.add_sector_return(t, '은행', self.rows(-.5, close=900.0, volume=1e8), 'B')  # 1,000원 미만
        S.add_sector_return(t, None, self.rows(-.5), 'B')
        out = S.sector_returns(t)
        self.assertEqual(list(out), ['은행'])
        self.assertEqual(out['은행']['count'], 2)
        self.assertAlmostEqual(out['은행']['ret5Pct'], -15.0)



class Refresh(unittest.TestCase):
    def test_db_to_candidates(self):
        """저장 일봉(300봉) → 업종 평균 → 워커 → 세 메뉴 후보. 업종 평균에는 시총 미달 종목도 들어간다."""
        import datetime as dt
        import zoneinfo
        now = dt.datetime.now(zoneinfo.ZoneInfo('Asia/Seoul'))
        from market_calendar import is_kr_trading_day
        done = now if now.hour >= 20 else now - timedelta(days=1)
        while not is_kr_trading_day(done):
            done -= timedelta(days=1)
        basis = done.date()

        def rows(drop):
            out, p = [], 100000.0
            for i in range(300):
                c = 100000.0 * (1 + .01 * ((i % 7) - 3) / 3) if i < 295 else p * (1 + drop) ** .2
                out.append(dict(date=(basis - timedelta(days=299 - i)).isoformat(), open=p, high=max(p, c) * 1.01, low=min(p, c) * .99, close=c, volume=500000))
                p = c
            return out
        data = {'00%04d' % (i * 10): rows(-.45 if i == 1 else -.15) for i in range(1, 7)}
        data['009990'] = rows(-.15)

        class Conn:
            def execute(self, q, *a):
                return [(c,) for c in sorted(data)]

            def close(self):
                pass
        resc = types.ModuleType('rescan_patterns')
        resc.load_universe_metadata = lambda: ({c: '종목' + c for c in data}, set())
        resc.load_market_cap_cache = lambda: {c: (100 if c == '000060' else 4000) for c in data}
        resc.load_fundamentals_cache = lambda: {}
        wics = {c: {'industry': '반도체'} for c in data if c != '009990'}
        live = dict(dataDate=basis.isoformat(), generatedAt='x')
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, 'c.json')
            with open(path, 'w', encoding='utf-8') as f:
                json.dump(live, f)
            board = types.ModuleType('market_board')
            board.load_wics_map = lambda: wics
            flow = types.ModuleType('chart_flow_scan')
            flow.refresh = lambda: None
            with patch.dict(sys.modules, rescan_patterns=resc, market_board=board, chart_flow_scan=flow), \
                    patch.object(S.daily_scan_cache, 'OUTPUT_FILE', path), patch.object(S.daily_scan_cache, 'update', lambda fn: fn(live)), \
                    patch.object(S.db_schema, 'get_conn', lambda *a, **k: Conn()), patch.object(S.db_schema, 'load_daily_prices', lambda c, code: data[code]), \
                    patch.object(S.db_schema, 'load_investor_flow_daily', lambda *a, **k: []), patch.object(S, 'record_tracks', lambda *a, **k: None):
                snap = S.refresh()
        self.assertEqual({r['code'] for r in snap['groups']['sectorRebound']}, {'000010', '000020', '000030', '000040', '000050'})
        self.assertEqual([r['code'] for r in snap['groups']['sectorTurn']], ['000010'])
        self.assertEqual(snap['groups']['fanLeader'], [])
        self.assertEqual(snap['groups']['sectorRebound'][0]['patternDetail']['sectorRebound']['sectorCount'], 6)
        self.assertIs(snap['orderAuthorized'], False)
        for key, rule in (('sectorRebound', 'exit-sr1'), ('sectorTurn', 'exit-st1'), ('fanLeader', 'exit-fl1')):
            self.assertEqual(list(snap['exitTracking'][key]['rules']), [rule])
        self.assertIsNotNone(S.public_snapshot(snap, basis=basis.isoformat()))


class PaperRecords(unittest.TestCase):
    """2026-12-24 모의 기록: 화면 상한(60건)·추적 중 건너뛰기와 무관하게 신호를 모두 남기고, 매매 집계는 보유 중 재신호를 세지 않는다."""
    DAYS = ['2026-01-%02d' % d for d in range(1, 11)]

    def setUp(self):
        self.conn = sqlite3.connect(':memory:')
        self.addCleanup(self.conn.close)
        self.conn.execute('CREATE TABLE daily_prices(code,date,open,high,low,close,volume)')
        self.conn.executemany('INSERT INTO daily_prices VALUES (?,?,?,?,?,?,?)',
                              [('%06d' % c, d, 100, 101, 99, 100, 1000) for c in range(70) for d in self.DAYS])

    def record(self, day, codes, **extra):
        rows = [dict(code='%06d' % c, name='x', price=100, patternDetail=dict(promotedEdge=True, edgeSignals=[dict(key='sectorRebound')])) for c in codes]
        snap = dict(dataDate=day, strategyVersion='chart-first-v2', groups={'sectorRebound': rows[:60]}, **extra)
        if not extra:
            snap['paper'] = {'sectorRebound': rows}
        return S.record_tracks(snap, self.conn)['pattern:edge:sectorRebound']

    def test_all_signals_and_repeat_days(self):
        self.assertEqual(self.record(self.DAYS[0], range(70)), 70)
        self.assertEqual(self.record(self.DAYS[0], range(70)), 0)      # 같은 날 재실행
        self.assertEqual(self.record(self.DAYS[1], range(70)), 70)     # 추적 중 재신호도 기록
        self.assertEqual(self.record(self.DAYS[4], range(5)), 5)       # 3일 매매가 끝난 뒤 재신호
        t = E.track_summary(self.conn, 'pattern:edge:sectorRebound', rules={'exit-sr1': E.THREE_RULES['exit-sr1']}, current='exit-sr1')
        self.assertEqual((t['signals'], t['rules']['exit-sr1']['closed'], t['rules']['exit-sr1']['open']), (145, 75, 0))

    def test_old_worker_output_keeps_previous_path(self):
        self.assertEqual(self.record(self.DAYS[0], range(70), paper=None), 60)
        self.assertEqual(self.record(self.DAYS[1], range(70), paper=None), 0)

    def test_other_scanners_still_skip_open_tracks(self):
        import pattern_tracker as P
        row = [dict(code='000001', name='x', price=100)]
        self.assertEqual([P.record_new(self.conn, d, 'pattern:edge:maRebreak', row) for d in self.DAYS[:2]], [1, 0])


if __name__ == '__main__':
    unittest.main()
