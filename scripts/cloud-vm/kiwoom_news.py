# -*- coding: utf-8 -*-
"""키움 뉴스 리스트(ka07020) 저장 - 2026-12-24 사용자 승인.

네이버 검색 API가 2027-01-25부터 최신순 폐지·일 5,000건으로 줄어, 종목마다 검색하는 대신 뉴스 전체를
한 줄기로 받아 종목코드로 셀 수 있게 쌓는다. 공개 API·화면 연결 없음, 제목만 저장한다.

kiwoom-kiwoomnews.timer가 30분마다 한 번 실행한다(상시 프로세스 없음).
- 항상: 오늘 새 기사(이미 저장한 쪽을 만나면 멈춤).
- 장외(거래일 08:00~20:00 KST 제외): 끝난 날짜를 어제부터 BACKFILL_DAYS일 전까지 통째로 한 번씩 받는다.
저장: $HOME/kiwoom-api/kiwoom_news.db (KEEP_DAYS일), 상태: kiwoom_news_status.json.
"""
import hashlib
import logging
import os
import re
import sqlite3
import time
from datetime import datetime, timedelta

import kiwoom_client
import market_clock
from market_calendar import is_kr_trading_day
from snapshot_io import atomic_json

HERE = os.path.dirname(os.path.abspath(__file__))
DB_FILE = os.path.join(HERE, 'kiwoom_news.db')
STATUS_FILE = os.path.join(HERE, 'kiwoom_news_status.json')
API_ID = 'ka07020'
API_PATH = '/api/dostk/news'
GAP_SEC = 1.1          # 이 TR의 한도는 초당 1회
MAX_PAGES = 800        # 쪽당 30건 = 하루 24,000건
BACKFILL_DAYS = 30
KEEP_DAYS = 120
RUN_BUDGET_SEC = 20 * 60
CODE_RE = re.compile(r'^[0-9A-Z]{6}$')

LOGGER = logging.getLogger('kiwoom_news')


def connect(path=DB_FILE):
    conn = sqlite3.connect(path, timeout=30)
    conn.executescript('''
        CREATE TABLE IF NOT EXISTS news (
            item_key TEXT PRIMARY KEY, news_date TEXT NOT NULL, news_time TEXT NOT NULL,
            press_code TEXT, press TEXT, category TEXT, title TEXT NOT NULL, ad INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS news_by_date ON news(news_date);
        CREATE TABLE IF NOT EXISTS news_code (
            item_key TEXT NOT NULL, code TEXT NOT NULL, news_date TEXT NOT NULL,
            PRIMARY KEY (item_key, code));
        CREATE INDEX IF NOT EXISTS news_code_by_code ON news_code(code, news_date);
        CREATE TABLE IF NOT EXISTS day (
            news_date TEXT PRIMARY KEY, complete INTEGER NOT NULL, final INTEGER NOT NULL,
            rows INTEGER NOT NULL, updated_at TEXT NOT NULL);
    ''')
    return conn


def item_key(row):
    parts = [str(row.get(name) or '') for name in ('ssil', 'nwgbcd', 'ctim', 'nwck', 'nwobj')]
    return hashlib.sha1('|'.join(parts).encode('utf-8')).hexdigest()


def stock_codes(row):
    """여러 종목은 '005930/000660'처럼 온다."""
    return [code for code in str(row.get('stk_cd') or '').split('/') if CODE_RE.match(code)]


def items_for(code, names, since, path=DB_FILE):
    """since(YYYY-MM-DD) 이후 이 종목의 저장 기사(코드 태그 또는 제목에 이름). 링크는 없다.

    저장소가 없거나 못 읽으면 빈 목록 - 호출부는 네이버 결과만으로 계속한다.
    """
    if not os.path.exists(path):
        return []
    day = since.replace('-', '')
    named = [name.lower() for name in names if name]
    where = ' OR '.join(['item_key IN (SELECT item_key FROM news_code WHERE code = ? AND news_date >= ?)']
                        + ['instr(lower(title), ?) > 0'] * len(named))
    try:
        conn = sqlite3.connect(path, timeout=30)
        try:
            rows = conn.execute('SELECT news_date, title FROM news WHERE ad = 0 AND news_date >= ? AND (%s)' % where,
                                [day, code, day] + named).fetchall()
        finally:
            conn.close()
    except sqlite3.Error:
        LOGGER.warning('저장 뉴스 읽기 실패', exc_info=True)
        return []
    return [{'title': title, 'pubDate': '%s-%s-%s' % (d[:4], d[4:6], d[6:]), 'link': ''} for d, title in rows]


def counts_by_code(start, end, path=DB_FILE):
    """start~end(YYYY-MM-DD, 양끝 포함)에 종목별로 태그된 저장 기사 수. 못 읽으면 빈 사전."""
    if not os.path.exists(path):
        return {}
    try:
        conn = sqlite3.connect(path, timeout=30)
        try:
            return dict(conn.execute(
                'SELECT code, COUNT(*) FROM news_code WHERE news_date BETWEEN ? AND ? GROUP BY code',
                (start.replace('-', ''), end.replace('-', ''))))
        finally:
            conn.close()
    except sqlite3.Error:
        LOGGER.warning('저장 뉴스 읽기 실패', exc_info=True)
        return {}


