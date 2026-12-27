# -*- coding: utf-8 -*-
"""NAVER API HUB 뉴스 검색 프록시 (2026-07-18).
네이버가 기존 openapi.naver.com 검색 API를 NCP(네이버클라우드플랫폼) API HUB로 이관하면서,
신청한 앱에 IP 화이트리스트(최대 10개)를 걸 수 있게 됐다. 그런데 이 검색을 쓰던
gas/ticker-proxy.gs(getRankingNews)는 Google Apps Script라 고정 IP가 없다(UrlFetchApp이
Google이 공개하는 넓은 IP 풀에서 매번 다른 IP로 나감 - 화이트리스트 10개로는 감당 불가,
실측/공식 문서로 확인됨). 그래서 이미 고정 IP(34.28.220.13)를 쓰는 이 VM이 네이버를
대신 호출하고, GAS는 이 VM의 /naver-news만 부르도록 바꿨다 - NCP 쪽엔 이 VM의 IP 하나만
등록하면 된다.

인증 필요 환경변수: NAVER_APIHUB_CLIENT_ID, NAVER_APIHUB_CLIENT_SECRET
(NCP API HUB 콘솔에서 Search API 신청 시 발급되는 "Client ID/Secret" - 계정 전체
IAM 액세스 키(ncp_iam_* 접두사)와는 다른 별개의 키이니 혼동하지 말 것)."""

import html
import json
import logging
import os
import sqlite3
import threading
import time
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime

logger = logging.getLogger('naver_news')

API_URL = 'https://naverapihub.apigw.ntruss.com/search/v1/news'
UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36'

# 네이버 안내(2027-01-25 16시 적용): 앱당 하루 5,000회·초당 20건, display 최대 20, start 최대 181, sort=date 폐지.
# 2026-12-25 사용자 지시로 미리 지킨다. 서버의 모든 네이버 뉴스 검색은 search_news 한곳을 지나므로 여기서 센다.
MAX_DISPLAY = 20
MAX_START = 181
DAILY_CALL_CAP = 4900
# 방문자가 종목 화면을 열어 쓰는 몫. 방문자 요청만으로 배치(뉴스 모멘텀)와 시장 뉴스까지 멈추지 않게 따로 센다.
VISITOR_DAILY_CAP = 1500
MIN_GAP_SEC = 0.11   # 프로세스당 초당 9회. API 서버와 배치가 겹쳐도 초당 20건 아래다.
DATE_SORT_END = date(2027, 1, 25)
KST = timezone(timedelta(hours=9))
USAGE_DB = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'naver_usage.db')
_rate_lock = threading.Lock()
_next_call_at = [0.0]


class DailyLimitReached(RuntimeError):
    """오늘 쓸 수 있는 네이버 호출을 다 썼다."""


def _kst_today():
    return datetime.now(KST).date()


def _count_call(visitor=False):
    """오늘 호출을 하나 센다(여러 프로세스 공용). 상한이면 DailyLimitReached. 방문자 호출은 방문자 몫도 함께 센다."""
    limits = [('visitor_usage', VISITOR_DAILY_CAP)] if visitor else []
    limits.append(('usage', DAILY_CALL_CAP))
    try:
        conn = sqlite3.connect(USAGE_DB, timeout=10)
        try:
            with conn:
                for table, cap in limits:
                    conn.execute('CREATE TABLE IF NOT EXISTS %s (day TEXT PRIMARY KEY, calls INTEGER NOT NULL)' % table)
                    counted = conn.execute(
                        'INSERT INTO %s VALUES (?, 1) ON CONFLICT(day) DO UPDATE SET calls = calls + 1 WHERE calls < ?'
                        % table, (_kst_today().isoformat(), cap)).rowcount
                    if not counted:
                        break
        finally:
            conn.close()
    except sqlite3.Error:
        # 세지 못해도 뉴스는 받는다. 실제 한도는 네이버가 오류로 알려 준다.
        logger.warning('naver usage count failed', exc_info=True)
        return
    if not counted:
        raise DailyLimitReached('naver-daily-limit')


def calls_by_day(limit=7, visitor=False):
    """최근 날짜별 호출 수 [(YYYY-MM-DD, 횟수)]. visitor면 그중 방문자 몫만. 기록이 없으면 빈 목록."""
    if not os.path.exists(USAGE_DB):
        return []
    try:
        conn = sqlite3.connect(USAGE_DB, timeout=10)
        try:
            return conn.execute('SELECT day, calls FROM %s ORDER BY day DESC LIMIT ?'
                                % ('visitor_usage' if visitor else 'usage'), (limit,)).fetchall()
        finally:
            conn.close()
    except sqlite3.Error:
        return []


def _wait_turn():
    with _rate_lock:
        now = time.monotonic()
        at = max(now, _next_call_at[0])
        _next_call_at[0] = at + MIN_GAP_SEC
    if at > now:
        time.sleep(at - now)


def _published(item):
    try:
        return parsedate_to_datetime(item.get('pubDate') or '').timestamp()
    except (TypeError, ValueError):
        return 0.0


def search_news(query, client_id, client_secret, display=10, sort='date', start=1,
                raise_errors=False, visitor=False):
    """display가 20을 넘으면 20건씩 나눠 부른다(20건 = 1회). 최신순이 없어진 뒤에는 관련도순으로 받아 날짜순으로 놓는다."""
    if not client_id or not client_secret:
        return []
    latest = sort == 'date'
    if latest and _kst_today() >= DATE_SORT_END:
        sort = 'sim'
    items = []
    end = start + display
    while start < end and start <= MAX_START:
        size = min(MAX_DISPLAY, end - start)
        try:
            page = _fetch_page(query, client_id, client_secret, size, sort, start, visitor)
        except Exception as error:
            if raise_errors:
                raise
            # 인증 헤더와 응답 본문은 기록하지 않는다. 검색어만 기존 진단 로그에 남긴다.
            if isinstance(error, DailyLimitReached):
                logger.warning('naver daily limit reached: %s', query)
            else:
                logger.exception('naver news search failed: %s', query)
            break
        items.extend(page)
        if len(page) < size:
            break
        start += size
    if latest and sort != 'date':
        items.sort(key=_published, reverse=True)
    return items


def _fetch_page(query, client_id, client_secret, display, sort, start, visitor=False):
    _count_call(visitor)
    _wait_turn()
    url = API_URL + '?' + urllib.parse.urlencode({
        'query': query,
        'display': display,
        'sort': sort,
        'start': start,
    })
    req = urllib.request.Request(url, headers={
        'User-Agent': UA,
        'X-NCP-APIGW-API-KEY-ID': client_id,
        'X-NCP-APIGW-API-KEY': client_secret,
    })
    with urllib.request.urlopen(req, timeout=10) as res:
        data = json.loads(res.read().decode('utf-8'))

    items = []
    for it in data.get('items', []):
        items.append({
            'title': _strip_html(it.get('title', '')),
            'link': it.get('originallink') or it.get('link', ''),
            'description': _strip_html(it.get('description', '')),
            'pubDate': it.get('pubDate', ''),
            'source': _source_from_url(it.get('originallink') or it.get('link', '')),
        })
    return items


def _strip_html(s):
    return html.unescape((s or '').replace('<b>', '').replace('</b>', '').strip())


def _source_from_url(url):
    try:
        host = urllib.parse.urlparse(url or '').netloc.lower()
        return host[4:] if host.startswith('www.') else host
    except Exception:
        return ''
