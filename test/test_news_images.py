"""Public metadata lookup must not become a private-network fetch/proxy."""
import pathlib
import sys
import unittest
from unittest.mock import patch
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / 'scripts/cloud-vm'))
import news_images as n


def dns(ip):
    return [(2, 1, 6, '', (ip, 443))]


class NewsImagesTest(unittest.TestCase):
    def setUp(self):
        n._cache.clear()

    def test_private_mixed_and_special_addresses_rejected(self):
        for ip in ('127.0.0.1', '10.0.0.1', '169.254.169.254', '::1', '::ffff:127.0.0.1', '192.168.1.2', '0.0.0.0', '224.0.0.1'):
            with self.subTest(ip=ip), patch.object(n.socket, 'getaddrinfo', return_value=dns(ip)):
                with self.assertRaises(ValueError): n.target('https://article.example/a')
        with patch.object(n.socket, 'getaddrinfo', return_value=dns('8.8.8.8') + dns('10.1.2.3')):
            with self.assertRaises(ValueError): n.target('https://article.example/a')

    def test_protocol_ports_and_credentials_rejected_before_dns(self):
        with patch.object(n.socket, 'getaddrinfo') as resolve:
            for url in ('file:///etc/passwd', 'https://user:pass@example.com', 'https://example.com:8080/a', 'data:text/html,hello'):
                with self.subTest(url=url), self.assertRaises(ValueError): n.target(url)
            resolve.assert_not_called()

    def test_parser_prefers_article_image_and_unescapes(self):
        p = n.Metadata()
        p.feed('<meta name="twitter:image" content="fallback.jpg"><meta content="photo.jpg?a=1&amp;b=2" property="og:image">')
        self.assertEqual(p.og, 'photo.jpg?a=1&b=2')
        self.assertEqual(p.twitter, 'fallback.jpg')

    def test_success_and_failure_are_cached_without_article_bodies(self):
        for image in ('https://cdn.example/photo.jpg', ''):
            n._cache.clear()
            with patch.object(n, '_read', return_value=image) as fetch:
                self.assertEqual(n.lookup('https://article.example/a')['image'], image)
                n.lookup('https://article.example/a')
                self.assertEqual(fetch.call_count, 1)
                self.assertEqual(len(n._cache['https://article.example/a']), 2)

    def test_failure_is_nonfatal_and_cache_is_bounded(self):
        with patch.object(n, '_read', side_effect=TimeoutError()):
            self.assertEqual(n.lookup('https://article.example/a')['status'], 'unavailable')
        with patch.object(n, '_read', return_value=''):
            for i in range(2050): n.lookup('https://article.example/'+str(i))
        self.assertEqual(len(n._cache), 2048)

    def test_busy_does_not_create_negative_cache(self):
        with patch.object(n, '_slots') as slots:
            slots.acquire.return_value = False
            self.assertEqual(n.lookup('https://article.example/a')['status'], 'busy')
            self.assertEqual(len(n._cache), 0)

    def test_checked_ip_is_used_and_redirect_is_revalidated(self):
        with patch.object(n, 'target', side_effect=[(n.urlsplit('http://article.example/a'), '8.8.8.8'), ValueError('private redirect')]), \
             patch.object(n.socket, 'create_connection') as connect, patch.object(n.http.client, 'HTTPConnection') as cls:
            response = cls.return_value.getresponse.return_value
            response.status = 302
            response.getheader.return_value = 'http://127.0.0.1/private'
            with self.assertRaises(ValueError): n._read('http://article.example/a')
            self.assertEqual(connect.call_args.args[0], ('8.8.8.8', 80))
            cls.return_value.close.assert_called()

    def _serve(self, chunks):
        cls = patch.object(n.http.client, 'HTTPConnection').start()
        patch.object(n.socket, 'create_connection').start()
        patch.object(n, 'target', return_value=(n.urlsplit('http://article.example/a'), '8.8.8.8')).start()
        self.addCleanup(patch.stopall)
        response = cls.return_value.getresponse.return_value
        response.status = 200
        response.getheader.side_effect = lambda k, d=None: 'text/html; charset=utf-8'
        response.read1.side_effect = list(chunks) + [b''] * 5
        return response

    def test_reading_stops_once_head_metadata_is_found(self):
        r = self._serve([b'<html><head><meta property="og:title" content="t"><meta property="og:image" content="/p.jpg">', b'<body>' + b'x' * 16000, b'more body'])
        self.assertEqual(n._read('http://article.example/a'), 'http://article.example/p.jpg')
        self.assertEqual(r.read1.call_count, 1)
        self.assertEqual(n.http.client.HTTPConnection.return_value.request.call_args.kwargs['headers']['Host'], 'article.example')

    def test_reading_stops_at_end_of_head_without_image(self):
        r = self._serve([b'<html><head><title>t</title>', b'</head><body>', b'<meta property="og:image" content="late.jpg">'])
        self.assertEqual(n._read('http://article.example/a'), '')
        self.assertEqual(r.read1.call_count, 2)

    def test_multibyte_split_across_chunks_is_decoded(self):
        data = '<head><meta property="og:image" content="/\ud55c.jpg"></head>'.encode('utf-8')
        cut = data.index('\ud55c'.encode('utf-8')) + 1
        self._serve([data[:cut], data[cut:]])
        self.assertEqual(n._read('http://article.example/a'), 'http://article.example/\ud55c.jpg')

    def test_batch_runs_lookups_in_parallel_and_keeps_order(self):
        import threading, time
        seen, lock = [], threading.Lock()
        def slow(url):
            with lock: seen.append(threading.get_ident())
            time.sleep(0.2)
            return url + '.jpg'
        n._cache['https://article.example/cached'] = (time.monotonic() + 60, 'https://cdn.example/c.jpg')
        urls = ['https://article.example/%d' % i for i in range(5)] + ['https://article.example/cached', 'https://article.example/0']
        with patch.object(n, '_read', side_effect=slow):
            start = time.monotonic()
            items = n.lookup_many(urls)['items']
            took = time.monotonic() - start
        self.assertLess(took, 0.6)
        self.assertEqual([i['url'] for i in items], urls[:6])
        self.assertEqual(items[5]['image'], 'https://cdn.example/c.jpg')
        self.assertTrue(all(i['status'] == 'ok' for i in items))
        self.assertEqual(len(seen), 5)

    def test_batch_is_capped_and_slow_items_report_busy(self):
        import threading
        gate = threading.Event()
        def stuck(url):
            gate.wait(2)
            return ''
        with patch.object(n, '_read', side_effect=stuck), patch.object(n, 'BATCH_WAIT', 0.1):
            items = n.lookup_many(['https://article.example/%d' % i for i in range(20)])['items']
        gate.set()
        self.assertEqual(len(items), n.BATCH_MAX)
        self.assertTrue(all(i['status'] == 'busy' for i in items))
        n._pool.submit(lambda: None).result()  # let workers release slots
        import time; time.sleep(0.2)
        self.assertTrue(n._slots.acquire(blocking=False)); n._slots.release()

if __name__ == '__main__': unittest.main()
