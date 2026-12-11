"""Classification provenance, coverage and unchanged strategy candidate data."""
import copy
import hashlib
import json
from pathlib import Path
import sqlite3
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts/cloud-vm'))
sys.path.insert(0, str(ROOT / 'scripts'))
import industry_classification as industry
import import_krics_map as importer
import sector_rotation
import market_temp_data


class KricsTests(unittest.TestCase):
    def test_complete_unique_source_and_hierarchy(self):
        mapping = industry.load_map()
        # 신규 상장 자동 동기화(listing-sync)가 종목을 더하므로 고정 개수 대신 하한과 그룹 합계 일치를 본다.
        self.assertGreaterEqual(len(mapping), 2732)
        self.assertEqual(len({r['sectorCode'] for r in mapping.values() if r.get('sectorCode')}), 9)
        self.assertEqual(len({r['industryCode'] for r in mapping.values() if r.get('industryCode')}), 24)
        self.assertTrue(all(r['industryCode'].startswith(r['sectorCode']) for r in mapping.values() if r.get('industryCode')))
        self.assertEqual(sum(len(rows) for rows in industry.groups().values()), len(mapping))
        self.assertEqual(mapping['005930']['officialIndustry'], '반도체 및 디스플레이')
        self.assertEqual(mapping['373220']['officialIndustry'], '배터리 및 전기장비')
        self.assertEqual(mapping['035420']['officialSector'], '미디어·콘텐츠')

    def test_reject_partial_or_empty_pdf(self):
        with self.assertRaises(ValueError):
            importer.parse_pages(['A005930\nKR7005930003\n삼성전자\n'])
        with self.assertRaises(ValueError):
            importer.parse_pages([''])

    def test_unknown_is_not_inferred(self):
        payload = {'categories': {'test': {'sectors': {'IT': {'matches': [
            {'code':'NOTNEW', 'sector':'IT', 'score':80}]}}}}}
        out = industry.display_rows(payload)
        self.assertIn('업종 미확인', out['categories']['test']['sectors'])

    def test_candidates_and_calculation_values_unchanged(self):
        payload = {'categories': {'targetPriceGap': {'sectors': {
            'IT': {'name':'IT', 'matches': [dict(code='005930', sector='IT', score=81, targetPrice=123456),
                                            dict(code='373220', sector='IT', score=72, targetPrice=987654)]}}},
            'etfReturn': {'sectors': {'ETF': {'matches':[dict(code='069500', sector='ETF')]}}}}}
        before = copy.deepcopy(payload)
        out = industry.display_rows(payload)
        self.assertEqual(payload, before)
        self.assertEqual(out['categories']['etfReturn'], payload['categories']['etfReturn'])
        after = [r for g in out['categories']['targetPriceGap']['sectors'].values() for r in g['matches']]
        self.assertEqual({r['code']:r['targetPrice'] for r in after}, {'005930':123456, '373220':987654})
        self.assertTrue(all(r['calculationSector']=='IT' for r in after))
        self.assertEqual(len(after), 2)

    def test_rotation_keeps_old_history(self):
        with sqlite3.connect(':memory:') as conn:
            conn.execute('CREATE TABLE sector_rotation_daily (note TEXT)')
            conn.execute("INSERT INTO sector_rotation_daily VALUES ('old-theme-history')")
            sector_rotation.ensure_schema(conn)
            self.assertEqual(conn.execute('SELECT note FROM sector_rotation_daily').fetchone()[0], 'old-theme-history')
            self.assertEqual(conn.execute('SELECT COUNT(*) FROM sector_rotation_familiar_v3_daily').fetchone()[0], 0)

    def test_flow_does_not_double_count_theme_memberships(self):
        quotes = [dict(code='005930', price=100, volume=10, changeRate=-3)]
        universe = [dict(code='005930', name='삼성전자', sectors=['반도체','코스피 3대장'])]
        rows = market_temp_data.build_industry_flow(quotes, universe)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['industry'], '반도체 제조')
        self.assertEqual(rows[0]['trade_amount'], 1000)
        self.assertEqual(rows[0]['avg_change_rate'], -3)

    def test_rank_history_is_separate(self):
        with sqlite3.connect(':memory:') as conn:
            conn.execute('CREATE TABLE market_temp_industry_rank (date TEXT, rank INTEGER, industry TEXT)')
            conn.execute("INSERT INTO market_temp_industry_rank VALUES ('2026-12-04',1,'반도체')")
            conn.execute(market_temp_data.INDUSTRY_RANK_TABLE_DDL)
            market_temp_data.record_industry_ranks(conn,'2026-12-05',[dict(industry='소재')])
            self.assertEqual(conn.execute('SELECT industry FROM market_temp_industry_rank').fetchone()[0], '반도체')
            self.assertEqual(conn.execute('SELECT industry FROM market_temp_familiar_v3_industry_rank').fetchone()[0], '소재')


if __name__ == '__main__':
    unittest.main()
