import hashlib
import sys
import unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import build_site_sectors as build
import site_sector_classifier as algorithm

class SiteSectorAlgorithmTests(unittest.TestCase):
    def test_policy_cases(self):
        algorithm.verify()

    def test_entire_equity_universe_and_provenance(self):
        rows,meta,groups=build.build()
        _,aliases=build.load_universe(ROOT/'data/krx_map.js')
        self.assertEqual(set(rows),set(aliases))
        self.assertEqual(sum(len(items) for items in groups.values()),len(rows))
        self.assertTrue(all(r['sector'] in algorithm.SECTORS for r in rows.values()))
        self.assertFalse(any('대기' in r['industry'] for r in rows.values()))
        self.assertTrue(all(rows[c]['sector']==rows[base]['sector'] for c,base in aliases.items()))
        self.assertEqual(rows['086520']['sector'],'2차전지')
        self.assertEqual(rows['042660']['sector'],'조선')
        self.assertEqual(rows['023160']['sector'],'기계·장비')
        self.assertEqual(rows['083650']['sector'],'발전설비')
        self.assertIn('원자력',rows['083650']['businessTags'])
        self.assertEqual(rows['347890']['sector'],'정보기술')
        self.assertEqual(rows['304100']['sector'],'AI')
        self.assertEqual(rows['277810']['sector'],'로봇')
        for code,label in {'000660':'메모리반도체','042700':'반도체 장비','033170':'반도체 패키징·검사','005290':'반도체 소재·부품','007660':'PCB·기판','036010':'수동부품','190510':'카메라·광학'}.items():
            self.assertEqual(rows[code]['sector'],label)
            self.assertTrue(rows[code]['detailEvidence']['source'])
        self.assertEqual(meta['version'],'familiar-v3')

    def test_all_provider_categories_have_mapping(self):
        self.assertEqual(len(build.STANDARD_TO_SITE),79)
        self.assertTrue(set(build.STANDARD_TO_SITE.values())<=set(algorithm.SECTORS))

    def test_deterministic_build_and_untouched_original_sources(self):
        paths=[ROOT/'data/krics-map.js',ROOT/'data/wics-map.js',ROOT/'data/krx_map.js']
        before={p:hashlib.sha256(p.read_bytes()).hexdigest() for p in paths}
        self.assertEqual(build.build(),build.build())
        self.assertEqual(before,{p:hashlib.sha256(p.read_bytes()).hexdigest() for p in paths})

if __name__=='__main__':unittest.main()
