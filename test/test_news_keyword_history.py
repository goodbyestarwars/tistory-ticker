import json
from pathlib import Path
import sqlite3
import sys
import tempfile
import unittest
from contextlib import closing
from unittest.mock import patch
from datetime import date, datetime

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts/cloud-vm'))
import news_keyword_history as history


class KeywordHistoryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / 'facts.db'
        self.patch = patch.object(history, 'DB_FILE', self.path)
        self.patch.start()
        self.addCleanup(self.patch.stop)
        self.now = datetime.fromisoformat('2026-12-06T12:00:00+09:00')
        history._memo.clear()

    def fact(self, title, day, market='domestic', word='AI', url=None, **extra):
        return dict(title=title, date=day+'T09:00:00+09:00', market=market,
                    url=url or 'https://example.test/'+title,
                    words=[dict(key='topic:'+word,text=word,kind='topic',group='topic',relation='')], **extra)

    def test_capture_runs_outside_the_request_and_remembers_alternating_batches(self):
        import threading
        import types
        gate, runs = threading.Event(), []

        def extract(*args, **kwargs):
            runs.append(kwargs['input'])
            gate.wait(5)
            return types.SimpleNamespace(stdout='[]')

        def join():
            for thread in threading.enumerate():
                if thread.name == 'news-keyword-capture':
                    thread.join(5)

        day, week = [{'title': 'a'}], [{'title': 'a'}, {'title': 'b'}]
        with patch.object(history.subprocess, 'run', side_effect=extract):
            history.capture_later('domestic', day)  # 추출기가 멈춰 있어도 바로 돌아온다
            history.capture_later('domestic', week)  # 저장 중이면 건너뛴다
            gate.set()
            join()
            self.assertEqual(len(runs), 1)
            for batch in (week, day, week, day):  # 번갈아 와도 이미 저장한 묶음은 다시 돌리지 않는다
                history.capture_later('domestic', batch)
                join()
            self.assertEqual(len(runs), 2)

    def test_calendar_boundaries_leap_month_and_kst(self):
        self.assertEqual(history.period_window(date(2026,12,6),'week'), (date(2026,11,30),date(2026,12,7)))
        self.assertEqual(history.period_window(date(2026,12,31),'month'), (date(2026,12,1),date(2027,1,1)))
        self.assertEqual(history.period_window(date(2024,2,29),'month'), (date(2024,2,1),date(2024,3,1)))
        fact=self.fact('KST','2026-12-01'); fact['date']='2026-11-30T16:00:00Z'
        history.store_facts([fact],self.now)
        self.assertEqual(history.snapshot('day','2026-12-01',now=self.now)['articleCount'],1)

    def test_event_facts_survive_evidence_expiry_without_headline_text(self):
        events = dict(events=[dict(actor='외국인', verb='net_sell', dir=-1)], amounts=['12조원'],
                      percents=[], streak=[dict(n=11, unit='거래일')], topics=['수급'])
        history.store_facts([self.fact('외국인 순매도','2026-11-01',events=events)], self.now)
        with closing(sqlite3.connect(self.path)) as conn:
            row = conn.execute('SELECT evidence,events FROM facts').fetchone()
        self.assertIsNone(row[0])  # 21일 지난 제목·URL은 남지 않는다.
        stored = json.loads(row[1])
        self.assertEqual(stored['events'][0]['verb'], 'net_sell')
        self.assertNotIn('외국인 순매도', row[1])  # 문장은 저장하지 않는다.
        # 같은 기사를 이벤트 없이 다시 받아도 기존 이벤트를 지우지 않는다.
        history.store_facts([self.fact('외국인 순매도','2026-11-01')], self.now)
        with closing(sqlite3.connect(self.path)) as conn:
            self.assertEqual(json.loads(conn.execute('SELECT events FROM facts').fetchone()[0]), stored)

    def test_snapshot_exposes_event_facts_without_headline_text(self):
        ev = dict(events=[dict(actor='외국인', verb='net_sell', dir=-1)], amounts=['12조원'],
                  percents=['3.47%'], streak=[dict(n=11, unit='거래일')], topics=['수급'])
        history.store_facts([self.fact('외국인 매도 하나','2026-12-05',events=ev),
                             self.fact('외국인 매도 둘','2026-12-05',events=ev),
                             self.fact('이벤트 없음','2026-12-05')], self.now)
        word = history.snapshot('day','2026-12-05',now=self.now)['keywords'][0]
        self.assertEqual(word['facts']['acts'][0], dict(actor='외국인', verb='net_sell', dir=-1, count=2))
        self.assertEqual(word['facts']['streak'], dict(n=11, unit='거래일'))
        self.assertEqual(word['facts']['amounts'], ['12조원'])
        self.assertNotIn('매도 하나', json.dumps(word['facts'], ensure_ascii=False))

    def test_events_column_is_added_to_existing_database(self):
        with closing(sqlite3.connect(self.path)) as conn:
            conn.executescript('''CREATE TABLE facts (
              market TEXT NOT NULL, url_hash TEXT NOT NULL, title_hash TEXT NOT NULL,
              day TEXT NOT NULL, official INTEGER NOT NULL, words TEXT NOT NULL,
              evidence TEXT, captured_at TEXT NOT NULL,
              PRIMARY KEY(market,url_hash), UNIQUE(market,title_hash));''')
        history.store_facts([self.fact('old db','2026-12-05')], self.now)
        self.assertEqual(history.snapshot('day','2026-12-05',now=self.now)['articleCount'],1)

    def test_idempotence_cross_market_dedup_and_read_only(self):
        facts=[self.fact('AI 반도체 공급','2026-12-05'),self.fact('AI 반도체 수출','2026-12-05'),
               self.fact('AI 반도체 공급','2026-12-05','us'),self.fact('future','2026-12-07')]
        history.store_facts(facts,self.now); history.store_facts(facts,self.now)
        before=self.path.read_bytes()
        with patch.object(history.subprocess,'run',side_effect=AssertionError('read must not extract')):
            result=history.snapshot('day','2026-12-05',now=self.now)
        self.assertEqual(result['articleCount'],2)
        self.assertEqual(result['keywords'][0]['count'],2)
        self.assertEqual(len(result['keywords'][0]['articles']),2)
        self.assertEqual(before,self.path.read_bytes())

    def test_missing_period_is_null_observed_zero_is_zero_and_singletons_survive(self):
        history.store_facts([self.fact('one','2026-12-05',word='반도체'),
                             self.fact('two','2026-12-06'),self.fact('three','2026-12-06')],self.now)
        result=history.snapshot('day','2026-12-06',now=self.now)
        word=result['keywords'][0]
        self.assertEqual(word['previousCount'],0)
        self.assertEqual([p['count'] for p in word['series'][-3:]],[None,0,2])
        self.assertEqual(result['previousArticleCount'],1)
        # A term seen once on two different days reaches the weekly threshold.
        history.store_facts([self.fact('four','2026-12-04',word='반도체')],self.now)
        weekly=history.snapshot('week','2026-12-06',now=self.now)
        self.assertIn('반도체',[w['text'] for w in weekly['keywords']])

    def test_expired_evidence_removed_but_month_counts_retained(self):
        history.store_facts([self.fact('old-one','2026-11-01'),self.fact('old-two','2026-11-02'),
                             self.fact('ttl','2026-11-14')],self.now)
        result=history.snapshot('month','2026-11-15',now=self.now)
        self.assertEqual(result['keywords'][0]['count'],3)
        self.assertEqual(result['keywords'][0]['articles'],[])
        raw=self.path.read_bytes()
        self.assertNotIn(b'https://example.test',raw)
        with closing(sqlite3.connect(self.path)) as conn:
            self.assertEqual(conn.execute('SELECT COUNT(*) FROM facts WHERE evidence IS NOT NULL').fetchone()[0],0)

    def test_evidence_kept_21_days_then_removed(self):
        # now=12-06: 11-16 is within 21 days (kept), 11-15 is the date-granular boundary (removed).
        history.store_facts([self.fact('keep','2026-11-16'),self.fact('drop','2026-11-15')],self.now)
        with closing(sqlite3.connect(self.path)) as conn:
            rows=dict(conn.execute('SELECT day,evidence IS NOT NULL FROM facts'))
        self.assertEqual(rows,{'2026-11-16':1,'2026-11-15':0})
        result=history.snapshot('month','2026-11-15',now=self.now)
        self.assertEqual(result['evidenceRetentionDays'],21)
        self.assertEqual([a['url'] for a in result['keywords'][0]['articles']],['https://example.test/keep'])

    def test_empty_missing_db_no_creation_future_or_invalid_date_rejected(self):
        self.assertEqual(history.snapshot(now=self.now)['keywords'],[])
        self.assertFalse(self.path.exists())
        for day in ['2026-12-07','2026-02-30']:
            with self.assertRaises(ValueError): history.snapshot(anchor=day,now=self.now)

    def test_official_and_crypto_are_separate_from_general(self):
        history.store_facts([self.fact('fed','2026-12-04','us',official=True),
                             self.fact('bok','2026-12-05',official=True),
                             self.fact('coin','2026-12-05','crypto')],self.now)
        self.assertEqual(history.snapshot(market='all',now=self.now)['articleCount'],2)
        self.assertEqual(history.snapshot(market='official',now=self.now)['articleCount'],2)
        self.assertEqual(history.snapshot(market='crypto',now=self.now)['articleCount'],1)

    def test_retention_applies_on_read_without_mutating_old_db(self):
        history.store_facts([self.fact('old-one','2026-12-01'),self.fact('old-two','2026-12-02')],self.now)
        before=self.path.read_bytes()
        result=history.snapshot('month','2026-12-01',now=datetime.fromisoformat('2028-02-01T12:00:00+09:00'))
        self.assertEqual(result['articleCount'],0)
        self.assertIsNone(result['availableStart'])
        self.assertEqual(before,self.path.read_bytes())

    def test_extractor_failure_is_isolated_and_retried(self):
        rows=[dict(title='AI 반도체 공급',link='https://example.test/retry',pubDate='2026-12-05T12:00:00+09:00')]
        with patch.object(history.subprocess,'run',side_effect=OSError('node missing')):
            with self.assertLogs(history.LOG,level='WARNING'):
                self.assertEqual(history.capture('domestic',rows,self.now),0)
        self.assertFalse(self.path.exists())
        self.assertEqual(history.capture('domestic',rows,self.now),1)

    def test_real_shared_extractor_aliases_relevance_singletons_and_no_provider(self):
        rows=[dict(title='엔비디아 AI 공급 계약',link='https://example.test/1',pubDate='2026-12-05T12:00:00+09:00'),
              dict(title='젠슨 황 반도체 실적',link='https://example.test/2',pubDate='2026-12-06T12:00:00+09:00'),
              dict(title='엔비디아 사용법 구매 가이드',link='https://example.test/3',pubDate='2026-12-06T10:00:00+09:00')]
        self.assertEqual(history.capture('us',rows,self.now),2)
        self.assertEqual(history.capture('us',rows,self.now),0)
        with closing(sqlite3.connect(self.path)) as conn:
            words=[word for row in conn.execute('SELECT words FROM facts') for word in json.loads(row[0])]
        self.assertTrue(any(w['kind']=='company' and w['text']=='엔비디아' for w in words))
        self.assertTrue(any(w['kind']=='person' and w['text']=='젠슨 황' for w in words))
        self.assertTrue(any(w['text']=='AI' for w in words))


if __name__=='__main__': unittest.main()
