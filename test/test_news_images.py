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


if __name__ == '__main__': unittest.main()
