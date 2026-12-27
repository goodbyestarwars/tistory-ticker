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

    def test_holiday_skip_keeps_previous_start_but_is_not_slow(self):
        # 운영 2026-12-26(토): 12-24 실행의 startedAt이 남은 채 휴장으로 건너뛰어 48시간 실행 '지연'으로 보였다.
        def units(result):
            return {
                'kiwoom-dailyscan.service': {'Result': result, 'ExecMainStartTimestamp': 'Sat 2026-12-26 20:10:08 KST',
                                             'ExecMainExitTimestamp': 'Sat 2026-12-26 20:10:08 KST'},
                'kiwoom-dailyscan.timer': {'ActiveState': 'active', 'NextElapseUSecRealtime': 'Sun 2026-12-27 20:10:00 KST'},
            }
        now = datetime(2026, 12, 27, 2, 0, tzinfo=timezone(timedelta(hours=9)))

        def job(state, result='success', at=now):
            row = {'state': state, 'startedAt': '2026-12-24T20:10:14+09:00', 'finishedAt': '2026-12-26T20:10:08+09:00', 'waitSec': 30000.0}
            with tempfile.TemporaryDirectory() as directory:
                with open(os.path.join(directory, 'scheduled_jobs.json'), 'w', encoding='utf-8') as stream:
                    json.dump({'dailyscan': row}, stream)
                data = schedule_health.collect(directory, at, units(result))
            return {item['id']: item for item in data['jobs']}['dailyscan']

        for state in ('holiday', 'outside_window'):
            self.assertEqual((job(state)['state'], job(state)['runSec'], job(state)['waitSec']), ('정상', None, None))
        self.assertEqual(job('success')['state'], '지연')  # 실제로 오래 돈 실행은 그대로 지연
        self.assertEqual(job('holiday', 'exit-code')['state'], '오류')
        self.assertEqual(job('holiday', at=now + timedelta(days=2))['state'], '멈춤')

    def test_all_day_recorder_is_normal_while_running(self):
        def state(service):
            data = schedule_health.collect(tempfile.gettempdir(), datetime(2026, 12, 28, 11, 0, tzinfo=timezone(timedelta(hours=9))),
                                           {'kiwoom-quietbook.service': service, 'kiwoom-quietbook.timer': {'ActiveState': 'active'}})
            return {item['id']: item['state'] for item in data['jobs']}['quietbook']
        self.assertEqual(state({'ActiveState': 'active', 'Result': 'success'}), '정상')
        self.assertEqual(state({'ActiveState': 'inactive', 'Result': 'success'}), '미확인')   # 아직 한 번도 안 돈 상태
        self.assertEqual(state({'ActiveState': 'failed', 'Result': 'exit-code'}), '오류')

    def test_every_installed_timer_is_watched(self):
        # 2026-12-27: 키움 뉴스 저장 타이머가 점검 목록에서 빠져 멈춰도 화면에 보이지 않았다.
        folder = os.path.dirname(schedule_health.__file__)
        names = {name[len('setup_'):-len('_timer.sh')] for name in os.listdir(folder)
                 if name.startswith('setup_') and name.endswith('_timer.sh')}
        self.assertIn('kiwoomnews', names)
        self.assertEqual(names - {key for key, _ in schedule_health.JOBS}, set())


if __name__ == '__main__':
    unittest.main()
