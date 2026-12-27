# -*- coding: utf-8 -*-
"""Keyword facts from the existing news fetches; no new feed or polling loop.

Browser JS owns extraction. Persist hashed identities and extracted words for 400
days, with headline/link evidence for at most 21 days by publication time
(the Naver Search API terms cap server-side history storage at 21 days).
Reads never collect, translate, backfill or write. This is a collected sample,
not a complete news census; missing periods are null, never fabricated zeroes.
"""
import hashlib
import json
import logging
from pathlib import Path
import re
import sqlite3
import subprocess
import threading
from datetime import date, datetime, timedelta, timezone

HERE = Path(__file__).resolve().parent
DB_FILE = HERE / 'news_keyword_history.db'
KST = timezone(timedelta(hours=9))
VERSION = 'headline-facts-v1'
EVIDENCE_DAYS = 21  # 네이버 검색 API 약관: 서버 보관 이력 조회 목적 최대 21일
_lock = threading.Lock()
_memo = {}
LOG = logging.getLogger(__name__)


def _digest(value):
    return hashlib.sha256(value.encode('utf-8')).hexdigest()


def _published(value):
    from email.utils import parsedate_to_datetime
    text = str(value or '').strip()
    try:
        dt = datetime.fromisoformat(text.replace('Z', '+00:00'))
    except ValueError:
        try:
            dt = parsedate_to_datetime(text)
        except (TypeError, ValueError, OverflowError):
            return None
    if dt.tzinfo is None:
        return None
    return dt.astimezone(KST)


def _connect():
    conn = sqlite3.connect(str(DB_FILE), timeout=3)
    conn.row_factory = sqlite3.Row
    conn.executescript('''
      CREATE TABLE IF NOT EXISTS facts (
        market TEXT NOT NULL, url_hash TEXT NOT NULL, title_hash TEXT NOT NULL,
        day TEXT NOT NULL, official INTEGER NOT NULL, words TEXT NOT NULL,
        evidence TEXT, captured_at TEXT NOT NULL,
        PRIMARY KEY(market,url_hash), UNIQUE(market,title_hash));
      CREATE INDEX IF NOT EXISTS facts_day ON facts(day,market);
      CREATE TABLE IF NOT EXISTS metadata (key TEXT PRIMARY KEY,value TEXT NOT NULL);
    ''')
    # 2026-12-20: derived event facts (actor/verb/direction/amounts/topics) outlive the 21-day title
    # evidence; they hold no headline text. Added in place so existing rows and reads stay valid.
    if 'events' not in {row[1] for row in conn.execute('PRAGMA table_info(facts)')}:
        conn.execute('ALTER TABLE facts ADD COLUMN events TEXT')
    return conn


def capture_later(market, items):
    """capture를 응답과 분리해 뒤에서 실행한다(2026-12-27).

    추출기(node) 실행이 0.8~1.5초라 뉴스 요청이 그만큼 늦게 나갔다. 이미 저장 중이면 건너뛰고,
    건너뛴 묶음은 기록되지 않으므로 다음 조회 때 다시 저장한다.
    """
    if market not in ('domestic', 'us', 'crypto') or not items or _lock.locked():
        return
    rows = [dict(row) for row in items]  # 호출부가 이후 항목을 고쳐도 섞이지 않게 복사
    threading.Thread(target=capture, args=(market, rows), name='news-keyword-capture', daemon=True).start()


def capture(market, items, now=None):
    """Best-effort side effect of an existing successful general-market fetch.

    Serialize short offline extraction batches; failures must not break the news
    feed. Each unchanged batch is skipped, and no title/URL outlives its TTL.
    """
    if market not in ('domestic', 'us', 'crypto') or not items:
        return 0
    if not _lock.acquire(blocking=False):
        return 0
    try:
        rows = [dict(row, market=market) for row in items
                if row.get('kind', 'news') != 'disclosure'][:1000]
        fingerprint = _digest(json.dumps(rows, ensure_ascii=False, sort_keys=True, default=str))
        current = now or datetime.now(KST)
        memo_key = (market, current.date().isoformat())
        # 조회 기간(24시간·7일)마다 묶음이 달라 하나만 기억하면 번갈아 올 때마다 다시 돌았다. 최근 것을 여러 개 기억한다.
        seen = _memo.get(memo_key, ())
        if fingerprint in seen:
            return 0
        adapter = HERE / 'news_keyword_extract.js'
        if not adapter.exists():  # deployed Python is copied to repository root
            adapter = HERE / 'scripts/cloud-vm/news_keyword_extract.js'
        result = subprocess.run(
            ['node', str(adapter)], input=json.dumps({'items': rows}, ensure_ascii=False),
            encoding='utf-8', stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            timeout=15, check=True,
        )
        count = store_facts(json.loads(result.stdout), current)
        if len(_memo) > 12:
            _memo.clear()
        _memo[memo_key] = (seen + (fingerprint,))[-8:]
        return count
    except Exception:
        LOG.warning('Keyword archive capture failed; original news feed preserved', exc_info=True)
        return 0
    finally:
        _lock.release()


