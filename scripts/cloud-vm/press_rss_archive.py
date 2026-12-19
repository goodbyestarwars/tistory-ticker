# -*- coding: utf-8 -*-
"""언론사 공식 RSS 제목·링크 보관 (연구 전용, 화면·주문 연결 없음 - 2026-12-19 사용자 승인).

배경: 네이버 검색 API 약관(특약 2.4)은 서버 보관을 최대 21일로 제한한다. 21일이 지난 기간의
키워드 근거 기사를 네이버와 무관한 출처로 재조립할 수 있는지 일주일 동안 수집해 판단한다.

- 대상: 한국경제·매일경제·머니투데이·이데일리 공식 RSS(연합뉴스는 RSS 약관이 상업 이용을 금지해 제외).
- 저장: 제목·링크·발행시각·출처만. 본문·요약·이미지는 저장하지 않는다. 같은 정규화 제목은 한 번만 저장.
- 보관: KEEP_DAYS일(조사 기간 동안만. 화면 연결을 정하면 각 사 약관을 확인한 뒤 다시 정한다).
- 실패한 피드는 건너뛰고 상태 파일에 사유를 남긴다(0건이나 오늘값으로 채우지 않는다).
- 새 상시 프로세스 없음: systemd oneshot 타이머(setup_pressrss_timer.sh)가 매시 한 번 실행한다.

실행: python press_rss_archive.py            (한 번 수집)
      python press_rss_archive.py --report   (출처·날짜별 저장 건수)
"""
import html
import json
import os
import re
import sqlite3
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime

APP_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(APP_DIR, 'press_rss.db')
STATUS_FILE = os.path.join(APP_DIR, 'press_rss_archive_status.json')
KST = timezone(timedelta(hours=9))
KEEP_DAYS = 30
GAP_SEC = 1.5
TIMEOUT_SEC = 15
USER_AGENT = 'press-rss-archive/1.0'
FEEDS = (
    ('한국경제', '경제', 'https://www.hankyung.com/feed/economy'),
    ('한국경제', '증권', 'https://www.hankyung.com/feed/finance'),
    ('매일경제', '경제', 'https://www.mk.co.kr/rss/30100041/'),
    ('매일경제', '증권', 'https://www.mk.co.kr/rss/50200011/'),
    ('머니투데이', '전체', 'https://rss.mt.co.kr/mt_news.xml'),
    ('이데일리', '전체', 'http://rss.edaily.co.kr/edaily_news.xml'),
)


def connect(path=None):
    db = sqlite3.connect(path or DB_PATH, timeout=10)
    db.execute('CREATE TABLE IF NOT EXISTS articles (source TEXT NOT NULL, title_key TEXT NOT NULL, title TEXT NOT NULL, '
               'url TEXT NOT NULL, published TEXT NOT NULL, day TEXT NOT NULL, section TEXT, fetched_at TEXT NOT NULL, '
               'PRIMARY KEY (source, title_key))')
    db.execute('CREATE INDEX IF NOT EXISTS articles_day ON articles(day)')
    return db


def _clean(text):
    text = re.sub(r'<!\[CDATA\[|\]\]>', '', text or '')
    return re.sub(r'\s+', ' ', html.unescape(text)).strip()


def _published(value):
    text = (value or '').strip()
    if not text:
        return None
    # 매일경제는 RFC 822에 없는 '+09:00' 형식을 쓰므로 '+0900'으로 맞춘다.
    text = re.sub(r'([+-]\d{2}):(\d{2})$', r'\1\2', text) if re.search(r'[A-Za-z]{3},', text) else text
    try:
        parsed = parsedate_to_datetime(text)
    except (TypeError, ValueError, OverflowError):
        try:
            parsed = datetime.fromisoformat(text.replace('Z', '+00:00'))
        except ValueError:
            return None
    if parsed.tzinfo is None:
        return None
    return parsed.astimezone(KST)


