# -*- coding: utf-8 -*-
"""종목분석 "공시" 탭 - DART 공시 목록을 종목 하나 기준으로 최근 1년치 가져와 읽기 쉽게 다듬는다 (2026-12-22).

공식 DART OpenAPI list.json을 corp_code 한 건으로 조회한다(전체 목록을 받아 거르는 domestic_news.py와
달리 호출 1~3회). DART 제목은 "주요사항보고서(자기주식처분결정)"처럼 서식 이름이라, 흔한 유형만
"자기주식 안내 / 자기주식 처분 결정"처럼 쉬운 제목과 상세로 나눠 보여주고 나머지는 원제목을 그대로 쓴다.
원문 링크는 DART 공시뷰어다. 키는 환경변수로만 읽고 응답·로그에 넣지 않는다.
"""

import json
import re
import urllib.parse
from datetime import datetime, timedelta, timezone

import dart_client

KST = timezone(timedelta(hours=9))
LOOKBACK_DAYS = 365
PAGE_COUNT = 100
MAX_PAGES = 3
VIEWER_URL = 'https://dart.fss.or.kr/dsaf001/main.do?rcpNo='

# (패턴, 쉬운 제목) - 위에서부터 첫 일치. 제목은 "OO 안내" 형태로 통일한다.
_FRIENDLY_RULES = [
    (r'단일판매|공급계약', '단일판매/공급계약 안내'),
    (r'자기주식|자사주', '자기주식 안내'),
    (r'주주명부폐쇄|기준일', '명의개서정지 안내'),
    (r'공정거래.*자율준수|자율준수프로그램', '공정거래 자율준수프로그램 안내'),
    (r'대규모기업집단|기업집단현황', '대규모기업집단 현황 안내'),
    (r'풍문|보도에\s*대한\s*해명|조회공시|해명', '해명공시 안내'),
    (r'유상증자|무상증자|전환사채|신주인수권|교환사채|증권신고서|투자설명서|증권발행실적', '자금 조달 안내'),
    (r'합병|분할|영업양수|영업양도|자산양수|자산양도|주식교환', '합병·분할·양수도 안내'),
    (r'현금.*배당|배당결정|배당', '배당 안내'),
    (r'최대주주|대량보유|주식등의대량', '지분 변동 안내'),
    (r'임원.*주요주주|특정증권등소유상황', '임원·주요주주 지분 안내'),
    (r'사업보고서|반기보고서|분기보고서', '정기보고서 제출'),
    (r'감사보고서|감사의견', '감사보고서 안내'),
    (r'주주총회|소집', '주주총회 안내'),
    (r'투자판단관련주요경영사항|기타경영사항|주요경영사항', '주요 경영사항 안내'),
    (r'소송|횡령|배임|부도|회생|파산|거래정지|상장폐지|관리종목|불성실공시', '주의 공시'),
]
_FRIENDLY_RE = [(re.compile(p), t) for p, t in _FRIENDLY_RULES]
_CORRECTION_RE = re.compile(r'\[(?:기재정정|첨부정정|첨부추가|변경등록|연장결정|발행조건확정|정정신고|정정제출)[^\]]*\]')


def clean_report_name(name):
    """"[기재정정]주요사항보고서(자기주식처분결정)" → ("주요사항보고서(자기주식처분결정)", True)."""
    text = str(name or '').strip()
    corrected = bool(_CORRECTION_RE.search(text))
    text = _CORRECTION_RE.sub('', text).strip()
    return re.sub(r'\s+', ' ', text), corrected


def friendly_title(report_name):
    cleaned, _ = clean_report_name(report_name)
    for pattern, title in _FRIENDLY_RE:
        if pattern.search(cleaned):
            return title
    return cleaned


def _detail(report_name):
    """상세 줄 - 괄호 안 핵심어가 있으면 그것, 없으면 원제목. "주요사항보고서(자기주식처분결정)" → "자기주식처분결정"."""
    cleaned, _ = clean_report_name(report_name)
    m = re.search(r'\(([^()]{2,40})\)\s*$', cleaned)
    inner = m.group(1).strip() if m else ''
    if inner and not re.fullmatch(r'\d{4}[.\-]\d{1,2}', inner):
        return inner
    return cleaned


def normalize_rows(rows):
    items = []
    for row in rows or []:
        rcept = str(row.get('rcept_no') or '').strip()
        date = str(row.get('rcept_dt') or '').strip()
        if not rcept or len(date) != 8:
            continue
        cleaned, corrected = clean_report_name(row.get('report_nm'))
        title = friendly_title(row.get('report_nm'))
        detail = _detail(row.get('report_nm'))
        items.append({
            'date': '%s-%s-%s' % (date[:4], date[4:6], date[6:8]),
            'title': title,
            'detail': detail if detail != title else '',
            'reportName': cleaned,
            'corrected': corrected,
            'filer': str(row.get('flr_nm') or '').strip(),
            'receiptNo': rcept,
            'url': VIEWER_URL + rcept,
        })
    items.sort(key=lambda x: (x['date'], x['receiptNo']), reverse=True)
    return items


def fetch_disclosures(api_key, code, today=None, lookback_days=LOOKBACK_DAYS):
    """code(6자리) → 최근 1년 공시. 우선주 등 DART에 종목코드가 없으면 available=False."""
    now = today or datetime.now(KST).date()
    corp_code = dart_client.get_corp_code_map(api_key).get(code)
    result = {'code': code, 'lookbackDays': lookback_days, 'source': 'DART 전자공시',
              'basisNote': '금융감독원 DART 공시 제목을 읽기 쉽게 나눠 보여줍니다. 내용은 원문(DART)에서 확인하세요.'}
    if not corp_code:
        result.update(available=False, count=0, items=[], reason='DART 기업코드가 없는 종목(우선주·ETF 등)입니다.')
        return result
    rows = []
    for page in range(1, MAX_PAGES + 1):
        params = {'crtfc_key': api_key, 'corp_code': corp_code,
                  'bgn_de': (now - timedelta(days=lookback_days)).strftime('%Y%m%d'),
                  'end_de': now.strftime('%Y%m%d'), 'page_no': str(page), 'page_count': str(PAGE_COUNT),
                  'sort': 'date', 'sort_mth': 'desc'}
        data = json.loads(dart_client._fetch(dart_client.BASE_URL + '/list.json?' + urllib.parse.urlencode(params))
                          .decode('utf-8'))
        status = str(data.get('status') or '')
        if status == '013':  # 조회된 데이터 없음
            break
        if status != '000':
            raise RuntimeError('DART 공시 목록 조회 실패(상태 %s)' % status)
        rows.extend(data.get('list') or [])
        if page >= int(data.get('total_page') or 1):
            break
    items = normalize_rows(rows)
    result.update(available=bool(items), count=len(items), items=items, truncated=len(rows) >= PAGE_COUNT * MAX_PAGES)
    return result
