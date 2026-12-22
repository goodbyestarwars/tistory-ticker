import json
import os
import sys
import tempfile
import time
import inspect
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(__file__)), 'scripts', 'cloud-vm'))

import news_aggregator


class NewsAggregatorTests(unittest.TestCase):
    def setUp(self):
        # Existing provider/cache tests should not call the external translation
        # service; translation itself is covered with a focused mocked test below.
        self.translation_patch = mock.patch.object(
            news_aggregator, 'translate_news_titles', side_effect=lambda items, max_items=10: items
        )
        self.translation_patch.start()
        self.addCleanup(self.translation_patch.stop)

    def test_news_title_translation_keeps_original_and_adds_korean_text(self):
        with tempfile.TemporaryDirectory() as temp_dir, \
                mock.patch.object(news_aggregator, 'NEWS_CACHE_DB_FILE', os.path.join(temp_dir, 'news.db')):
            news_aggregator._translation_cache.clear()
            news_aggregator._translation_retry_after = 0
            response = mock.Mock()
            response.read.return_value = '[[["<<<0>>> 번역된 헤드라인", "<<<0>>> Original headline"]]]'.encode('utf-8')
            response.__enter__ = mock.Mock(return_value=response)
            response.__exit__ = mock.Mock(return_value=False)
            with mock.patch.object(news_aggregator.urllib.request, 'urlopen', return_value=response) as urlopen:
                translated = news_aggregator.translate_news_title('Original headline')

                self.assertEqual(translated, '번역된 헤드라인')
                self.assertEqual(urlopen.call_count, 1)
                self.assertIn('translate.googleapis.com', urlopen.call_args.args[0].full_url)
                self.assertIn('tl=ko', urlopen.call_args.args[0].full_url)
                self.assertEqual(news_aggregator.translate_news_title('Original headline'), '번역된 헤드라인')
                self.assertEqual(urlopen.call_count, 1)

    def test_translation_batch_uses_one_request_and_persists_success(self):
        with tempfile.TemporaryDirectory() as temp_dir, \
                mock.patch.object(news_aggregator, 'NEWS_CACHE_DB_FILE', os.path.join(temp_dir, 'news.db')):
            news_aggregator._translation_cache.clear()
            news_aggregator._translation_retry_after = 0
            response = mock.Mock()
            response.read.return_value = (
                '[[["<<<0>>> 첫 번째 번역\\n", "<<<0>>> First headline\\n"],'
                '["<<<1>>> 두 번째 번역", "<<<1>>> Second headline"]]]'
            ).encode('utf-8')
            response.__enter__ = mock.Mock(return_value=response)
            response.__exit__ = mock.Mock(return_value=False)
            with mock.patch.object(news_aggregator.urllib.request, 'urlopen', return_value=response) as urlopen:
                translated = news_aggregator._translations_for_titles(['First headline', 'Second headline'])
            self.assertEqual(translated, {
                'First headline': '첫 번째 번역',
                'Second headline': '두 번째 번역',
            })
            self.assertEqual(urlopen.call_count, 1)

            news_aggregator._translation_cache.clear()
            with mock.patch.object(
                    news_aggregator.urllib.request, 'urlopen',
                    side_effect=AssertionError('persistent translation should be reused')):
                cached = news_aggregator.translate_news_title('First headline')
            self.assertEqual(cached, '첫 번째 번역')

    def test_failed_translation_is_not_cached_as_korean_title(self):
        with tempfile.TemporaryDirectory() as temp_dir, \
                mock.patch.object(news_aggregator, 'NEWS_CACHE_DB_FILE', os.path.join(temp_dir, 'news.db')):
            news_aggregator._translation_cache.clear()
            news_aggregator._translation_retry_after = 0
            failed = mock.Mock()
            failed.read.return_value = '[[["<<<0>>> Original headline", "<<<0>>> Original headline"]]]'.encode('utf-8')
            failed.__enter__ = mock.Mock(return_value=failed)
            failed.__exit__ = mock.Mock(return_value=False)
            success = mock.Mock()
            success.read.return_value = '[[["<<<0>>> 재시도 성공", "<<<0>>> Original headline"]]]'.encode('utf-8')
            success.__enter__ = mock.Mock(return_value=success)
            success.__exit__ = mock.Mock(return_value=False)
            with mock.patch.object(news_aggregator.urllib.request, 'urlopen', side_effect=[failed, success]) as urlopen, \
                    mock.patch.object(news_aggregator, '_translate_with_mymemory', return_value={}),                     mock.patch.object(news_aggregator, '_translate_with_google_dict', return_value={}):
                self.assertEqual(news_aggregator.translate_news_title('Original headline'), 'Original headline')
                self.assertNotIn('Original headline', news_aggregator._translation_cache)
                self.assertEqual(news_aggregator.translate_news_title('Original headline'), '재시도 성공')
            self.assertEqual(urlopen.call_count, 2)

    def test_free_fallback_translates_multiple_titles_in_one_request(self):
        response = mock.Mock()
        response.read.return_value = json.dumps({
            'responseStatus': 200,
            'responseData': {
                'translatedText': 'ZZZ0ZZZ 첫 번째 무료 번역\nZZZ1ZZZ 두 번째 무료 번역',
            },
        }).encode('utf-8')
        response.__enter__ = mock.Mock(return_value=response)
        response.__exit__ = mock.Mock(return_value=False)
        with mock.patch.object(news_aggregator.urllib.request, 'urlopen', return_value=response) as urlopen:
            translated = news_aggregator._translate_with_mymemory([
                'First free headline', 'Second free headline',
            ])

        self.assertEqual(translated, {
            'First free headline': '첫 번째 무료 번역',
            'Second free headline': '두 번째 무료 번역',
        })
        self.assertEqual(urlopen.call_count, 1)
        self.assertIn('langpair=en%7Cko', urlopen.call_args.args[0].full_url)

    def test_translation_uses_existing_curl_when_python_transport_is_rate_limited(self):
        news_aggregator._translation_prefer_curl = False
        self.addCleanup(setattr, news_aggregator, '_translation_prefer_curl', False)
        rate_limit = news_aggregator.urllib.error.HTTPError(
            news_aggregator.TRANSLATION_URL, 429, 'Too Many Requests', {}, None
        )
        completed = mock.Mock(
            stdout='[[["<<<0>>> 무료 번역", "<<<0>>> Free translation"]]]'.encode('utf-8')
        )
        query = news_aggregator.urllib.parse.urlencode({
            'client': 'gtx', 'sl': 'auto', 'tl': 'ko', 'dt': 't',
            'q': '<<<0>>> Free translation',
        })
        with mock.patch.object(news_aggregator.urllib.request, 'urlopen', side_effect=rate_limit), \
                mock.patch.object(news_aggregator.subprocess, 'run', return_value=completed) as run:
            payload = news_aggregator._request_translation_payload(query)

        self.assertEqual(payload[0][0][0], '<<<0>>> 무료 번역')
        self.assertTrue(news_aggregator._translation_prefer_curl)
        self.assertEqual(run.call_count, 1)
        self.assertEqual(run.call_args.args[0][0], 'curl')

    def test_persistent_cache_skips_provider_calls_until_expired(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            with mock.patch.object(news_aggregator, 'NEWS_CACHE_DB_FILE', os.path.join(temp_dir, 'news.db')):
                fetcher = mock.Mock(return_value=[{
                    'title': 'Apple cached headline',
                    'link': 'https://news.example.test/cached',
                    'pubDate': 'Fri, 08 Aug 2026 09:00:00 +0000',
                }])
                with mock.patch.object(news_aggregator, '_get_xml', return_value=None):
                    first = news_aggregator.get_or_refresh_news('AAPL', naver_fetcher=fetcher, ttl_sec=3600)
                self.assertEqual(len(first), 1)
                self.assertEqual(fetcher.call_count, 1)

                second_fetcher = mock.Mock(side_effect=AssertionError('provider should not be called'))
                second = news_aggregator.get_or_refresh_news('AAPL', naver_fetcher=second_fetcher, ttl_sec=3600)
                self.assertEqual(second, first)
                second_fetcher.assert_not_called()

                with mock.patch.object(news_aggregator, '_get_xml', return_value=None):
                    refreshed = news_aggregator.get_or_refresh_news(
                        'AAPL',
                        naver_fetcher=mock.Mock(return_value=[{
                            'title': 'Apple refreshed headline',
                            'link': 'https://news.example.test/refreshed',
                            'pubDate': 'Fri, 08 Aug 2026 10:00:00 +0000',
                        }]),
                        ttl_sec=0,
                    )
                self.assertEqual(refreshed[0]['title'], 'Apple refreshed headline')
                cached = news_aggregator.load_cached_news('AAPL', ttl_sec=3600)
                self.assertEqual(len(cached), 2)
                self.assertEqual(cached[0]['title'], 'Apple refreshed headline')

    def test_refresh_merges_new_items_and_caps_cache_at_ten(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            with mock.patch.object(news_aggregator, 'NEWS_CACHE_DB_FILE', os.path.join(temp_dir, 'news.db')):
                with mock.patch.object(news_aggregator, '_get_xml', return_value=None):
                    for index in range(12):
                        news_aggregator.get_or_refresh_news(
                            'AAPL',
                            naver_fetcher=mock.Mock(return_value=[{
                                'title': 'Apple headline %02d' % index,
                                'link': 'https://news.example.test/%02d' % index,
                                'pubDate': 'Fri, 08 Aug 2026 %02d:00:00 +0000' % (index % 24),
                            }]),
                            ttl_sec=0,
                        )
                cached = news_aggregator.load_cached_news('AAPL', ttl_sec=3600)
                self.assertEqual(len(cached), 10)
                self.assertIn('Apple headline 11', [item['title'] for item in cached])
                self.assertNotIn('Apple headline 00', [item['title'] for item in cached])

    def test_naver_only_fallback_without_optional_keys(self):
        with mock.patch.object(news_aggregator, '_get_xml', return_value=None):
            items = news_aggregator.merge_news('AAPL', naver_items=[{
                'title': '애플 관련 국내 뉴스',
                'link': 'https://news.example.test/aapl',
                'pubDate': 'Fri, 08 Aug 2026 09:00:00 +0900',
            }])
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]['provider'], 'Naver')

    def test_keyless_google_news_fills_two_foreign_slots(self):
        xml = news_aggregator.ET.fromstring('''
            <rss><channel>
              <item><title>Apple foreign headline one</title><link>https://foreign.example.test/one</link><pubDate>Fri, 08 Aug 2026 10:00:00 +0000</pubDate><source>Foreign One</source></item>
              <item><title>Apple foreign headline two</title><link>https://foreign.example.test/two</link><pubDate>Fri, 08 Aug 2026 09:00:00 +0000</pubDate><source>Foreign Two</source></item>
            </channel></rss>
        ''')
        with mock.patch.object(news_aggregator, '_get_xml', return_value=xml):
            items = news_aggregator.merge_news('AAPL', naver_items=[{
                'title': '애플 국내 뉴스',
                'link': 'https://news.example.test/aapl',
                'pubDate': 'Fri, 08 Aug 2026 08:00:00 +0000',
            }])
        self.assertEqual(len(items), 3)
        self.assertEqual(sum(item['provider'] == 'Google News (English)' for item in items), 2)
        self.assertEqual(sum(item['provider'] == 'Naver' for item in items), 1)

    def test_combines_and_deduplicates_providers(self):
        def fake_get_json(url):
            if 'alphavantage' in url:
                return {'feed': [{
                    'title': 'Apple reports results',
                    'url': 'https://news.example.test/aapl',
                    'time_published': '20260808T010000',
                    'source': 'US Media',
                    'ticker_sentiment': [],
                }]}
            return [{
                'headline': 'Apple launches product',
                'url': 'https://finnhub.example.test/aapl-2',
                'datetime': 1786147200,
                'source': 'Finnhub Press',
            }]

        with mock.patch.object(news_aggregator, '_get_json', side_effect=fake_get_json):
            items = news_aggregator.merge_news(
                'AAPL',
                naver_items=[{'title': 'Apple reports results', 'link': 'https://news.example.test/aapl', 'pubDate': ''}],
                alpha_api_key='alpha',
                finnhub_api_key='finnhub',
            )
        self.assertEqual(len(items), 2)
        self.assertEqual({item['provider'] for item in items}, {'Alpha Vantage', 'Finnhub'})


    def test_general_news_combines_finnhub_and_alpha(self):
        def fake_get_json(url):
            if 'finnhub.io/api/v1/news' in url:
                return [{
                    'headline': 'US market headline',
                    'url': 'https://news.example.test/us-market',
                    'datetime': 1786147200,
                    'source': 'US Media',
                }]
            return {'feed': [{
                'title': 'Macro economy headline',
                'url': 'https://news.example.test/macro',
                'time_published': '20260808T010000',
                'source': 'Macro Media',
            }]}

        with mock.patch.object(news_aggregator, '_general_news_cache', (0, [])), \
                mock.patch.object(news_aggregator, '_get_json', side_effect=fake_get_json), \
                mock.patch.object(news_aggregator, '_get_xml', return_value=None):
            items = news_aggregator.get_general_news(alpha_api_key='alpha', finnhub_api_key='finnhub', limit=10)

        self.assertEqual(len(items), 2)
        self.assertEqual({item['provider'] for item in items}, {'Alpha Vantage', 'Finnhub'})
        self.assertTrue(all(item['market'] == 'us' for item in items))

    def test_general_news_includes_major_publisher_rss(self):
        xml = news_aggregator.ET.fromstring('''
            <rss><channel>
              <item><title>CNBC market headline</title><link>https://cnbc.example.test/one</link><pubDate>Fri, 08 Aug 2026 10:00:00 +0000</pubDate></item>
            </channel></rss>
        ''')
        with mock.patch.object(news_aggregator, '_general_news_cache', (0, [])), \
                mock.patch.object(news_aggregator, '_get_xml', return_value=xml):
            items = news_aggregator.get_general_news(limit=10)

        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]['source'], 'CNBC')
        self.assertEqual(items[0]['provider'], 'CNBC RSS')

    def test_google_news_can_prioritize_major_publishers(self):
        xml = news_aggregator.ET.fromstring('<rss><channel></channel></rss>')
        with mock.patch.object(news_aggregator, '_get_xml', return_value=xml) as get_xml:
            news_aggregator._google_news('AAPL', major_publishers=True)

        query = get_xml.call_args[0][0]
        self.assertIn('site%3Acnbc.com', query)
        self.assertIn('site%3Abloomberg.com', query)

    def test_stock_news_keeps_foreign_news_ahead_of_one_local_fallback(self):
        with mock.patch.object(news_aggregator, '_google_news', return_value=[]):
            items = news_aggregator.merge_news('AAPL', naver_items=[
                {'title': '국내 기사 1', 'link': 'https://kr.example/1', 'pubDate': 'Tue, 25 Aug 2026 10:00:00 +0000'},
                {'title': '국내 기사 2', 'link': 'https://kr.example/2', 'pubDate': 'Tue, 25 Aug 2026 09:00:00 +0000'},
            ])
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]['provider'], 'Naver')

    def test_translation_prewarm_fills_untranslated_general_headlines(self):
        with tempfile.TemporaryDirectory() as temp_dir, \
                mock.patch.object(news_aggregator, 'NEWS_CACHE_DB_FILE', os.path.join(temp_dir, 'news.db')):
            news_aggregator._translation_cache.clear()
            news_aggregator._translation_retry_after = 0
            cached_items = [
                {'title': 'First English headline', 'title_ko': '이미 번역됨'},
                {'title': 'Second English headline'},
                {'title': '이미 한글 제목'},
            ]
            with mock.patch.object(news_aggregator, '_general_news_cache', (news_aggregator.time.time(), cached_items)), \
                    mock.patch.object(news_aggregator, 'get_general_news'), \
                    mock.patch.object(
                        news_aggregator, '_translations_for_titles',
                        return_value={'Second English headline': '두 번째 번역'}) as translate:
                news_aggregator._prewarm_general_translations_once()

            translate.assert_called_once_with(['Second English headline'])
            self.assertEqual(cached_items[1]['title_ko'], '두 번째 번역')
            self.assertEqual(cached_items[0]['title_ko'], '이미 번역됨')
            self.assertNotIn('title_ko', cached_items[2])

    def test_sec_edgar_filings_are_normalized_as_us_disclosures(self):
        xml = news_aggregator.ET.fromstring('''
            <feed xmlns="http://www.w3.org/2005/Atom">
              <entry>
                <title>Example Corp - 8-K</title>
                <updated>2026-08-17T01:02:03Z</updated>
                <category term="8-K" />
                <link href="https://www.sec.gov/Archives/edgar/data/example/ filing.html" />
              </entry>
              <entry>
                <title>Example Corp - S-1</title>
                <updated>2026-08-17T01:01:03Z</updated>
                <category term="S-1" />
                <link href="https://www.sec.gov/Archives/edgar/data/example/other.html" />
              </entry>
            </feed>
        ''')
        with mock.patch.object(news_aggregator.ET, 'fromstring', return_value=xml), \
                mock.patch.object(news_aggregator.urllib.request, 'urlopen') as urlopen:
            response = mock.Mock()
            response.read.return_value = b'<feed />'
            response.__enter__ = mock.Mock(return_value=response)
            response.__exit__ = mock.Mock(return_value=False)
            urlopen.return_value = response
            news_aggregator._sec_filings_cache = (0, [])
            items = news_aggregator.get_sec_filings(limit=30, ttl_sec=0)
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]['provider'], 'SEC EDGAR')
        self.assertEqual(items[0]['kind'], 'disclosure')
        self.assertEqual(items[0]['market'], 'us')

    def test_sec_filing_titles_get_readable_korean_from_form_items(self):
        xml = news_aggregator.ET.fromstring('''
            <feed xmlns="http://www.w3.org/2005/Atom">
              <entry>
                <title>8-K - Fox Corp (0001754301) (Filer)</title>
                <updated>2026-11-06T16:21:00-05:00</updated>
                <category term="8-K" />
                <link href="https://www.sec.gov/Archives/edgar/data/1754301/a-index.htm" />
                <summary type="html"> &lt;b&gt;Filed:&lt;/b&gt; 2026-11-06 &lt;b&gt;Size:&lt;/b&gt; 2 MB
&lt;br&gt;Item 1.01: Entry into a Material Definitive Agreement
&lt;br&gt;Item 2.01: Completion of Acquisition or Disposition of Assets
&lt;br&gt;Item 2.03: Creation of a Direct Financial Obligation
&lt;br&gt;Item 9.01: Financial Statements and Exhibits</summary>
              </entry>
              <entry>
                <title>8-K - Example Inc. (0000000001) (Filer)</title>
                <updated>2026-11-06T16:20:00-05:00</updated>
                <category term="8-K" />
                <link href="https://www.sec.gov/Archives/edgar/data/1/b-index.htm" />
                <summary type="html">&lt;br&gt;Item 2.02: Results of Operations
&lt;br&gt;Item 9.01: Financial Statements and Exhibits</summary>
              </entry>
              <entry>
                <title>10-Q - Apple Inc. (0000320193) (Filer)</title>
                <updated>2026-11-06T16:19:00-05:00</updated>
                <category term="10-Q" />
                <link href="https://www.sec.gov/Archives/edgar/data/320193/c-index.htm" />
              </entry>
            </feed>
        ''')
        with mock.patch.object(news_aggregator.ET, 'fromstring', return_value=xml), \
                mock.patch.object(news_aggregator.urllib.request, 'urlopen') as urlopen:
            response = mock.Mock()
            response.read.return_value = b'<feed />'
            response.__enter__ = mock.Mock(return_value=response)
            response.__exit__ = mock.Mock(return_value=False)
            urlopen.return_value = response
            news_aggregator._sec_filings_cache = (0, [])
            items = news_aggregator.get_sec_filings(limit=30, ttl_sec=0)
        news_aggregator._sec_filings_cache = (0, [])
        fox, example, apple = items
        self.assertEqual(fox['title'], '8-K - Fox Corp (0001754301) (Filer)')
        self.assertEqual(fox['company'], 'Fox Corp')
        self.assertEqual(fox['items'], ['1.01', '2.01', '2.03', '9.01'])
        self.assertEqual(fox['title_ko'], 'Fox Corp 수시공시: 중요 계약 체결, 자산 인수·처분 완료 외 1건')
        self.assertEqual(fox['category'], '공시')
        self.assertEqual(example['title_ko'], 'Example Inc. 수시공시: 실적 발표')
        self.assertEqual(example['category'], '실적')
        self.assertEqual(apple['title_ko'], 'Apple Inc. 분기보고서(10-Q) 제출')
        self.assertEqual(news_aggregator._sec_company_name('8-K - FB Bancorp, Inc. /MD/ (0001234567) (Filer)', '8-K'),
                         'FB Bancorp, Inc.')
        self.assertEqual(news_aggregator._sec_company_name('10-Q - California BanCorp \\ CA (0007654321) (Filer)', '10-Q'),
                         'California BanCorp')


