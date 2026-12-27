# -*- coding: utf-8 -*-
"""뉴스 보도 기반 "증권사별 목표가" (2026-12-22).

KIS 종목투자의견(invest_opinion.py)에는 증권사명이 없고, KIS 증권사별 투자의견(invest_opbysec)은
60여 개 회원사 코드로 시험했을 때 전부 0건이었다. 증권사가 낸 목표주가·투자의견은 거의 매번
언론이 기사로 옮기므로, 서버에 이미 있는 네이버 뉴스 검색(naver_news.py, NCP API HUB 공식 API)에서
"증권사 + 종목 + 목표가"가 한 문장에 함께 있는 보도만 뽑아 증권사별 최신 1건씩 보여준다.

정확도 원칙(원문 리포트가 아니라 기자가 쓴 기사를 읽는 것이므로 오탐보다 누락을 택한다):
- 증권사 이름·종목 이름·목표가 금액이 모두 같은 문장(제목 포함)에 있어야 한다.
- 종목 이름은 더 긴 다른 이름의 일부면 인정하지 않는다("한화" ≠ "한화오션"·"한화투자증권").
- 한 절에 금액이 3개 이상(연혁 나열)이면 버린다. "A에서 B로"는 B를 새 목표가로 쓴다.
- 평균·컨센서스 문장은 버린다. 결과에는 기사 제목·언론사·링크를 붙여 근거를 확인할 수 있게 한다.
"""

import re
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime

import invest_opinion
import naver_news

KST = timezone(timedelta(hours=9))
LOOKBACK_DAYS = 90
MAX_ITEMS = 12
SEARCH_DISPLAY = 40

# 표기 → 대표 이름. 긴 이름이 먼저 매칭되도록 정렬해서 쓴다.
_BROKER_ALIASES = {
    '삼성증권': '삼성증권', '미래에셋증권': '미래에셋증권', '미래에셋': '미래에셋증권',
    'NH투자증권': 'NH투자증권', 'NH증권': 'NH투자증권', 'KB증권': 'KB증권', 'KB투자증권': 'KB증권',
    '한국투자증권': '한국투자증권', '한투증권': '한국투자증권', '한투': '한국투자증권',
    '신한투자증권': '신한투자증권', '신한증권': '신한투자증권', '하나증권': '하나증권', '하나금융투자': '하나증권',
    '메리츠증권': '메리츠증권', '키움증권': '키움증권', '대신증권': '대신증권', '유안타증권': '유안타증권',
    '유진투자증권': '유진투자증권', '유진증권': '유진투자증권', '한화투자증권': '한화투자증권',
    '현대차증권': '현대차증권', 'DB증권': 'DB증권', 'DB금융투자': 'DB증권', 'iM증권': 'iM증권', 'IM증권': 'iM증권',
    'IBK투자증권': 'IBK투자증권', 'IBK증권': 'IBK투자증권', 'SK증권': 'SK증권', '교보증권': '교보증권',
    '신영증권': '신영증권', 'LS증권': 'LS증권', '하이투자증권': '하이투자증권', '다올투자증권': '다올투자증권',
    'DS투자증권': 'DS투자증권', '상상인증권': '상상인증권', '흥국증권': '흥국증권', '부국증권': '부국증권',
    'BNK투자증권': 'BNK투자증권', '이베스트투자증권': '이베스트투자증권', '리딩투자증권': '리딩투자증권',
    '한양증권': '한양증권', '케이프투자증권': '케이프투자증권', '유화증권': '유화증권', 'KTB투자증권': 'KTB투자증권',
    '삼성': None,  # 별칭 없음(그룹명과 혼동) - 자리만 막아 두기 위한 표시, 실제 매칭에는 쓰지 않는다.
}
_BROKER_ALIASES = {k: v for k, v in _BROKER_ALIASES.items() if v}
_FOREIGN_BROKERS = ['JP모간', '모건스탠리', '골드만삭스', '맥쿼리', 'CLSA', '노무라', 'UBS', 'CS증권', 'BofA', '씨티']
for _name in _FOREIGN_BROKERS:
    _BROKER_ALIASES[_name] = _name
_BROKER_RE = re.compile(
    '(?<![가-힣A-Za-z0-9])(' + '|'.join(re.escape(k) for k in sorted(_BROKER_ALIASES, key=len, reverse=True)) + ')')

_AMOUNT_RE = re.compile(
    r'(\d[\d,]*)\s*만\s*(?:(\d[\d,]*)\s*(천)?)?\s*(?:원|(?=\s*[→>~]))'
    r'|(\d[\d,]*)\s*원')
