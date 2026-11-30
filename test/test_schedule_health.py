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


if __name__ == '__main__':
    unittest.main()
