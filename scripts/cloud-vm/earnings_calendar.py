# -*- coding: utf-8 -*-
"""DART 정기 실적 공시를 캘린더 이벤트 형태로 제공한다.

DART에는 미래의 '예정일'이 아니라 실제 접수된 실적 공시가 기록되므로,
이 모듈은 발표가 확인된 날짜를 자동으로 캘린더에 추가한다. 예정일 데이터가
없는 기업은 임의의 날짜를 만들지 않는다.
"""

import json
import logging
import os
import re
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from html.parser import HTMLParser
from threading import Lock
from collections import OrderedDict

import sp500_constituents
import calendar_model
import calendar_sources
from snapshot_io import atomic_json

BASE_URL = 'https://opendart.fss.or.kr/api/list.json'
FINANCIALS_URL = 'https://opendart.fss.or.kr/api/fnlttSinglAcnt.json'
DART_DISCLOSURE_URL = 'https://dart.fss.or.kr/dsaf001/main.do'
DART_VIEWER_URL = 'https://dart.fss.or.kr/report/viewer.do'
FINNHUB_URL = 'https://finnhub.io/api/v1/calendar/earnings'
CACHE_TTL_SEC = 10 * 60
FINNHUB_CACHE_TTL_SEC = 10 * 60
DART_LIST_PAGE_COUNT = 100
DART_LIST_MAX_PAGES = 10
# 캘린더는 공시 원문 수치보다 날짜·공시명 표시가 우선이다. 월별 목록을 빠르게
# 보여주기 위해 원문 결과 보강은 상위 12건까지만 수행한다(나머지도 공시명은 표시).
DART_RESULT_LOOKUP_MAX = 12

# 2026-09-02: "결산실적공시예고(안내공시)"처럼 앞으로 실적을 발표하겠다고 알리는
# 공시는 보고서명에 '실적'이 들어 있어 목록 필터를 통과하지만, 아직 숫자가 없는
# 예고문이라 조회해봐야 결과가 나올 수 없다. 그런데 이런 항목이 위 12건 예산을
# 잡아먹어서 정작 숫자가 있는 잠정실적 공시가 조회되지 못했다(2026-08 실측: 국내
# 228건 중 85건만 숫자가 붙었고, 상위 항목이 전부 안내공시였다).
# 이벤트 목록에서 지우지는 않는다 - "곧 실적을 낸다"는 정보 자체는 유효하다.
DART_ANNOUNCEMENT_ONLY_TOKENS = ('공시예고', '안내공시')


def is_announcement_only(report_name):
    """숫자가 아직 존재하지 않는 예고·안내성 공시인지."""
    name = str(report_name or '')
    return any(token in name for token in DART_ANNOUNCEMENT_ONLY_TOKENS)
_cache = {}
_financials_cache = {}
_viewer_cache = {}
_finnhub_cache = {}
_dart_page_states = OrderedDict()
_dart_page_lock = Lock()
EARNINGS_STORE_FILE = os.environ.get(
    'EARNINGS_CALENDAR_STORE_FILE',
    os.path.join(os.path.dirname(os.path.abspath(__file__)), 'earnings_calendar_store.json'),
)
_persistent_events = {}
_persistent_events_lock = Lock()
_logger = logging.getLogger('earnings_calendar')


def _load_persistent_events():
    try:
        with open(EARNINGS_STORE_FILE, 'r', encoding='utf-8') as handle:
            payload = json.load(handle)
        if isinstance(payload, dict):
            return {str(key): value for key, value in payload.items() if isinstance(value, dict)}
        if isinstance(payload, list):
            return {_event_key(event): event for event in payload if isinstance(event, dict)}
    except (OSError, ValueError, TypeError):
        pass
    return {}


def _write_persistent_events(events):
    directory = os.path.dirname(EARNINGS_STORE_FILE) or '.'
    temporary = EARNINGS_STORE_FILE + '.tmp'
    try:
        os.makedirs(directory, exist_ok=True)
        atomic_json(EARNINGS_STORE_FILE, events)
    except OSError:
        _logger.exception('earnings calendar persistent store write failed')
        try:
            if os.path.exists(temporary):
                os.remove(temporary)
        except OSError:
            pass


def _event_key(event):
    if event.get('eventId') or event.get('fiscalPeriod'):
        return calendar_model.identity(event)
    source = str(event.get('source') or event.get('provider') or 'unknown').strip().lower()
    receipt_no = str(event.get('receipt_no') or '').strip()
    if source == 'dart' and receipt_no:
        return 'dart:' + receipt_no
    symbol = str(event.get('symbol') or event.get('ticker') or '').strip().upper()
    if source == 'finnhub' and symbol:
        # Finnhub can revise the date/result for the same month's report.
        # ``start``는 KST 표시일이라 장후 실적이 다음 달로 넘어갈 수 있으므로,
        # 중복·갱신 키는 변하지 않는 미국 현지 발표일을 우선 사용한다.
        us_date = str(event.get('us_date') or event.get('start') or '')
        return 'finnhub:' + symbol + ':' + us_date[:7]
    return '|'.join((source, str(event.get('start') or ''), str(event.get('title') or '').strip()))


def _upsert_persistent_events(events):
    changed = False
    with _persistent_events_lock:
        for event in events or []:
            if not isinstance(event, dict):
                continue
            event = calendar_model.normalize(event)
            if event.get('source') == 'finnhub' and not event.get('fiscalPeriod'):
                confirmed = [v for v in _persistent_events.values() if v.get('market') == 'us'
                             and v.get('symbol') == event.get('symbol') and v.get('fiscalPeriod')
                             and v.get('eventDate') == event.get('eventDate')]
                periods = {v['fiscalPeriod'] for v in confirmed}
                if len(periods) == 1:
                    event['fiscalPeriod'] = next(iter(periods))
                    event['periodEvidenceUrl'] = confirmed[0].get('sourceUrl')
            key = _event_key(event)
            if event.get('fiscalPeriod') and event.get('source') == 'finnhub':
                # Upgrade old month-based Finnhub identities without leaving a
                # duplicate when the provider starts supplying fiscal metadata.
                aliases = [k for k, v in _persistent_events.items() if k != key
                           and v.get('source') == 'finnhub' and not v.get('fiscalPeriod')
                           and calendar_model.symbol(v.get('symbol')) == event['symbol']
                           and str(v.get('us_date') or v.get('start'))[:7] == str(event.get('us_date') or event.get('start'))[:7]]
                for alias in aliases:
                    _persistent_events.setdefault(key, _persistent_events.pop(alias))
            previous = _persistent_events.get(key)
            merged = calendar_model.reconcile(previous, event)
            if previous != merged:
                _persistent_events[key] = merged
                changed = True
        if changed:
            _write_persistent_events(_persistent_events)