_OPINION_TOKENS = ['Strong Buy', 'Trading Buy', 'Market Perform', 'Marketperform', 'Underweight', 'Overweight',
                   'Outperform', 'Underperform', 'Neutral', 'Reduce', '시장수익률', '비중확대', '비중축소',
                   'BUY', 'Buy', 'HOLD', 'Hold', 'SELL', 'Sell', '매수', '중립', '매도']
_OPINION_ALT = '|'.join(re.escape(t) for t in sorted(_OPINION_TOKENS, key=len, reverse=True))
# "투자의견 '매수'" 또는 "투자의견을 '매수'에서 '중립'으로"(바뀐 뒤 값을 group 2로).
_OPINION_RE = re.compile(
    r'투자\s*의견[은는을를이가]?\s*[‘\'"“(\[<]*\s*(' + _OPINION_ALT + r')'
    r'(?:[’\'"”)\]>]*(?:\([^)]*\))?\s*(?:에서|→)\s*[‘\'"“(\[<]*\s*(' + _OPINION_ALT + r'))?', re.I)
_PARTICLE_AFTER_NAME = r'(?:은|는|이|가|의|을|를|과|와|도|만|으로|로|엔|에(?:서|게|는|도|만)?)?'
_SENTENCE_SPLIT = re.compile(r'\.\.\.|…|\n|\|(?!\d)|(?<=[다요함음임됨])\.\s+|\.\s+(?=[가-힣A-Z“"\'\[(])')
_LABEL = {'buy': '매수', 'hold': '중립', 'sell': '매도'}


def _normalize(text):
    text = str(text or '').replace('證', '증권')
    return re.sub(r'\s+', ' ', text).strip()


def parse_amount(match):
    """_AMOUNT_RE 매치 하나를 원 단위 정수로. "17만5000원"→175000, "10만2천원"→102000, "7만원"→70000."""
    if match.group(1) is not None:
        value = int(match.group(1).replace(',', '')) * 10000
        if match.group(2):
            rest = int(match.group(2).replace(',', ''))
            value += rest * 1000 if match.group(3) else rest
        return value
    return int(match.group(4).replace(',', ''))


def _stock_positions(sentence, name):
    """문장에서 종목 이름이 진짜 그 종목을 가리키는 위치들(더 긴 이름·증권사명 일부는 제외)."""
    pattern = re.compile('(?<![가-힣A-Za-z0-9])' + re.escape(name) + _PARTICLE_AFTER_NAME + r'(?![가-힣A-Za-z0-9])')
    brokers = [m.span() for m in _BROKER_RE.finditer(sentence)]
    positions = []
    for m in pattern.finditer(sentence):
        if any(s <= m.start() < e for s, e in brokers):
            continue
        positions.append(m.start())
    return positions


def _segment(sentence, start):
    """종목 이름 위치부터 같은 절의 끝까지. 다음 ", 글자"/"·글자" 경계에서 끊는다(숫자 천단위 쉼표는 유지)."""
    end = len(sentence)
    for m in re.finditer(r'[,·]\s*(?=[가-힣A-Za-z“"\'])', sentence[start + 1:]):
        end = start + 1 + m.start()
        break
    return sentence[start:end]


def extract_from_sentence(sentence, name):
    """한 문장에서 (증권사, 새 목표가, 이전 목표가, 의견토큰) 목록. 근거가 부족하면 빈 리스트."""
    sentence = _normalize(sentence)
    if not sentence or '목표' not in sentence and '에서' not in sentence:
        return []
    if re.search(r'컨센서스|평균', sentence):
        return []
    # 과거 이력·제시 중단 문장("5월 28만원까지 높였으나 7월 중립으로 하향하고 목표주가 제시를 중단")은 현재 목표가가 아니다.
    if re.search(r'중단|철회|제시하지|제시를 멈|앞서|이전에는|과거', sentence):
        return []
    broker_matches = list(_BROKER_RE.finditer(sentence))
    if not broker_matches:
        return []
    found = []
    for pos in _stock_positions(sentence, name):
        seg = _segment(sentence, pos)
        amounts = [parse_amount(m) for m in _AMOUNT_RE.finditer(seg)]
        amounts = [a for a in amounts if 100 <= a <= 20000000]
        if not amounts or len(amounts) > 2:
            continue
        has_target_word = '목표' in seg or '목표' in sentence[max(0, pos - 14):pos]
        if not has_target_word and not (len(amounts) == 2 and '에서' in seg):
            continue
        before = [m for m in broker_matches if m.start() < pos]
        if before:
            broker = _BROKER_ALIASES[before[-1].group(1)]
        elif len({_BROKER_ALIASES[m.group(1)] for m in broker_matches}) == 1:
            broker = _BROKER_ALIASES[broker_matches[0].group(1)]
        else:
            continue
        found.append({'broker': broker, 'targetPrice': amounts[-1],
                      'previousTarget': amounts[0] if len(amounts) == 2 else None,
                      'opinionToken': _find_opinion(sentence)})
    return found


