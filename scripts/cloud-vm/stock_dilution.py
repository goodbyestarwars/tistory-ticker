# -*- coding: utf-8 -*-
"""종목분석 "잠재 물량" - 아직 주식으로 바뀌지 않은 전환사채·신주인수권부사채를 한 번에 정리한다 (2026-12-27).

원본은 최신 정기보고서의 "증권의 발행을 통한 자금조달" 절에 있는 "미상환 전환사채 발행현황" 표다. 발행 공시만 보면
이미 전환·상환된 금액을 알 수 없지만, 이 표에는 남은 금액·전환가액·전환 가능 주식수가 회차별로 있다. 정기보고서
OpenAPI에는 이 표가 없어 earnings_calendar.py처럼 DART 공시뷰어에서 해당 절만 읽는다(전체 원문은 수십 MB).
기준일 뒤에 새로 결정된 발행은 OpenAPI(cvbdIsDecsn·bdwtIsDecsn)로, 행사·가액조정은 공시 목록으로 보탠다.

지키는 것: 표를 읽지 못하면 "없음"이 아니라 "확인 필요"로 답한다. 연결 자회사가 자기 주식을 주는 사채는 이 종목의
주식 수를 늘리지 않으므로 합계에서 뺀다. 교환사채는 새 주식이 아니라 이미 있는 주식을 주므로 다루지 않는다.
"""

import json
import re
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from html.parser import HTMLParser

import dart_client
import fundamentals
import industry_classification
import stock_disclosures

KST = timezone(timedelta(hours=9))
MAIN_URL = 'https://dart.fss.or.kr/dsaf001/main.do?rcpNo='
SECTION_URL = 'https://dart.fss.or.kr/report/viewer.do?'
NODE_KEYS = ('rcpNo', 'dcmNo', 'eleId', 'offset', 'length', 'dtd')
UNITS = {'원': 1, '천원': 1000, '백만원': 1000000, '억원': 100000000}
# 결정부터 납입까지 걸리는 기간. 보고서 기준일 전에 결정됐지만 아직 납입되지 않은 건도 찾는다.
DECISION_LOOKBACK_DAYS = 120
_EVENT_RE = re.compile(r'전환청구권\s*행사|신주인수권\s*행사|전환가액\s*의?\s*조정|신주인수권\s*행사가액\s*의?\s*조정|행사가액\s*의?\s*조정')
_HEADING_RE = re.compile(r'미상환\s*(?:전환사채|신주인수권부\s*사채)[^가-힣]{0,3}(?:등\s*)?발행\s*현황')
_NONE_RE = re.compile(r'해당\s*사항(?:이|은)?\s*없|없습니다|없음')


class _Tables(HTMLParser):
    """표마다 직전 글(pre)과 칸(글자, rowspan, colspan)을 모은다."""

    def __init__(self):
        super().__init__()
        self.tables, self._table, self._cell, self._text = [], None, None, []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'table':
            self._table = {'pre': ' '.join(''.join(self._text[-400:]).split())[-600:], 'rows': []}
        elif tag == 'tr' and self._table is not None:
            self._table['rows'].append([])
        elif tag in ('td', 'th') and self._table is not None and self._table['rows']:
            self._cell = []
            self._table['rows'][-1].append((self._cell, _span(attrs.get('rowspan')), _span(attrs.get('colspan'))))
        elif tag in ('br', 'p'):
            self.handle_data(' ')

    def handle_endtag(self, tag):
        if tag in ('td', 'th'):
            self._cell = None
        elif tag == 'table' and self._table is not None:
            self.tables.append(self._table)
            self._table = None

    def handle_data(self, data):
        if self._cell is not None:
            self._cell.append(data)
        self._text.append(data)


def _span(value):
    return min(50, max(1, int(value))) if str(value or '').isdigit() else 1


def _grid(rows):
    """rowspan·colspan을 펼쳐 모든 줄의 칸 위치를 맞춘다."""
    out, carry = [], {}
    for cells in rows:
        row, cells = [], list(cells)
        while cells or len(row) in carry:
            col = len(row)
            if col in carry:
                text, left = carry.pop(col)
                row.append(text)
                if left > 1:
                    carry[col] = (text, left - 1)
                continue
            parts, rowspan, colspan = cells.pop(0)
            text = ' '.join(''.join(parts).split())
            for offset in range(colspan):
                row.append(text)
                if rowspan > 1:
                    carry[col + offset] = (text, rowspan - 1)
        out.append(row)
    return out


