import json
import os
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))
import schedule_health


class ScheduleHealthTests(unittest.TestCase):
    def test_timer_outcome_and_stale_backup(self):
        with tempfile.TemporaryDirectory() as directory:
            marker = os.path.join(directory, '.off_hours_maintenance_last_run_date')
            with open(marker, 'w', encoding='ascii') as stream:
                stream.write('2026-09-27\n')
            units = {
                'kiwoom-dailyscan.service': {
                    'Result': 'success', 'ExecMainStartTimestamp': 'Mon 2026-10-19 11:10:05 UTC',
                    'ExecMainExitTimestamp': 'Mon 2026-10-19 14:41:36 UTC'},
                'kiwoom-dailyscan.timer': {
                    'ActiveState': 'active', 'NextElapseUSecRealtime': 'Tue 2026-10-20 11:10:00 UTC'},
                'kiwoom-etfstrategyscan.service': {'Result': 'exit-code'},
                'kiwoom-etfstrategyscan.timer': {'ActiveState': 'active'},
                'kiwoom-swingmonitor.timer': {'ActiveState': 'inactive'},
            }
            data = schedule_health.collect(directory, datetime(2026, 10, 20, 7, 0, tzinfo=timezone(timedelta(hours=9))), units)
            jobs = {row['id']: row for row in data['jobs']}
            self.assertEqual(jobs['dailyscan']['state'], '지연')
            self.assertEqual(jobs['dailyscan']['elapsedSec'], 12691)
            self.assertEqual(jobs['dailyscan']['nextRunAt'], '2026-10-20T20:10:00+09:00')
            self.assertEqual(jobs['etfstrategyscan']['state'], '오류')
            self.assertEqual(jobs['swingmonitor']['state'], '의도적 비활성화')
            self.assertEqual(jobs['maintenance']['state'], '오류')

    def test_kst_and_offset_timestamps_from_vm_timezone(self):
        # 2026-12-01 운영: VM 시간대가 KST라 systemctl show가 'KST'로 찍었고, UTC만 읽어 전부 '미확인'이었다.
        self.assertEqual(schedule_health._kst_stamp('Mon 2026-11-30 20:10:04 KST'), '2026-11-30T20:10:04+09:00')
        self.assertEqual(schedule_health._kst_stamp('Mon 2026-11-30 11:10:04 UTC'), '2026-11-30T20:10:04+09:00')
        self.assertEqual(schedule_health._kst_stamp('Mon 2026-11-30 20:10:04 +09'), '2026-11-30T20:10:04+09:00')
        self.assertIsNone(schedule_health._kst_stamp('n/a'))
        units = {
            'kiwoom-dailyscan.service': {'Result': 'success', 'ExecMainStartTimestamp': 'Mon 2026-11-30 20:10:04 KST',
                                         'ExecMainExitTimestamp': 'Mon 2026-11-30 20:40:00 KST'},
            'kiwoom-dailyscan.timer': {'ActiveState': 'active', 'NextElapseUSecRealtime': 'Tue 2026-12-01 20:10:00 KST'},
        }
        with tempfile.TemporaryDirectory() as directory:
            data = schedule_health.collect(directory, datetime(2026, 12, 1, 4, 17, tzinfo=timezone(timedelta(hours=9))), units)
        job = {row['id']: row for row in data['jobs']}['dailyscan']
        self.assertEqual(job['state'], '정상')
        self.assertEqual(job['lastSuccessAt'], '2026-11-30T20:40:00+09:00')
        self.assertEqual(job['nextRunAt'], '2026-12-01T20:10:00+09:00')

    def test_serial_lock_wait_is_not_slowness(self):
        # 운영 2026-11-30: ETF 일별은 20:30 시작 → 21:44:58까지 잠금 대기 → 3초 실행. 예전에는 75분 소요로 '지연'.
        units = {
            'kiwoom-etfstrategyscan.service': {'Result': 'success', 'ExecMainStartTimestamp': 'Mon 2026-11-30 20:30:00 KST',
                                               'ExecMainExitTimestamp': 'Mon 2026-11-30 21:45:01 KST'},
            'kiwoom-etfstrategyscan.timer': {'ActiveState': 'active', 'NextElapseUSecRealtime': 'Tue 2026-12-01 20:30:00 KST'},
            'kiwoom-batch.service': {'Result': 'success', 'ExecMainStartTimestamp': 'Mon 2026-11-30 21:00:00 KST',
                                     'ExecMainExitTimestamp': 'Tue 2026-12-01 05:00:00 KST'},
            'kiwoom-batch.timer': {'ActiveState': 'active', 'NextElapseUSecRealtime': 'Tue 2026-12-01 21:00:00 KST'},
        }
        jobs_file = {
            'etfstrategyscan': {'state': 'success', 'queuedAt': '2026-11-30T20:30:00+09:00', 'startedAt': '2026-11-30T21:44:58+09:00',
                                'finishedAt': '2026-11-30T21:45:01+09:00', 'waitSec': 4498.0},
            # 대기가 계약 maxWait(6시간)를 넘으면 실행이 짧아도 지연이다.
            'batch': {'state': 'success', 'queuedAt': '2026-11-30T21:00:00+09:00', 'startedAt': '2026-12-01T04:30:00+09:00',
                      'finishedAt': '2026-12-01T05:00:00+09:00', 'waitSec': 27000.0},
        }
        with tempfile.TemporaryDirectory() as directory:
            with open(os.path.join(directory, 'scheduled_jobs.json'), 'w', encoding='utf-8') as stream:
                json.dump(jobs_file, stream)
            data = schedule_health.collect(directory, datetime(2026, 12, 1, 6, 20, tzinfo=timezone(timedelta(hours=9))), units)
        jobs = {row['id']: row for row in data['jobs']}
        self.assertEqual(jobs['etfstrategyscan']['state'], '정상')
        self.assertEqual((jobs['etfstrategyscan']['runSec'], jobs['etfstrategyscan']['waitSec'], jobs['etfstrategyscan']['elapsedSec']), (3, 4498, 4501))
        self.assertEqual(jobs['batch']['state'], '지연')


if __name__ == '__main__':
    unittest.main()
