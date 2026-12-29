"""서버 현황 보고: 토큰 거부, 허용 필드만 저장, 판정."""
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))
import server_report  # noqa: E402

REPORT = {'at': 1000, 'diskTotal': 100, 'diskFree': 50, 'memTotal': 100, 'memAvailable': 50,
          'failedUnits': [], 'secret': 'x', 'folders': [{'path': '/tmp', 'bytes': 1, 'extra': 'x'}]}


class ServerReportTests(unittest.TestCase):
    def test_token(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, 'token')
            self.assertFalse(server_report.token_ok('a' * 40, path))
            with open(path, 'w') as stream:
                stream.write('a' * 40)
            self.assertTrue(server_report.token_ok('a' * 40, path))
            self.assertFalse(server_report.token_ok('b' * 40, path))

    def test_save_and_judge(self):
        with tempfile.TemporaryDirectory() as folder:
            server_report.save('google-mcp', REPORT, folder, now=1000)
            with self.assertRaises(ValueError):
                server_report.save('other', REPORT, folder)
            rows = {r['id']: r for r in server_report.snapshot(folder, now=1100, local=REPORT)['servers']}
            self.assertEqual(rows['google-mcp']['state'], '정상')
            self.assertNotIn('secret', rows['google-mcp']['report'])
            self.assertNotIn('extra', rows['google-mcp']['report']['folders'][0])
            self.assertEqual(rows['google-gcp']['state'], '미확인')
        self.assertEqual(server_report.judge(dict(REPORT, receivedAt=0), 20000)[0], '멈춤')
        self.assertEqual(server_report.judge(dict(REPORT, failedUnits=['a.service']), 1100)[0], '오류')

    def test_one_off_failure_is_not_an_error(self):
        one_off = ['run-u36904.service', 'run-p12-i34.service', 'run-r' + 'a' * 32 + '.service']
        state, notes = server_report.judge(dict(REPORT, failedUnits=one_off), 1100)
        self.assertEqual((state, notes), ('정상', ['참고: 일회성 작업 실패 3건']))
        self.assertEqual(server_report.judge(dict(REPORT, failedUnits=one_off, rebootRequired=True), 1100)[0], '주의')
        state, notes = server_report.judge(dict(REPORT, failedUnits=one_off + ['kiwoom-api.service']), 1100)
        self.assertEqual((state, notes[0]), ('오류', '실패한 서비스: kiwoom-api.service'))
        self.assertEqual(server_report.judge(dict(REPORT, failedUnits=['run-upload.service']), 1100)[0], '오류')


if __name__ == '__main__':
    unittest.main()
