"""관리자 시스템 상태(system_health) 회귀 검사: 기준일 판정·가비지 집계·안전 정리 범위."""
import json
import os
import sqlite3
import sys
import tempfile
import time
import unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))
import system_health  # noqa: E402

KST = timezone(timedelta(hours=9))


def make_db(path):
    conn = sqlite3.connect(path)
    conn.executescript('''
      CREATE TABLE daily_prices (code TEXT, date TEXT, open REAL, high REAL, low REAL, close REAL, volume INTEGER, PRIMARY KEY(code,date));
      CREATE TABLE investor_flow_daily (code TEXT, date TEXT, close REAL, PRIMARY KEY(code,date));
      CREATE TABLE scan_hits (scan_date TEXT, scanner TEXT, code TEXT, name TEXT, created_at TEXT);
      CREATE TABLE fundamentals (code TEXT PRIMARY KEY, updated_at TEXT);
      CREATE TABLE chart_daily_prices (code TEXT, date TEXT, open REAL, high REAL, low REAL, close REAL, volume INTEGER);
      CREATE TABLE futures_flow_observations (session TEXT, observed_ts INTEGER);
    ''')
    rows = [('005930', '2026-11-26', 10, 11, 9, 10, 1), ('005930', '2026-11-27', 10, 11, 9, 10, 1),
            ('000660', '2026-12-30', 10, 11, 9, 10, 1),   # 미래 날짜
            ('000660', '2026-11-27', 10, 9, 11, 0, 1)]     # 0원 + 고가<저가
    conn.executemany('INSERT INTO daily_prices VALUES (?,?,?,?,?,?,?)', rows)
    conn.execute("INSERT INTO investor_flow_daily VALUES ('005930','20261126',10)")
    conn.execute("INSERT INTO scan_hits VALUES ('2026-11-27','x','005930','a','t')")
    conn.execute("INSERT INTO fundamentals VALUES ('005930','2026-11-20T21:30:00+09:00')")
    conn.commit()
    conn.close()


class SystemHealthTests(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.old_app = system_health.APP_DIR
        system_health.APP_DIR = self.dir.name
        self.addCleanup(lambda: setattr(system_health, 'APP_DIR', self.old_app))
        system_health._garbage_cache.update(at=0.0, data=None)
        self.db = os.path.join(self.dir.name, 'ohlc_snapshot.db')
        make_db(self.db)
        # 2026-11-28(토) 10:00 KST - 직전 거래일은 11/27(금)
        self.now = datetime(2026, 11, 28, 10, 0, tzinfo=KST)

    def test_expected_date_and_verdicts(self):
        friday_evening = datetime(2026, 11, 27, 23, 30, tzinfo=KST)
        self.assertEqual(system_health.expected_trading_date(friday_evening, 23 * 60), '2026-11-27')
        self.assertEqual(system_health.expected_trading_date(friday_evening.replace(hour=19), 23 * 60), '2026-11-26')
        self.assertEqual(system_health.expected_trading_date(self.now, 23 * 60), '2026-11-27')
        self.assertEqual(system_health._verdict_daily('2026-11-27', '2026-11-27'), '정상')
        self.assertEqual(system_health._verdict_daily('2026-11-26', '2026-11-27'), '지연')
        self.assertEqual(system_health._verdict_daily('2026-11-20', '2026-11-27'), '멈춤')
        self.assertEqual(system_health._verdict_daily(None, '2026-11-27'), '미확인')

    def test_inventory_reads_sources_without_writing(self):
        before = os.path.getmtime(self.db)
        data = system_health.inventory(db_file=self.db, now=self.now)
        rows = {row['id']: row for row in data['sources']}
        self.assertEqual(rows['daily_prices']['dataDate'], '2026-11-27')   # 대표 종목 기준
        self.assertEqual(rows['daily_prices']['state'], '정상')
        self.assertEqual(rows['investor_flow_daily']['dataDate'], '2026-11-26')  # 8자리 날짜도 해석
        self.assertEqual(rows['investor_flow_daily']['state'], '지연')
        self.assertEqual(rows['fundamentals']['state'], '정보')
        self.assertEqual(rows['investor_trend_daily']['state'], '미확인')      # 테이블 없음 → 미확인, 예외 없음
        self.assertEqual(rows['futures_flow']['state'], '장 마감')                # 토요일 장외는 경과시간으로 판정하지 않음
        self.assertFalse(data['krMarketActive'])
        self.assertEqual(os.path.getmtime(self.db), before)
        self.assertNotIn(self.dir.name, json.dumps(data, ensure_ascii=False))  # 경로를 내보내지 않는다

    def test_garbage_and_safe_cleanup(self):
        old = time.time() - 7200
        tmp = os.path.join(self.dir.name, '.daily_scan_cache.json.abc.tmp')
        fresh_tmp = os.path.join(self.dir.name, '.week52_cache.json.def.tmp')
        progress = os.path.join(self.dir.name, 'scan_progress_dailyscan.json')
        running_progress = os.path.join(self.dir.name, 'scan_progress_batch.json')
        keep = os.path.join(self.dir.name, 'daily_scan_cache.json')
        for path in (tmp, fresh_tmp, progress, running_progress, keep):
            with open(path, 'w') as stream:
                stream.write('{}')
        os.utime(tmp, (old, old))
        two_days = time.time() - 2 * 86400
        os.utime(progress, (two_days, two_days))
        os.utime(running_progress, (two_days, two_days))
        with open(os.path.join(self.dir.name, 'scheduled_jobs.json'), 'w') as stream:
            json.dump({'batch': {'state': 'running', 'startedAt': '2026-11-20T21:00:00+09:00'}}, stream)
        data = system_health.garbage(db_file=self.db, now=datetime.now(KST), force=True)
        found = {row['id']: row for row in data['findings']}
        self.assertEqual(found['tmp_files']['count'], 1)
        self.assertEqual(found['orphan_progress']['count'], 1)          # 실행 중인 batch 진행 파일은 제외
        self.assertEqual(found['stuck_jobs']['sample'], ['batch'])
        self.assertEqual(found['daily_prices_future']['count'], 1)
        self.assertEqual(found['daily_prices_bad_price']['count'], 1)
        self.assertEqual(found['daily_prices_high_low']['count'], 1)
        self.assertFalse(found['daily_prices_future']['cleanable'])
        result = system_health.cleanup(now=datetime.now(KST))
        self.assertEqual(sorted(result['removed']), sorted([os.path.basename(tmp), os.path.basename(progress)]))
        for path in (fresh_tmp, running_progress, keep, self.db):
            self.assertTrue(os.path.exists(path), path)
        conn = sqlite3.connect(self.db)
        self.assertEqual(conn.execute('SELECT COUNT(*) FROM daily_prices').fetchone()[0], 4)  # DB 행은 지우지 않는다
        conn.close()


if __name__ == '__main__':
    unittest.main()