def _number(value):
    text = re.sub(r'[,\s원주]', '', str(value or ''))
    return float(text) if re.fullmatch(r'\d+(?:\.\d+)?', text) else None


def _dates(value):
    found = []
    for y, m, d in re.findall(r'(?<!\d)(\d{4})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})', str(value or '')):
        try:
            found.append(date(int(y), int(m), int(d)).isoformat())
        except ValueError:
            pass
    return found


def _first_date(value):
    return (_dates(value) or [None])[0]


def _round(value):
    found = re.search(r'\d+', str(value or ''))
    return int(found.group(0)) if found else None


def _company_key(name):
    return re.sub(r'주식회사|\(주\)|㈜|\s', '', str(name or ''))


def is_other_company(text, filer, names):
    """사채 이름·전환 대상에 다른 상장사 이름이 있으면 True(연결 자회사 사채). 가장 긴 이름으로 판단한다."""
    text, own = _company_key(text), _company_key(filer)
    best = max((n for n in names if len(n) >= 3 and n in text), key=len, default='')
    return bool(best) and best != own and len(best) > (len(own) if own and own in text else 0)


def _column(headers, include, exclude=()):
    for index, header in enumerate(headers):
        if all(re.search(p, header) for p in include) and not any(re.search(p, header) for p in exclude):
            return index
    return None


def parse_section(html, filer='', names=()):
    """자금조달 절 HTML → {'status','basisDate','items','excluded'}. status: ok / none / unparsed."""
    parser = _Tables()
    parser.feed(html)
    text = ' '.join(''.join(parser._text).split())
    items, excluded, basis_dates, seen = [], 0, [], set()
    for table in parser.tables:
        grid = _grid(table['rows'])
        if len(grid) < 3:
            continue
        width = max(len(row) for row in grid[:2])
        headers = [re.sub(r'\s', '', ''.join(row[i] if i < len(row) else '' for row in grid[:2])) for i in range(width)]
        shares_col = _column(headers, ('가능주식수',))
        price_col = _column(headers, ('(?:전환|행사)가액',))
        maturity_col = _column(headers, ('만기일',))
        if None in (shares_col, price_col, maturity_col):
            continue
        cols = {'kind': 0, 'round': _column(headers, ('회차',)), 'issued': _column(headers, ('발행일',)),
                'target': _column(headers, ('주식의종류',)), 'period': _column(headers, ('가능기간',)),
                'remain': _column(headers, ('미상환', '총액'))}
        pre = table['pre']
        unit = (re.findall(r'단위\s*:\s*([가-힣]+)', pre) or [''])[-1]
        basis = (_dates(' '.join(re.findall(r'기준일\s*:\s*([^)]{6,20})', pre)[-1:])) or [None])[0]
        # 자회사별로 나눠 적는 회사는 표 앞에 "[회사명]"을 단다.
        bracket = (re.findall(r'\[([^\[\]]{2,30})\]', pre[-120:]) or [''])[-1]
        warrant = '행사가액' in headers[price_col]
        for row in grid[2:]:
            row = row + [''] * (width - len(row))

            def cell(key):
                return row[cols[key]] if cols[key] is not None else ''
            shares, price = _number(row[shares_col]), _number(row[price_col])
            if not shares or re.sub(r'\s', '', row[0]) in ('합계', '계', '소계', '총계'):
                continue
            key = (warrant, cell('kind'), cell('round'), row[maturity_col], shares)
            if key in seen:
                continue
            seen.add(key)
            label = ' '.join((cell('kind'), cell('target'), bracket if '㈜' in bracket or '(주)' in bracket else ''))
            if is_other_company(label, filer, names):
                excluded += 1
                continue
            amount = _number(cell('remain'))
            amount = amount * UNITS[unit] if amount and unit in UNITS else None
            if amount and price and not 0.5 <= amount / price / shares <= 2:
                amount = None  # 단위 표기 오류·외화 사채. 주식 수는 보고된 값 그대로 쓴다.
            period = _dates(cell('period'))
            items.append({'type': 'BW' if warrant else 'CB', 'round': _round(cell('round')) or _round(cell('kind')),
                          'issuedDate': _first_date(cell('issued')), 'maturityDate': _first_date(row[maturity_col]),
                          'price': price, 'shares': shares, 'amount': amount,
                          'startDate': period[0] if period else None, 'endDate': period[1] if len(period) > 1 else None,
                          'status': 'outstanding'})
        if basis:
            basis_dates.append(basis)
    status = 'ok'
    if not items and not excluded:
        headings = list(_HEADING_RE.finditer(text))
        clear = all(_NONE_RE.search(text[m.end():m.end() + 80]) or re.search(r'합\s*계(?:\s*-){6}', text[m.end():m.end() + 600])
                    for m in headings)
        status = 'none' if clear else 'unparsed'
    return {'status': status, 'basisDate': max(basis_dates) if basis_dates else None, 'items': items, 'excluded': excluded}


