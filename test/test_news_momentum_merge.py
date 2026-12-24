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

    def test_pages_on_only_while_unseen_stories_keep_coming(self):
        calls = []

        def fake(query, cid, secret, display, sort, start, raise_errors):
            calls.append((display, sort, start))
            return [naver('%s %d' % (query, start + i), '2027-01-26', 'https://a/%d' % (start + i)) for i in range(20)]

        with patch.object(scan.naver_news, 'search_news', side_effect=fake):
            for unseen, limit, pages, complete in (
                    ([2], 3, 1, True), ([20, 2], 3, 2, True), ([20, 20, 20], 3, 3, False), ([20], 1, 1, False)):
                del calls[:]
                _, coverage = scan.fetch_news_backfill('x', 'a', 'b', date(2027, 1, 26), max_pages=limit,
                                                       count_unseen=lambda page, left=iter(unseen): next(left))
                self.assertEqual([(20, 'sim', 1 + 20 * n) for n in range(pages)], calls)
                self.assertEqual((pages, complete), (coverage['newsApiCalls'], coverage['backfillComplete']))

    def test_unseen_counts_only_stories_missing_from_kiwoom_and_storage(self):
        conn = news_momentum.get_conn(':memory:')
        news_momentum.create_schema(conn)
        today = date(2027, 1, 26)
        news_momentum.merge_articles(conn, '000001', '한빛소재', [
            naver('한빛소재 베트남 공장 착공식 개최', '2027-01-25', 'https://a/1')], today, [])
        count = news_momentum.unseen_counter(conn, '000001', '한빛소재', [
            naver('한빛소재, 현대차에 배터리 부품 공급', '2027-01-25', '')], today)
        page = [naver('한빛소재 현대차 배터리 부품 납품 시작', '2027-01-26', 'https://a/2'),   # 키움에 있음
                naver('한빛소재 베트남 공장 착공식', '2027-01-26', 'https://a/3'),             # 저장돼 있음
                naver('한빛소재 특허 소송 항소심 승소', '2027-01-26', 'https://a/4'),
                naver('특허 소송 승소한 한빛소재', '2027-01-26', 'https://a/5'),               # 앞 기사와 같은 소식
                naver('한빛소재 대표이사 교체', '2027-01-02', 'https://a/6'),                  # 제목 보관 기간 밖
                naver('증시 마감 시황 정리', '2027-01-26', 'https://a/7')]                    # 종목 기사 아님
        self.assertEqual(1, count(page))
        self.assertEqual(0, count(page))

    def test_kiwoom_weak_stocks_go_first_and_extra_pages_never_eat_first_pages(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, 'k.db')
            conn = kiwoom_news.connect(path)
            with conn:
                conn.executemany('INSERT INTO news_code VALUES (?, ?, ?)',
                                 [('a%d' % n, '000010', '20270125') for n in range(5)]
                                 + [('b', '000020', '20270125'), ('c', '000030', '20270126')])
            conn.close()
            universe = [{'code': '000050', 'name': 'KODEX', 'is_etf': True}] + [
                {'code': code, 'name': '한빛%s' % code} for code in ('000010', '000020', '000030')]
            counts = kiwoom_news.counts_by_code
            state, seen = {}, []

            def fake(query, *args, start, **kwargs):
                seen.append((query[-2:], start))
                return [naver('%s 소식%s 내용%s' % (query, chr(0xac00 + 40 * start + i), chr(0xb098 + 40 * start + i)),
                              '2027-01-26', 'https://a/%s/%d' % (query, start + i)) for i in range(20)]

            args = scan.parse_args(['--full', '--skip-datalab', '--news-call-budget', '6',
                                    '--db', os.path.join(folder, 'm.db')])
            with patch.object(scan, 'CURSOR_FILE', os.path.join(folder, 'c.json')), \
                    patch.object(scan, 'load_dotenv'), patch.object(scan.time, 'sleep'), \
                    patch.object(scan, 'kst_today', return_value=date(2027, 1, 26)), \
                    patch.object(scan.daily_scan, 'load_full_universe', return_value=universe), \
                    patch.object(scan.naver_news, 'search_news', side_effect=fake), \
                    patch.object(scan, 'write_batch_status', side_effect=lambda s, **f: state.update(f)), \
                    patch.object(kiwoom_news, 'items_for', return_value=[]), \
                    patch.object(kiwoom_news, 'counts_by_code', side_effect=lambda a, b: counts(a, b, path)), \
                    patch.dict(os.environ, {'NAVER_APIHUB_CLIENT_ID': 'a', 'NAVER_APIHUB_CLIENT_SECRET': 'b'}):
                self.assertEqual(0, scan.run(args))
        # 키움 0건(오늘 기사는 순서에 안 셈) → 1건 → 5건. 예산 6회 중 3회는 첫 쪽 몫이다.
        self.assertEqual([('30', 1), ('30', 21), ('30', 41), ('20', 1), ('20', 21), ('10', 1)], seen)
        self.assertEqual(('universe-complete', 4, 0), (state['stopReason'], state['processed'], state['nextCursor']))

    def test_etf_and_preferred_stocks_do_not_use_naver(self):
        def uses(name, code, is_etf=False):
            return scan.uses_naver({'name': name, 'code': code, 'is_etf': is_etf})
        self.assertTrue(uses('삼성전자', '005930'))
        self.assertTrue(uses('연우', '115960'))
        self.assertFalse(uses('KODEX 200', '069500', True))
        for name, code in (('삼성전자우', '005935'), ('현대차2우B', '005387'), ('CJ4우(전환)', '00104K')):
            self.assertFalse(uses(name, code), name)

    def test_settled_day_count_is_not_lowered_by_a_smaller_refetch(self):
        conn = news_momentum.get_conn(':memory:')
        news_momentum.create_schema(conn)

        def save(day_counts, today):
            topic = {'topic_name': '한빛소재 수주', 'label': '수주', 'keywords': ['수주'], 'sentiment': 'neutral',
                     'daily_counts': day_counts, 'representative_urls': [],
                     'daily_sentiment_counts': {d: {'positive': n, 'neutral': 0, 'negative': 0}
                                                for d, n in day_counts.items()}}
            news_momentum.upsert_topics(conn, '000001', '한빛소재', [topic], today=today)
            return {r[0]: (r[1], r[2]) for r in conn.execute(
                'SELECT date, news_count, positive_count FROM news_topic_daily')}

        save({'2027-01-10': 9, '2027-01-20': 5}, date(2027, 1, 20))
        rows = save({'2027-01-10': 2, '2027-01-20': 7, '2027-01-21': 3}, date(2027, 1, 22))
        self.assertEqual({'2027-01-10': (9, 9), '2027-01-20': (7, 7), '2027-01-21': (3, 3)}, rows)
        self.assertEqual((1, 1), save({'2027-01-21': 1}, date(2027, 1, 22))['2027-01-21'])


if __name__ == '__main__':
    unittest.main()