if __name__ == '__main__':
    unittest.main()


class GeneralNewsStaleWhileRevalidateTest(unittest.TestCase):
    """갱신 중인 스레드가 락을 3초쯤 쥐고 있어서, 그동안 도착한 다른 요청이 그대로
    대기했다 - /domestic-news와 /foreign-news가 같은 회차에 동시에 3초대로 튀던 원인
    (2026-08-31 실측). 갱신 중이면 기다리지 말고 직전 캐시를 준다."""

    def tearDown(self):
        news_aggregator._general_news_cache = (0, [])
        if news_aggregator.GENERAL_NEWS_CACHE_LOCK.locked():
            try:
                news_aggregator.GENERAL_NEWS_CACHE_LOCK.release()
            except RuntimeError:
                pass

    def test_returns_stale_cache_instead_of_blocking_while_another_thread_refreshes(self):
        news_aggregator._general_news_cache = (0, [{'title': '이전값', 'link': 'https://e/1'}])
        news_aggregator.GENERAL_NEWS_CACHE_LOCK.acquire()  # 다른 스레드가 갱신 중인 상황
        try:
            started = time.time()
            with mock.patch.object(news_aggregator, 'translate_news_titles', lambda *a, **k: None):
                items = news_aggregator.get_general_news(limit=5)
            elapsed = time.time() - started
        finally:
            news_aggregator.GENERAL_NEWS_CACHE_LOCK.release()
        self.assertEqual([i['title'] for i in items], ['이전값'])
        self.assertLess(elapsed, 0.5, '갱신 중인 락을 기다리면 안 된다')

    def test_cold_start_with_no_cache_still_waits_for_the_refresh(self):
        news_aggregator._general_news_cache = (0, [])
        calls = []
        with mock.patch.object(news_aggregator, 'translate_news_titles', lambda *a, **k: None), \
                mock.patch.object(news_aggregator, 'save_cached_news',
                                  side_effect=lambda *a, **k: calls.append(1)):
            news_aggregator.get_general_news(limit=5)
        self.assertEqual(len(calls), 1, '캐시가 없으면 건너뛰지 말고 실제로 받아와야 한다')
        self.assertFalse(news_aggregator.GENERAL_NEWS_CACHE_LOCK.locked(), '락이 반드시 풀려야 한다')