def _is_sp500(symbol):
    return sp500_constituents.contains(symbol)


def _in_scope(event):
    """국내(DART)는 전부, 미국은 S&P 500 실적만 남긴다.

    저장소(earnings_calendar_store.json)에는 필터를 넣기 전에 받아 둔 미국 소형주 일정이
    그대로 남아 있어(2026-10 실측: 10월 미국 1,573건) 읽을 때도 같은 범위로 거른다.
    심볼을 알 수 없는 미국 항목은 판단할 수 없어 그대로 둔다.
    """
    source = str(event.get('source') or event.get('provider') or '').strip().lower()
    market = str(event.get('market') or '').strip().lower()
    if source not in ('finnhub', 'corporate-ir-us'):
        return True
    if market not in ('us', 'usa', 'foreign'):
        return True
    symbol = event.get('symbol') or event.get('ticker')
    return not symbol or _is_sp500(symbol)


def _stored_events(predicate):
    with _persistent_events_lock:
        events = [dict(event) for event in _persistent_events.values() if predicate(event) and _in_scope(event)]
    return _merge_events(events)


def _month_matches(event, year, month):
    return str(event.get('start') or '')[:7] == '%04d-%02d' % (int(year), int(month))


def _year_matches(event, year):
    return str(event.get('start') or '')[:4] == '%04d' % int(year)


_persistent_events.update(_load_persistent_events())


def _fetch_page(api_key, start_date, end_date, page_no):
    params = {
        'crtfc_key': api_key,
        'bgn_de': start_date,
        'end_de': end_date,
        # 거래소 공시: 영업(잠정)실적, 연결재무제표 기준 잠정실적 등
        'pblntf_ty': 'I',
        'page_no': str(page_no),
        'page_count': str(DART_LIST_PAGE_COUNT),
        'sort': 'date',
        'sort_mth': 'desc',
    }
    request = urllib.request.Request(
        BASE_URL + '?' + urllib.parse.urlencode(params),
        headers={'User-Agent': '9Pay-stock-calendar/1.0'},
    )
    with urllib.request.urlopen(request, timeout=12) as response:
        data = json.loads(response.read().decode('utf-8'))
    if data.get('status') == '013':
        return {'status': '013', 'list': [], 'total_page': '0'}
    if data.get('status') != '000':
        raise RuntimeError('DART list status %s: %s' % (data.get('status'), data.get('message', '')))
    return data


def _fetch(api_key, start_date, end_date):
    """DART 거래소 공시를 페이지 끝까지 읽는다.

    실적 시즌에는 일반 공시가 1페이지(100건)를 먼저 채워서 실적공시가
    뒤로 밀릴 수 있다. 기존에는 첫 페이지만 읽어 당일 실적이 누락됐으므로,
    DART가 알려준 전체 페이지 수만큼(안전 상한 내에서) 순회한다.
    """
    first = _fetch_page(api_key, start_date, end_date, 1)
    rows = list(first.get('list') or [])
    try:
        total_pages = int(first.get('total_page') or 1)
    except (TypeError, ValueError):
        total_pages = 1
    total_pages = max(1, total_pages)
    range_key = (start_date, end_date)
    with _dart_page_lock:
        # 나머지 페이지를 받는 중이거나 받다 실패해도 calendar_health가 이 상태를 읽는다. 아는 값을 처음부터 채운다.
        state = _dart_page_states.setdefault(range_key, {'next': 2, 'rows': {}, 'partial': total_pages > 1, 'totalPages': total_pages})
        next_page = state['next'] if state['next'] <= total_pages else 2
    last_page = min(total_pages, next_page + DART_LIST_MAX_PAGES - 2)
    if total_pages > 1 and next_page <= last_page:
        # 실적 시즌에는 페이지가 여러 장 생긴다. 1페이지를 받은 뒤 나머지는
        # 병렬 요청해 순차 10페이지 대기 시간을 줄인다.
        with ThreadPoolExecutor(max_workers=2) as executor:
            for data in executor.map(lambda page: _fetch_page(api_key, start_date, end_date, page), range(next_page, last_page + 1)):
                rows.extend(data.get('list') or [])
    with _dart_page_lock:
        for row in rows:
            # Keep only calendar candidates while incremental pagination advances.
            if any(token in row.get('report_nm', '') for token in ('실적', '기업설명회', '사업보고서', '반기보고서', '분기보고서')):
                state['rows'][row.get('rcept_no') or str(row)] = row
        state.update(next=last_page + 1, partial=last_page < total_pages, totalPages=total_pages)
        _dart_page_states.move_to_end(range_key)
        while len(_dart_page_states) > 8:
            _dart_page_states.popitem(last=False)
        return list(state['rows'].values())


def _fetch_financials(api_key, corp_code, bsns_year, reprt_code):
    """Fetch the major accounts for one formal DART financial report."""
    key = (str(corp_code), str(bsns_year), str(reprt_code))
    cached = _financials_cache.get(key)
    if cached and time.time() - cached[0] < CACHE_TTL_SEC:
        return cached[1]
    params = {
        'crtfc_key': api_key,
        'corp_code': str(corp_code),
        'bsns_year': str(bsns_year),
        'reprt_code': str(reprt_code),
    }
    request = urllib.request.Request(
        FINANCIALS_URL + '?' + urllib.parse.urlencode(params),
        headers={'User-Agent': '9Pay-stock-calendar/1.0'},
    )
    with urllib.request.urlopen(request, timeout=12) as response:
        data = json.loads(response.read().decode('utf-8'))
    rows = data.get('list') or [] if data.get('status') == '000' else []
    _financials_cache[key] = (time.time(), rows)
    return rows


