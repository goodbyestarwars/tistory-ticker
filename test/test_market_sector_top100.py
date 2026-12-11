"""Bounded cap-universe and raw-USD regressions without importing server startup."""
import ast
import math
import pathlib
import re
import time
import types
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]

def functions(path, names, env):
    tree = ast.parse((ROOT / path).read_text(encoding='utf-8'))
    selected = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name in names]
    exec(compile(ast.Module(body=selected, type_ignores=[]), path, 'exec'), env)
    return env

class CapUniverseTests(unittest.TestCase):
    def test_domestic_two_pages_filter_and_order(self):
        def row(i, kind='stock', cap=None):
            amount = cap if cap is not None else 100000000 * (300-i)
            return dict(itemCode=f'{i:05d}0',stockName=f'Company{i}',
                        stockEndType=kind,marketValueRaw=amount,marketValue=amount/1e8,
                        closePriceRaw=10000,fluctuationsRatio='1.5')
        calls=[]
        def get_json(url, timeout):
            calls.append(url)
            rows = [row(i) for i in (range(1,91) if len(calls)==1 else range(91,111))]
            if len(calls)==1:
                rows += [row(120,'etf'),dict(row(121),itemCode='012345'),
                         dict(row(122),stockName='시험스팩'),row(1),
                         dict(row(123),marketValue=1),row(124,cap=float('nan'))]
            return dict(stockListCategoryType='KOSPI',stocks=rows)
        module=types.ModuleType('market_temp_data');module._get_json=get_json
        prior=sys.modules.get('market_temp_data')
        sys.modules['market_temp_data']=module
        try:
            env=dict(math=math,re=re,time=time,industry_classification=types.SimpleNamespace(label=lambda info:(info or {}).get('industry'),load_map=lambda:{'000010':{'sector':'IT','industry':'반도체와반도체장비'},'000020':{'sector':'소재','industry':'소재'},'000040':{'sector':'건강관리','industry':'제약과생물공학'}}),
                     _WICS_INDUSTRY_TO_CUSTOM={'제약과생물공학':'제약/바이오','반도체와반도체장비':'반도체부품소재/공정'},
                     load_custom_sector_map=lambda:{'000010':'반도체'},
                     _number=lambda x:float(str(x).replace(',','')) if x is not None else None)
            functions('scripts/cloud-vm/market_board.py',{'_fetch_domestic_cap_top100','_map_sector'},env)
            data=env['_fetch_domestic_cap_top100']('kospi',100)
            self.assertEqual(len(data['rows']),100)
            self.assertEqual(len(calls),2)
            self.assertEqual(len({r['code'] for r in data['rows']}),100)
            self.assertEqual(data['rows'][0]['code'],'000010')
            self.assertEqual(data['rows'][-1]['code'],'001000')
            # 37개 섹터가 있으면 그것, 없으면 WICS 대분류, 둘 다 없으면 미분류.
            by_code={r['code']:r for r in data['rows']}
            self.assertEqual((by_code['000010']['sector'],by_code['000010']['sector_source']),('반도체와반도체장비','9Pay-business-2026-12-05'))
            self.assertEqual((by_code['000020']['sector'],by_code['000020']['sector_source']),('소재','9Pay-business-2026-12-05'))
            self.assertEqual(by_code['000030']['sector'],'업종 미확인')
            # 37개 섹터에 없고 뜻이 같은 WICS 업종이면 그 섹터 이름으로.
            self.assertEqual((by_code['000040']['sector'],by_code['000040']['sector_source']),('제약과생물공학','9Pay-business-2026-12-05'))
        finally:
            if prior is None: sys.modules.pop('market_temp_data',None)
            else: sys.modules['market_temp_data']=prior

    def test_us_native_dollars_normalized_and_bad_units_rejected(self):
        calls=[]
        def fetch(*args):
            calls.append(args)
            return [dict(symb='AAPL',tomv='5177386894000',shar='14532200000',last_org='356.2700'),
                    dict(symb='BAD',tomv='5177386',shar='14532200000',last_org='356.2700')]
        env={'_fetch_us_rank_rows':fetch}
        functions('scripts/cloud-vm/kis_client.py',{'fetch_us_market_cap_rank'},env)
        rows=env['fetch_us_market_cap_rank']('token','key','secret','NAS',100)
        self.assertAlmostEqual(rows[0]['tomv'],5177386.894)
        self.assertIsNone(rows[1]['tomv'])
        self.assertEqual(calls[0][-2]['CURR_GB'],'1')
        self.assertIn('KEYB',calls[0][-2])
        self.assertEqual(calls[0][-1],100)

class CustomSectorMapTests(unittest.TestCase):
    def _env(self):
        import logging
        env=dict(time=time,logger=logging.getLogger('t'),_WICS_MAP_TTL_SEC=60,
                 _CUSTOM_SECTOR_SKIP=frozenset({'코스피 3대장'}),_custom_sector_cache={'t':0,'data':{}})
        functions('scripts/cloud-vm/market_board.py',{'load_custom_sector_map'},env)
        return env

    def test_first_industry_sector_wins_and_broad_bucket_skipped(self):
        module=types.ModuleType('sector_cards')
        module.load_static_sector_map=lambda:{
            '코스피 3대장':[{'code':'005930'}],
            '반도체':[{'code':'005930'},{'code':'000660'}],
            '우주항공':[{'code':'012450'}],
            '방위산업':[{'code':'012450'}]}
        prior=sys.modules.get('sector_cards'); sys.modules['sector_cards']=module
        try:
            got=self._env()['load_custom_sector_map']()
            self.assertEqual(got,{'005930':'반도체','000660':'반도체','012450':'우주항공'})
        finally:
            if prior is None: sys.modules.pop('sector_cards',None)
            else: sys.modules['sector_cards']=prior

    def test_real_sector_file_has_primary_for_large_caps(self):
        path=str(ROOT/'scripts'/'cloud-vm')
        if path not in sys.path: sys.path.insert(0,path)
        prior=sys.modules.pop('sector_cards',None)
        try:
            got=self._env()['load_custom_sector_map']()
        finally:
            if prior is not None: sys.modules['sector_cards']=prior
        self.assertEqual(got.get('005930'),'반도체')
        self.assertEqual(got.get('247540'),'2차전지')
        self.assertEqual(got.get('086520'),'2차전지')

    def test_wics_mapping_targets_are_real_custom_sectors(self):
        import ast as _ast
        tree=_ast.parse((ROOT/'scripts'/'cloud-vm'/'market_board.py').read_text(encoding='utf-8'))
        node=next(n for n in tree.body if isinstance(n,_ast.Assign) and getattr(n.targets[0],'id','')=='_WICS_INDUSTRY_TO_CUSTOM')
        mapping=_ast.literal_eval(node.value)
        got=self._env()['load_custom_sector_map']()
        self.assertTrue(set(mapping.values()) <= set(got.values()), set(mapping.values())-set(got.values()))


if __name__ == '__main__':
    unittest.main()