def fetch_day(token, date, known, max_pages=MAX_PAGES, pages_fn=None):
    """date(YYYYMMDD) 하루를 최신 쪽부터 받는다. (그 날짜 행, 끝까지 이어졌는지)."""
    def reached(payload):
        rows = payload.get('result_list') or []
        if not rows or any(str(row.get('ssil') or '') < date for row in rows):
            return True
        return bool(known) and all(item_key(row) in known for row in rows)

    body = {'ssil': date, 'nwgbcd': '0', 'schkwd': '', 'jbbsgb': '', 'stk_cd': ''}
    pages = (pages_fn or kiwoom_client.call_tr_pages)(
        token, API_ID, API_PATH, body, max_pages=max_pages, gap_sec=GAP_SEC, stop=reached)
    for payload in pages:
        if str(payload.get('return_code')) != '0':
            raise RuntimeError('%s 응답 오류 %s: %s' % (
                API_ID, payload.get('return_code'), payload.get('return_msg')))
    rows = [row for payload in pages for row in (payload.get('result_list') or [])
            if str(row.get('ssil') or '') == date and row.get('nwobj')]
    done = bool(pages) and (len(pages) < max_pages or reached(pages[-1]))
    return rows, done


def collect_day(conn, token, date, today, now_text, **fetch_options):
    """하루를 받아 한 번에 저장한다. 중간에 실패하면 아무것도 남기지 않아 빈 구간이 생기지 않는다."""
    state = conn.execute('SELECT complete FROM day WHERE news_date = ?', (date,)).fetchone()
    ended = date < today
    known = set()
    if state and state[0] and not ended:
        known = {r[0] for r in conn.execute('SELECT item_key FROM news WHERE news_date = ?', (date,))}
    rows, done = fetch_day(token, date, known, **fetch_options)
    with conn:
        for row in rows:
            key = item_key(row)
            conn.execute('INSERT OR IGNORE INTO news VALUES (?, ?, ?, ?, ?, ?, ?, ?)', (
                key, date, row.get('ctim') or '', row.get('nwgbcd') or '', row.get('nwissr') or '',
                row.get('nwissgb') or '', row.get('nwobj'), 1 if row.get('nwadgb') == '1' else 0))
            conn.executemany('INSERT OR IGNORE INTO news_code VALUES (?, ?, ?)',
                             [(key, code, date) for code in stock_codes(row)])
        total = conn.execute('SELECT COUNT(*) FROM news WHERE news_date = ?', (date,)).fetchone()[0]
        conn.execute('INSERT OR REPLACE INTO day VALUES (?, ?, ?, ?, ?)',
                     (date, int(done), int(done and ended), total, now_text))
    return total


def is_off_hours(now):
    return not (is_kr_trading_day(now) and 8 <= now.hour < 20)


def pending_days(conn, now):
    final = {r[0] for r in conn.execute('SELECT news_date FROM day WHERE final = 1')}
    days = [(now - timedelta(days=back)).strftime('%Y%m%d') for back in range(1, BACKFILL_DAYS + 1)]
    return [day for day in days if day not in final]


def prune(conn, now):
    oldest = (now - timedelta(days=KEEP_DAYS)).strftime('%Y%m%d')
    with conn:
        for table in ('news', 'news_code', 'day'):
            conn.execute('DELETE FROM %s WHERE news_date < ?' % table, (oldest,))


def run(conn, now, token_fn, clock=time.monotonic, **fetch_options):
    """한 회차. 오늘 증분 → (장외면) 남은 과거 날짜를 시간 예산 안에서."""
    started = clock()
    today = now.strftime('%Y%m%d')
    now_text = now.isoformat(timespec='seconds')
    done = {today: collect_day(conn, token_fn(), today, today, now_text, **fetch_options)}
    if is_off_hours(now):
        for day in pending_days(conn, now):
            if clock() - started >= RUN_BUDGET_SEC:
                break
            done[day] = collect_day(conn, token_fn(), day, today, now_text, **fetch_options)
            LOGGER.info('%s %d건', day, done[day])
        prune(conn, now)
    return done


def main():
    logging.basicConfig(level=logging.INFO, format='[kiwoom_news] %(message)s')
    from batch_scan import load_dotenv
    load_dotenv()
    appkey = os.environ.get('KIWOOM_APPKEY')
    secretkey = os.environ.get('KIWOOM_SECRETKEY')
    if not appkey or not secretkey:
        raise SystemExit('KIWOOM_APPKEY/KIWOOM_SECRETKEY가 없습니다.')
    conn = connect()
    now = datetime.now(market_clock.KST)
    status = {'startedAt': now.isoformat(timespec='seconds'), 'ok': False}
    try:
        done = run(conn, now, lambda: kiwoom_client.get_token(appkey, secretkey))
        status.update(ok=True, collected=done)
        LOGGER.info('오늘 %d건, 남은 과거 %d일', done[now.strftime('%Y%m%d')], len(pending_days(conn, now)))
    except Exception as error:
        status['error'] = str(error)[:300]
        raise
    finally:
        status.update(finishedAt=datetime.now(market_clock.KST).isoformat(timespec='seconds'),
                      pendingDays=len(pending_days(conn, now)))
        atomic_json(STATUS_FILE, status)
        conn.close()


if __name__ == '__main__':
    main()
