import sqlite3,sys,unittest
from pathlib import Path
from datetime import date
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts/cloud-vm'))
from market_temp_extras import historical_sections
class HistoricalSectionsTests(unittest.TestCase):
 def test_exact_dates_units_missing_and_original_rank_labels(self):
  c=sqlite3.connect(':memory:')
  c.execute('CREATE TABLE future_chart(symbol,date,close)')
  c.executemany('INSERT INTO future_chart VALUES (?,?,?)',[('BTC','20261204',100000000),('USDT','20261205',1500),('US10Y','2026-12-04',4.2)])
  c.execute('CREATE TABLE investor_trend_daily(market,date,frgn_amt,orgn_amt,ind_amt)')
  c.execute("INSERT INTO investor_trend_daily VALUES ('KOSPI','20261204',0,-100,100)")
  c.execute('CREATE TABLE market_temp_industry_rank(date,rank,industry)')
  c.executemany('INSERT INTO market_temp_industry_rank VALUES (?,?,?)',[('2026-12-04',1,'기존 테마 이름'),('2026-12-05',1,'현재 분류')])
  c.commit();before=c.total_changes
  r=historical_sections(c,date(2026,12,4))
  self.assertEqual(r['crypto'][0]['value'],100000000)
  self.assertEqual(r['crypto'][0]['unit'],'원')
  self.assertIsNone(r['crypto'][2]['value'])
  self.assertEqual(r['sectorRanks'],[dict(rank=1,industry='기존 테마 이름')])
  self.assertEqual(r['sectorClassification'],'기존 테마')
  self.assertEqual(r['sentiment'][3]['value'],0)
  self.assertEqual(r['sentiment'][3]['unit'],'억원')
  self.assertEqual(c.total_changes,before)
 def test_empty_database_keeps_missing_values_without_schema_creation(self):
  c=sqlite3.connect(':memory:');r=historical_sections(c,date(2026,12,4))
  self.assertTrue(all(x['value'] is None for k in ['glance','commodities','crypto','sentiment'] for x in r[k]))
  self.assertEqual(c.execute('SELECT count(*) FROM sqlite_master').fetchone()[0],0)
if __name__=='__main__':unittest.main()
