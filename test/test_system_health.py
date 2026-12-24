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

    def test_collection_windows_per_source(self):
        # 2026-12-01: 장중 원천을 07:50~20:10 하나로 판정해 마감 뒤 '멈춤'으로 보이던 오탐을 막는다.
        conn = sqlite3.connect(self.db)
        conn.executescript('''
          CREATE TABLE future_prices (symbol TEXT PRIMARY KEY, updated_at TEXT);
          CREATE TABLE volume_power_observations (observed_ts INTEGER);
        ''')
        mon = lambda h, m=0: datetime(2026, 11, 30, h, m, tzinfo=KST)
        conn.execute('INSERT INTO futures_flow_observations VALUES (?,?)', ('2026-11-30', int(mon(15, 40).timestamp())))
        conn.execute('INSERT INTO volume_power_observations VALUES (?)', (int(mon(15, 30).timestamp()),))
        conn.executemany('INSERT INTO future_prices VALUES (?,?)', [
            ('KOSPI200_DAY', mon(15, 58).astimezone(timezone.utc).isoformat()),
            ('KOSPI200_NIGHT', mon(22, 58).astimezone(timezone.utc).isoformat()),
            ('KOSPI', mon(15, 39).astimezone(timezone.utc).isoformat())])
        conn.commit()
        conn.close()
        def states(now):
            return {row['id']: row['state'] for row in system_health.inventory(db_file=self.db, now=now)['sources']}
        evening = states(mon(17, 30))
        self.assertEqual(evening['futures_flow'], '장 마감')        # 15:45 이후는 판정하지 않는다(예전 '멈춤')
        self.assertEqual(evening['volume_power'], '장 마감')
        self.assertEqual(evening['future_prices_day'], '장 마감')
        self.assertEqual(evening['future_prices_night'], '장 마감')   # 야간장은 18:00부터
        self.assertEqual(evening['future_prices_index'], '장 마감')
        self.assertEqual(states(mon(16, 0))['future_prices_day'], '정상')    # 2026-12-01: 장중 1분 저장 → 5분 기준
        self.assertEqual(states(mon(16, 9))['future_prices_day'], '지연')
        self.assertEqual(states(mon(9, 3))['future_prices_day'], '장 마감')  # 지연 원본의 첫 값(09:05쯤) 전은 판정하지 않음
        self.assertEqual(states(mon(23, 0))['future_prices_night'], '정상')

        def night(at):
            conn = sqlite3.connect(self.db)
            conn.execute("UPDATE future_prices SET updated_at=? WHERE symbol='KOSPI200_NIGHT'", (at.astimezone(timezone.utc).isoformat(),))
            conn.commit()
            conn.close()
        night(mon(5, 59))
        self.assertEqual(states(mon(18, 5))['future_prices_night'], '대기')   # 첫 체결 전에는 직전 세션 값이 정상
        night(datetime(2026, 12, 1, 5, 0, tzinfo=KST))
        self.assertEqual(states(datetime(2026, 12, 1, 5, 50, tzinfo=KST))['future_prices_night'], '지연')  # 화 05:50 = 월요일 밤 세션, 50분 공백
        night(datetime(2026, 11, 27, 22, 0, tzinfo=KST))
        self.assertEqual(states(datetime(2026, 11, 29, 2, 0, tzinfo=KST))['future_prices_night'], '장 마감')  # 일요일 새벽
        self.assertEqual(states(datetime(2026, 11, 28, 2, 0, tzinfo=KST))['future_prices_night'], '멈춤')  # 토 새벽=금요일 밤 세션, 4시간 공백
        self.assertEqual(states(datetime(2026, 12, 1, 8, 50, tzinfo=KST))['futures_flow'], '대기')  # 08:45 창이 막 열림
        self.assertEqual(states(datetime(2026, 12, 1, 10, 0, tzinfo=KST))['futures_flow'], '멈춤')  # 장중인데 오늘 관측 없음 - 실제 이상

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


class SourceFallbackTests(unittest.TestCase):
    """주 원천 실패 → 네이버 예비 전환과 키움 뉴스 저장 상태가 화면 행에 드러나는지."""

    def test_fallback_is_reported(self):
        source_health = system_health.source_health
        self.addCleanup(source_health._state.clear)
        source_health._state.clear()
        row = lambda: source_health.rows(enabled=lambda module: True)[0]
        self.assertEqual(row()['state'], '정보')
        source_health.record('domestic_quotes', False)
        self.assertEqual(row()['state'], '주의')
        self.assertIn('네이버', row()['note'])
        source_health.record('domestic_quotes', True)
        self.assertEqual(row()['state'], '정상')
        self.assertEqual(source_health.rows(enabled=lambda module: False)[0]['state'], '의도적 비활성화')

    def test_kiwoom_news_status(self):
        with tempfile.TemporaryDirectory() as folder:
            old = system_health.APP_DIR
            system_health.APP_DIR = folder
            self.addCleanup(lambda: setattr(system_health, 'APP_DIR', old))
            now = datetime(2026, 12, 25, 12, 0, tzinfo=KST)
            self.assertEqual(system_health._kiwoom_news_row(now)['state'], '미확인')
            path = os.path.join(folder, 'kiwoom_news_status.json')
            for ok, finished, expected in ((True, '11:45', '정상'), (True, '09:00', '지연'), (False, '11:45', '오류')):
                with open(path, 'w', encoding='utf-8') as stream:
                    json.dump({'ok': ok, 'finishedAt': '2026-12-25T%s:00+09:00' % finished}, stream)
                self.assertEqual(system_health._kiwoom_news_row(now)['state'], expected)


if __name__ == '__main__':
    unittest.main()
