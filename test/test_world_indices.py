import copy
from datetime import datetime
import pathlib
import sys
import tempfile
import unittest
from unittest.mock import patch, Mock
sys.path.insert(0,str(pathlib.Path(__file__).resolve().parents[1]/'scripts/cloud-vm'))
import world_indices as w

NOW=datetime(2026,12,17,21,tzinfo=w.KST)
def quote(price='100',rate='-1',date='20261217'):
    return {'output1':{'ovrs_nmix_prpr':price,'prdy_ctrt':rate,'prdy_vrss_sign':'5'},
            'output2':[{'stck_bsop_date':date,'ovrs_nmix_prpr':price}]}


class WorldIndicesTest(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.path=patch.object(w,'PATH',pathlib.Path(self.temp.name)/'snapshot.json');self.path.start();self.addCleanup(self.path.stop)
        w._rows.clear();w._loaded=False;w._running=False;w._attempt=0;w._completed=0

    def test_dated_valid_quote_preserves_provenance(self):
        r=w.foreign_quote(quote(),NOW)
        self.assertEqual((r['price'],r['changeRate'],r['asOfDate']),(100,-1,'2026-12-17'))
        self.assertEqual(r['receivedAt'],NOW.isoformat())

    def test_zero_missing_nonfinite_and_future_never_become_normal(self):
        for raw in [quote('0'),quote('NaN'),quote(rate=''),quote(date='20261218'),{'output1':quote()['output1'],'output2':[]}]:
            with self.subTest(raw=raw),self.assertRaises(ValueError):w.foreign_quote(raw,NOW)
        raw=quote();raw['output2'][0]['ovrs_nmix_prpr']='120'
        with self.assertRaises(ValueError):w.foreign_quote(raw,NOW)

    def test_old_date_is_not_relabelled_today(self):
        r=w.foreign_quote(quote(date='20261130'),NOW)
        self.assertEqual(r['status'],'old');self.assertEqual(r['asOfDate'],'2026-11-30')

    def test_domestic_uses_existing_kis_snapshot_without_new_provider(self):
        data={'lastSuccessAt':'2026-12-17T20:00:00+09:00','rows':[{'date':'2026-12-16','close':100},{'date':'2026-12-17','close':102}]}
        with patch.object(w.index_daily_history,'peek',return_value=data) as peek:
            r=w.domestic_quote('KOSPI');peek.assert_called_once_with('KOSPI')
        self.assertEqual(r['changeRate'],2);self.assertEqual(r['receivedAt'],data['lastSuccessAt'])

    def test_single_worker_and_no_unbounded_url_or_code_inputs(self):
        with patch.object(w.threading,'Thread') as thread:
            a=w.snapshot();b=w.snapshot()
            self.assertEqual(thread.call_count,1)
        self.assertTrue(a['refreshing']);self.assertEqual(len(a['items']),36)
        self.assertEqual(len({r['iso'] for r in a['items']}),28)
        self.assertFalse(a['liveVerified'])
        self.assertTrue(all(r['price'] is None and r['changeRate'] is None for r in b['items']))
        self.assertTrue(all(r['source']=='KIS' and r['timePrecision']=='date' and r['delayStatus']=='not_provided' for r in a['items']))

    def test_failure_retains_old_values_and_actual_dates(self):
        old={'price':100,'changeRate':1,'asOfDate':'2026-12-16','receivedAt':'2026-12-16T12:00:00+09:00','status':'available'}
        w._rows['SPX']=copy.deepcopy(old)
        one=[next(x for x in w.CATALOG if x[5]=='SPX')]
        with patch.object(w,'CATALOG',one),patch.dict(w.os.environ,{'KIS_APPKEY':'test','KIS_APPSECRET':'test'}),patch.object(w.kis_client,'get_token',return_value='test'),patch.object(w.kis_client,'_get_domestic_quote',side_effect=RuntimeError()),patch.object(w.time,'sleep'):
            w._refresh()
        self.assertEqual(w._rows['SPX'],dict(old,status='stale'))
        self.assertTrue(w.PATH.exists())

    def test_token_failure_does_not_hide_domestic_snapshot(self):
        kr=[w.CATALOG[0]]
        with patch.object(w,'CATALOG',kr),patch.dict(w.os.environ,{'KIS_APPKEY':'test','KIS_APPSECRET':'test'}),patch.object(w.kis_client,'get_token',side_effect=RuntimeError()),patch.object(w,'domestic_quote',return_value={'price':100,'changeRate':1,'asOfDate':'2026-12-17','status':'available'}):
            w._refresh()
        self.assertEqual(w._rows['KOSPI']['price'],100)


if __name__=='__main__':unittest.main()
