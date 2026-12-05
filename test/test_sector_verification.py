import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from sector_verification import assess
from build_company_profiles import load_universe
from build_site_sectors import build


class VerificationTests(unittest.TestCase):
    def test_source_success_is_not_a_revenue_audit(self):
        row = dict(industry='발전설비', classificationSource='명시된 주력 사업', classificationEvidence='발전 기자재 전문기업')
        result = assess(row, dict(status='retrieved', identityMatched=True, retrievedAt='2026-12-06', paragraphs=['발전 기자재 전문기업']))
        self.assertEqual(result['decisionMethod'], 'B1')
        self.assertTrue(result['evidenceTextMatched'])
        self.assertFalse(result['revenueComparison'])
        self.assertIsNone(result['confidence'])
        self.assertIsNone(result['publishedAt'])

    def test_foreign_or_missing_overview_needs_review(self):
        row = dict(industry='금융', classificationSource='표준 업종 매핑')
        self.assertTrue(assess(row, dict(status='retrieved', identityMatched=False))['reviewRequired'])
        self.assertTrue(assess(row, dict(status='empty'))['reviewRequired'])

    def test_equities_are_not_removed_for_a_spac_substring(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'krx_map.js'
            path.write_text('window.KRX_MAP=' + json.dumps({'아인스팩씨엔에스':'206400','테스트스팩12호':'123456','CJ':'001040','CJ4우(전환)':'00104K'}) + ';\nwindow.KRX_ETF_NAMES=[];', encoding='utf-8')
            _, aliases = load_universe(path)
            self.assertIn('206400', aliases)
            self.assertNotIn('123456', aliases)
            self.assertEqual(aliases['00104K'], '001040')

    def test_live_manifest_contract_and_specific_corrections(self):
        rows, meta, _ = build()
        self.assertNotIn('0106J0', rows)
        self.assertNotIn('0120X0', rows)
        for code in ['001390', '006840', '012320', '078930', '383800', '402340']:
            self.assertEqual(rows[code]['industry'], '지주·복합기업')
        self.assertEqual(rows['289930']['industry'], '반도체 제조')
        self.assertEqual(rows['00104K']['companyCode'], '001040')
        self.assertEqual(rows['007815']['companyCode'], '007810')
        self.assertEqual(rows['008355']['companyCode'], '008350')
        for row in rows.values():
            if row.get('detailEvidence') and row['classificationSource'] == '검토된 제품·공정 역할':
                self.assertEqual(row['classificationEvidence'], row['detailEvidence']['statement'])
            self.assertIn('verification', row)
            self.assertFalse(row['verification']['revenueComparison'])
        self.assertEqual(meta['version'], 'familiar-v3')


if __name__ == '__main__':
    unittest.main()