def store_facts(facts, now=None):
    current = now or datetime.now(KST)
    cutoff = (current - timedelta(days=400)).date().isoformat()
    evidence_cutoff = current - timedelta(days=EVIDENCE_DAYS)
    conn = _connect()
    count = 0
    try:
        with conn:
            for fact in facts:
                published = _published(fact.get('date'))
                market = fact.get('market')
                if (not published or published > current or published.date().isoformat() < cutoff
                        or market not in ('domestic', 'us', 'crypto')):
                    continue
                title = str(fact.get('title') or '')
                url = str(fact.get('url') or '')
                title_key = re.sub('[^A-Za-z0-9가-힣]', '', title).lower()
                if not title_key or not re.match(r'^https?://', url):
                    continue
                evidence = json.dumps({'title': title, 'url': url, 'date': published.isoformat()}, ensure_ascii=False) if published >= evidence_cutoff else None
                # First observed identity wins across alternate URLs of the same
                # title; later translations of that URL update the same fact.
                events = fact.get('events')
                conn.execute('''INSERT INTO facts (market,url_hash,title_hash,day,official,words,evidence,captured_at,events)
                  VALUES (?,?,?,?,?,?,?,?,?)
                  ON CONFLICT(market,url_hash) DO UPDATE SET
                  words=excluded.words,evidence=excluded.evidence,captured_at=excluded.captured_at,
                  events=COALESCE(excluded.events,events)
                  ON CONFLICT(market,title_hash) DO NOTHING''', (
                    market, _digest(url), _digest(title_key), published.date().isoformat(),
                    int(bool(fact.get('official'))), json.dumps(fact.get('words') or [], ensure_ascii=False),
                    evidence, current.isoformat(),
                    json.dumps(events, ensure_ascii=False) if isinstance(events, dict) else None,
                ))
                count += 1
            conn.execute('DELETE FROM facts WHERE day < ?', (cutoff,))
            # Date-granular conservative expiry is at least as strict as EVIDENCE_DAYS.
            conn.execute('UPDATE facts SET evidence=NULL WHERE day <= ?', (evidence_cutoff.date().isoformat(),))
            conn.execute('INSERT OR IGNORE INTO metadata VALUES (?,?)', ('collectionStartedAt', current.isoformat()))
            conn.execute('INSERT OR REPLACE INTO metadata VALUES (?,?)', ('lastCapturedAt', current.isoformat()))
        return count
    finally:
        conn.close()


def period_window(anchor, period):
    if period == 'day':
        return anchor, anchor + timedelta(days=1)
    if period == 'week':
        start = anchor - timedelta(days=anchor.weekday())
        return start, start + timedelta(days=7)
    if period != 'month':
        raise ValueError('invalid period')
    start = anchor.replace(day=1)
    return start, (start.replace(year=start.year+1, month=1) if start.month == 12
                   else start.replace(month=start.month+1))


def _add_events(acc, events):
    """Fold one article's derived events into a keyword's per-period tally (no headline text)."""
    for event in events.get('events') or []:
        tally = acc.setdefault('acts', {})
        k = (event.get('actor') or '', event.get('verb') or '', event.get('dir') or 0)
        tally[k] = tally.get(k, 0) + 1
    for name in ('amounts', 'percents', 'topics'):
        tally = acc.setdefault(name, {})
        for value in events.get(name) or []:
            tally[value] = tally.get(value, 0) + 1
    for streak in events.get('streak') or []:
        best = acc.get('streak')
        if not best or streak.get('n', 0) > best.get('n', 0):
            acc['streak'] = {'n': streak.get('n'), 'unit': streak.get('unit')}


def _summarize_events(acc):
    if not acc:
        return None
    top = lambda tally, n: [k for k, _ in sorted(tally.items(), key=lambda p: (-p[1], str(p[0])))[:n]]
    return dict(
        acts=[dict(actor=a, verb=v, dir=d, count=acc['acts'][(a, v, d)]) for a, v, d in top(acc.get('acts', {}), 5)],
        amounts=top(acc.get('amounts', {}), 3), percents=top(acc.get('percents', {}), 3),
        topics=top(acc.get('topics', {}), 4), streak=acc.get('streak'))


