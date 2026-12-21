# -*- coding: utf-8 -*-
import os
import sys
import unittest
from datetime import date

CLOUD_VM_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))
if CLOUD_VM_DIR not in sys.path:
    sys.path.insert(0, CLOUD_VM_DIR)

import broker_news  # noqa: E402

TODAY = date(2026, 12, 22)


def _item(title, description, pub, link='https://example.com/a', source='example.com'):
    return {'title': title, 'description': description, 'pubDate': pub, 'link': link, 'source': source}


class AmountTests(unittest.TestCase):
    def _amounts(self, text):
        return [broker_news.parse_amount(m) for m in broker_news._AMOUNT_RE.finditer(text)]

    def test_korean_units(self):
        self.assertEqual(self._amounts('17만5000원에서 10만원으로'), [175000, 100000])
        self.assertEqual(self._amounts('13만9000원에서 10만2천원'), [139000, 102000])
        self.assertEqual(self._amounts('목표주가 130만 원'), [1300000])
        self.assertEqual(self._amounts('7,000원'), [7000])


class ExtractTests(unittest.TestCase):
    def test_real_headline_patterns_for_hanwha_ocean(self):
        items = [
            _item('한화오션, VLCC 수주에도 원가 부담…iM증권 11월 목표가 7만원',
                  '유지하면서 목표주가를 7만원으로 낮췄다. 15일 오전 9시 24분 기준 한화오션 주가는 전 거래일보다 550원(1....',
                  'Tue, 15 Dec 2026 09:30:00 +0900'),
            _item('iM증권, 한화오션 목표가 7만원으로 하향…"수주·원가 부담 반영"',
                  "iM증권이 한화오션(042660)에 대한 투자의견 '매수(BUY)'를 유지하면서 목표주가를 7만원으로 낮췄다.",
                  'Mon, 30 Nov 2026 18:26:00 +0900'),
            _item('[종목뷰]한화오션, LNG선 11척 수주', "투자의견은 '매수', 목표주가는 9만원을 유지했다. 16일 IBK투자증권에 따르면 한화오션은 지난 8~9일 수주했다.",
                  'Wed, 16 Dec 2026 09:06:00 +0900'),
            _item('"한화오션, LNG선 11척 따냈지만…"', "IBK투자증권은 16일 한화오션에 대해 투자의견 '매수'와 목표주가 9만원(15일 기준)을 그대로 유지했다.",
                  'Wed, 16 Dec 2026 14:22:00 +0900'),
            _item('올해 수주 호황에도 목표가 줄하향', 'iM증권은 지난달 27일 HD현대중공업의 목표주가를 53만원에서 46만원으로, 한화오션은 9만8000원에서 7만원으로 낮췄다.',
                  'Sun, 13 Dec 2026 10:38:00 +0900'),
            _item('한화오션 주가 5만2200원 하락', '대신증권은 지난 3일 발간한 보고서에서 한화오션의 목표주가를 기존 13만9000원에서 10만2000원으로 26.6% 낮췄다.',
                  'Wed, 04 Nov 2026 11:00:00 +0900'),
        ]
        rows = {r['broker']: r for r in broker_news.extract_broker_targets(items, '한화오션', today=TODAY)}
        self.assertEqual(rows['iM증권']['targetPrice'], 70000)
        self.assertEqual(rows['iM증권']['previousTarget'], 98000)
        self.assertEqual(rows['iM증권']['opinion'], '매수')
        self.assertEqual(rows['IBK투자증권']['targetPrice'], 90000)
        self.assertEqual(rows['IBK투자증권']['opinion'], '매수')
        self.assertEqual(rows['대신증권']['targetPrice'], 102000)
        self.assertEqual(rows['대신증권']['previousTarget'], 139000)
        # 같은 문장의 다른 종목(HD현대중공업 46만원)이 섞이면 안 된다.
        self.assertNotIn(460000, [r['targetPrice'] for r in rows.values()])

    def test_hanwha_does_not_match_hanwha_ocean_or_broker(self):
        items = [
            _item('한화오션 목표가', '하나증권은 28일 한화오션의 목표주가를 17만5000원에서 10만원으로 낮췄다.',
                  'Wed, 28 Oct 2026 07:40:00 +0900'),
            _item('한화투자증권 "한화에어로, 자회사 가치↓"', '한화투자증권은 한화에어로스페이스 목표주가 130만원을 유지했다.',
                  'Wed, 02 Dec 2026 14:42:00 +0900'),
            _item('흥국證 "한화, 목표가 상향"', '흥국증권은 17일 한화에 대해 투자의견 ‘매수’를 유지하고 목표주가를 기존 11만5000원에서 12만 원으로 상향 조정했다.',
                  'Thu, 17 Dec 2026 09:00:00 +0900'),
        ]
        rows = broker_news.extract_broker_targets(items, '한화', today=TODAY)
        self.assertEqual([(r['broker'], r['targetPrice']) for r in rows], [('흥국증권', 120000)])

    def test_history_chain_average_and_old_articles_are_dropped(self):
        items = [
            _item('t', '한화오션 목표주가는 2024년 10월 3만9000원에서 2025년 2월 7만2000원, 7월 9만8000원을 거쳐 IBK투자증권이 내렸다.',
                  'Wed, 16 Dec 2026 14:22:00 +0900'),
            _item('t', '삼성증권은 한화오션 목표주가 평균 9만원으로 집계했다.', 'Wed, 16 Dec 2026 14:22:00 +0900'),
            _item('t', '키움증권은 한화오션의 목표주가를 11만9000원으로 제시했다.', 'Mon, 01 Jun 2026 09:00:00 +0900'),
        ]
        self.assertEqual(broker_news.extract_broker_targets(items, '한화오션', today=TODAY), [])

    def test_latest_article_wins_per_broker(self):
        items = [
            _item('a', '대신증권은 한화오션의 목표주가를 13만9000원에서 10만2000원으로 낮췄다.', 'Wed, 04 Nov 2026 11:00:00 +0900'),
            _item('b', '대신증권은 한화오션의 목표주가를 10만2000원에서 9만원으로 낮췄다.', 'Mon, 15 Dec 2026 11:00:00 +0900'),
        ]
        rows = broker_news.extract_broker_targets(items, '한화오션', today=TODAY)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['targetPrice'], 90000)

    def test_past_history_and_discontinued_target_are_dropped(self):
        items = [_item('한투證 "코오롱티슈진, 신약 가치 하락 불가피…의견 중...',
                       "앞서 한국투자증권은 지난해 3월 코오롱티슈진의 목표주가를 10만원으로 제시한 이후 올해 5월 28만원까지 높였으나 지난 7월 투자의견을 '매수'에서 '중립'으로 하향하고 목표주가 제시를 중단했다.",
                       'Tue, 09 Dec 2026 09:00:00 +0900')]
        self.assertEqual(broker_news.extract_broker_targets(items, '코오롱티슈진', today=TODAY), [])

    def test_opinion_change_uses_latest_opinion(self):
        items = [_item('a', "삼성증권은 한화오션에 대해 투자의견을 '매수'에서 '중립'으로 낮추고 목표주가를 9만원에서 7만원으로 하향했다.",
                       'Mon, 15 Dec 2026 09:00:00 +0900')]
        rows = broker_news.extract_broker_targets(items, '한화오션', today=TODAY)
        self.assertEqual((rows[0]['targetPrice'], rows[0]['opinion']), (70000, '중립'))


if __name__ == '__main__':
    unittest.main()
