import ast
import math
import re
import sys
import threading
import types
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

class FuturesFlow(unittest.TestCase):
    def setUp(self):
        path = Path(__file__).resolve().parents[1] / 'scripts/cloud-vm/investor_trend.py'
        tree = ast.parse(path.read_text(encoding='utf-8'))
        names = ('parse_futures_investors', 'futures_activity_details', 'get_kis_futures_result',
                 'parse_naver_futures_trend', 'get_futures_result')
        self.clock = 1000
        self.calls = 0
        self.failure = False
        self.payload = {'output': [{prefix + '_' + suffix: str(value)
            for prefix in ('frgn', 'orgn', 'prsn')
            for suffix, value in [('shnu_vol', 12), ('seln_vol', 10), ('ntby_qty', 2)]}]}
        def fetch(*args):
            self.calls += 1
            if self.failure:
                raise RuntimeError('upstream unavailable')
            return self.payload
        self.naver = {'bizdate': '20261130', 'personalValue': '-1,733', 'foreignValue': '-12,840', 'institutionalValue': '+14,557'}
        self.naver_calls = 0
        def naver_json(url):
            self.naver_calls += 1
            if self.failure:
                raise RuntimeError('upstream unavailable')
            assert url == 'https://m.stock.naver.com/api/index/FUT/trend'
            return dict(self.naver)
        sys.modules['domestic_futures'] = types.SimpleNamespace(_get_json=naver_json)
        self.addCleanup(sys.modules.pop, 'domestic_futures', None)
        self.env = dict(math=math, re=re, time=types.SimpleNamespace(monotonic=lambda: self.clock),
            datetime=datetime, KST=timezone(timedelta(hours=9)), _futures_flow_cache=None,
            _futures_flow_retry_at=0, _futures_flow_lock=threading.Lock(),
            _naver_flow_cache=None, _naver_flow_retry_at=0, _naver_flow_lock=threading.Lock(),
            FUTURES_FLOW_UNIT='eok', NAVER_FUTURES_TREND_URL='https://m.stock.naver.com/api/index/FUT/trend',
            kis_client=types.SimpleNamespace(get_token=lambda *a: 'fixture', fetch_futures_investors=fetch))
        exec(compile(ast.Module(body=[n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in names], type_ignores=[]), str(path), 'exec'), self.env)

    def test_quantities_and_missing_or_inconsistent_values(self):
        parse = self.env['parse_futures_investors']
        self.assertEqual(parse(self.payload)['foreign']['net'], 2)
        row = self.payload['output'][0]
        for value in ('', 'bad', 'nan', '1.5', '3'):
            row['frgn_ntby_qty'] = value
            with self.assertRaises(ValueError):
                parse(self.payload)
        row.update(frgn_shnu_vol='0', frgn_seln_vol='0', frgn_ntby_qty='0')
        self.assertEqual(parse(self.payload)['foreign']['net'], 0)

    def test_whole_market_counts_require_other_and_balanced_sides(self):
        get = self.env['get_kis_futures_result']
        self.assertIsNone(get('fixture', 'fixture')['totalContracts'])
        row = self.payload['output'][0]
        row.update(etc_corp_shnu_vol='1', etc_corp_seln_vol='7', etc_corp_ntby_vol='-6')
        self.clock += 301
        data = get('fixture', 'fixture')
        self.assertEqual(data['totalContracts'], 37)
        self.assertEqual(data['participants']['other']['net'], -6)
        row.update(etc_corp_seln_vol='6', etc_corp_ntby_vol='-5')
        self.clock += 301
        self.assertIsNone(get('fixture', 'fixture')['totalContracts'])
        row.update(etc_corp_shnu_vol='', etc_corp_ntby_vol='bad')
        self.clock += 301
        data = get('fixture', 'fixture')
        self.assertTrue(data['available'])
        self.assertIsNone(data['totalContracts'])

    def test_cache_throttle_and_stale_failure(self):
        get = self.env['get_kis_futures_result']
        self.assertTrue(get('fixture', 'fixture')['available'])
        get('fixture', 'fixture')
        self.assertEqual(self.calls, 1)
        self.clock += 301
        self.failure = True
        stale = get('fixture', 'fixture')
        self.assertTrue(stale['stale'])
        self.assertEqual(stale['participants']['foreign']['net'], 2)
        get('fixture', 'fixture')
        self.assertEqual(self.calls, 2)

    # 2026-11-30: 화면 소스는 네이버(억원·당일 누적 순매수). 값·기준일 검증, 5분 캐시, 실패 시 이전 값 stale 유지.
    def test_naver_trend_parse_and_validation(self):
        parse = self.env['parse_naver_futures_trend']
        participants, day = parse(self.naver)
        self.assertEqual(day, '2026-11-30')
        self.assertEqual({k: v['net'] for k, v in participants.items()}, {'foreign': -12840, 'institution': 14557, 'individual': -1733})
        for key, value in (('foreignValue', ''), ('foreignValue', None), ('institutionalValue', '1.5'), ('personalValue', 'N/A'),
                           ('bizdate', ''), ('bizdate', '20261340')):
            broken = dict(self.naver, **{key: value})
            with self.assertRaises(ValueError):
                parse(broken)
        self.assertEqual(parse(dict(self.naver, foreignValue='0'))[0]['foreign']['net'], 0)  # 명시적 0은 유지

    def test_naver_snapshot_cache_and_stale(self):
        get = self.env['get_futures_result']
        data = get()
        self.assertTrue(data['available'] and not data['stale'])
        self.assertEqual((data['unit'], data['source'], data['sourceDate']), ('eok', 'naver', '2026-11-30'))
        self.assertIsNone(data['totalContracts'])
        get()
        self.assertEqual((self.naver_calls, self.calls), (1, 0))  # KIS는 부르지 않는다
        self.clock += 301
        self.failure = True
        stale = get()
        self.assertTrue(stale['stale'])
        self.assertEqual(stale['participants']['foreign']['net'], -12840)

if __name__ == '__main__':
    unittest.main()

