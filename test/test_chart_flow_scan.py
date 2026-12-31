"""Observation cache integration: real Node engine + temporary read-only DB."""
import copy
import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest
from unittest.mock import patch
from datetime import datetime, timedelta, timezone

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts' / 'cloud-vm'))
import chart_flow_scan as scan
import daily_scan_cache
import rescan_patterns


class ChartFlowScanTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.db, self.cache = root / 'prices.db', root / 'cache.json'
        now = datetime.now(timezone(timedelta(hours=9)))
        completed = now if now.hour >= 20 else now - timedelta(days=1)
        while not scan.is_kr_trading_day(completed):
            completed -= timedelta(days=1)
        self.basis = completed.date().isoformat()
        c = sqlite3.connect(self.db)
        c.execute('CREATE TABLE daily_prices(code TEXT,date TEXT,open REAL,high REAL,low REAL,close REAL,volume REAL)')
        start = completed.date() - timedelta(days=239)
        for code in ('000001', '000002'):
            for i in range(240):
                price = 100 + i
                date = (start + timedelta(days=i)).isoformat()
                if code == '000002' and i == 239:
                    continue
                c.execute('INSERT INTO daily_prices VALUES (?,?,?,?,?,?,?)', (code,date,price,price+1,price-1,price,1000))
        c.commit();c.close()
        self.original = dict(dataDate=self.basis, generatedAt='fixed', unrelated={'keep': 1},
                             swingScan=dict(modelVersion='swing-4w-v5', candidates=[{'code':'legacy'}],
                                            regimeCounts={'upturn':10}, eventCounts={'none':20},
                                            flowGroups={'upturn':[{'code':'000001','name':'old','risk':{'state':'주의'}}]}))
        self.cache.write_text(json.dumps(self.original), encoding='utf-8')
        self.patches = [patch.object(scan.db_schema,'DB_FILE',str(self.db)),
                        patch.object(daily_scan_cache,'OUTPUT_FILE',str(self.cache)),
                        patch.object(daily_scan_cache,'_LOCK_FILE',str(self.cache)+'.lock'),
                        patch.object(rescan_patterns,'load_universe_metadata',return_value=({'000001':'시험기업'}, set()))]
        for p in self.patches:p.start()

    def tearDown(self):
        for p in reversed(self.patches):p.stop()
        self.tmp.cleanup()

    def test_ma224_touch_and_cloud_position(self):
        def bars(last_close, last_high, count=225):
            rows = [dict(open=100, high=101, low=99, close=100) for _ in range(count - 2)]
            return rows + [dict(open=90, high=91, low=89, close=90), dict(open=90, high=last_high, low=89, close=last_close)]
        self.assertEqual(scan.ma224_touch(bars(95, 101)), 'below')
        self.assertEqual(scan.ma224_touch(bars(105, 106)), 'above')
        self.assertEqual(scan.ma224_touch(bars(95, 98)), 'none')
        over = bars(105, 106); over[-2]['close'] = 110
        self.assertEqual(scan.ma224_touch(over), 'none')
        self.assertIsNone(scan.ma224_touch(bars(95, 101, 224)))
        rows = [dict(high=100 + i % 9, low=90 - i % 7, close=95) for i in range(100)]
        cloud = scan.pattern_detect.ichimoku_cloud_at(rows, 99)
        for close, want in ((cloud['top'] + 1, 'above'), (cloud['bottom'] - 1, 'below'), (cloud['top'], 'in')):
            rows[-1]['close'] = close
            self.assertEqual(scan.cloud_position(rows), want)
        self.assertIsNone(scan.cloud_position(rows[:60]))

    def test_view_filters_split_and_never_guess(self):
        def bars(closes, spread=1):
            return [dict(date='d%03d' % i, open=c, high=c + spread, low=c - spread, close=c, volume=1) for i, c in enumerate(closes)]
        flat = [100] * 249
        for last, want in ((100, 'near'), (101.5, 'near'), (103, 'far'), (110, 'over'), (95, 'below')):
            self.assertEqual(scan.chase_position(bars(flat + [last])), want, last)
        self.assertIsNone(scan.chase_position(bars([100] * 19)))
        self.assertIsNone(scan.chase_position(bars([100] * 20, 0)))
        self.assertEqual(scan.year_position(bars([200] + [100] * 248 + [185])), 'high')
        self.assertEqual(scan.year_position(bars([200] + [100] * 248 + [150])), 'mid')
        self.assertEqual(scan.year_position(bars([200] + [100] * 248 + [110])), 'low')
        self.assertIsNone(scan.year_position(bars(flat)))
        day = lambda c: scan.close_position([dict(high=110, low=100, close=c)])
        self.assertEqual([day(107), day(105), day(103)], ['upper', 'mid', 'lower'])
        self.assertIsNone(scan.close_position([dict(high=100, low=100, close=100)]))
        changes = {'d001': ('d000', -.1), 'd002': ('d001', -.1), 'd003': ('d002', -.1), 'd004': ('d003', .5)}
        fall = lambda pct: bars([100 * (1 - pct) ** i for i in range(4)] + [1])
        self.assertEqual([scan.index_hold(fall(p), changes) for p in (.05, .1, .2)], ['held', 'same', 'weak'])
        self.assertIsNone(scan.index_hold(fall(.1), {}))
        self.assertIsNone(scan.index_hold(fall(.1)[1:], changes))
        daily = bars([100] * 5)
        flow = lambda f, i: [dict(date=r['date'], foreign_net=f, inst_net=i) for r in daily[::-1]]
        self.assertEqual([scan.flow_buyers(flow(*x), daily) for x in ((1, 1), (1, -1), (-1, 1), (0, -1))], ['both', 'foreign', 'inst', 'none'])
        self.assertIsNone(scan.flow_buyers(flow(None, 1), daily))
        self.assertIsNone(scan.flow_buyers(flow(1, 1)[1:], daily))
        rows = [dict(date='2026-01-%02d' % d, close=100 + d) for d in range(1, 23)]
        with patch.object(scan.index_daily_history, 'peek', return_value={'rows': rows}):
            self.assertEqual(len(scan.index_changes('KOSPI', '2026-01-22')), 20)
            self.assertEqual(scan.index_changes('KOSPI', '2026-01-23'), {})
        markets = scan.load_markets(ROOT)
        self.assertEqual((markets['005930'], markets['247540']), ('KOSPI', 'KOSDAQ'))

    def test_real_worker_cache_and_legacy_isolation(self):
        result = scan.refresh()
        after = json.loads(self.cache.read_text(encoding='utf-8'))
        self.assertEqual(result['counts']['uptrend'],1)
        self.assertEqual(result['coverage']['stale'],1)
        self.assertEqual(result['coverage']['assigned'],2)
        self.assertEqual(result['counts']['data_stale'],1)
        self.assertEqual(sum(result['counts'].values()),2)
        row = after['swingScan']['flowGroups']['uptrend'][0]
        self.assertEqual(row['name'],'시험기업')
        self.assertEqual(row['asOf'],self.basis)
        self.assertEqual(row['chartFlow']['key'],'uptrend')
        self.assertEqual(row['risk'],{'state':'주의'})
        self.assertEqual(row['midWave'],'상승 추세')
        self.assertEqual(row['maAlign'],'up224')
        self.assertEqual(row['ma224Touch'],'none')
        self.assertEqual(row['cloudPos'],'above')
        self.assertEqual((row['chasePos'],row['closePos'],row['yearPos'],row['flow5']),('over','mid',None,None))
        self.assertIsNone(after['swingScan']['flowGroups']['data_stale'][0]['maAlign'])
        for key in self.original:
            if key != 'swingScan':self.assertEqual(after[key],self.original[key])
        for key in ('modelVersion','candidates','regimeCounts','eventCounts'):
            self.assertEqual(after['swingScan'][key],self.original['swingScan'][key])

    def test_ma_align_reports_how_far_averages_line_up_and_never_guesses(self):
        align = lambda closes: scan.ma_align([{'close': c} for c in closes])
        self.assertEqual(align(range(100, 212)), 'up112')
        self.assertEqual(align(range(212, 100, -1)), 'down112')
        self.assertEqual(align(range(100, 324)), 'up224')
        self.assertEqual(align(range(324, 100, -1)), 'down224')
        self.assertEqual(align(range(100, 323)), 'up112')  # 223봉: 224일은 판정하지 않는다
        self.assertEqual(align([1000] * 112 + list(range(100, 212))), 'up112')
        self.assertEqual(align([1000] * 164 + list(range(100, 160))), 'up60')
        # 60일까지는 차례지만 112일선은 반대쪽인 종목
        self.assertEqual(align([1000] * 52 + list(range(100, 160))), 'up60')
        self.assertEqual(align([10] * 52 + list(range(160, 100, -1))), 'down60')
        self.assertEqual(align(range(100, 211)), 'up60')  # 111봉: 112일은 판정하지 않는다
        self.assertEqual(align([200] * 20 + [100] * 30 + [130] * 10), 'mixed')
        self.assertEqual(align([100] * 112), 'mixed')
        self.assertIsNone(align(range(160, 101, -1)))  # 59봉
        self.assertIsNone(align([None] + list(range(100, 211))))

    def test_big_labels_match_the_full_history(self):
        closes = [100 + (i % 37) * 3 + i * .2 for i in range(400)]
        labels = scan.big_labels([{'close': c} for c in closes], 'today')
        self.assertEqual(labels[0], 'today')
        self.assertEqual(len(labels), scan.SETTLE_LOOK + 1)
        for back in range(1, len(labels)):
            key = scan.swing_model._classify_wave_key(closes[:-back], 60, 120, long_period=224)
            self.assertEqual(labels[back], scan.swing_model.WAVE_LABELS[key])

    def test_etf_is_left_out_of_every_group(self):
        with patch.object(rescan_patterns,'load_universe_metadata',return_value=({'000001':'시험ETF'}, {'시험ETF'})):
            result=scan.refresh()
        self.assertEqual(result['coverage']['etfExcluded'],1)
        self.assertEqual(result['coverage']['universe'],1)
        self.assertEqual(sum(result['counts'].values()),1)

    def test_invalid_data_remains_visible_and_has_no_fake_quote(self):
        c=sqlite3.connect(self.db);c.execute('UPDATE daily_prices SET close=NULL WHERE code=? AND date=?',('000001',self.basis));c.commit();c.close()
        result=scan.refresh()
        after=json.loads(self.cache.read_text(encoding='utf-8'))
        self.assertEqual(result['counts']['data_error'],1)
        row=after['swingScan']['flowGroups']['data_error'][0]
        self.assertIsNone(row['price']);self.assertIsNone(row['changeRate'])
        self.assertEqual(result['coverage']['assigned'],2)

    def test_worker_failure_preserves_bytes(self):
        before = self.cache.read_bytes()
        with patch.object(scan.subprocess,'run',side_effect=RuntimeError('test')):
            with self.assertRaises(RuntimeError):scan.refresh()
        self.assertEqual(before,self.cache.read_bytes())

    def test_incomplete_worker_preserves_bytes(self):
        before = self.cache.read_bytes()
        with patch.object(scan.subprocess,'run') as worker:
            worker.return_value.stdout = '[]'
            with self.assertRaises(ValueError):scan.refresh()
        self.assertEqual(before,self.cache.read_bytes())

    def test_concurrent_daily_scan_is_not_overwritten(self):
        real = daily_scan_cache.update
        def concurrent(apply):
            latest = copy.deepcopy(self.original);latest['generatedAt']='newer'
            self.cache.write_text(json.dumps(latest),encoding='utf-8')
            return real(apply)
        with patch.object(daily_scan_cache,'update',side_effect=concurrent):
            with self.assertRaises(ValueError):scan.refresh()
        self.assertEqual(json.loads(self.cache.read_text())['generatedAt'],'newer')

    def test_old_basis_and_no_current_data_are_not_published(self):
        old = dict(self.original,dataDate='2000-01-01')
        self.cache.write_text(json.dumps(old),encoding='utf-8')
        before = self.cache.read_bytes()
        with self.assertRaises(ValueError):scan.refresh()
        self.assertEqual(before,self.cache.read_bytes())
        self.cache.write_text(json.dumps(self.original),encoding='utf-8')
        c=sqlite3.connect(self.db);c.execute('DELETE FROM daily_prices');c.commit();c.close()
        with self.assertRaises(ValueError):scan.refresh()


if __name__ == '__main__':unittest.main()