def section_nodes(main_html):
    """공시뷰어 목차에서 자금조달 절의 위치값을 꺼낸다."""
    nodes, current = [], {}
    for key, value in re.findall(r"node\d\['(text|rcpNo|dcmNo|eleId|offset|length|dtd)'\]\s*=\s*\"([^\"]*)\"", main_html):
        if key == 'text' and current:
            nodes.append(current)
            current = {}
        current[key] = value
    if current:
        nodes.append(current)
    return [n for n in nodes if '자금조달' in n.get('text', '') and '증권' in n['text'] and all(n.get(k) for k in NODE_KEYS)]


def _page(url):
    return dart_client._fetch(url).decode('utf-8', 'replace')


def _decisions(api_key, api, corp_code, start, end):
    params = urllib.parse.urlencode({'crtfc_key': api_key, 'corp_code': corp_code,
                                     'bgn_de': start.strftime('%Y%m%d'), 'end_de': end.strftime('%Y%m%d')})
    data = json.loads(dart_client._fetch(dart_client.BASE_URL + '/' + api + '.json?' + params).decode('utf-8'))
    status = str(data.get('status') or '')
    if status == '013':
        return []
    if status != '000':
        raise RuntimeError('DART %s 조회 실패(상태 %s)' % (api, status))
    return data.get('list') or []


def pending_items(rows, bond_type, basis, known):
    """보고서 표에 아직 없는 발행 결정. 납입일이 기준일 이전이면 이미 표에 반영됐거나 무산된 건이라 뺀다."""
    warrant, out = bond_type == 'BW', []
    for row in rows or []:
        number = _round(row.get('bd_tm'))
        shares = _number(row.get('nstk_isstk_cnt' if warrant else 'cvisstk_cnt'))
        paid = _first_date(row.get('pymd'))
        if not shares or (bond_type, number) in known or (paid and paid <= basis):
            continue
        receipt = str(row.get('rcept_no') or '')
        out.append({'type': bond_type, 'round': number, 'issuedDate': paid, 'maturityDate': _first_date(row.get('bd_mtd')),
                    'price': _number(row.get('ex_prc' if warrant else 'cv_prc')), 'shares': shares,
                    'amount': _number(row.get('bd_fta')), 'startDate': _first_date(row.get('expd_bgd' if warrant else 'cvrqpd_bgd')),
                    'endDate': _first_date(row.get('expd_edd' if warrant else 'cvrqpd_edd')), 'status': 'decided',
                    'url': MAIN_URL + receipt if receipt else ''})
    return out


def common_shares(rows):
    """주식의 총수 현황에서 보통주 발행주식총수."""
    row = next((r for r in rows or [] if '보통주' in str(r.get('se') or '')), None)
    return _number(row.get('istc_totqy')) if row else None


def issued_shares(api_key, corp_code, filing):
    """(보통주 발행주식총수, 기준 '2026.06'). 1·3분기 보고서는 이 표를 생략할 수 있어 가까운 반기·사업보고서로 보완한다."""
    year, code = filing['year'], filing['reprt_code']
    tries = [(year, code, filing['month'])]
    if code == '11014':
        tries.append((year, '11012', 6))
    if code != '11011':
        tries.append((year - 1, '11011', 12))
    for bsns_year, reprt_code, month in tries:
        count = common_shares(dart_client.call_stock_totqy(api_key, corp_code, bsns_year, reprt_code))
        if count:
            return count, '%d.%02d' % (bsns_year, month)
    return None, None


