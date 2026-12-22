# -*- coding: utf-8 -*-
"""종목분석 "내부자·지분" - DART 지분 보고 2종을 종목 하나 기준 최근 1년치로 정리한다 (2026-12-22).

majorstock.json(주식등의 대량보유, 5% 이상)과 elestock.json(임원·주요주주 특정증권등 소유상황)은
"보유 수량 보고"이지 매매 내역이 아니다. 증감에는 신규 선임 시 최초 보고, 주식 보상·행사, 상속,
계약 변경 등이 섞이므로 매수/매도라고 부르지 않고 "증가/감소"로만 표시한다. 가격 정보도 없다.
두 API 모두 전체 이력을 돌려줘 접수일로 잘라낸다. 키는 환경변수로만 읽고 응답·로그에 넣지 않는다.
"""

import json
import urllib.parse
from datetime import datetime, timedelta, timezone

import dart_client

KST = timezone(timedelta(hours=9))
LOOKBACK_DAYS = 365
MAX_EXECUTIVE_ROWS = 200
VIEWER_URL = 'https://dart.fss.or.kr/dsaf001/main.do?rcpNo='


def _number(value):
    """"-3,141,824" → -3141824.0, "-"·빈 값 → None."""
    text = str(value if value is not None else '').replace(',', '').strip()
    try:
        return float(text)
    except ValueError:
        return None


def _text(value):
    text = ' '.join(str(value or '').split())
    return '' if text == '-' else text


def _date(value):
    digits = str(value or '').replace('-', '').strip()
    return '%s-%s-%s' % (digits[:4], digits[4:6], digits[6:8]) if len(digits) == 8 and digits.isdigit() else ''


def _base(row, since):
    date = _date(row.get('rcept_dt'))
    receipt = str(row.get('rcept_no') or '').strip()
    if not date or not receipt or date < since:
        return None
    return {'date': date, 'receiptNo': receipt, 'url': VIEWER_URL + receipt, 'holder': _text(row.get('repror'))}


def normalize_major(rows, since):
    items = []
    for row in rows or []:
        item = _base(row, since)
        if item is None:
            continue
        item.update(shares=_number(row.get('stkqy')), sharesChange=_number(row.get('stkqy_irds')),
                    ratio=_number(row.get('stkrt')), ratioChange=_number(row.get('stkrt_irds')),
                    reason=_text(row.get('report_resn')))
        items.append(item)
    items.sort(key=lambda x: (x['date'], x['receiptNo']), reverse=True)
    return items


def normalize_executives(rows, since):
    items = []
    for row in rows or []:
        item = _base(row, since)
        if item is None:
            continue
        change = _number(row.get('sp_stock_lmp_irds_cnt'))
        if not change:  # 증감 0(선임 보고 등)은 보여줄 변화가 없다
            continue
        role = [_text(row.get('isu_exctv_ofcps')), _text(row.get('isu_exctv_rgist_at')),
                _text(row.get('isu_main_shrholdr'))]
        item.update(role=' · '.join(part for part in role if part),
                    shares=_number(row.get('sp_stock_lmp_cnt')), sharesChange=change,
                    ratio=_number(row.get('sp_stock_lmp_rate')))
        items.append(item)
    items.sort(key=lambda x: (x['date'], x['receiptNo']), reverse=True)
    return items


def summarize_executives(items):
    """보고 건이 아니라 사람 기준 - 1년 증감 합이 +면 증가, -면 감소."""
    totals = {}
    for item in items:
        totals[item['holder']] = totals.get(item['holder'], 0) + item['sharesChange']
    return {'increased': sum(1 for v in totals.values() if v > 0),
            'decreased': sum(1 for v in totals.values() if v < 0),
            'netShares': sum(totals.values())}


def _rows(api_key, api, corp_code):
    params = urllib.parse.urlencode({'crtfc_key': api_key, 'corp_code': corp_code})
    data = json.loads(dart_client._fetch(dart_client.BASE_URL + '/' + api + '.json?' + params).decode('utf-8'))
    status = str(data.get('status') or '')
    if status == '013':  # 조회된 데이터 없음
        return []
    if status != '000':
        raise RuntimeError('DART %s 조회 실패(상태 %s)' % (api, status))
    return data.get('list') or []


def fetch_ownership(api_key, code, today=None, lookback_days=LOOKBACK_DAYS):
    now = today or datetime.now(KST).date()
    since = (now - timedelta(days=lookback_days)).isoformat()
    result = {'code': code, 'lookbackDays': lookback_days, 'source': 'DART 지분공시',
              'basisNote': '보유 수량 보고 기준입니다. 증감에는 신규 선임 보고, 주식 보상·행사, 계약 변경 등이 '
                           '섞일 수 있어 장내 매수·매도와 다를 수 있고, 거래 가격은 포함되지 않습니다.'}
    corp_code = dart_client.get_corp_code_map(api_key).get(code)
    if not corp_code:
        result.update(available=False, major=[], executives=[], summary=summarize_executives([]),
                      reason='DART 기업코드가 없는 종목입니다.')
        return result
    major = normalize_major(_rows(api_key, 'majorstock', corp_code), since)
    executives = normalize_executives(_rows(api_key, 'elestock', corp_code), since)
    result.update(available=bool(major or executives), major=major,
                  executives=executives[:MAX_EXECUTIVE_ROWS], summary=summarize_executives(executives),
                  truncated=len(executives) > MAX_EXECUTIVE_ROWS)
    return result