def _find_opinion(text):
    """문장·기사에서 투자의견 토큰. 여럿이면 "매수에서 중립으로"처럼 바뀐 뒤(마지막) 값을 쓴다."""
    found = [(m.group(2) or m.group(1)) for m in _OPINION_RE.finditer(text)]
    return found[-1] if found else None


def _item_date(item):
    try:
        return parsedate_to_datetime(item.get('pubDate') or '').astimezone(KST).date()
    except Exception:
        return None


def extract_broker_targets(items, name, today=None, lookback_days=LOOKBACK_DAYS):
    """뉴스 검색 결과 → 증권사별 최신 목표가 목록(최신순). 의견은 같은 문장, 없으면 기사 안에서
    증권사가 하나뿐일 때만 기사 전체에서 찾는다."""
    now = today or datetime.now(KST).date()
    cutoff = now - timedelta(days=lookback_days)
    best = {}
    for item in items or []:
        date = _item_date(item)
        if date is None or date < cutoff:
            continue
        title = _normalize(item.get('title'))
        text = title + '. ' + _normalize(item.get('description'))
        article_brokers = {_BROKER_ALIASES[m.group(1)] for m in _BROKER_RE.finditer(_normalize(text))}
        for sentence in _SENTENCE_SPLIT.split(text):
            for row in extract_from_sentence(sentence, name):
                token = row['opinionToken']
                if not token and len(article_brokers) == 1:
                    token = _find_opinion(text)
                bucket = invest_opinion._classify_opinion(token) if token else None
                entry = {
                    'broker': row['broker'], 'targetPrice': row['targetPrice'],
                    'previousTarget': row['previousTarget'],
                    'opinion': _LABEL.get(bucket) if bucket in _LABEL else (token or None),
                    'bucket': bucket, 'date': date.isoformat(),
                    'title': title, 'source': item.get('source') or '', 'url': item.get('link') or '',
                }
                old = best.get(row['broker'])
                if old is None or (entry['date'], bool(entry['opinion'])) > (old['date'], bool(old['opinion'])):
                    # 최신 기사에 의견이 없어도 같은 목표가의 이전 기사에 의견이 있으면 이어받는다.
                    if old and not entry['opinion'] and old['opinion'] and old['targetPrice'] == entry['targetPrice']:
                        entry['opinion'], entry['bucket'] = old['opinion'], old['bucket']
                    best[row['broker']] = entry
                elif (old and not old['opinion'] and entry['opinion'] and old['targetPrice'] == entry['targetPrice']):
                    old['opinion'], old['bucket'] = entry['opinion'], entry['bucket']
    rows = sorted(best.values(), key=lambda r: (r['date'], r['broker']), reverse=True)
    return rows[:MAX_ITEMS]


def fetch_broker_targets(code, name, client_id, client_secret, today=None, visitor=False):
    """VM 엔드포인트 진입점. 검색어 2개(최신순 40건씩)를 합쳐 파싱한다."""
    items, seen = [], set()
    for query in (name + ' 목표주가', name + ' 목표가 증권사'):
        for item in naver_news.search_news(query, client_id, client_secret, display=SEARCH_DISPLAY,
                                           sort='date', raise_errors=True, visitor=visitor):
            key = item.get('link') or item.get('title')
            if key in seen:
                continue
            seen.add(key)
            items.append(item)
    rows = extract_broker_targets(items, name, today=today)
    return {
        'code': code, 'name': name, 'lookbackDays': LOOKBACK_DAYS,
        'available': bool(rows), 'count': len(rows), 'items': rows,
        'searchedArticles': len(items),
        'source': '네이버 뉴스 검색(공식 API) 기사 본문에서 추출',
        'basisNote': ('증권사 원문 리포트가 아니라 언론 기사에 인용된 목표가입니다. 기사 일자 기준 증권사별 최신 1건이며, '
                      '기사가 없거나 발췌문이 짧은 증권사는 빠질 수 있습니다.'),
    }
