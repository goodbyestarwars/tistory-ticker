import csv
import gzip
import json
import os
import sys
import tempfile
import unittest
from datetime import datetime, timedelta
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))
import quiet_book_record as Q

RAW = {'stk_cd': '247540', 'cur_prc': '-94300', 'trde_qty': '1234567', 'trde_prica': '2242978', 'tot_sel_req': '572', 'tot_buy_req': '6018',
       'pri_sel_req': '3', 'pri_buy_req': '159', 'sel_bid': '-94200', 'buy_bid': '-94100', 'cntr_str': '116.59',
       'exp_cntr_pric': '', 'exp_cntr_qty': '0', 'bid_tm': '100059'}


class Clock:
    def __init__(self, *at):
        self.now = datetime(*at, tzinfo=Q.KST)

    def __call__(self):
        return self.now

    def sleep(self, seconds):
        self.now += timedelta(seconds=seconds)


class QuietBookRecordTest(unittest.TestCase):
    def test_row_keeps_totals_and_blanks_missing(self):
        self.assertEqual(Q.row(RAW, '100058'), ['100058', '247540', '94300', '1234567', '2242978', '572', '6018', '3', '159',
                                                '94200', '94100', '116.59', '', '0', '100059'])
        lost = Q.row({**RAW, 'tot_sel_req': '', 'cntr_str': None, 'bid_tm': ''}, '100058')
        self.assertEqual((lost[5], lost[11], lost[14]), ('', '', ''))         # 결측을 0으로 바꾸지 않는다
        self.assertEqual(Q.row({**RAW, 'tot_sel_req': '0'}, '1')[5], '0')     # 상한가처럼 실제 0은 남긴다
        self.assertIsNone(Q.row({**RAW, 'cur_prc': ''}, '1'))
        self.assertEqual(len(Q.row(RAW, '1')), len(Q.COLUMNS))

    def test_window(self):
        run = lambda *hms: Q.next_run(datetime(2026, 12, 28, *hms, tzinfo=Q.KST))
        self.assertEqual(run(8, 38, 0).strftime('%H%M%S'), '084040')
        self.assertEqual(run(10, 0, 39).strftime('%H%M%S'), '100040')
        self.assertEqual(run(10, 0, 41).strftime('%H%M%S'), '100140')
        self.assertEqual(run(15, 31, 40).strftime('%H%M%S'), '153140')
        self.assertIsNone(run(15, 31, 41))

    def day(self, answer, *start):
        clock = Clock(*start)
        with tempfile.TemporaryDirectory() as out:
            with open(os.path.join(out, 'universe.json'), 'w', encoding='utf-8') as stream:
                json.dump({'codes': ['%06d' % n for n in range(250)]}, stream)
            with mock.patch.object(Q.broker_quotes, '_token', return_value='t'), \
                    mock.patch.object(Q.kiwoom_client, 'call_tr', side_effect=answer) as call:
                code = Q.run(out, clock=clock, sleep=clock.sleep)
            path = os.path.join(out, 'book', clock.now.strftime('%Y%m%d') + '.csv.gz')
            rows = list(csv.reader(gzip.open(path, 'rt', encoding='utf-8'))) if os.path.exists(path) else []
            status = {}
            if os.path.exists(os.path.join(out, 'book_status.json')):
                with open(os.path.join(out, 'book_status.json'), encoding='utf-8') as stream:
                    status = json.load(stream)
        return code, call.call_count, rows, status

    @staticmethod
    def good(token, tr, path, body):
        return {'return_code': 0, 'atn_stk_infr': [{**RAW, 'stk_cd': c} for c in body['stk_cd'].split('|')]}

    def test_full_day_one_snapshot_per_minute(self):
        code, calls, rows, status = self.day(self.good, 2026, 12, 28, 8, 40, 0)
        minutes = [r[0][:4] for r in rows[1:]]
        self.assertEqual((code, rows[0], len(set(minutes))), (0, Q.COLUMNS, 412))      # 08:40~15:31
        self.assertEqual((calls, status['cycles'], status['rows'], status['missedBatches']), (412 * 3, 412, 412 * 250, 0))
        self.assertTrue(all(minutes.count(m) == 250 for m in ('0840', '1200', '1531')))
        self.assertIsNotNone(status['finishedAt'])

    def test_rate_limit_skips_batch_without_retry(self):
        n = [0]

        def answer(*args):
            n[0] += 1
            if n[0] == 2:
                return {'return_code': 5, 'return_msg': '허용된 요청 개수를 초과하였습니다'}
            if n[0] == 5:
                raise RuntimeError('ka10095 HTTP 500: x')
            return self.good(*args)
        code, calls, rows, status = self.day(answer, 2026, 12, 28, 15, 30, 0)
        self.assertEqual((code, calls, status['cycles'], status['missedBatches'], status['rateLimited']), (0, 6, 2, 2, 1))
        self.assertEqual(len(rows) - 1, 300)

    def test_dead_day_is_reported_and_holiday_is_skipped(self):
        code, _, rows, status = self.day(RuntimeError('x'), 2026, 12, 28, 15, 30, 0)
        self.assertEqual((code, rows, status['rows']), (1, [], 0))
        self.assertEqual(self.day(self.good, 2026, 12, 31, 8, 40, 0)[:2], (0, 0))      # 연말 휴장
        self.assertEqual(self.day(self.good, 2026, 12, 28, 16, 0, 0)[:2], (0, 0))      # 장이 끝난 뒤 켜지면 할 일 없음

    def test_no_order_path(self):
        with open(Q.__file__, encoding='utf-8') as stream:
            text = stream.read()
        for word in ('/ordr', 'kt10000', 'kt10001', 'order_guard'):
            self.assertNotIn(word, text)


if __name__ == '__main__':
    unittest.main()