def later_events(items, basis):
    """기준일 뒤 전환·행사·가액조정 공시. 표의 남은 수량이 달라졌을 수 있음을 알린다."""
    return [{'date': i['date'], 'title': i['reportName'], 'url': i['url']}
            for i in items if i['date'] > basis and _EVENT_RE.search(i['reportName'])]


def fetch_dilution(api_key, code, today=None):
    now = today or datetime.now(KST).date()
    result = {'code': code, 'source': 'DART 정기보고서 · 주요사항보고서', 'available': False, 'items': [], 'events': []}
    corp_code = dart_client.get_corp_code_map(api_key).get(code)
    if not corp_code:
        return dict(result, reason='DART 기업코드가 없는 종목입니다.')
    filing = fundamentals.latest_periodic_filing(dart_client.call_periodic_reports(api_key, corp_code, now))
    if not filing or not filing.get('rcept_no'):
        return dict(result, reason='최근 정기보고서가 없어 확인할 수 없습니다.')
    report_url = MAIN_URL + filing['rcept_no']
    result.update(reportUrl=report_url, reportPeriod='%d.%02d' % (filing['year'], filing['month']))
    nodes = section_nodes(_page(report_url))
    if not nodes:
        return dict(result, reason='정기보고서에서 자금조달 항목을 찾지 못했습니다. 원문을 확인해 주세요.')
    names = {_company_key(row.get('name')) for row in industry_classification.load_map().values()}
    own = _company_key((industry_classification.load_map().get(code) or {}).get('name'))
    parsed = parse_section(_page(SECTION_URL + urllib.parse.urlencode({k: nodes[0][k] for k in NODE_KEYS})), own, names)
    if parsed['status'] == 'unparsed':
        return dict(result, reason='보고서의 표 형식이 달라 자동으로 읽지 못했습니다. 원문을 확인해 주세요.')
    month_end = date(filing['year'] + filing['month'] // 12, filing['month'] % 12 + 1, 1) - timedelta(days=1)
    basis = parsed['basisDate'] or month_end.isoformat()
    since = date.fromisoformat(basis)
    with ThreadPoolExecutor(max_workers=4) as pool:
        start = since - timedelta(days=DECISION_LOOKBACK_DAYS)
        cb = pool.submit(_decisions, api_key, 'cvbdIsDecsn', corp_code, start, now)
        bw = pool.submit(_decisions, api_key, 'bdwtIsDecsn', corp_code, start, now)
        listed = pool.submit(stock_disclosures.fetch_disclosures, api_key, code, now, max(1, (now - since).days))
        totals = pool.submit(issued_shares, api_key, corp_code, filing)
        known = {(i['type'], i['round']) for i in parsed['items']}
        items = parsed['items'] + pending_items(cb.result(), 'CB', basis, known) + pending_items(bw.result(), 'BW', basis, known)
        events = later_events(listed.result().get('items') or [], basis)
        issued, issued_period = totals.result()
    # 만기·청구기간이 끝난 회차는 더 이상 주식으로 바뀌지 않는다.
    today_text = now.isoformat()
    items = [i for i in items if not (i['endDate'] or i['maturityDate']) or (i['endDate'] or i['maturityDate']) >= today_text]
    for item in items:
        item['convertible'] = item['status'] == 'outstanding' and bool(item['startDate']) and item['startDate'] <= today_text
        item['ratio'] = item['shares'] / issued * 100 if issued else None
    items.sort(key=lambda i: -i['shares'])
    total = sum(i['shares'] for i in items)
    amounts = [i['amount'] for i in items]
    return dict(result, available=True, basisDate=basis, items=items, events=events, excludedSubsidiary=parsed['excluded'],
                issuedShares=issued, issuedPeriod=issued_period, totalShares=total, totalRatio=total / issued * 100 if issued else None,
                totalAmount=sum(amounts) if amounts and all(amounts) else None,
                convertibleShares=sum(i['shares'] for i in items if i['convertible']))
