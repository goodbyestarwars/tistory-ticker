import ast
import json
import sqlite3
import sys
import types
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]

class FuturesObservationHistory(unittest.TestCase):
    def setUp(self):
        self.conn = sqlite3.connect(':memory:')
        tree = ast.parse((ROOT/'scripts/cloud-vm/db_schema.py').read_text(encoding='utf-8'))
        schema_env = {}
        nodes = [n for n in tree.body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id in ('SCHEMA','SIGNAL_REVIEW_SCHEMA','CHART_HISTORY_SCHEMA') for t in n.targets)]
        exec(compile(ast.Module(body=nodes,type_ignores=[]),'schema','exec'),schema_env)
        self.conn.executescript(schema_env['SCHEMA'])
        conn = self.conn
        class Proxy:
            def execute(self,*args):return conn.execute(*args)
            def commit(self):conn.commit()
            def close(self):pass
        tree = ast.parse((ROOT/'scripts/cloud-vm/investor_trend.py').read_text(encoding='utf-8'))
        nodes=[n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name in ('futures_activity_details','capture_futures_observation','get_futures_history')
               or isinstance(n,ast.Assign) and any(getattr(t,'id','')=='FUTURES_CAPTURE_END_MIN' for t in n.targets)]
        self.env=dict(json=json,datetime=datetime,timedelta=timedelta,KST=timezone(timedelta(hours=9)),db_schema=types.SimpleNamespace(get_conn=Proxy))
        exec(compile(ast.Module(body=nodes,type_ignores=[]),'history','exec'),self.env)
        self.clock=patch.dict(sys.modules,{'market_clock':types.SimpleNamespace(is_kr_trading_day=lambda d:d.weekday()<5)})
        self.clock.start();self.addCleanup(self.clock.stop);self.addCleanup(self.conn.close)

    def snapshot(self,stamp,net=100):
        return dict(available=True,stale=False,retrievedAt=stamp,participants={k:{'net':net} for k in ('foreign','institution','individual')})

    def test_observation_identity_staleness_session_and_persistence(self):
        stamp='2026-11-13T09:10:00+09:00';now=datetime.fromisoformat(stamp);data=self.snapshot(stamp)
        capture=self.env['capture_futures_observation']
        self.assertTrue(capture(data,now));self.assertTrue(capture(data,now))
        self.assertEqual(len(self.env['get_futures_history']('contracts')['observations']),1)
        self.assertFalse(capture(dict(data,stale=True),now))
        self.assertFalse(capture(data,now+timedelta(minutes=2)))
        self.assertFalse(capture(self.snapshot('2026-11-13T16:16:00+09:00'),datetime.fromisoformat('2026-11-13T16:16:00+09:00')))
        self.assertFalse(capture(self.snapshot('2026-11-14T09:10:00+09:00'),datetime.fromisoformat('2026-11-14T09:10:00+09:00')))
        self.assertTrue(capture(self.snapshot('2026-11-16T09:10:00+09:00',200),datetime.fromisoformat('2026-11-16T09:10:00+09:00')))
        history=self.env['get_futures_history']('contracts')
        self.assertEqual(history['historyDate'],'2026-11-16');self.assertEqual(history['observations'][0]['foreign'],200)

    def test_late_final_value_is_captured_after_close(self):
        stamp='2026-11-13T16:10:00+09:00'
        self.assertTrue(self.env['capture_futures_observation'](self.snapshot(stamp,-700),datetime.fromisoformat(stamp)))
        self.assertEqual(self.env['get_futures_history']('contracts')['observations'][-1]['foreign'],-700)

    def test_gross_counts_persist_and_old_net_rows_stay_missing(self):
        stamp='2026-11-16T09:10:00+09:00'; now=datetime.fromisoformat(stamp)
        data=self.snapshot(stamp)
        data['participants']={key:dict(buy=12,sell=10,net=2) for key in ('foreign','institution','individual')}
        data['participants']['other']=dict(buy=1,sell=7,net=-6)
        self.assertTrue(self.env['capture_futures_observation'](data,now))
        item=self.env['get_futures_history']('contracts')['observations'][0]
        self.assertEqual(item['totalContracts'],37)
        self.assertEqual(item['participants']['foreign']['buy'],12)
        self.conn.execute("UPDATE futures_flow_observations SET details_json=NULL")
        item=self.env['get_futures_history']('contracts')['observations'][0]
        self.assertIsNone(item['totalContracts'])
        self.assertEqual(item['foreign'],2)
        self.assertEqual(item['participants'],{})

    def test_naver_amount_rows_are_separate_and_need_today_source_date(self):
        stamp='2026-11-30T10:00:00+09:00'; now=datetime.fromisoformat(stamp)
        kis=self.snapshot('2026-11-30T09:55:00+09:00',100)
        self.assertTrue(self.env['capture_futures_observation'](kis,datetime.fromisoformat('2026-11-30T09:55:00+09:00')))
        naver=dict(self.snapshot(stamp,-500),unit='eok',sourceDate='2026-11-30')
        self.assertFalse(self.env['capture_futures_observation'](dict(naver,sourceDate='2026-11-27'),now))  # 어제 값
        self.assertTrue(self.env['capture_futures_observation'](naver,now))
        eok=self.env['get_futures_history']()
        self.assertEqual((eok['unit'],eok['historyDate'],[o['foreign'] for o in eok['observations']]),('eok','2026-11-30',[-500]))
        contracts=self.env['get_futures_history']('contracts')
        self.assertEqual([o['foreign'] for o in contracts['observations']],[100])  # 이전 KIS 행은 보존하되 섞지 않음

    def test_schema_upgrade_preserves_existing_rows(self):
        tree=ast.parse((ROOT/'scripts/cloud-vm/db_schema.py').read_text(encoding='utf-8'))
        ensure=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='_ensure_column')
        env={}
        exec(compile(ast.Module(body=[ensure],type_ignores=[]),'upgrade','exec'),env)
        old=sqlite3.connect(':memory:')
        old.execute('CREATE TABLE futures_flow_observations(session TEXT,observed_ts INTEGER,foreign_net INTEGER,institution_net INTEGER,individual_net INTEGER)')
        old.execute("INSERT INTO futures_flow_observations VALUES('2026-11-16',1,2,3,4)")
        env['_ensure_column'](old,'futures_flow_observations','details_json','TEXT')
        env['_ensure_column'](old,'futures_flow_observations','details_json','TEXT')
        self.assertEqual(old.execute('SELECT foreign_net,details_json FROM futures_flow_observations').fetchone(),(2,None))
        old.close()

    def test_minute_request_includes_today_time(self):
        tree=ast.parse((ROOT/'scripts/cloud-vm/domestic_futures.py').read_text(encoding='utf-8'))
        fn=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='fetch_domestic_index_chart_minute')
        urls=[]
        class Clock(datetime):
            @classmethod
            def now(cls,*args):return cls(2026,11,13,18,15,tzinfo=timezone(timedelta(hours=9)))
        env=dict(datetime=Clock,timedelta=timedelta,KST=timezone(timedelta(hours=9)),_get_json=lambda u:urls.append(u) or [],
                 kis_index=type('K',(),{'FUTURES_NAME':'FUT','futures_minutes':None}),_from_kis=lambda label,call:None)
        exec(compile(ast.Module(body=[fn],type_ignores=[]),'minute','exec'),env)
        env['fetch_domestic_index_chart_minute']('futures','FUT')
        self.assertIn('endDateTime=20261113181500',urls[0]);self.assertIn('startDateTime=20261110000000',urls[0])

if __name__=='__main__':unittest.main()