def parse_feed(xml_text):
    """RSS 2.0 item에서 (제목, 링크, 발행시각 KST)를 뽑는다. 시각·링크·제목이 없는 항목은 버린다."""
    rows = []
    for item in re.findall(r'<item\b.*?</item>', xml_text or '', flags=re.S | re.I):
        title = re.search(r'<title>(.*?)</title>', item, flags=re.S | re.I)
        link = re.search(r'<link>(.*?)</link>', item, flags=re.S | re.I)
        date = re.search(r'<pubDate>(.*?)</pubDate>|<dc:date>(.*?)</dc:date>', item, flags=re.S | re.I)
        if not (title and link and date):
            continue
        published = _published(date.group(1) or date.group(2))
        url = _clean(link.group(1))
        name = _clean(title.group(1))
        if published and name and re.match(r'^https?://', url):
            rows.append((name, url, published))
    return rows


def _title_key(title):
    return re.sub(r'[^A-Za-z0-9가-힣]', '', title).lower()


def store(db, source, section, rows, now=None):
    """새로 저장한 건수를 돌려준다. 미래 시각과 빈 제목은 저장하지 않고 같은 정규화 제목은 건너뛴다."""
    current = now or datetime.now(KST)
    stamp = current.isoformat()
    added = 0
    with db:
        for title, url, published in rows:
            key = _title_key(title)
            if not key or published > current + timedelta(minutes=5):
                continue
            cursor = db.execute('INSERT OR IGNORE INTO articles VALUES (?,?,?,?,?,?,?,?)',
                                (source, key, title, url, published.isoformat(), published.date().isoformat(), section, stamp))
            added += cursor.rowcount
    return added


def prune(db, now=None):
    cutoff = ((now or datetime.now(KST)) - timedelta(days=KEEP_DAYS)).date().isoformat()
    with db:
        return db.execute('DELETE FROM articles WHERE day < ?', (cutoff,)).rowcount


def fetch(url):
    request = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    with urllib.request.urlopen(request, timeout=TIMEOUT_SEC) as response:
        raw = response.read()
    for encoding in ('utf-8', 'euc-kr'):
        try:
            return raw.decode(encoding)
        except UnicodeDecodeError:
            continue
    return raw.decode('utf-8', 'replace')


def run(fetcher=fetch, db_path=None, status_path=None, sleep=time.sleep, now=None):
    db = connect(db_path)
    summary = []
    try:
        for index, (source, section, url) in enumerate(FEEDS):
            if index:
                sleep(GAP_SEC)
            entry = {'source': source, 'section': section, 'ok': False, 'items': 0, 'added': 0, 'error': None}
            try:
                rows = parse_feed(fetcher(url))
                entry.update(ok=True, items=len(rows), added=store(db, source, section, rows, now))
            except Exception as exc:  # 한 피드 실패가 나머지를 막지 않는다
                entry['error'] = '%s: %s' % (type(exc).__name__, str(exc)[:120])
            summary.append(entry)
        deleted = prune(db, now)
    finally:
        db.close()
    status = {'checkedAt': (now or datetime.now(KST)).isoformat(), 'keepDays': KEEP_DAYS, 'deleted': deleted, 'feeds': summary}
    path = status_path or STATUS_FILE
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as handle:
        json.dump(status, handle, ensure_ascii=False)
    os.replace(tmp, path)
    return status


def report(db_path=None):
    db = connect(db_path)
    try:
        rows = db.execute('SELECT day, source, COUNT(*) FROM articles GROUP BY day, source ORDER BY day, source').fetchall()
        total = db.execute('SELECT COUNT(*), MIN(day), MAX(day) FROM articles').fetchone()
    finally:
        db.close()
    return {'total': total[0], 'firstDay': total[1], 'lastDay': total[2],
            'byDaySource': [{'day': d, 'source': s, 'count': c} for d, s, c in rows]}


if __name__ == '__main__':
    if '--report' in sys.argv[1:]:
        print(json.dumps(report(), ensure_ascii=False))
    else:
        print(json.dumps(run(), ensure_ascii=False))
