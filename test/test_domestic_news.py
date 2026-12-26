import os
import sys
import tempfile
import unittest
from unittest import mock
from datetime import datetime, timedelta, timezone
import json
import urllib.parse

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(__file__)), 'scripts', 'cloud-vm'))

import domestic_news


class DomesticNewsTests(unittest.TestCase):
    def tearDown(self):
        domestic_news._watchlist_disclosure_cache.clear()
        domestic_news._kind_cache = None
        domestic_news._kind_retry_after = 0.0
        domestic_news._dart_cache.clear()

    def test_kind_failure_backs_off_instead_of_retrying_every_request(self):
        """KIND가 403 등으로 실패하면 backoff 동안 재요청하지 않고 직전 캐시를 쓴다(2026-11-22)."""
        domestic_news._kind_cache = (0, [{'title': 'old', 'stockName': 'A'}])
        with mock.patch.object(domestic_news.urllib.request, 'urlopen',
                               side_effect=OSError('HTTP 403')) as opened:
            first = domestic_news._kind_items()
            second = domestic_news._kind_items()
            forced = domestic_news._kind_items(fresh=True)
        self.assertEqual(opened.call_count, 1)
        self.assertEqual([row['title'] for row in first], ['old'])
        self.assertEqual(first[0]['title'], second[0]['title'])
        self.assertEqual(forced[0]['title'], 'old')

    def test_cache_reads_use_an_index_instead_of_scanning_the_whole_table(self):
        """캐시 조회가 전체 테이블 스캔으로 돌아가지 않는지 고정한다.

        2026-08-30: 인덱스가 item_key PRIMARY KEY뿐이라 `WHERE fetched_at >= ?
        ORDER BY pub_date DESC`가 매 요청 전체 스캔 + 전체 정렬이었고, get_news()가
        이걸 요청당 두 번 돌려 캐시 응답이 라이브에서 6~13초 걸렸다.
        """
        with tempfile.TemporaryDirectory() as temp_dir:
            db_path = os.path.join(temp_dir, 'domestic.db')
            with mock.patch.object(domestic_news, 'CACHE_DB_FILE', db_path):
                conn = domestic_news._connect()
                try:
                    indexes = {row['name'] for row in
                               conn.execute("PRAGMA index_list('domestic_news')").fetchall()}
                    self.assertIn('idx_domestic_news_fetched_at', indexes)
                    self.assertIn('idx_domestic_news_kind_fetched_at', indexes)
                    plan = conn.execute(
                        'EXPLAIN QUERY PLAN SELECT * FROM domestic_news '
                        'WHERE fetched_at >= ? ORDER BY pub_date DESC LIMIT 100', (0,)
                    ).fetchall()
                    detail = ' '.join(str(row[-1]) for row in plan)
                    self.assertIn('idx_domestic_news_fetched_at', detail)
                    self.assertNotIn('SCAN domestic_news', detail)
                finally:
                    conn.close()

    def test_ensure_schema_builds_indexes_off_the_request_path(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            db_path = os.path.join(temp_dir, 'domestic.db')
            with mock.patch.object(domestic_news, 'CACHE_DB_FILE', db_path):
                domestic_news.ensure_schema()
                conn = domestic_news._connect()
                try:
                    indexes = {row['name'] for row in
                               conn.execute("PRAGMA index_list('domestic_news')").fetchall()}
                finally:
                    conn.close()
        self.assertIn('idx_domestic_news_fetched_at', indexes)

    def test_classifies_financial_and_market_headlines(self):
        self.assertEqual(domestic_news.classify('삼성전자 영업이익 깜짝 실적'), '실적')
        self.assertEqual(domestic_news.classify('코스피 상승 출발'), '시장')
        self.assertEqual(domestic_news.classify('새로운 사업 소식'), '일반')

    def test_normalizes_and_marks_direct_stock_match(self):
        item = domestic_news.normalize_naver({
            'title': '<b>삼성전자</b> 공급계약 체결',
            'description': '삼성전자와 계약을 체결했다',
            'link': 'https://www.example.com/article?id=1&utm_source=naver',
            'pubDate': 'Mon, 10 Aug 2026 09:00:00 +0900',
            'source': 'example.com',
        }, '005930', '삼성전자')
        self.assertEqual(item['category'], '수주·계약')
        self.assertEqual(item['relevance'], 'direct')
        self.assertNotIn('utm_source', item['link'])

    def test_get_news_uses_cache_when_provider_is_not_configured(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            db_path = os.path.join(temp_dir, 'domestic.db')
            with mock.patch.object(domestic_news, 'CACHE_DB_FILE', db_path), \
                    mock.patch.dict(os.environ, {
                        'NAVER_APIHUB_CLIENT_ID': '',
                        'NAVER_APIHUB_CLIENT_SECRET': '',
                        'DART_API_KEY': '',
                    }, clear=False):
                item = domestic_news.normalize_naver({
                    'title': '시장 뉴스', 'link': 'https://example.com/news/1',
                    'pubDate': 'Mon, 10 Aug 2026 09:00:00 +0900',
                })
                domestic_news._save([item])
                result = domestic_news.get_news(limit=10)
                self.assertEqual(result['source'], 'cache')
                self.assertEqual(result['items'][0]['title'], '시장 뉴스')

    def test_title_match_is_direct_and_body_match_is_only_fallback(self):
        title_match = domestic_news.normalize_naver({
            'title': '<b>삼성전자</b> 신규 투자 발표',
            'description': '삼성전자 관련 내용입니다.',
            'link': 'https://example.com/news/title-match',
        }, '005930', '삼성전자')
        body_match = domestic_news.normalize_naver({
            'title': '반도체 업계 투자 확대',
            'description': '삼성전자가 관련 사업을 확대합니다.',
            'link': 'https://example.com/news/body-match',
        }, '005930', '삼성전자')

        self.assertEqual(title_match['relevance'], 'direct')
        self.assertEqual(body_match['relevance'], 'body')
        self.assertEqual(body_match['stockCode'], '')

        selected = domestic_news._select_stock_news(
            [title_match, body_match], '005930', '삼성전자', body_fallback_limit=3,
        )
        self.assertEqual([item['relevance'] for item in selected], ['direct', 'body'])

    def test_disclosures_are_prioritized_over_newer_news(self):
        items = [
            {
                'id': 'news-1', 'title': 'latest news',
                'pubDate': 'Mon, 10 Aug 2026 13:16:00 +0900',
                'kind': 'news', 'relevance': 'direct',
            },
            {
                'id': 'dart-1', 'title': 'NH investment disclosure',
                'pubDate': '20260810',
                'kind': 'disclosure', 'relevance': 'direct',
            },
        ]

        merged = domestic_news._merge(items, limit=1, code='005940')

        self.assertEqual(len(merged), 1)
        self.assertEqual(merged[0]['kind'], 'disclosure')

    def test_news_filter_removes_disclosures_before_limit_is_applied(self):
        items = [
            {'id': 'dart-1', 'title': 'disclosure', 'pubDate': '20260810', 'kind': 'disclosure'},
            {'id': 'news-1', 'title': 'market headline', 'pubDate': 'Mon, 10 Aug 2026 13:16:00 +0900', 'kind': 'news'},
        ]

        merged = domestic_news._merge(items, limit=1, item_kind='news')

        self.assertEqual([item['id'] for item in merged], ['news-1'])

    def _fake_dart(self, rows, calls):
        """DART 목록 API 응답을 흉내내고 호출 횟수를 세는 urlopen 대역."""
        class FakeResponse:
            def __init__(self, payload):
                self.payload = payload

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def read(self):
                return json.dumps(self.payload).encode('utf-8')

        def fake_urlopen(request, timeout=0):
            calls.append(request.full_url)
            return FakeResponse({'status': '000', 'total_page': 1, 'list': rows})

        return fake_urlopen

    def test_general_dart_feed_is_cached_so_every_request_does_not_call_dart(self):
        """2026-08-30: 같은 파일 KIND는 30초 캐시가 있는데 DART만 없어서 홈이 부르는
        /domestic-news가 요청마다 DART를 라이브로 쳤다(서버 작업의 약 3.1초)."""
        rows = [
            {'stock_code': '005930', 'corp_name': '삼성전자', 'rcept_no': '1',
             'report_nm': '주요사항보고서', 'flr_nm': '삼성전자', 'rcept_dt': '20260830'},
            {'stock_code': '000660', 'corp_name': 'SK하이닉스', 'rcept_no': '2',
             'report_nm': '분기보고서', 'flr_nm': 'SK하이닉스', 'rcept_dt': '20260830'},
        ]
        calls = []
        with mock.patch.dict(os.environ, {'DART_API_KEY': 'test-key'}, clear=False), \
                mock.patch.object(domestic_news.urllib.request, 'urlopen',
                                  side_effect=self._fake_dart(rows, calls)):
            first = domestic_news._dart_items(start_date='20260828', end_date='20260830')
            second = domestic_news._dart_items(start_date='20260828', end_date='20260830')
            # 캐시는 필터 이전 원본 행을 담으므로 종목 필터는 캐시 히트에서도 동작해야 한다.
            filtered = domestic_news._dart_items(code='005930', start_date='20260828',
                                                 end_date='20260830')
        self.assertEqual(len(calls), 1)
        self.assertEqual([i['stockCode'] for i in first], ['005930', '000660'])
        self.assertEqual([i['stockCode'] for i in second], ['005930', '000660'])
        self.assertEqual([i['stockCode'] for i in filtered], ['005930'])

    def test_warmer_fresh_flag_bypasses_the_dart_cache(self):
        """워머가 TTL이 남은 캐시를 그냥 읽고 가면, 만료 직후 도착한 실제 방문자가
        갱신 비용을 뒤집어쓴다(2026-08-30: 워머 도입 후에도 약 20%가 4초)."""
        rows = [{'stock_code': '005930', 'corp_name': '삼성전자', 'rcept_no': '1',
                 'report_nm': '주요사항보고서', 'flr_nm': '삼성전자', 'rcept_dt': '20260830'}]
        calls = []
        with mock.patch.dict(os.environ, {'DART_API_KEY': 'test-key'}, clear=False), \
                mock.patch.object(domestic_news.urllib.request, 'urlopen',
                                  side_effect=self._fake_dart(rows, calls)):
            domestic_news._dart_items(start_date='20260828', end_date='20260830')
            domestic_news._dart_items(start_date='20260828', end_date='20260830')  # 캐시 히트
            self.assertEqual(len(calls), 1)
            domestic_news._dart_items(start_date='20260828', end_date='20260830', fresh=True)
            self.assertEqual(len(calls), 2)
            # 워머가 갱신한 뒤에는 방문자가 다시 캐시 히트여야 한다.
            domestic_news._dart_items(start_date='20260828', end_date='20260830')
            self.assertEqual(len(calls), 2)

    def test_get_disclosures_threads_fresh_through_to_both_sources(self):
        seen = {}
        with mock.patch.object(domestic_news, '_dart_items',
                               side_effect=lambda *a, **k: seen.update(dart=k.get('fresh')) or []), \
                mock.patch.object(domestic_news, '_kind_items',
                                  side_effect=lambda *a, **k: seen.update(kind=k.get('fresh')) or []):
            domestic_news.get_disclosures(limit=30, fresh=True)
        self.assertEqual(seen, {'dart': True, 'kind': True})

    def test_expired_dart_cache_refetches(self):
        rows = [{'stock_code': '005930', 'corp_name': '삼성전자', 'rcept_no': '1',
                 'report_nm': '주요사항보고서', 'flr_nm': '삼성전자', 'rcept_dt': '20260830'}]
        calls = []
        with mock.patch.dict(os.environ, {'DART_API_KEY': 'test-key'}, clear=False), \
                mock.patch.object(domestic_news, 'DART_CACHE_TTL_SEC', 0), \
                mock.patch.object(domestic_news.urllib.request, 'urlopen',
                                  side_effect=self._fake_dart(rows, calls)):
            domestic_news._dart_items(start_date='20260828', end_date='20260830')
            domestic_news._dart_items(start_date='20260828', end_date='20260830')
        self.assertEqual(len(calls), 2)

    def test_company_specific_dart_lookup_is_not_cached(self):
        """corp_code별 조회는 상위 _watchlist_disclosure_cache(30분)가 담당하므로
        여기서 캐시하면 키가 종목 수만큼 늘어난다."""
        rows = [{'stock_code': '005930', 'corp_name': '삼성전자', 'rcept_no': '1',
                 'report_nm': '주요사항보고서', 'flr_nm': '삼성전자', 'rcept_dt': '20260830'}]
        calls = []
        with mock.patch.dict(os.environ, {'DART_API_KEY': 'test-key'}, clear=False), \
                mock.patch.object(domestic_news.urllib.request, 'urlopen',
                                  side_effect=self._fake_dart(rows, calls)):
            domestic_news._dart_items(corp_code='00126380', start_date='20260828', end_date='20260830')
            domestic_news._dart_items(corp_code='00126380', start_date='20260828', end_date='20260830')
        self.assertEqual(len(calls), 2)

    def test_dart_failure_serves_the_last_successful_rows(self):
        rows = [{'stock_code': '005930', 'corp_name': '삼성전자', 'rcept_no': '1',
                 'report_nm': '주요사항보고서', 'flr_nm': '삼성전자', 'rcept_dt': '20260830'}]
        calls = []
        with mock.patch.dict(os.environ, {'DART_API_KEY': 'test-key'}, clear=False), \
                mock.patch.object(domestic_news.urllib.request, 'urlopen',
                                  side_effect=self._fake_dart(rows, calls)):
            domestic_news._dart_items(start_date='20260828', end_date='20260830')
        with mock.patch.dict(os.environ, {'DART_API_KEY': 'test-key'}, clear=False), \
                mock.patch.object(domestic_news, 'DART_CACHE_TTL_SEC', 0), \
                mock.patch.object(domestic_news.urllib.request, 'urlopen',
                                  side_effect=OSError('DART down')):
            items = domestic_news._dart_items(start_date='20260828', end_date='20260830')
        self.assertEqual([i['stockCode'] for i in items], ['005930'])

    def test_dart_items_reads_every_requested_page_for_a_company(self):
        pages = {
            1: {'status': '000', 'total_page': 2, 'list': [
                {'stock_code': '005930', 'corp_name': '삼성전자', 'rcept_no': '1',
                 'report_nm': '주요사항보고서', 'flr_nm': '삼성전자', 'rcept_dt': '20260816'},
            ]},
            2: {'status': '000', 'total_page': 2, 'list': [
                {'stock_code': '005930', 'corp_name': '삼성전자', 'rcept_no': '2',
                 'report_nm': '분기보고서', 'flr_nm': '삼성전자', 'rcept_dt': '20260815'},
            ]},
        }

        class FakeResponse:
            def __init__(self, payload):
                self.payload = payload

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

            def read(self):
                return json.dumps(self.payload).encode('utf-8')

        requested = []

        def fake_urlopen(request, timeout=0):
            query = urllib.parse.parse_qs(urllib.parse.urlsplit(request.full_url).query)
            requested.append(query)
            return FakeResponse(pages[int(query['page_no'][0])])

        with mock.patch.dict(os.environ, {'DART_API_KEY': 'test-key'}, clear=False), \
                mock.patch.object(domestic_news.urllib.request, 'urlopen', side_effect=fake_urlopen):
            items = domestic_news._dart_items(
                code='005930', start_date='20260810', end_date='20260816',
                corp_code='00126380', max_pages=3,
            )

        self.assertEqual([item['pubDate'] for item in items], ['20260816', '20260815'])
        self.assertEqual([query['page_no'][0] for query in requested], ['1', '2'])
        self.assertTrue(all(query['corp_code'][0] == '00126380' for query in requested))

    def test_watchlist_disclosures_include_every_domestic_watchlist_stock(self):
        now = datetime(2026, 8, 16, 12, tzinfo=timezone(timedelta(hours=9)))

        def fake_dart_items(**kwargs):
            code = kwargs['code']
            day = '20260816' if code == '005930' else '20260814'
            return [{
                'id': code, 'title': code + ' 공시', 'link': 'https://dart.example/' + code,
                'pubDate': day, 'kind': 'disclosure', 'stockCode': code,
                'stockName': '삼성전자' if code == '005930' else 'SK하이닉스',
            }]

        with mock.patch.dict(os.environ, {'DART_API_KEY': 'test-key'}, clear=False), \
                mock.patch.object(domestic_news.dart_client, 'get_corp_code_map', return_value={
                    '005930': '00126380', '000660': '00164779',
                }), \
                mock.patch.object(domestic_news, '_dart_items', side_effect=fake_dart_items) as fetch:
            items = domestic_news.get_watchlist_disclosures(
                ['005930', 'US:AAPL', '000660', '005930'], days=7, now=now,
            )

        self.assertEqual([item['stockCode'] for item in items], ['005930', '000660'])
        self.assertTrue(all(item['relevance'] == 'direct' for item in items))
        self.assertEqual(fetch.call_count, 2)

    def test_general_disclosures_default_to_fifty_items(self):
        # 2026-09-12: title이 없으면 _dedupe_disclosures가 전부 버려(3e27288에서 들어온
        # 가드) 항상 0건이 됐다. 이 실패는 그동안 "작업 환경 아웃바운드 차단" 탓으로
        # 기록돼 있었으나 실제로는 픽스처 문제다. _kind_items도 형제 테스트와 같이
        # 막아 네트워크 의존을 없앤다.
        rows = [{'id': str(index), 'pubDate': '20260816',
                 'title': '공시 %d' % index} for index in range(80)]
        with mock.patch.object(domestic_news, '_dart_items', return_value=rows),                 mock.patch.object(domestic_news, '_kind_items', return_value=[]):
            items = domestic_news.get_disclosures()
        self.assertEqual(len(items), 30)

    def test_kind_and_dart_same_event_are_merged_with_both_source_links(self):
        kind = {
            'id': 'kind-1', 'title': '삼성전자 단일판매·공급계약체결',
            'link': 'https://kind.example/1', 'pubDate': 'Mon, 10 Aug 2026 09:01:00 +0900',
            'provider': 'KIND', 'source': 'KIND', 'stockName': '삼성전자',
            'kind': 'disclosure', 'sourceStatus': 'kind-only',
        }
        dart = {
            'id': 'dart-1', 'title': '삼성전자 단일판매·공급계약 체결',
            'link': 'https://dart.example/1', 'pubDate': '20260810',
            'provider': 'DART', 'source': 'DART', 'stockName': '삼성전자',
            'kind': 'disclosure', 'sourceStatus': 'dart-only',
        }

        merged = domestic_news._dedupe_disclosures([kind, dart])

        self.assertEqual(len(merged), 1)
        self.assertEqual(merged[0]['provider'], 'DART')
        self.assertEqual(merged[0]['sourceStatus'], 'dart-confirmed')
        self.assertEqual(merged[0]['alternateLink'], 'https://kind.example/1')
        self.assertEqual({row['provider'] for row in merged[0]['sourceLinks']}, {'KIND', 'DART'})

    def test_kind_only_event_is_retained_when_dart_has_no_match(self):
        kind = {
            'id': 'kind-only', 'title': '삼성전자 매매거래정지 예고',
            'link': 'https://kind.example/only', 'pubDate': 'Mon, 10 Aug 2026 09:01:00 +0900',
            'provider': 'KIND', 'source': 'KIND', 'stockName': '삼성전자',
            'kind': 'disclosure', 'sourceStatus': 'kind-only',
        }
        dart = {
            'id': 'dart-other', 'title': '삼성전자 분기보고서',
            'link': 'https://dart.example/other', 'pubDate': '20260810',
            'provider': 'DART', 'source': 'DART', 'stockName': '삼성전자',
            'kind': 'disclosure', 'sourceStatus': 'dart-only',
        }

        result = domestic_news._dedupe_disclosures([kind, dart])

        self.assertEqual(len(result), 2)
        self.assertIn('kind-only', [item['sourceStatus'] for item in result])


class NaverStockNewsTests(unittest.TestCase):
    def _fake_response(self, payload):
        class Response:
            def __enter__(self_inner):
                return self_inner
            def __exit__(self_inner, *args):
                return False
            def read(self_inner):
                return json.dumps(payload).encode('utf-8')
        return Response()

    def test_representative_article_per_group_is_normalized_with_kst_offset(self):
        payload = [
            {'total': 2, 'items': [
                {'titleFull': ' 셀트리온 신제품 허가 ', 'title': '셀트리온 신제품...', 'body': '본문 요약',
                 'officeName': '부산일보', 'datetime': '202611011443',
                 'mobileNewsUrl': 'https://n.news.naver.com/mnews/article/082/0001405005'},
                {'titleFull': '같은 묶음의 두 번째 기사', 'datetime': '202611011440', 'mobileNewsUrl': 'https://n.news.naver.com/x'},
            ]},
            {'items': []},
            {'items': [{'title': '링크 없음', 'datetime': '202611011000'}]},
        ]
        with mock.patch.object(domestic_news.urllib.request, 'urlopen', return_value=self._fake_response(payload)):
            items = domestic_news._naver_stock_news_items('068270', '셀트리온')
        self.assertEqual(len(items), 1)
        item = items[0]
        self.assertEqual(item['title'], '셀트리온 신제품 허가')
        self.assertEqual(item['pubDate'], '2026-11-01T14:43:00+09:00')
        self.assertEqual((item['kind'], item['relevance'], item['stockCode']), ('news', 'direct', '068270'))
        self.assertEqual(item['source'], '부산일보')

    def test_invalid_code_and_failures_return_empty_without_raising(self):
        self.assertEqual(domestic_news._naver_stock_news_items('', '셀트리온'), [])
        self.assertEqual(domestic_news._naver_stock_news_items('ABC123', '셀트리온'), [])
        with mock.patch.object(domestic_news.urllib.request, 'urlopen', side_effect=OSError('down')):
            self.assertEqual(domestic_news._naver_stock_news_items('068270', '셀트리온'), [])
        with mock.patch.object(domestic_news.urllib.request, 'urlopen', return_value=self._fake_response({'unexpected': 1})):
            self.assertEqual(domestic_news._naver_stock_news_items('068270', '셀트리온'), [])

    def test_merge_collapses_same_outlet_same_headline_with_different_links(self):
        def row(title, link, source, pub, **extra):
            item = {'title': title, 'link': link, 'source': source, 'provider': source, 'pubDate': pub, 'kind': 'news'}
            item.update(extra)
            item['id'] = domestic_news._item_key(item)
            return item
        items = [
            row('쿠팡Inc, 3개분기 연속 적자', 'https://www.yna.co.kr/view/PYH20261104094300013?input=1', 'yna.co.kr', '2026-11-04T12:21:00+09:00'),
            row('쿠팡Inc, 3개분기 연속 적자', 'https://www.yna.co.kr/view/PYH20261104094600013?input=1', 'yna.co.kr', '2026-11-04T12:21:00+09:00'),
            row('쿠팡Inc,  3개분기 연속 적자 ', 'https://www.yna.co.kr/view/PYH20261104094100013?input=1', 'yna.co.kr', '2026-11-04T12:20:00+09:00'),
            row('쿠팡Inc, 3개분기 연속 적자', 'https://www.mk.co.kr/news/1', 'mk.co.kr', '2026-11-04T12:19:00+09:00'),
            row('다른 제목', 'https://www.yna.co.kr/view/AKR1', 'yna.co.kr', '2026-11-04T12:10:00+09:00'),
        ]
        out = domestic_news._merge(items, 25)
        self.assertEqual([(i['source'], i['title'].strip()) for i in out],
                         [('mk.co.kr', '쿠팡Inc, 3개분기 연속 적자'), ('yna.co.kr', '다른 제목')])   # 언론사가 달라도 한 건

    def test_same_article_from_naver_finance_and_search_is_shown_once(self):
        def row(title, link, source, pub, relevance='market', **extra):
            return dict({'title': title, 'link': link, 'source': source, 'pubDate': pub, 'kind': 'news', 'relevance': relevance}, **extra)
        title = '“주식 왜했나, 내가 밉네요”…예금 이자보다 못한 종목 얼마나 되나'
        search = row(title, 'https://www.mk.co.kr/news/stock/1', 'mk.co.kr', 'Sat, 26 Dec 2026 13:16:42 +0900')
        finance = row(title.replace('…', '...'), 'https://n.news.naver.com/mnews/article/009/1', '매일경제',
                      '2026-12-26T13:16:00+09:00', 'direct', stockName='삼성전자')
        syndicated = row(title, 'https://www.ytn.co.kr/1', 'ytn.co.kr', 'Sat, 26 Dec 2026 13:50:00 +0900')
        for order in ([search, finance, syndicated], [syndicated, finance, search]):
            out = domestic_news._merge(order, 25)
            self.assertEqual([i['source'] for i in out], ['매일경제'])
            self.assertEqual(out[0]['stockName'], '삼성전자')
        later = dict(finance, pubDate='2026-12-27T18:00:00+09:00')
        self.assertEqual(len(domestic_news._merge([search, later], 25)), 2)
        self.assertEqual(len(domestic_news._merge([finance], 25)), 1)

    def test_same_article_is_shown_once_when_naver_cuts_the_title(self):
        def pair(cut_a, cut_b, pub_b='2026-12-26T14:00:00+09:00'):
            return [{'title': cut_a, 'link': 'https://www.mk.co.kr/article/1', 'source': 'mk.co.kr', 'kind': 'news',
                     'pubDate': 'Sat, 26 Dec 2026 14:00:00 +0900', 'relevance': 'market'},
                    {'title': cut_b, 'link': 'https://n.news.naver.com/mnews/article/009/1', 'source': '매일경제', 'kind': 'news',
                     'pubDate': pub_b, 'relevance': 'direct'}]
        full = '삼성전자 절반밖에 못 버는데 시총은 ‘맞짱’…도대체 뭐지? 마이크론'
        cut = '삼성전자 절반밖에 못 버는데 시총은 ‘맞짱’…도대체 뭐지? 마이크...'
        shorter = '삼성전자 절반밖에 못 버는데 시총은 ‘맞짱’…도대체...'
        out = domestic_news._merge(pair(full, cut), 25)
        self.assertEqual([(i['source'], i['title']) for i in out], [('매일경제', full)])
        self.assertEqual([i['title'] for i in domestic_news._merge(pair(shorter, cut), 25)], [cut])   # 둘 다 잘린 경우
        self.assertEqual(len(domestic_news._merge(pair(full, '삼성전자...'), 25)), 2)                   # 앞부분이 너무 짧음
        self.assertEqual(len(domestic_news._merge(pair(full, '삼성전자 절반밖에 못 버는데 시총은 ‘맞짱’'), 25)), 2)   # 잘린 표시 없음
        self.assertEqual(len(domestic_news._merge(pair(full, cut, '2026-12-27T18:00:00+09:00'), 25)), 2)

    def test_same_story_from_different_press_is_shown_once(self):
        def row(source, hour, title='뉴욕증시, 기술주 강세에 나흘 연속 상승…S&P 0.7%↑', day=26, **extra):
            return dict({'title': title, 'link': 'https://%s/%s/%s' % (source, day, hour), 'source': source, 'kind': 'news',
                         'pubDate': '2026-12-%02dT%02d:00:00+09:00' % (day, hour), 'relevance': 'market'}, **extra)
        names = lambda rows: [i['source'] for i in domestic_news._merge(rows, 25)]
        self.assertEqual(names([row('getnews.co.kr', 9), row('yna.co.kr', 7), row('sbs.co.kr', 8)]), ['yna.co.kr'])   # 먼저 나온 기사
        self.assertEqual(names([row('yna.co.kr', 7), row('sbs.co.kr', 8, relevance='direct')]), ['sbs.co.kr'])         # 종목 연결 우선
        self.assertEqual(len(names([row('yna.co.kr', 7, day=25), row('sbs.co.kr', 7)])), 2)                           # 다음 날 반복 제목
        self.assertEqual(len(names([row('a.kr', 7, '코스피 마감', description='외국인 순매수로 상승 마감했다'),
                                    row('b.kr', 8, '코스피 마감', description='환율 급등에 기관이 팔았다')])), 2)          # 짧은 제목
        same = '코스피가 외국인 순매수에 힘입어 상승 마감했다'
        self.assertEqual(len(names([row('a.kr', 7, '코스피 마감', description=same), row('b.kr', 8, '코스피 마감', description=same)])), 1)

    def test_merge_prefers_direct_relevance_for_same_outlet_same_headline(self):
        a = {'title': 'A사 실적', 'link': 'https://x.kr/1', 'source': 'x.kr', 'pubDate': '2026-11-04T12:00:00+09:00', 'kind': 'news', 'relevance': 'direct'}
        b = {'title': 'A사 실적', 'link': 'https://x.kr/2', 'source': 'x.kr', 'pubDate': '2026-11-04T12:05:00+09:00', 'kind': 'news', 'relevance': 'body'}
        out = domestic_news._merge([b, a], 10, code='005930')
        self.assertEqual(len(out), 1)
        self.assertEqual(out[0]['link'], 'https://x.kr/1')


if __name__ == '__main__':
    unittest.main()
