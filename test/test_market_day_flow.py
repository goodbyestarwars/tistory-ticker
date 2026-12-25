import json
from pathlib import Path
import sqlite3
import sys
import unittest
from datetime import datetime, timezone, timedelta
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts/cloud-vm'))
import market_day_flow as flow
import industry_classification as industry
KST=timezone(timedelta(hours=9))

class DayFlowTests(unittest.TestCase):
 def test_first_actual_observation_no_backfill_and_restarts(self):
  with sqlite3.connect(':memory:') as c:
   result={'marketBreadthLive':True,'marketBreadth':{'total':{'up':80,'down':20,'total':100}}}
   first=flow.update(c,result,datetime(2026,12,7,11,3,tzinfo=KST),True)
   self.assertEqual([r['time'] for r in first['rows']],['11:00'])
   result['marketBreadth']['total']['up']=50
   same=flow.update(c,result,datetime(2026,12,7,11,14,tzinfo=KST),True)
   self.assertEqual(same['rows'][0]['breadth']['total']['up'],80)
   next_=flow.update(c,result,datetime(2026,12,7,11,16,tzinfo=KST),True)
   self.assertEqual([r['time'] for r in next_['rows']],['11:00','11:15'])
   self.assertEqual(len(flow.read(c,'2026-12-07')['rows']),2)
 def test_closed_day_and_after_close_do_not_stamp(self):
  with sqlite3.connect(':memory:') as c:
   self.assertEqual(flow.update(c,{},datetime(2026,12,5,11,tzinfo=KST),False)['rows'],[])
   self.assertEqual(flow.update(c,{},datetime(2026,12,7,16,tzinfo=KST),True)['rows'],[])
 def test_holiday_shows_last_stored_session_with_its_date(self):
  with sqlite3.connect(':memory:') as c:
   flow.update(c,{'marketBreadthLive':True,'marketBreadth':{'total':{'up':1}}},datetime(2026,12,24,11,tzinfo=KST),True)
   out=flow.update(c,{},datetime(2026,12,25,9,tzinfo=KST),False)
   self.assertEqual((out['date'],len(out['rows'])),('2026-12-24',1))
   self.assertEqual(flow.update(c,{},datetime(2026,12,28,8,tzinfo=KST),True)['rows'],[])
 def test_stale_breadth_is_not_recorded_as_live(self):
  with sqlite3.connect(':memory:') as c:
   out=flow.update(c,{'marketBreadthLive':False,'marketBreadth':{'total':{'up':99}}},datetime(2026,12,7,11,tzinfo=KST),True)
   self.assertIsNone(out['rows'][0]['breadth'])
 def test_only_fresh_same_day_investor_observation(self):
  with sqlite3.connect(':memory:') as c:
   c.execute('CREATE TABLE investor_trend_intraday(market TEXT,date TEXT,ind_amt REAL,frgn_amt REAL,orgn_amt REAL,updated_at TEXT)')
   c.execute("INSERT INTO investor_trend_intraday VALUES ('KOSPI','20261207',-80,100,-20,'2026-12-07T10:58:00+09:00')")
   c.execute("INSERT INTO investor_trend_intraday VALUES ('KOSDAQ','20261207',999,999,999,'2026-12-07T09:00:00+09:00')")
   out=flow.update(c,{},datetime(2026,12,7,11,tzinfo=KST),True)
   self.assertEqual(out['rows'][0]['investors']['KOSPI']['foreign'],100)
   self.assertEqual(out['rows'][0]['investors']['KOSPI']['individual'],-80)
   self.assertNotIn('KOSDAQ',out['rows'][0]['investors'])
 def test_requested_shared_sectors_and_official_fields(self):
  m=industry.load_map()
  for code,label in [('086520','2차전지'),('083650','원자력·발전설비'),('042660','조선'),('028260','건설·상사'),('383310','환경·오염저감'),('001460','섬유·의류')]:
   self.assertEqual(m[code]['industry'],label)
   self.assertTrue(m[code]['officialIndustry'])
  self.assertIn('패션',m['028260']['businessTags'])
  self.assertEqual(sum(map(len,industry.groups().values())),2562)

if __name__=='__main__':unittest.main()
