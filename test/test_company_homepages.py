# -*- coding: utf-8 -*-
import os
import sys
import unittest

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'scripts')))
import build_company_homepages as homepages  # noqa: E402


class NormalizeHomepageTests(unittest.TestCase):
    def test_adds_scheme_and_trims(self):
        self.assertEqual(homepages.normalize_homepage('www.samsung.com'), 'http://www.samsung.com')
        self.assertEqual(homepages.normalize_homepage('http://www.hyundai.com/'), 'http://www.hyundai.com')
        self.assertEqual(homepages.normalize_homepage('https://a.co.kr/main'), 'https://a.co.kr/main')

    def test_takes_first_of_multiple(self):
        self.assertEqual(homepages.normalize_homepage('www.a.com, www.b.com'), 'http://www.a.com')

    def test_rejects_unsafe_or_invalid(self):
        for value in ('javascript:alert(1)', '-', '', None, 'localhost', 'http://user:p@x.com', 'ftp://x.com'):
            self.assertIsNone(homepages.normalize_homepage(value), value)


if __name__ == '__main__':
    unittest.main()