class TranslationOffRequestPathTest(unittest.TestCase):
    """번역이 요청 경로를 막지 않아야 한다(2026-09-08).

    `get_general_news`가 캐시를 맞춘 뒤에도 매번 번역을 돌렸고, 캐시에 없는 제목이
    하나라도 있으면 방문자가 외부 번역 왕복을 그대로 기다렸다 - 실측에서 `src=cache`인데
    응답이 5.8초였다.
    """

    def setUp(self):
        news_aggregator._translation_cache.clear()
        self.calls = []

        def fake_batch(titles):
            self.calls.append(list(titles))
            return {title: '번역:' + title for title in titles}

        self._real_batch = news_aggregator._translate_title_batch
        self._real_persist = news_aggregator._load_persistent_translations
        news_aggregator._translate_title_batch = fake_batch
        news_aggregator._load_persistent_translations = lambda titles: {}

    def tearDown(self):
        news_aggregator._translate_title_batch = self._real_batch
        news_aggregator._load_persistent_translations = self._real_persist
        news_aggregator._translation_cache.clear()

    def test_allow_fetch_false_hands_missing_titles_to_the_background(self):
        # 백그라운드 보충은 스레드라 경합이 생긴다 - 여기서는 "요청 경로가 직접
        # 번역하지 않고 넘겼는지"만 본다(실제 번역은 다음 요청에 반영된다).
        handed = []
        real_backfill = news_aggregator._backfill_translations_async
        news_aggregator._backfill_translations_async = lambda titles: handed.append(list(titles))
        try:
            items = [{'title': 'Fed holds rates steady'}]
            news_aggregator.translate_news_titles(items, max_items=1, allow_fetch=False)
        finally:
            news_aggregator._backfill_translations_async = real_backfill
        self.assertEqual([], self.calls, '요청 경로에서 외부 번역을 부르면 안 된다')
        self.assertEqual([['Fed holds rates steady']], handed)
        self.assertNotIn('title_ko', items[0])

    def test_allow_fetch_false_still_uses_what_is_already_cached(self):
        news_aggregator._translation_cache['Fed holds rates steady'] = '연준 금리 동결'
        real_backfill = news_aggregator._backfill_translations_async
        news_aggregator._backfill_translations_async = lambda titles: None
        try:
            items = [{'title': 'Fed holds rates steady'}]
            news_aggregator.translate_news_titles(items, max_items=1, allow_fetch=False)
        finally:
            news_aggregator._backfill_translations_async = real_backfill
        self.assertEqual('연준 금리 동결', items[0]['title_ko'])
        self.assertEqual([], self.calls)

    def test_default_still_translates(self):
        items = [{'title': 'Jobs report beats estimates'}]
        news_aggregator.translate_news_titles(items, max_items=1)
        self.assertEqual(1, len(self.calls))
        self.assertEqual('번역:Jobs report beats estimates', items[0]['title_ko'])

    def test_cache_hit_path_does_not_block_on_translation(self):
        """get_general_news의 캐시 히트 경로가 allow_fetch=False로 부르는지 고정한다."""
        source = inspect.getsource(news_aggregator.get_general_news)
        self.assertIn('allow_fetch=False', source)


class StaleNewsTests(unittest.TestCase):
    def test_expired_cache_is_returned_without_waiting_for_providers(self):
        cached = [{'title': '저장된 뉴스', 'link': 'https://example.com/a'}]
        with mock.patch.object(news_aggregator, '_general_news_cache', (time.time() - 3600, cached)), \
                mock.patch.object(news_aggregator, '_refresh_in_background') as refresh, \
                mock.patch.object(news_aggregator, 'get_official_news', side_effect=AssertionError('blocked')):
            self.assertEqual(news_aggregator.get_general_news(limit=5), cached)
        self.assertEqual(refresh.call_args[0][0], 'general')
