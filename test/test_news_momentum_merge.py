# -*- coding: utf-8 -*-
import os
import sys
import tempfile
import unittest
from datetime import date, timedelta
from unittest.mock import patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))

import kiwoom_news  # noqa: E402
import news_momentum  # noqa: E402
import news_momentum_scan as scan  # noqa: E402


def naver(title, day, link):
    return {'title': title, 'pubDate': day, 'link': link}


class MergeTest(unittest.TestCase):
    def test_stored_naver_and_kiwoom_are_counted_once_and_naver_link_wins(self):
        conn = news_momentum.get_conn(':memory:')
        news_momentum.create_schema(conn)
        today = date(2027, 1, 26)
        kiwoom = [naver('한빛소재 증설 발표', '2027-01-25', ''), naver('한빛소재 수주 계약', '2027-01-03', '')]
        with patch.object(kiwoom_news, 'items_for', return_value=kiwoom):
            news_momentum.merge_articles(conn, '000001', '한빛소재',
                                         [naver('한빛소재 증설 발표', '2027-01-25', 'https://a/1')], today)
            items = news_momentum.merge_articles(conn, '000001', '한빛소재', [], today)
        found = news_momentum.relevant_news('000001', '한빛소재', items, today)
        self.assertEqual(['https://a/1', ''], [item['link'] for item in found])
        news_momentum.prune_old_details(conn, today=today + timedelta(days=30))
        self.assertEqual(0, conn.execute('SELECT COUNT(*) FROM stock_articles').fetchone()[0])

    def test_old_articles_keep_facts_without_title_or_link(self):
        conn = news_momentum.get_conn(':memory:')
        news_momentum.create_schema(conn)
        today = date(2027, 1, 1)
        items = [naver('한빛소재 대규모 수주 계약', '2027-01-01', 'https://a/1'),
                 naver('한빛소재 수주 공급계약 체결', '2027-01-01', 'https://a/2')]
        later = today + timedelta(days=22)
        with patch.object(kiwoom_news, 'items_for', return_value=[naver(items[0]['title'], '2027-01-01', '')]):
            before = news_momentum.extract_topics('000001', '한빛소재', news_momentum.merge_articles(
                conn, '000001', '한빛소재', items, today), today=today)
            merged = news_momentum.merge_articles(conn, '000001', '한빛소재', [], later)
        after = news_momentum.extract_topics('000001', '한빛소재', merged, today=later)
        self.assertEqual(['', ''], [r[0] for r in conn.execute('SELECT title FROM stock_articles')])
        self.assertFalse([r for r in conn.execute('SELECT link FROM stock_articles') if r[0].startswith('http')])
        self.assertTrue(before)
        self.assertEqual([t['daily_counts'] for t in before], [t['daily_counts'] for t in after])

    def test_kiwoom_items_match_by_code_or_name(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, 'k.db')
            conn = kiwoom_news.connect(path)
            with conn:
                for key, title, ad in (('a', '한빛소재 증설', 0), ('b', '소재주 강세', 0), ('c', '한빛소재 광고', 1),
                                       ('d', '무관 기사', 0)):
                    conn.execute('INSERT INTO news VALUES (?,?,?,?,?,?,?,?)',
                                 (key, '20261224', '0900', '1', 'p', 'c', title, ad))
                conn.execute("INSERT INTO news_code VALUES ('b','000001','20261224')")
            conn.close()
            rows = kiwoom_news.items_for('000001', ('한빛소재',), '2026-12-01', path=path)
        self.assertEqual({'한빛소재 증설', '소재주 강세'}, {row['title'] for row in rows})
        self.assertEqual('2026-12-24', rows[0]['pubDate'])

    def test_after_the_limit_pages_back_only_to_the_last_scan(self):
        calls = []

        def fake(query, cid, secret, display, sort, start, raise_errors):
            calls.append((display, start))
            day = 26 - (start - 1) // 20
            return [naver('t%d' % (start + i), '2027-01-%02d' % day, 'https://a/%d' % (start + i))
                    for i in range(20)]

        with patch.object(scan.naver_news, 'search_news', side_effect=fake):
            _, coverage = scan.fetch_news_backfill('x', 'a', 'b', date(2027, 1, 26), since=date(2027, 1, 25))
        self.assertEqual([(20, 1), (20, 21), (20, 41)], calls)
        self.assertTrue(coverage['backfillComplete'])


if __name__ == '__main__':
    unittest.main()
