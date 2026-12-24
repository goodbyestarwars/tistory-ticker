# -*- coding: utf-8 -*-
import os
import sys
import unittest
from datetime import datetime

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))

import kiwoom_news  # noqa: E402
import market_clock  # noqa: E402


def row(date, time, title, codes=''):
    return {'ssil': date, 'ctim': time, 'nwck': time, 'nwgbcd': '6', 'nwissr': '연합뉴스',
            'nwobj': title, 'stk_cd': codes, 'nwadgb': ''}


def fake_pages(feed, calls):
    """feed: 날짜별 쪽 목록. call_tr_pages처럼 stop이 참이면 멈춘다."""
    def pages_fn(token, api_id, path, body, max_pages, gap_sec, stop):
        out = []
        for rows in feed.get(body['ssil'], [[]])[:max_pages]:
            out.append({'return_code': 0, 'result_list': rows})
            calls.append(body['ssil'])
            if stop(out[-1]):
                break
        return out
    return pages_fn


class KiwoomNewsTest(unittest.TestCase):
    def setUp(self):
        self.conn = kiwoom_news.connect(':memory:')

    def collect(self, feed, date='20261224', today='20261224', calls=None, **options):
        return kiwoom_news.collect_day(self.conn, 't', date, today, 'now',
                                       pages_fn=fake_pages(feed, [] if calls is None else calls), **options)

    def test_multiple_codes_are_stored_separately(self):
        self.collect({'20261224': [[row('20261224', '0900', 'a', '005930/000660')]]})
        codes = sorted(r[0] for r in self.conn.execute('SELECT code FROM news_code'))
        self.assertEqual(['000660', '005930'], codes)

    def test_incremental_run_stops_at_a_known_page(self):
        old = [[row('20261224', '0900', 'a')], [row('20261224', '0800', 'b')]]
        self.collect({'20261224': old})
        calls = []
        total = self.collect({'20261224': [[row('20261224', '1000', 'c')]] + old}, calls=calls)
        self.assertEqual(3, total)
        self.assertEqual(2, len(calls))

    def test_ended_day_is_read_in_full_once_and_marked_final(self):
        feed = {'20261223': [[row('20261223', '2300', 'a')], [row('20261223', '0100', 'b')],
                             [row('20261222', '2359', 'older')]]}
        self.assertEqual(2, self.collect(feed, date='20261223'))
        self.assertEqual((1, 1), self.conn.execute('SELECT complete, final FROM day').fetchone())

    def test_page_limit_leaves_the_day_incomplete(self):
        feed = {'20261224': [[row('20261224', '0900', 'a')], [row('20261224', '0800', 'b')]]}
        self.collect(feed, max_pages=1)
        self.assertEqual((0, 0), self.conn.execute('SELECT complete, final FROM day').fetchone())

    def test_error_response_stores_nothing(self):
        def broken(*args, **kwargs):
            return [{'return_code': 0, 'result_list': [row('20261224', '0900', 'a')]},
                    {'return_code': 3, 'return_msg': 'token'}]
        with self.assertRaises(RuntimeError):
            kiwoom_news.collect_day(self.conn, 't', '20261224', '20261224', 'now', pages_fn=broken)
        self.assertEqual(0, self.conn.execute('SELECT COUNT(*) FROM news').fetchone()[0])

    def test_past_days_are_filled_only_off_hours(self):
        session = datetime(2026, 12, 23, 10, 0, tzinfo=market_clock.KST)
        night = datetime(2026, 12, 23, 21, 0, tzinfo=market_clock.KST)
        for now, expected in ((session, 1), (night, 1 + kiwoom_news.BACKFILL_DAYS)):
            conn = kiwoom_news.connect(':memory:')
            done = kiwoom_news.run(conn, now, lambda: 't', pages_fn=fake_pages({}, []))
            self.assertEqual(expected, len(done))


if __name__ == '__main__':
    unittest.main()
