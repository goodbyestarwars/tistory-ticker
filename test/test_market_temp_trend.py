import json
import sqlite3
import sys
import unittest
from datetime import date
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts/cloud-vm'))
import market_temp_extras as extras

class TrendTests(unittest.TestCase):
    def setUp(self):
        self.db=sqlite3.connect(':memory:')
        self.db.executescript('''CREATE TABLE market_temp_close_history(date TEXT,overview_json TEXT);
          CREATE TABLE market_temp_snapshot(date TEXT,components_json TEXT,breadth_json TEXT,updated_at TEXT);
          CREATE TABLE investor_trend_daily(market TEXT,date TEXT,frgn_amt REAL,orgn_amt REAL);''')
        self.indices={m:{'rows':[dict(date='2026-12-%02d'%d,close=v,confirmed=True) for d,v in [(1,100),(2,110),(3,105),(4,90)]]} for m in ('KOSPI','KOSDAQ')}
        for d in [1,2,3,4]:
            day='2026-12-%02d'%d
            breadth={'byMarket':{m:{'total':100,'up':80-d*10} for m in self.indices}}
            self.db.execute('INSERT INTO market_temp_snapshot VALUES (?,?,?,?)',(day,None,json.dumps(breadth),day+' 16:00:00'))
            for m in self.indices:
                self.db.execute('INSERT INTO investor_trend_daily VALUES (?,?,?,?)',(m,'202612%02d'%d,10 if d<4 else -20,0))

    def tearDown(self):self.db.close()

    def result(self):return extras.trend_overview(self.db,date(2026,12,1),date(2026,12,5),self.indices)

    def test_calendar_trading_and_weekend_end_are_distinct(self):
        r=self.result();self.assertEqual((r['calendarDays'],r['tradingDays'],r['observedSessions']),(5,4,4))
        self.assertEqual(r['lastConfirmedDate'],'2026-12-04')
        self.assertNotIn('2026-12-05',[p['date'] for p in r['points']])

    def test_confirmed_rebased_indices_and_period_return(self):
        r=self.result();self.assertEqual(r['points'][0]['markets']['KOSPI']['indexed'],100)
        self.assertEqual(r['points'][-1]['markets']['KOSPI']['indexed'],90)
        self.assertEqual(r['summary']['KOSPI']['periodChangePct'],-10)
        self.assertEqual(r['summary']['KOSPI']['peakDate'],'2026-12-02')
        self.assertAlmostEqual(r['summary']['KOSPI']['drawdownFromPeakPct'],-18.18)
        self.assertTrue(any(b['kind']=='turn' and '12-04' in b['text'] for b in r['briefing']))

    def test_missing_day_is_not_connected_or_zero_filled(self):
        self.indices['KOSPI']['rows'][1]['confirmed']=False
        r=self.result();self.assertIsNone(r['points'][1]['markets']['KOSPI']['close'])
        self.assertIsNone(r['points'][1]['markets']['KOSPI']['indexed'])
        self.assertIsNone(r['points'][2]['markets']['KOSPI']['dailyChangePct'],'missing preceding session cannot become a one-day return')
        self.assertEqual(r['summary']['KOSPI']['observations'],3)

    def test_partial_supply_never_produces_a_period_total(self):
        self.db.execute("DELETE FROM investor_trend_daily WHERE date='20261202'")
        r=self.result();self.assertIsNone(r['points'][1]['markets']['KOSPI']['foreignNet'])
        self.assertFalse(any(b['kind']=='flow' for b in r['briefing']))
        self.assertTrue(any(b['kind']=='flow-turn' and '12-04' in b['text'] for b in r['briefing']))

    def test_actual_zero_is_not_missing_and_units_unchanged(self):
        self.db.execute("UPDATE investor_trend_daily SET frgn_amt=0 WHERE date='20261201'")
        r=self.result();self.assertEqual(r['points'][0]['markets']['KOSPI']['foreignNet'],0)
        self.assertEqual(r['points'][0]['markets']['KOSPI']['institutionNet'],0)
        self.assertTrue(any(b['kind']=='flow' and '억원' in b['text'] for b in r['briefing']))

    def test_no_schema_creation_reconstruction_or_writes(self):
        before=self.db.total_changes;self.result();self.assertEqual(before,self.db.total_changes)
        with sqlite3.connect(':memory:') as empty:
            r=extras.trend_overview(empty,date(2026,12,1),date(2026,12,5),{})
            self.assertEqual(r['observedSessions'],0)
            self.assertEqual(empty.execute('select count(*) from sqlite_master').fetchone()[0],0)

    def test_no_false_period_return_for_a_single_record(self):
        self.indices={m:{'rows':v['rows'][:1]} for m,v in self.indices.items()}
        self.assertIsNone(self.result()['summary']['KOSPI']['periodChangePct'])

    def test_reject_invalid_or_unbounded_period(self):
        for a,b in [(date(2026,12,5),date(2026,12,1)),(date(2025,1,1),date(2026,12,5))]:
            with self.assertRaises(ValueError):extras.trend_overview(self.db,a,b,self.indices)

if __name__=='__main__':unittest.main()