class _DartViewerParser(HTMLParser):
    """Extract table cells from the public DART disclosure viewer HTML."""

    def __init__(self):
        HTMLParser.__init__(self, convert_charrefs=True)
        self.rows = []
        self._row = None
        self._in_cell = False
        self._cell_parts = []

    def handle_starttag(self, tag, attrs):
        if tag == 'tr':
            self._row = []
        elif tag in ('td', 'th'):
            self._in_cell = True
            self._cell_parts = []

    def handle_data(self, data):
        if self._row is not None and self._in_cell:
            self._cell_parts.append(data)

    def handle_endtag(self, tag):
        if tag in ('td', 'th') and self._row is not None:
            value = re.sub(r'\s+', ' ', ' '.join(self._cell_parts)).strip()
            self._row.append(value)
            self._cell_parts = []
            self._in_cell = False
        elif tag == 'tr' and self._row is not None:
            if self._row:
                self.rows.append(self._row)
            self._row = None


def _fetch_text(url):
    request = urllib.request.Request(url, headers={'User-Agent': '9Pay-stock-calendar/1.0'})
    with urllib.request.urlopen(request, timeout=12) as response:
        charset = response.headers.get_content_charset() or 'utf-8'
        data = response.read(calendar_sources.MAX_BYTES + 1)
        if len(data) > calendar_sources.MAX_BYTES:
            raise ValueError('calendar document exceeds size budget')
        return data.decode(charset, errors='replace')


def _viewer_document_url(event):
    receipt_no = str(event.get('receipt_no') or '').strip()
    if not receipt_no:
        return None
    cache_key = ('url', receipt_no)
    cached = _viewer_cache.get(cache_key)
    if cached and time.time() - cached[0] < CACHE_TTL_SEC:
        return cached[1]
    main_url = DART_DISCLOSURE_URL + '?' + urllib.parse.urlencode({'rcpNo': receipt_no})
    html = _fetch_text(main_url)
    pattern = r'viewDoc\(\s*["\']%s["\']\s*,\s*["\']([^"\']+)["\']\s*,\s*["\']([^"\']*)["\']\s*,\s*["\']([^"\']*)["\']\s*,\s*["\']([^"\']*)["\']\s*,\s*["\']([^"\']+)["\']' % re.escape(receipt_no)
    match = re.search(pattern, html)
    if not match:
        return None
    params = {
        'rcpNo': receipt_no,
        'dcmNo': match.group(1),
        'eleId': match.group(2),
        'offset': match.group(3),
        'length': match.group(4),
        'dtd': match.group(5),
    }
    url = DART_VIEWER_URL + '?' + urllib.parse.urlencode(params)
    _viewer_cache[cache_key] = (time.time(), url)
    return url


def _viewer_amount(value, multiplier):
    number = _number(value)
    if number is None:
        return None
    scaled = number * multiplier
    return int(scaled) if scaled.is_integer() else scaled


def _reported_dart_viewer_result(html):
    """Read actual-period revenue/profit values from a DART disclosure table."""
    unit_match = re.search(r'단위\s*[:：]\s*(조원|억원|백만원|천원|원)', re.sub(r'\s+', '', html))
    if not unit_match:
        return None
    multiplier = {
        '조원': 1_000_000_000_000,
        '억원': 100_000_000,
        '백만원': 1_000_000,
        '천원': 1_000,
        '원': 1,
    }[unit_match.group(1)]
    parser = _DartViewerParser()
    parser.feed(html)
    actual_columns = []
    for row in parser.rows:
        normalized = [re.sub(r'\s+', '', cell) for cell in row]
        for index, cell in enumerate(normalized):
            if cell in ('당해실적', '당기실적', '당기'):
                actual_columns.append(index)
    header_actual_index = actual_columns[0] if actual_columns else None

    aliases = (
        ('revenue_actual', ('매출액', '영업수익', '매출')),
        ('operating_profit_actual', ('영업이익', '영업손익')),
        ('net_income_actual', ('당기순이익', '당기순손익')),
    )
    values = {}
    for field, names in aliases:
        for row in parser.rows:
            normalized = [re.sub(r'\s+', '', cell) for cell in row]
            if not any(any(name in cell for name in names) for cell in normalized):
                continue
            actual_index = next(
                (index for index, cell in enumerate(normalized)
                 if cell in ('당해실적', '당기실적', '당기')),
                header_actual_index,
            )
            if actual_index is None:
                continue
            # 공시 표는 계정명과 '당기실적'이 같은 행에 오기도 하고,
            # 별도 헤더 행의 열 위치로만 표시되기도 한다.
            candidates = row[actual_index:] if actual_index > 0 and normalized[actual_index] in (
                '당해실적', '당기실적', '당기'
            ) else row[actual_index:actual_index + 1]
            for candidate in candidates:
                value = _viewer_amount(candidate, multiplier)
                if value is not None:
                    values[field] = value
                    break
            if field in values:
                break
    if not values:
        return None
    parts = []
    labels = (
        ('revenue_actual', '매출'),
        ('operating_profit_actual', '영업이익'),
        ('net_income_actual', '순이익'),
    )
    for field, label in labels:
        if field in values:
            parts.append('{} {}'.format(label, _format_krw(values[field])))
    values['result'] = ' · '.join(parts)
    return values


