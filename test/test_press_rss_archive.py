import json
import sys
import tempfile
import unittest
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts/cloud-vm'))
import press_rss_archive as archive

NOW = datetime.fromisoformat('2026-12-19T10:00:00+09:00')


def feed(*items):
    body = ''.join('<item><title><![CDATA[%s]]></title><link>%s</link><pubDate>%s</pubDate></item>' % item for item in items)
    return '<?xml version="1.0"?><rss><channel>%s</channel></rss>' % body


class PressRssArchiveTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.db = str(Path(self.temp.name) / 'press.db')
        self.status = str(Path(self.temp.name) / 'status.json')

    def test_parse_handles_rfc822_and_colon_offsets_and_drops_incomplete_items(self):
        xml = feed(('A &amp; B 반도체', 'https://a.test/1', 'Sat, 19 Dec 2026 08:28:30 +0900'),
                   ('콜론 오프셋', 'https://a.test/2', 'Sat, 19 Dec 2026 08:28:30 +09:00')) + \
            '<item><title>no date</title><link>https://a.test/3</link></item><item><title>bad link</title><link>x</link><pubDate>Sat, 19 Dec 2026 08:00:00 +0900</pubDate></item>'
        rows = archive.parse_feed(xml)
        self.assertEqual([r[0] for r in rows], ['A & B 반도체', '콜론 오프셋'])
        self.assertEqual(rows[0][2].isoformat(), '2026-12-19T08:28:30+09:00')

    def test_store_dedupes_titles_per_source_and_skips_future_items(self):
        db = archive.connect(self.db)
        rows = archive.parse_feed(feed(('엔비디아 급등!', 'https://a.test/1', 'Sat, 19 Dec 2026 08:00:00 +0900'),
                                       ('엔비디아  급등', 'https://a.test/2', 'Sat, 19 Dec 2026 09:00:00 +0900'),
                                       ('미래 기사', 'https://a.test/3', 'Sun, 20 Dec 2026 09:00:00 +0900')))
        self.assertEqual(archive.store(db, '한국경제', '경제', rows, NOW), 1)
        self.assertEqual(archive.store(db, '한국경제', '경제', rows, NOW), 0)
        self.assertEqual(archive.store(db, '매일경제', '경제', rows, NOW), 1)  # 출처가 다르면 따로 저장
        db.close()

    def test_run_isolates_failed_feed_and_writes_status_without_filling_zero(self):
        calls = []

        def fetcher(url):
            calls.append(url)
            if 'mk.co.kr/rss/30100041' in url:
                raise OSError('boom')
            return feed(('기사 %d' % len(calls), 'https://a.test/%d' % len(calls), 'Sat, 19 Dec 2026 08:00:00 +0900'))

        status = archive.run(fetcher, self.db, self.status, sleep=lambda _s: None, now=NOW)
        self.assertEqual(len(calls), len(archive.FEEDS))
        failed = [f for f in status['feeds'] if not f['ok']]
        self.assertEqual(len(failed), 1)
        self.assertIn('OSError', failed[0]['error'])
        self.assertEqual(sum(f['added'] for f in status['feeds']), len(archive.FEEDS) - 1)
        self.assertEqual(json.loads(Path(self.status).read_text(encoding='utf-8'))['keepDays'], archive.KEEP_DAYS)

    def test_prune_removes_only_rows_older_than_keep_days(self):
        db = archive.connect(self.db)
        rows = archive.parse_feed(feed(('옛 기사', 'https://a.test/old', 'Mon, 10 Nov 2026 08:00:00 +0900'),
                                       ('새 기사', 'https://a.test/new', 'Fri, 18 Dec 2026 08:00:00 +0900')))
        archive.store(db, '한국경제', '경제', rows, NOW)
        self.assertEqual(archive.prune(db, NOW), 1)
        self.assertEqual([r[0] for r in db.execute('SELECT title FROM articles')], ['새 기사'])
        db.close()

    def test_report_counts_by_day_and_source(self):
        db = archive.connect(self.db)
        archive.store(db, '이데일리', '전체', archive.parse_feed(feed(('가', 'https://a.test/1', 'Fri, 18 Dec 2026 08:00:00 +0900'))), NOW)
        db.close()
        result = archive.report(self.db)
        self.assertEqual((result['total'], result['firstDay']), (1, '2026-12-18'))
        self.assertEqual(result['byDaySource'], [{'day': '2026-12-18', 'source': '이데일리', 'count': 1}])


if __name__ == '__main__':
    unittest.main()