def snapshot(period='week', anchor=None, market='all', now=None):
    current = now or datetime.now(KST)
    anchor = date.fromisoformat(anchor) if anchor else current.date()
    if anchor > current.date() or market not in ('all', 'domestic', 'us', 'official', 'crypto'):
        raise ValueError('invalid date or market')
    start, end = period_window(anchor, period)
    windows = [(start, end)]
    for _ in range({'day': 13, 'week': 7, 'month': 5}[period]):
        windows.insert(0, period_window(windows[0][0] - timedelta(days=1), period))
    first = windows[0][0]
    retention_start = (current - timedelta(days=400)).date().isoformat()
    rows, metadata, available = [], {}, (None, None)
    if Path(DB_FILE).exists():
        # Strictly read-only, including on an empty/uninitialized archive.
        conn = sqlite3.connect(Path(DB_FILE).resolve().as_uri() + '?mode=ro', uri=True, timeout=3)
        conn.row_factory = sqlite3.Row
        try:
            where, params = ('market IN (?,?)', ['domestic', 'us']) if market == 'all' else (
                ('official=1 AND market IN (?,?)', ['domestic', 'us']) if market == 'official'
                else ('market=?', [market]))
            available = tuple(conn.execute('SELECT MIN(day),MAX(day) FROM facts WHERE ' + where + ' AND day>=?', params + [retention_start]).fetchone())
            rows = conn.execute('SELECT * FROM facts WHERE ' + where + ' AND day>=? AND day<? ORDER BY day,market,url_hash',
                                params + [max(first.isoformat(),retention_start), end.isoformat()]).fetchall()
            metadata = dict(conn.execute('SELECT key,value FROM metadata'))
        finally:
            conn.close()
    buckets = [{'start': a.isoformat(), 'end': (b-timedelta(days=1)).isoformat(),
                'articleCount': None, 'counts': {}, 'evidence': {}} for a,b in windows]
    labels, seen_url, seen_title, event_facts = {}, set(), set(), {}
    for row in rows:
        if row['url_hash'] in seen_url or row['title_hash'] in seen_title:
            continue
        seen_url.add(row['url_hash']); seen_title.add(row['title_hash'])
        bucket = next(b for b in buckets if b['start'] <= row['day'] <= b['end'])
        bucket['articleCount'] = (bucket['articleCount'] or 0) + 1
        events = json.loads(row['events']) if 'events' in row.keys() and row['events'] else None
        for word in json.loads(row['words']):
            key = word['key']
            labels[key] = word
            bucket['counts'][key] = bucket['counts'].get(key, 0) + 1
            if events and bucket is buckets[-1]:
                _add_events(event_facts.setdefault(key, {}), events)
            if row['evidence'] and row['day'] > (current-timedelta(days=EVIDENCE_DAYS)).date().isoformat():
                bucket['evidence'].setdefault(key, []).append(json.loads(row['evidence']))
    selected, previous = buckets[-1], buckets[-2]
    words = []
    for key, count in sorted(selected['counts'].items(), key=lambda pair: (-pair[1], pair[0])):
        if count < 2:
            continue
        words.append(dict(labels[key], count=count,
                          previousCount=previous['counts'].get(key, 0) if previous['articleCount'] else None,
                          articles=selected['evidence'].get(key, [])[-5:],
                          facts=_summarize_events(event_facts.get(key)),
                          series=[dict(start=b['start'], end=b['end'], articleCount=b['articleCount'],
                                       count=b['counts'].get(key, 0) if b['articleCount'] else None)
                                  for b in buckets]))
    for bucket in buckets:
        del bucket['counts']; del bucket['evidence']
    return dict(version=VERSION, period=period, market=market, start=start.isoformat(),
                end=(end-timedelta(days=1)).isoformat(), articleCount=selected['articleCount'] or 0,
                previousArticleCount=previous['articleCount'], totalKeywords=len(words), keywords=words[:80],
                periods=buckets, availableStart=available[0], availableEnd=available[1],
                collectionStartedAt=metadata.get('collectionStartedAt'), lastCapturedAt=metadata.get('lastCapturedAt'),
                partial=True, timeZone='Asia/Seoul', evidenceRetentionDays=EVIDENCE_DAYS,
                note='수집 기사 표본입니다. 과거 자료는 현재 남아 있는 기사만 포함하며, 미수집 기간은 집계 없음으로 표시합니다.')


def seed_existing():
    """One-time, bounded read of retained metadata; never historical provider calls."""
    result = {}
    for market, filename, query in [
        ('domestic', 'domestic_news.db', "SELECT title,link,pub_date AS pubDate,source FROM domestic_news WHERE kind='news' AND COALESCE(stock_code,'')='' AND COALESCE(stock_name,'')='' ORDER BY fetched_at DESC LIMIT 5000"),
        ('us', 'us_news_cache.db', "SELECT title,link,pub_date AS pubDate,source FROM us_news_cache WHERE symbol='__GENERAL__' ORDER BY published_ts DESC LIMIT 500"),
    ]:
        path = Path(DB_FILE).parent / filename
        if not path.exists():
            result[market] = 0
            continue
        conn = sqlite3.connect(path.resolve().as_uri() + '?mode=ro', uri=True)
        conn.row_factory = sqlite3.Row
        try:
            rows = [dict(row) for row in conn.execute(query)]
            if market == 'us':
                translations = dict(conn.execute('SELECT title,translated FROM news_translation_cache'))
                for row in rows:
                    if row['title'] in translations:
                        row['title_ko'] = translations[row['title']]
        finally:
            conn.close()
        # Adapter batches are bounded; cross-batch deduplication is in SQLite.
        result[market] = sum(capture(market, rows[i:i+500]) for i in range(0,len(rows),500))
    return result


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('--seed-existing', action='store_true')
    args = parser.parse_args()
    if args.seed_existing:
        print(json.dumps(seed_existing(), ensure_ascii=False))
