# -*- coding: utf-8 -*-
"""네이버 검색 API 한도(앱당 하루 5,000회·초당 20건, 20건씩, 최신순 폐지)."""
import json
import os
import sys
import tempfile
import unittest
import urllib.parse
from datetime import date
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))

import naver_news  # noqa: E402


class NaverLimitTests(unittest.TestCase):
    def setUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.calls = []
        for target, value in (('USAGE_DB', os.path.join(self.folder.name, 'u.db')), ('MIN_GAP_SEC', 0),
                              ('_kst_today', lambda: self.today)):
            patch = mock.patch.object(naver_news, target, value)
            patch.start()
            self.addCleanup(patch.stop)
        self.today = date(2026, 12, 25)
        patch = mock.patch.object(naver_news.urllib.request, 'urlopen', side_effect=self.respond)
        patch.start()
        self.addCleanup(patch.stop)

    def respond(self, req, timeout):
        query = {k: v[0] for k, v in urllib.parse.parse_qs(urllib.parse.urlsplit(req.full_url).query).items()}
        self.calls.append((query['sort'], int(query['display']), int(query['start'])))
        first = int(query['start'])
        items = [{'title': 't%d' % n, 'originallink': 'https://a/%d' % n,
                  'pubDate': 'Fri, %02d Dec 2026 09:00:00 +0900' % (1 + n % 28)}
                 for n in range(first, first + int(query['display']))]
        res = mock.MagicMock()
        res.__enter__.return_value.read.return_value = json.dumps({'items': items}).encode('utf-8')
        return res

    def search(self, **options):
        return naver_news.search_news('q', 'id', 'secret', **options)

    def test_large_request_is_split_and_never_passes_the_start_limit(self):
        self.assertEqual(50, len(self.search(display=50)))
        self.assertEqual([('date', 20, 1), ('date', 20, 21), ('date', 10, 41)], self.calls)
        self.assertEqual(200, len(self.search(display=500)))
        self.assertEqual(181, max(call[2] for call in self.calls))

    def test_date_order_is_kept_after_the_provider_drops_it(self):
        self.today = date(2027, 1, 25)
        found = [item['pubDate'] for item in self.search(display=20)]
        self.assertEqual('sim', self.calls[0][0])
        self.assertEqual(sorted(found, reverse=True), found)

    def test_daily_cap_blocks_the_call_and_resets_next_day(self):
        with mock.patch.object(naver_news, 'DAILY_CALL_CAP', 2):
            self.assertEqual(40, len(self.search(display=60)))
            self.assertEqual([], self.search())
            with self.assertRaises(naver_news.DailyLimitReached):
                self.search(raise_errors=True)
            self.assertEqual(2, len(self.calls))
            self.today = date(2026, 12, 26)
            self.assertEqual(10, len(self.search()))
        self.assertEqual([('2026-12-26', 1), ('2026-12-25', 2)], naver_news.calls_by_day())

    def test_visitor_calls_stop_at_their_own_share_and_leave_the_rest_for_batches(self):
        with mock.patch.object(naver_news, 'VISITOR_DAILY_CAP', 2), mock.patch.object(naver_news, 'DAILY_CALL_CAP', 4):
            self.assertEqual(40, len(self.search(display=60, visitor=True)))
            self.assertEqual([], self.search(visitor=True))
            self.assertEqual([('2026-12-25', 2)], naver_news.calls_by_day())
            self.assertEqual(40, len(self.search(display=60)))
            self.assertEqual([], self.search())
        self.assertEqual([('2026-12-25', 4)], naver_news.calls_by_day())
        self.assertEqual([('2026-12-25', 2)], naver_news.calls_by_day(visitor=True))

    def test_calls_are_spaced_under_the_per_second_limit(self):
        waits = []
        with mock.patch.object(naver_news, 'MIN_GAP_SEC', 0.11), \
                mock.patch.object(naver_news, '_next_call_at', [0.0]), \
                mock.patch.object(naver_news.time, 'monotonic', lambda: 100.0), \
                mock.patch.object(naver_news.time, 'sleep', waits.append):
            self.search(display=60)
        self.assertEqual([0.11, 0.22], [round(wait, 2) for wait in waits])


if __name__ == '__main__':
    unittest.main()