def _fetch_dart_viewer_result(event):
    receipt_no = str(event.get('receipt_no') or '').strip()
    if not receipt_no:
        return None
    cache_key = ('result', receipt_no)
    cached = _viewer_cache.get(cache_key)
    if cached and time.time() - cached[0] < CACHE_TTL_SEC:
        return cached[1]
    viewer_url = _viewer_document_url(event)
    if not viewer_url:
        return None
    body = _fetch_text(viewer_url)
    result = _reported_dart_viewer_result(body)
    if result:
        explicit = calendar_model.period(calendar_sources.text(body))
        # A period end printed in the actual statement is evidence. Receipt month
        # is never used to link a scheduled event to a reporting quarter.
        if not explicit:
            hit = re.search(r'(20\d{2})[./-](03|06|09|12)[./-](?:30|31)', calendar_sources.text(body))
            explicit = hit[1] + '-Q' + str(int(hit[2]) // 3) if hit else None
        if explicit:
            result['fiscalPeriod'] = explicit
    _viewer_cache[cache_key] = (time.time(), result)
    return result


def _report_period(report_name, receipt_date):
    """Map a formal DART report name to (business year, report code)."""
    name = str(report_name or '')
    period_match = re.search(r'(20\d{2})[.\-/](0[1369]|12)', name)
    month = int(period_match.group(2)) if period_match else None
    year = int(period_match.group(1)) if period_match else int(str(receipt_date or '')[:4] or 0)
    if '사업보고서' in name or month == 12:
        return (year if period_match else year - 1, '11011')
    if '반기보고서' in name or '반기' in name or month == 6:
        return (year, '11012')
    if '3분기보고서' in name or '3분기' in name or month == 9:
        return (year, '11014')
    if '1분기보고서' in name or '1분기' in name or month == 3:
        return (year, '11013')
    # "영업(잠정)실적" 공시는 보고서명이 아니라 접수월로 분기를 추정한다.
    # DART가 공식 재무제표를 아직 공개하지 않은 경우에는 결과를 붙이지 않고
    # 기존의 "실적공시 완료" 항목만 유지한다.
    #
    # 2026-09-02 교정: 경계가 3/5/8/11이라 9월 접수분을 3분기(11014)로 보냈다.
    # 3분기는 9월 30일에야 끝나므로 9월에 접수된 잠정실적은 3분기일 수가 없고
    # 사실상 2분기다. 존재하지도 않는 보고서를 조회하니 빈 결과가 돌아왔고,
    # 실측에서 2026-09 국내 5건이 전부 결과 숫자 없이 나왔다.
    #
    # 잠정실적은 분기 종료 후 약 3개월 안에 공시되므로 분기 종료월 기준으로 끊는다.
    #   1~3월  -> 전년 4분기(사업보고서)   4~6월   -> 1분기
    #   7~9월  -> 2분기(반기)             10~12월 -> 3분기
    # 12월도 3분기다. 당해 사업보고서는 이듬해 3월에나 나오므로 12월 접수분을
    # 11011로 보내면 같은 종류의 빈 조회가 된다.
    receipt_month = int(str(receipt_date or '')[4:6] or 0)
    if receipt_month <= 3:
        return (year - 1, '11011')
    if receipt_month <= 6:
        return (year, '11013')
    if receipt_month <= 9:
        return (year, '11012')
    return (year, '11014')


def _format_krw(value):
    number = _number(value)
    if number is None:
        return None
    absolute = abs(number)
    sign = '-' if number < 0 else ''
    if absolute >= 1_000_000_000_000:
        return '{}{:.1f}조'.format(sign, absolute / 1_000_000_000_000)
    if absolute >= 100_000_000:
        return '{}{:.0f}억'.format(sign, absolute / 100_000_000)
    if absolute >= 10_000:
        return '{}{:.0f}만'.format(sign, absolute / 10_000)
    return '{}{:.0f}'.format(sign, absolute)


def _account_value(rows, names):
    """Select a consolidated account value, falling back to separate data."""
    candidates = [row for row in rows if str(row.get('account_nm') or '').strip() in names]
    if not candidates:
        return None
    def order(row):
        try:
            return int(row.get('ord') or 999)
        except (TypeError, ValueError):
            return 999
    candidates.sort(key=lambda row: (0 if row.get('fs_div') == 'CFS' else 1, order(row)))
    for row in candidates:
        value = _number(row.get('thstrm_amount'))
        if value is not None:
            return value
    return None


def _reported_dart_result(rows):
    revenue = _account_value(rows, {'매출액', '영업수익', '매출'})
    operating_profit = _account_value(rows, {'영업이익', '영업이익(손실)', '영업손익'})
    net_income = _account_value(rows, {'당기순이익', '당기순이익(손실)', '당기순손익'})
    parts = []
    if revenue is not None:
        parts.append('매출 {}'.format(_format_krw(revenue)))
    if operating_profit is not None:
        parts.append('영업이익 {}'.format(_format_krw(operating_profit)))
    if net_income is not None:
        parts.append('순이익 {}'.format(_format_krw(net_income)))
    return {
        'result': ' · '.join(parts),
        'revenue_actual': revenue,
        'operating_profit_actual': operating_profit,
        'net_income_actual': net_income,
    } if parts else None


def _enrich_dart_event(api_key, event):
    explicit_period = calendar_model.period(event.get('report_name'))
    # The receipt month cannot prove the fiscal quarter. Without a period in
    # the filing name, read the actual filing table rather than borrowing numbers
    # from an inferred quarterly financial report.
    period = _report_period(event.get('report_name'), event.get('receipt_date')) if explicit_period else None
    corp_code = event.get('corp_code')
    result = None
    if api_key and corp_code and period:
        try:
            rows = _fetch_financials(api_key, corp_code, period[0], period[1])
            result = _reported_dart_result(rows)
        except Exception:
            _logger.exception('DART financial result fetch failed for %s', event.get('corp_name'))
    if not result:
        try:
            result = _fetch_dart_viewer_result(event)
        except Exception:
            _logger.exception('DART disclosure viewer result fetch failed for %s', event.get('corp_name'))
    if result:
        event.update(result)
    return event


def fetch_month(year, month):
    """해당 월에 접수된 잠정실적/실적 관련 거래소 공시를 반환한다."""
    key = '%04d-%02d' % (int(year), int(month))
    cached = _cache.get(key)
    if cached and time.time() - cached[0] < CACHE_TTL_SEC:
        return cached[1]

    api_key = os.environ.get('DART_API_KEY', '').strip()
    if not api_key:
        return []

    start_date = '%04d%02d01' % (int(year), int(month))
    if int(month) == 12:
        next_year, next_month = int(year) + 1, 1
    else:
        next_year, next_month = int(year), int(month) + 1
    end_date = '%04d%02d01' % (next_year, next_month)
    # end_de는 포함 경계가 불명확하므로 다음 달 1일을 넣고 결과를 월 기준으로 다시 거른다.
    rows = _fetch(api_key, start_date, end_date)
    events = []
    for row in rows:
        report_name = (row.get('report_nm') or '').strip()
        if not any(token in report_name for token in ('영업(잠정)실적', '잠정영업실적', '실적', '사업보고서', '반기보고서', '분기보고서')):
            continue
        receipt_date = (row.get('rcept_dt') or '').strip()
        if len(receipt_date) != 8 or receipt_date[:6] != key.replace('-', ''):
            continue
        corp = (row.get('corp_name') or '').strip()
        receipt_no = (row.get('rcept_no') or '').strip()
        if not corp or not receipt_no:
            continue
        # list.json은 숫자 재무제표가 아니라 실제 접수된 공시의 메타데이터를
        # 제공한다. 공시명을 함께 내려야 캘린더에서 어떤 실적 공시인지 확인할
        # 수 있고, 검색도 일반적인 "실적공시 완료" 문구에 갇히지 않는다.
        detail = '실적공시 완료'
        if report_name:
            detail += ' · ' + report_name
        event = {
            # 데이터 제공처는 화면 제목에 반복하지 않는다. source 필드는
            # 내부 병합·시장 구분용으로 유지하고, 제공처 고지는 이용약관에서 한다.
            'title': '$%s %s' % (corp, detail),
            'start': '%s-%s-%s' % (receipt_date[:4], receipt_date[4:6], receipt_date[6:8]),
            'link': 'https://dart.fss.or.kr/dsaf001/main.do?rcpNo=' + receipt_no,
            'source': 'dart',
            'market': 'domestic',
            'status': 'reported',
            'corp_name': corp,
            'corp_code': (row.get('corp_code') or '').strip(),
            'report_name': report_name,
            'receipt_date': receipt_date,
            'receipt_no': receipt_no,
        }
        stock_code = (row.get('stock_code') or '').strip()
        if stock_code:
            event['symbol'] = stock_code
        event['company'] = corp
        event['eventType'] = 'disclosure' if is_announcement_only(report_name) else 'earnings'
        event['status'] = 'announced' if is_announcement_only(report_name) else 'reported'
        if event['status'] == 'announced':
            event['title'] = '$%s 실적 예고 공지 접수 · %s' % (corp, report_name)
        event['dateBasis'] = 'disclosure_receipt'
        event['fiscalPeriod'] = calendar_model.period(report_name)
        events.append(event)
    lookup_events = [
        event for event in events
        if event.get('corp_code') and not is_announcement_only(event.get('report_name'))
    ][:DART_RESULT_LOOKUP_MAX]
    if lookup_events:
        with ThreadPoolExecutor(max_workers=2) as executor:
            enriched = list(executor.map(lambda item: _enrich_dart_event(api_key, item), lookup_events))
        for event in enriched:
            if event.get('result'):
                report_detail = event.get('report_name') or '실적공시'
                event['title'] = '$%s 실적공시 완료 · %s · %s' % (
                    event['corp_name'], report_detail, event['result']
                )
    _cache[key] = (time.time(), events)
    return events


def safe_fetch_month(year, month):
    try:
        events = fetch_month(year, month)
        with _dart_page_lock:
            partial = any(state.get('partial') for dates, state in _dart_page_states.items() if dates[0].startswith('%04d%02d' % (year, month)))
        state = 'partial' if partial else 'ok'
        _record_source('dart', year, month, state if os.environ.get('DART_API_KEY') else 'unavailable', len(events))
        return events
    except Exception as exc:
        _record_source('dart', year, month, 'error', error=type(exc).__name__)
        _logger.exception('earnings calendar fetch failed for %s-%s', year, month)
        return []


def _fetch_finnhub(api_key, start_date, end_date):
    params = {
        'from': start_date,
        'to': end_date,
        'international': 'false',
        'token': api_key,
    }
    request = urllib.request.Request(
        FINNHUB_URL + '?' + urllib.parse.urlencode(params),
        headers={'User-Agent': '9Pay-stock-calendar/1.0'},
    )
    with urllib.request.urlopen(request, timeout=12) as response:
        payload = json.loads(response.read().decode('utf-8'))
    if not isinstance(payload, dict) or not isinstance(payload.get('earningsCalendar'), list):
        raise ValueError('invalid Finnhub calendar response')
    return payload['earningsCalendar']


# 2026-11-02: Finnhub는 한 번에 돌려주는 행 수에 상한이 있고(상위 구간만 반환),
# 소형주까지 포함한 월 단위 조회는 실적 밀집 주(11/2~11/6)가 통째로 잘려 PLTR 같은
# S&P 500 종목이 캘린더에서 빠졌다. 응답이 상한 근처면 구간을 반으로 나눠 다시 받는다.
FINNHUB_SPLIT_ROWS = 400
FINNHUB_MAX_CALLS = 40
FINNHUB_CALL_GAP_SEC = 0.15


def _fetch_finnhub_range(api_key, start_date, end_date, budget=None):
    """기간 응답이 상한에 가까우면 이등분해 병합한다. 하루 단위까지만 쪼갠다."""
    budget = budget if budget is not None else [FINNHUB_MAX_CALLS]
    budget[0] -= 1
    rows = _fetch_finnhub(api_key, start_date, end_date)
    first, last = date.fromisoformat(start_date), date.fromisoformat(end_date)
    if len(rows) < FINNHUB_SPLIT_ROWS or first >= last or budget[0] < 2:
        return rows
    mid = first + (last - first) // 2
    time.sleep(FINNHUB_CALL_GAP_SEC)
    left = _fetch_finnhub_range(api_key, first.isoformat(), mid.isoformat(), budget)
    time.sleep(FINNHUB_CALL_GAP_SEC)
    right = _fetch_finnhub_range(api_key, (mid + timedelta(days=1)).isoformat(), last.isoformat(), budget)
    return left + right


def _finnhub_hour_label(hour):
    return {
        'bmo': '장전',
        'amc': '장후',
        'dmh': '장중',
    }.get(str(hour or '').lower(), '')


def _finnhub_kst_date(event_date, hour):
    """미국 실적 발표일을 한국 캘린더에 표시할 날짜로 바꾼다.

    Finnhub는 미국 현지 날짜와 장전(BMO)/장후(AMC)/장중(DMH) 구분만 주고 정확한
    시각은 주지 않는다. 장후는 한국시간 다음 날이다. 장중은 당일/다음 날이
    모두 가능하여 원본 현지일에 두고 한국 날짜 미확정을 별도로 표시한다. 원본
    미국 날짜는 ``us_date``로 별도 보존해 화면에서 함께 안내한다.
    """
    local_date = date.fromisoformat(str(event_date)[:10])
    if str(hour or '').lower() == 'amc':
        local_date += timedelta(days=1)
    return local_date.isoformat()


def _number(value):
    if value in (None, ''):
        return None
    try:
        return float(str(value).replace(',', '').replace('%', '').strip())
    except (TypeError, ValueError):
        return None


def _format_eps(value):
    number = _number(value)
    return None if number is None else '{:.2f}'.format(number)


def _format_revenue(value):
    number = _number(value)
    if number is None:
        return None
    absolute = abs(number)
    if absolute >= 1_000_000_000:
        return '${:.1f}B'.format(number / 1_000_000_000)
    if absolute >= 1_000_000:
        return '${:.1f}M'.format(number / 1_000_000)
    if absolute >= 1_000:
        return '${:.1f}K'.format(number / 1_000)
    return '${:.0f}'.format(number)


def _surprise_text(actual, estimate):
    actual_number = _number(actual)
    estimate_number = _number(estimate)
    if actual_number is None or estimate_number is None:
        return ''
    if actual_number > estimate_number:
        direction = '상회'
    elif actual_number < estimate_number:
        direction = '하회'
    else:
        direction = '부합'
    if estimate_number == 0:
        return direction
    percent = (actual_number - estimate_number) / abs(estimate_number) * 100
    return '{} {:+.1f}%'.format(direction, percent)


def _reported_result(row):
    """Return the reported-result fields exposed by Finnhub's calendar row."""
    eps_actual = _number(row.get('epsActual'))
    eps_estimate = _number(row.get('epsEstimate'))
    revenue_actual = _number(row.get('revenueActual'))
    revenue_estimate = _number(row.get('revenueEstimate'))
    if eps_actual is None and revenue_actual is None:
        return None

    result_parts = []
    if eps_actual is not None:
        eps_text = 'EPS {}'.format(_format_eps(eps_actual))
        if eps_estimate is not None:
            eps_text += ' (예상 {}, {})'.format(
                _format_eps(eps_estimate), _surprise_text(eps_actual, eps_estimate)
            )
        result_parts.append(eps_text)
    if revenue_actual is not None:
        revenue_text = '매출 {}'.format(_format_revenue(revenue_actual))
        if revenue_estimate is not None:
            revenue_text += ' (예상 {}, {})'.format(
                _format_revenue(revenue_estimate), _surprise_text(revenue_actual, revenue_estimate)
            )
        result_parts.append(revenue_text)

    return {
        'status': 'reported',
        'eps_actual': eps_actual,
        'eps_estimate': eps_estimate,
        'revenue_actual': revenue_actual,
        'revenue_estimate': revenue_estimate,
        'result': ' · '.join(result_parts),
    }


def fetch_us_month(year, month):
    """Finnhub 예정 실적일정을 한국 날짜 기준 월별 이벤트로 변환한다."""
    key = '%04d-%02d' % (int(year), int(month))
    cached = _finnhub_cache.get(key)
    if cached and time.time() - cached[0] < FINNHUB_CACHE_TTL_SEC:
        return cached[1]

    api_key = os.environ.get('FINNHUB_API_KEY', '').strip()
    if not api_key:
        return []

    # 미국 장후·장중 실적은 KST 다음 날이므로, 해당 월 첫날에 표시될 전날 미국
    # 일정까지 포함해 조회한다.
    start = date(int(year), int(month), 1)
    end = (date(int(year) + 1, 1, 1) if int(month) == 12
           else date(int(year), int(month) + 1, 1)) - timedelta(days=1)
    rows = _fetch_finnhub_range(api_key, (start - timedelta(days=1)).isoformat(), end.isoformat())
    events = []
    seen = set()
    for row in rows:
        if not isinstance(row, dict):
            continue
        symbol = sp500_constituents.normalize_symbol(row.get('symbol'))
        event_date = str(row.get('date') or '').strip()
        if not symbol or not event_date:
            continue
        # 2026-09-23 사용자 요청("가비지 데이터가 너무 많다 - 미국은 S&P만 필터")
        # - Finnhub는 미국 상장 전체 종목의 예정 실적을 주는데 시가총액 필터가
        # 없어 소형주까지 다 섞여 나온다. DART(국내) 쪽은 그대로 둔다.
        # BRK.B/BF.B처럼 클래스 표기가 있는 종목은 공급자마다 '.'/'-' 표기가
        # 갈려서(BRK.B vs BRK-B) 둘 다 확인한다.
        # Calendar scope is now the complete validated S&P 500 universe.
        if not _is_sp500(symbol):
            continue
        try:
            kst_date = _finnhub_kst_date(event_date, row.get('hour'))
        except ValueError:
            continue
        if kst_date[:7] != key:
            continue
        dedupe_key = (event_date, symbol)
        if dedupe_key in seen:
            continue
        seen.add(dedupe_key)
        hour = _finnhub_hour_label(row.get('hour'))
        detail = '실적발표' + (' (' + hour + ')' if hour else '')
        company = str(row.get('company') or '').strip()
        if company:
            detail += ' · ' + company
        event = {
            'title': '$%s %s' % (symbol, detail),
            'start': kst_date,
            'link': 'https://finnhub.io/docs/api/earnings-calendar',
            'source': 'finnhub',
            'market': 'us',
            'symbol': symbol,
            'company': company,
            'us_date': event_date[:10],
            'us_session': hour,
            'status': 'scheduled',
        }
        result = _reported_result(row)
        try:
            fiscal_year, quarter = int(row.get('year')), int(row.get('quarter'))
            if 2000 <= fiscal_year <= 2100 and quarter in (1, 2, 3, 4):
                event['fiscalPeriod'] = str(fiscal_year) + '-Q' + str(quarter)
        except (TypeError, ValueError):
            pass
        event['eventType'] = 'earnings'
        event['datePrecision'] = 'session' if row.get('hour') else 'date'
        event['dateConversion'] = 'session_estimate' if row.get('hour') else 'local_date_only'
        if str(row.get('hour') or '').lower() == 'dmh':
            event['dateConversion'] = 'kst_date_unconfirmed'
            event['kstDate'] = None
            event['releaseTimeNote'] = '미국 장중 발표 · 한국 날짜는 당일/다음 날로 미확정, 미국 현지일에 표시'
        event['scheduledAt'] = None
        if result:
            event['title'] = '$%s 실적발표 완료 · %s' % (symbol, result['result'])
            event.update(result)
        events.append(event)
    events.sort(key=lambda event: (event['start'], event['title']))
    _finnhub_cache[key] = (time.time(), events)
    return events


def safe_fetch_us_month(year, month):
    try:
        events = fetch_us_month(year, month)
        _record_source('finnhub', year, month, 'ok' if os.environ.get('FINNHUB_API_KEY') else 'unavailable', len(events))
        return events
    except Exception as exc:
        _record_source('finnhub', year, month, 'error', error=type(exc).__name__)
        _logger.exception('Finnhub US earnings calendar fetch failed for %s-%s', year, month)
        return []


def _market_priority(event):
    market = str((event or {}).get('market') or '').strip().lower()
    if market in ('domestic', 'kr', 'korea'):
        return 0
    if market in ('us', 'usa', 'foreign'):
        return 1

    source = str((event or {}).get('source') or (event or {}).get('provider') or '')
    title = str((event or {}).get('title') or '').strip()
    source_title = (source + ' ' + title).lower()
    if 'dart' in source.lower() or any(token in source_title for token in ('국내', '한국', 'kospi', 'kosdaq')):
        return 0
    if 'finnhub' in source.lower() or any(token in source_title for token in ('미국', 'nasdaq', 'nyse', 's&p')):
        return 1
    return 1 if title.startswith('$') else 0


def _event_sort_key(event):
    start = str((event or {}).get('start') or '')
    return (start[:10], _market_priority(event), start, str((event or {}).get('title') or ''))


def _merge_events(events):
    seen = set()
    merged = []
    for event in events:
        key = (str(event.get('start') or ''), str(event.get('title') or '').strip())
        if key in seen:
            continue
        seen.add(key)
        merged.append(event)
    return sorted(merged, key=_event_sort_key)


def _fetch_month_sources(year, month):
    """Fetch domestic and US earnings concurrently so one provider cannot double latency."""
    with ThreadPoolExecutor(max_workers=2) as executor:
        dart_future = executor.submit(safe_fetch_month, year, month)
        us_future = executor.submit(safe_fetch_us_month, year, month)
        return dart_future.result() + us_future.result()


def merge_month(year, month):
    """국내 DART 발표일과 미국 Finnhub 예정일을 하나의 목록으로 합친다."""
    incoming = _fetch_month_sources(year, month)
    _upsert_persistent_events(incoming)
    # 기존에 확인한 실적은 공급자 장애·VM 재시작에도 삭제하지 않고 계속 반환한다.
    return _stored_events(lambda event: _month_matches(event, year, month))


def merge_year(year):
    """해당 연도 1월 1일~12월 31일의 일정을 하나의 목록으로 합친다."""
    events = []
    def fetch_month_events(month):
        return _fetch_month_sources(year, month)

    # 연간 검색은 12개월을 순차 조회하면 첫 검색이 지나치게 느려질 수 있어
    # 월별 공급자 캐시는 유지하면서 월 조회만 제한적으로 병렬화한다.
    with ThreadPoolExecutor(max_workers=2) as executor:
        for month_events in executor.map(fetch_month_events, range(1, 13)):
            events.extend(month_events)
    _upsert_persistent_events(events)
    return _stored_events(lambda event: _year_matches(event, year))


# Request handlers only read the store and queue a bounded month. The existing
# daily-scan warmer executes one calendar slice, so no new process/thread is added.
_pending_months = {}
_month_attempts = {}
_source_health = {}
_health_file = EARNINGS_STORE_FILE + '.health.json'
try:
    with open(_health_file, encoding='utf-8') as _handle:
        _source_health.update({tuple(k.split('|')): v for k, v in json.load(_handle).items()})
except (OSError, ValueError, TypeError):
    pass
_calendar_job_lock = Lock()
_official_attempt = 0
_ir_seen = set()
_ir_done = set()  # 날짜까지 읽은 공시의 접수번호
IR_SLICE = 20  # 30분마다 읽는 공시 수
_ir_attempt = 0


def _record_source(source, year, month, state, count=None, error=None):
    key = '%04d-%02d' % (year, month)
    previous = _source_health.get((key, source), {})
    _source_health[(key, source)] = dict(previous, state=state, checkedAt=calendar_model.stamp(),
        count=count, error=error, lastSuccessAt=calendar_model.stamp() if state == 'ok' else previous.get('lastSuccessAt'))


def calendar_health(year, month):
    key = '%04d-%02d' % (year, month)
    with _persistent_events_lock:
        rows = [e for e in _persistent_events.values() if _month_matches(e, year, month) and _in_scope(e)]
    us_symbols = {e.get('symbol') for e in rows if e.get('market') == 'us'}
    return {'asOf': calendar_model.stamp(), 'collection': 'scheduled',
            'pending': (year, month) in _pending_months,
            'sources': {s: _source_health.get((key, s), {'state': 'pending'}) for s in
                        ('dart', 'finnhub', 'corporate-ir', 'corporate-hynix', 'corporate-samsung', 'dart-ir', 'official-STX', 'official-HOOD')},
            'access': {'irgo': 'reuse_not_permitted', 'kind': 'public_rss_unavailable_dart_exchange_copy'},
            'disclosurePagination': [{'from': k[0], 'to': k[1], 'nextPage': v['next'], 'totalPages': v['totalPages'], 'partial': v['partial']}
                                     for k, v in list(_dart_page_states.items())],
            'constituents': sp500_constituents.health(),
            'coverage': {'universe': len(sp500_constituents.constituents()), 'symbolsWithEvents': len(us_symbols),
                         'missingSymbols': sorted(set(sp500_constituents.constituents()) - us_symbols),
                         'meaning': 'no provider event in selected month; not proof of no earnings'}}


def read_month(year, month):
    with _persistent_events_lock:
        if len(_pending_months) < 6:
            _pending_months[(year, month)] = True
    return _stored_events(lambda event: _month_matches(event, year, month))


def _collect_domestic_ir(now):
    global _ir_attempt
    if now - _ir_attempt < 1800 or not os.environ.get('DART_API_KEY'):
        return
    _ir_attempt = now
    from datetime import datetime
    from zoneinfo import ZoneInfo
    today = datetime.now(ZoneInfo('Asia/Seoul')).date()
    rows = _fetch(os.environ['DART_API_KEY'], (today - timedelta(days=45)).strftime('%Y%m%d'), today.strftime('%Y%m%d'))
    candidates = [r for r in rows if any(t in r.get('report_nm', '') for t in ('기업설명회', '실적공시예고'))]
    # 2026-12-30: 새로 접수된 공시부터 읽는다. 예전에는 이미 읽은 공시까지 6시간마다 처음부터 다시 읽어
    # 실적 시즌(공시 150건 이상)에는 새 공시 차례가 하루 가까이 밀렸다. 날짜를 읽은 공시는 다시 읽지 않고,
    # 날짜가 없거나 실패한 공시만 6시간마다 다시 시도한다. 정정·취소는 접수번호가 다른 새 공시로 들어온다.
    bucket = int(now // 21600)
    todo = [r for r in candidates if r.get('rcept_no') not in _ir_done and (r.get('rcept_no'), bucket) not in _ir_seen]
    todo = sorted(todo, key=lambda r: str(r.get('rcept_no') or ''), reverse=True)[:IR_SLICE]
    for row in todo:
        receipt = row.get('rcept_no')
        try:
            viewer = _viewer_document_url({'receipt_no': receipt})
            event = calendar_sources.parse_ir_disclosure(_fetch_text(viewer), row) if viewer else None
            if event:
                _upsert_persistent_events([event])
                _ir_done.add(receipt)
        except Exception:
            _logger.warning('IR metadata unavailable; retaining previous event')
        # 실패해도 이번 6시간 안에는 다시 읽지 않는다. 그러지 않으면 읽히지 않는 최신 공시가 차례를 계속 차지한다.
        _ir_seen.add((receipt, bucket))
    if len(_ir_done) > 2000:
        _ir_done.clear()
    if len(_ir_seen) > 2000:
        _ir_seen.clear()


def refresh_due(now=None):
    """One scheduler slice; API handlers never call this. Sequential bounded I/O."""
    global _official_attempt
    now = time.time() if now is None else now
    if not _calendar_job_lock.acquire(blocking=False):
        return
    try:
        sp500_constituents.refresh(now)
        from datetime import datetime
        from zoneinfo import ZoneInfo
        today = datetime.now(ZoneInfo('Asia/Seoul')).date()
        defaults = [(today.year, today.month)]
        for delta in (-1, 1):
            d = today.replace(day=1) + timedelta(days=-1 if delta < 0 else 32)
            defaults.append((d.year, d.month))
        with _persistent_events_lock:
            requested = list(_pending_months) + defaults
        target = next((m for m in requested if now - _month_attempts.get(m, 0) >= 1800), None)
        if target:
            _month_attempts[target] = now
            merge_month(*target)
            _pending_months.pop(target, None)
        if now - _official_attempt >= 21600:
            _official_attempt = now
            # Corporate feed and IR landing page are public published interfaces.
            failures = 0
            corporate_count = 0
            for source, fetch in (
                ('corporate-hynix', calendar_sources.fetch_hynix),
                ('corporate-samsung', lambda: calendar_sources.parse_samsung(calendar_sources.read(calendar_sources.SAMSUNG_IR)))):
                try:
                    events = fetch()
                    corporate_count += len(events)
                    _upsert_persistent_events(events)
                    for y, m in defaults:
                        _record_source(source, y, m, 'ok', len(events))
                except Exception as exc:
                    failures += 1
                    for y, m in defaults:
                        _record_source(source, y, m, 'error', error=type(exc).__name__)
            for y, m in defaults:
                _record_source('corporate-ir', y, m, 'error' if failures == 2 else 'partial' if failures else 'ok', corporate_count)
            for ticker, company, url in calendar_sources.US_IR_SOURCES:
                try:
                    events = calendar_sources.fetch_us_notices(ticker, company, url)
                    _upsert_persistent_events(events)
                    for y, m in defaults:
                        _record_source('official-' + ticker, y, m, 'ok', len(events))
                except Exception as exc:
                    for y, m in defaults:
                        _record_source('official-' + ticker, y, m, 'error', error=type(exc).__name__)
        try:
            _collect_domestic_ir(now)
            for y, m in defaults:
                _record_source('dart-ir', y, m, 'ok' if os.environ.get('DART_API_KEY') else 'unavailable')
        except Exception as exc:
            for y, m in defaults:
                _record_source('dart-ir', y, m, 'error', error=type(exc).__name__)
    finally:
        try:
            atomic_json(_health_file, {'|'.join(k): v for k, v in _source_health.items()})
        except OSError:
            _logger.warning('calendar health persistence failed')
        _calendar_job_lock.release()


def _migrate_store():
    # Revalidate all legacy US events on reads against current membership, while
    # retaining raw history on disk. Re-key known fiscal periods once in memory.
    legacy = list(_persistent_events.values())
    _persistent_events.clear()
    for event in legacy:
        normalized = calendar_model.normalize(event)
        key = _event_key(normalized)
        _persistent_events[key] = calendar_model.reconcile(_persistent_events.get(key), normalized)


_migrate_store()

# These are auditable official observations, not special-case additions to the
# S&P universe. They remain visible when upstream data has a genuine gap.
from calendar_verified_events import events as _verified_notices
for _notice in _verified_notices():
    _key = calendar_model.identity(_notice)
    if _key not in _persistent_events:
        _persistent_events[_key] = calendar_model.reconcile(None, _notice)
