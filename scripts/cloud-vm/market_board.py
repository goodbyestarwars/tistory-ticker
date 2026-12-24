# -*- coding: utf-8 -*-
"""홈 실시간 종목판용 국내·미국 공통 데이터 모델."""

import logging
import math
import json
import os
import re
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta
try:
    from zoneinfo import ZoneInfo
except ImportError:  # pragma: no cover - supported Python versions include zoneinfo
    ZoneInfo = None

import broker_quotes
import kiwoom_client
import kis_client
import market_clock
import market_rank
import snapshot_io
import us_analysis
import us_stocks
import industry_classification

logger = logging.getLogger('market_board')

# 체결강도·거래증가율 순위는 거래량이 이 값보다 적으면 상한값만 찍혀 의미가 없다.
RANK_MIN_VOLUME = 100000
RANK_CAP_VALUES = {'volumePower': 999.99, 'volumePowerStocks': 999.99, 'volumeGrowth': 9999.99, 'volumeGrowthStocks': 9999.99}

_BASIC_TTL_SEC = 15 * 60
_basic_cache = {}
_KIS_QUOTE_TTL_SEC = 15 * 60
_kis_quote_cache = {}
_FX_TTL_SEC = 15 * 60
_fx_cache = {}
_WICS_MAP_URL = 'https://goodbyestarwars.github.io/tistory-ticker/data/wics-map.js'
_WICS_MAP_TTL_SEC = 6 * 60 * 60
# 52주 고가/저가 보강(_enrich_domestic_kis_week52)의 동시 호출 수.
_WEEK52_ENRICH_WORKERS = 8
_wics_map_cache = {'t': 0, 'data': {}}


def _is_kr_nxt_session():
    """NXT 초반에는 순위와 실시간 호가를 먼저 반환한다.

    08:00~09:00에는 52주 보강 TR이 종목별로 추가되어 첫 보드 응답을
    불필요하게 늦춘다. 해당 값은 화면의 핵심 순위·실시간 WebSocket 흐름과
    독립적이므로 정규장 이후 캐시 워밍에서 보강한다.
    """
    try:
        now = datetime.now(ZoneInfo('Asia/Seoul')) if ZoneInfo else datetime.now()
        return now.weekday() < 5 and 8 <= now.hour < 9
    except Exception:
        return False

# 순위 TR이 일시적으로 비어도 홈 보드를 비우지 않기 위한 유동성 높은 대표 종목 목록.
DOMESTIC_FALLBACK_CODES = (
    '005930', '000660', '373220', '207940', '005380', '000270', '035420',
    '035720', '068270', '105560', '005490', '012330', '051910', '006400',
    '055550', '086790', '003670', '009150', '034730', '028260',
)
US_FALLBACK_SYMBOLS = (
    'NVDA', 'AAPL', 'MSFT', 'AMZN', 'GOOGL', 'META', 'AVGO', 'TSLA',
    'AMD', 'NFLX', 'MU', 'PLTR', 'TSM', 'SMCI', 'MSTR', 'COIN',
    'QCOM', 'INTC', 'CSCO', 'ORCL',
)

DOMESTIC_SESSION_LABEL = '국내시장 · 오전 08:00~오후 08:00'


def us_session_label(now=None):
    """Return the KST US regular-session label for the current US DST date."""
    if now is None:
        if ZoneInfo is not None:
            now = datetime.now(ZoneInfo('America/New_York'))
        else:  # pragma: no cover - only for Python versions without zoneinfo
            now = datetime.utcnow()
    daylight = bool(now.dst()) if getattr(now, 'dst', None) else False
    hours = '22:30~05:00' if daylight else '23:30~06:00'
    return '미국시장 · 정규장 ' + hours


def _number(value):
    if value in (None, ''):
        return None
    try:
        parsed = float(str(value).replace(',', '').replace('+', '').strip())
    except (TypeError, ValueError):
        return None
    # 공급자가 'nan'/'inf'를 보내는 시각이 있다. 그대로 두면 JSON 직렬화가 실패해 종목판 전체가 500이 된다.
    return parsed if math.isfinite(parsed) else None


def _positive_number(value):
    parsed = _number(value)
    return abs(parsed) if parsed is not None else None


def _first(row, *names):
    if not isinstance(row, dict):
        return None
    for name in names:
        value = row.get(name)
        if value not in (None, ''):
            return value
    return None


def load_wics_map():
    """Load the shared WICS industry map used by the browser and strategy scan.

    This is a static GitHub Pages asset, not a per-stock quote request.  A
    failed refresh returns the last good map so the market board can still
    show price rankings without making up an industry label.
    """
    now = time.time()
    if _wics_map_cache['data'] and now - _wics_map_cache['t'] < _WICS_MAP_TTL_SEC:
        return _wics_map_cache['data']
    try:
        request = urllib.request.Request(_WICS_MAP_URL, headers={'User-Agent': 'tistory-ticker/1.0'})
        with urllib.request.urlopen(request, timeout=10) as response:
            text = response.read().decode('utf-8')
        import re
        result = {}
        for match in re.finditer(
                r'"([0-9A-Za-z]{6})":\{"name":"([^"]*)","sector":"([^"]*)","industry":"([^"]*)"\}',
                text):
            result[match.group(1)] = {
                'name': match.group(2),
                'sector': match.group(3),
                'industry': match.group(4),
            }
        if result:
            _wics_map_cache.update({'t': now, 'data': result})
    except Exception as exc:
        logger.info('WICS map lookup failed: %s', exc)
    return _wics_map_cache['data']


# 2026-12-03 사용자 지시("37개 섹터로 바꿔"): 국내 시총 지도의 칸 묶음은 WICS 대분류(IT·산업재…)가
# 너무 커서 2차전지가 IT/소재로 갈리고 로봇·방산·조선이 '산업재' 한 칸에 모였다. 우리가 관리하는
# data/sectors-v3.js(37개 섹터)를 먼저 쓰고, 거기 없는 종목만 WICS 대분류로 둔다. 한 종목이 여러
# 섹터에 있으면 파일에 처음 나오는 섹터 하나만 쓴다(지도는 한 종목 한 칸). '코스피 3대장'처럼 산업이
# 아닌 묶음은 건너뛴다(market_temp_data.BROAD_MARKET_BUCKETS와 같은 이름).
_CUSTOM_SECTOR_SKIP = frozenset({'코스피 3대장'})
_custom_sector_cache = {'t': 0, 'data': {}}
# 2026-12-03 사용자 선택(1번): 37개 섹터에 없는 종목(코스닥 TOP100의 63개)은 WICS 한 단계 아래 업종 중
# 뜻이 같은 것만 같은 이름의 37개 섹터로 보낸다. 사용자 목록(sectors-v3.js)은 바꾸지 않는다.
# 짝이 분명하지 않은 업종(자본재·기술하드웨어와장비·소프트웨어와서비스·미디어와엔터테인먼트·운송·
# 에너지·부동산 등)은 WICS 대분류로 남긴다.
_WICS_INDUSTRY_TO_CUSTOM = {
    '반도체와반도체장비': '반도체부품소재/공정',
    '제약과생물공학': '제약/바이오',
    '건강관리장비와서비스': '제약/바이오',
    '은행': '금융',
    '다각화된금융': '금융',
    '증권': '증권',
    '보험': '보험',
    '디스플레이': '디스플레이',
    '자동차와부품': '자동차',
    '식품,음료,담배': '식품',
    '전기통신서비스': '통신',
}


def _map_sector(code, custom, info):
    """One official industry per code. No thematic/WICS substitution."""
    return industry_classification.label(info) or '업종 미확인', '9Pay-business-2026-12-05'



def load_custom_sector_map():
    """Return {code: primary sectors-v3 category}; last good map on failure."""
    now = time.time()
    if _custom_sector_cache['data'] and now - _custom_sector_cache['t'] < _WICS_MAP_TTL_SEC:
        return _custom_sector_cache['data']
    try:
        import sector_cards
        result = {}
        for category, stocks in (sector_cards.load_static_sector_map() or {}).items():
            if category in _CUSTOM_SECTOR_SKIP:
                continue
            for stock in stocks:
                code = str(stock.get('code') or '')
                if code and code not in result:
                    result[code] = category
        if result:
            _custom_sector_cache.update({'t': now, 'data': result})
    except Exception as exc:
        logger.info('custom sector map lookup failed: %s', exc)
    return _custom_sector_cache['data']


def _currency_units_per_usd(currency):
    """Return how many units of a profile currency equal one USD.

    Finnhub profile2 reports marketCapitalization in the profile currency's
    millions. TSM is returned as 2330.TW/TWD even though the board symbol is
    the US ADR, so the raw value must be converted before USD formatting.
    """
    currency = str(currency or 'USD').strip().upper()
    if currency in ('USD', 'US$', '$'):
        return 1.0
    cached = _fx_cache.get(currency)
    now = time.time()
    if cached and now - cached[0] < _FX_TTL_SEC:
        return cached[1]
    if len(currency) != 3 or not currency.isalpha():
        return None
    try:
        pair = currency + '=X'
        query = urllib.parse.urlencode({'range': '1d', 'interval': '1d'})
        url = 'https://query1.finance.yahoo.com/v8/finance/chart/' + pair + '?' + query
        request = urllib.request.Request(url, headers={'User-Agent': 'tistory-ticker/1.0'})
        with urllib.request.urlopen(request, timeout=5) as response:
            payload = json.loads(response.read().decode('utf-8'))
        result = ((payload.get('chart') or {}).get('result') or [None])[0] or {}
        meta = result.get('meta') or {}
        rate = _number(meta.get('regularMarketPrice'))
        if rate is None or rate <= 0:
            return None
        _fx_cache[currency] = (now, rate)
        return rate
    except Exception as exc:
        logger.info('FX lookup failed for %s: %s', currency, exc)
        return None


def _profile_market_cap(profile):
    raw = _number(profile.get('marketCapitalization'))
    if raw is None:
        return None
    currency = profile.get('currency') or 'USD'
    units_per_usd = _currency_units_per_usd(currency)
    if units_per_usd is None:
        logger.info('market cap currency unavailable: %s', currency)
        return None
    return raw / units_per_usd


def _basic_info(token, code):
    cached = _basic_cache.get(code)
    if cached and time.time() - cached[0] < _BASIC_TTL_SEC:
        return cached[1]
    try:
        raw = kiwoom_client.call_tr(token, 'ka10001', '/api/dostk/stkinfo', {'stk_cd': code})
        data = {
            # ka10001의 mac은 억원 단위 시가총액이다.
            'market_cap': _number(raw.get('mac')),
            'name': _first(raw, 'stk_nm', 'name'),
            # 250 거래일을 국내 화면의 52주 범위로 사용한다. 키움 응답은
            # 연중 고저(oyr_*)도 함께 주므로 구형 응답에는 이를 보조 사용한다.
            'week52_high': _positive_number(_first(raw, '250hgst', 'd250_hgpr', 'oyr_hgst')),
            'week52_low': _positive_number(_first(raw, '250lwst', 'd250_lwpr', 'oyr_lwst')),
        }
    except Exception as exc:
        logger.info('ka10001 basic info failed for %s: %s', code, exc)
        data = {}
    _basic_cache[code] = (time.time(), data)
    return data


def _enrich_domestic(token, rows):
    def enrich(row):
        item = dict(row)
        if item.get('trade_amount'):
            # ka10030 거래금액은 백만원 단위다. 화면 공통 모델은 원 단위로 통일한다.
            item['trade_amount'] = item['trade_amount'] * 1000000
        else:
            item['trade_amount'] = (item.get('price') or 0) * (item.get('trade_volume') or 0)
        info = _basic_info(token, item.get('code'))
        # 기본정보 API가 일시적으로 실패해도 랭킹 API의 종목명은 보존한다.
        if info.get('name'):
            item['name'] = info['name']
        if info.get('market_cap') is not None:
            item['market_cap'] = info['market_cap']
        if info.get('week52_high') is not None:
            item['week52_high'] = info['week52_high']
        if info.get('week52_low') is not None:
            item['week52_low'] = info['week52_low']
        item['name_ko'] = item.get('name_ko') or item.get('name') or item.get('code')
        item['name_en'] = item.get('name_en') or ''
        item['display_name'] = item.get('display_name') or item['name_ko']
        item['volume'] = item.get('trade_volume')
        item['trading_value'] = item.get('trade_amount')
        return item

    out = []
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = [pool.submit(enrich, row) for row in rows]
        for future in as_completed(futures):
            try:
                out.append(future.result())
            except Exception as exc:
                logger.info('domestic board enrichment failed: %s', exc)
    return out


def _domestic_fallback_row(token, code):
    raw = kiwoom_client.call_tr(token, 'ka10001', '/api/dostk/stkinfo', {'stk_cd': code})
    price = abs(_number(_first(raw, 'cur_prc', 'price')) or 0)
    volume = _number(_first(raw, 'trde_qty', 'trade_volume', 'acc_trde_qty')) or 0
    amount = _number(_first(raw, 'trde_prica', 'trade_amount'))
    return {
        'market': 'domestic',
        'code': code,
        'name': _first(raw, 'stk_nm', 'name') or code,
        'name_ko': _first(raw, 'stk_nm', 'name') or code,
        'name_en': '',
        'display_name': _first(raw, 'stk_nm', 'name') or code,
        'price': price,
        'change': _number(_first(raw, 'pred_pre', 'change', 'prdy_vrss')),
        'change_rate': _number(_first(raw, 'flu_rt', 'change_rate', 'prdy_ctrt')) or 0,
        'trade_volume': volume,
        'trade_amount': amount if amount is not None else price * volume,
        'market_cap': _number(_first(raw, 'mac', 'market_cap')),
        'week52_high': _positive_number(_first(raw, '250hgst', 'd250_hgpr', 'oyr_hgst')),
        'week52_low': _positive_number(_first(raw, '250lwst', 'd250_lwpr', 'oyr_lwst')),
        'industry': '기타',
        'currency': 'KRW',
        'volume': volume,
        'trading_value': amount if amount is not None else price * volume,
    }


def _fallback_domestic(token, limit):
    codes = DOMESTIC_FALLBACK_CODES[:max(12, min(int(limit), 40))]
    rows = []
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = [pool.submit(_domestic_fallback_row, token, code) for code in codes]
        for future in as_completed(futures):
            try:
                rows.append(future.result())
            except Exception as exc:
                logger.info('domestic fallback quote failed: %s', exc)
    return rows


def _kis_week52_quote(token, appkey, appsecret, code):
    """KIS 기본시세에서 국내 종목의 250거래일 고가·저가를 읽는다."""
    cached = _kis_quote_cache.get(code)
    if cached and time.time() - cached[0] < _KIS_QUOTE_TTL_SEC:
        return cached[1]
    try:
        raw = kis_client.fetch_domestic_quote(token, appkey, appsecret, code, market='J')
        data = {
            'week52_high': _positive_number(_kis_value(
                raw, 'd250_hgpr', 'w52_hgpr', 'week52_high')),
            'week52_low': _positive_number(_kis_value(
                raw, 'd250_lwpr', 'w52_lwpr', 'week52_low')),
        }
    except Exception as exc:
        logger.info('KIS 52주 기본시세 failed for %s: %s', code, exc)
        data = {}
    _kis_quote_cache[code] = (time.time(), data)
    return data


def _fill_week52_from_daily_db(rows):
    """KIS 시세에서 52주 값을 못 받은 국내 종목은 자체 일봉 DB(daily_prices) 최근 250거래일의
    최고가·최저가로 채운다(현재가도 범위에 포함). 일봉이 없으면 그대로 비워 둔다 - 값을 만들어 내지 않는다."""
    missing = [r for r in rows if r.get('code') and (r.get('week52_high') is None or r.get('week52_low') is None)]
    if not missing:
        return rows
    try:
        import sqlite3
        import db_schema
        # 배치가 DB를 오래 쥐고 있어도 종목판 응답이 막히지 않도록 짧은 timeout으로 읽는다.
        conn = sqlite3.connect(db_schema.DB_FILE, timeout=2)
    except Exception as exc:
        logger.info('52주 일봉 DB 보강 불가: %s', exc)
        return rows
    out = {}
    try:
        for row in missing:
            hit = conn.execute(
                'SELECT MAX(high), MIN(low), COUNT(*) FROM (SELECT high, low FROM daily_prices '
                'WHERE code=? AND high > 0 AND low > 0 ORDER BY date DESC LIMIT 250)', (row['code'],)).fetchone()
            if not hit or not hit[2] or hit[0] is None or hit[1] is None:
                continue
            item = dict(row)
            price = _positive_number(row.get('price'))
            if item.get('week52_high') is None:
                item['week52_high'] = max(hit[0], price) if price else hit[0]
            if item.get('week52_low') is None:
                item['week52_low'] = min(hit[1], price) if price else hit[1]
            out[row['code']] = item
    except Exception as exc:
        logger.info('52주 일봉 DB 보강 실패: %s', exc)
    finally:
        try: conn.close()
        except Exception: pass
    return [out.get(r.get('code'), r) for r in rows]


def _enrich_domestic_kis_week52(token, appkey, appsecret, rows, codes):
    selected = set(codes)
    targets = [row for row in rows if row.get('code') in selected
               and (row.get('week52_high') is None or row.get('week52_low') is None)]

    def enrich(row):
        item = dict(row)
        item.update({key: value for key, value in _kis_week52_quote(
            token, appkey, appsecret, item.get('code')).items() if value is not None})
        return item

    if not targets:
        return rows
    enriched = {}
    # 2026-09-12: 워커 4로는 최대 40종목이 10웨이브가 돼, 이 보강만으로 /market-board
    # 캐시 미스의 절반 가까이를 썼다(미스 전체 실측 7.6~8.4초). 8로 올려 웨이브를
    # 절반으로 줄인다. KIS 시세 조회는 종목당 1회 + 15분 캐시(_KIS_QUOTE_TTL_SEC)라
    # 동시 8건이 유량 제한에 닿는 수준은 아니다.
    with ThreadPoolExecutor(max_workers=_WEEK52_ENRICH_WORKERS) as pool:
        futures = [pool.submit(enrich, row) for row in targets]
        for future in as_completed(futures):
            try:
                item = future.result()
                enriched[item.get('code')] = item
            except Exception as exc:
                logger.info('KIS 52주 보강 failed: %s', exc)
    return [enriched.get(row.get('code'), row) for row in rows]


def _industry_top(rows):
    """Aggregate the collected stock candidates into industry TOP rows.

    The ranking is intentionally sector-level rather than a disguised stock
    ranking: total traded value first, then average change rate and rising-stock
    ratio.  The page is meant to show where money is flowing; return is a
    secondary signal, not the ranking key.  It is based on the same candidate
    universe already fetched for the board and does not make another quote
    request.
    """
    groups = {}
    for row in rows:
        industry = str(row.get('industry') or '').strip()
        if not industry or industry in ('미분류', '기타'):
            continue
        group = groups.setdefault(industry, {
            'rows': [], 'change_sum': 0.0, 'rising': 0, 'falling': 0,
            'trade_amount': 0.0, 'trade_volume': 0.0,
        })
        change_rate = row.get('change_rate') or 0
        group['rows'].append(row)
        group['change_sum'] += change_rate
        group['rising'] += 1 if change_rate > 0 else 0
        group['falling'] += 1 if change_rate < 0 else 0
        group['trade_amount'] += row.get('trade_amount') or 0
        group['trade_volume'] += row.get('trade_volume') or 0

    result = []
    for industry, group in groups.items():
        rows_in_group = group['rows']
        count = len(rows_in_group)
        leader = max(rows_in_group, key=lambda item: item.get('trade_amount') or 0)
        average_change = group['change_sum'] / count if count else 0
        result.append({
            'industry': industry,
            'stock_count': count,
            'rising_count': group['rising'],
            'falling_count': group['falling'],
            'avg_change_rate': average_change,
            'rise_ratio': group['rising'] / count if count else 0,
            'trade_amount': group['trade_amount'],
            'trade_volume': group['trade_volume'],
            'leader_name': leader.get('name') or leader.get('code') or '-',
            'leader_code': leader.get('code') or '',
            'leader_change_rate': leader.get('change_rate') or 0,
            'currency': 'KRW',
        })
    return sorted(
        result,
        key=lambda item: (
            item['trade_amount'], item['avg_change_rate'], item['rise_ratio'],
        ),
        reverse=True,
    )


def _sections(rows):
    by_amount = lambda row: row.get('trade_amount') or 0
    by_volume = lambda row: row.get('trade_volume') or 0
    by_rate = lambda row: row.get('change_rate') or 0
    by_cap = lambda row: row.get('market_cap') or 0

    def descending_metric(key):
        return sorted(
            [row for row in rows if row.get(key) is not None],
            key=lambda row: row.get(key) or 0,
            reverse=True,
        )

    return {
        'tradeAmount': sorted(rows, key=by_amount, reverse=True),
        'tradeVolume': sorted(rows, key=by_volume, reverse=True),
        'volumeGrowth': descending_metric('volume_growth_rate'),
        'turnover': descending_metric('turnover_rate'),
        'amountTurnover': descending_metric('amount_turnover_rate'),
        'rising': sorted([row for row in rows if by_rate(row) > 0], key=by_rate, reverse=True),
        'falling': sorted([row for row in rows if by_rate(row) < 0], key=by_rate),
        'marketCap': sorted(rows, key=by_cap, reverse=True),
        'industry': _industry_top(rows),
    }


def fetch_domestic(token, limit=20, wics_map=None):
    try:
        rank = market_rank.fetch_sidebar_rank(token, limit=max(12, min(int(limit), 40)))
    except Exception as exc:
        logger.warning('domestic ranking unavailable; using fallback quotes: %s', exc)
        rank = {}
    merged = {}
    for section in ('tradeVolume', 'upperLimit', 'lowerLimit'):
        for row in rank.get(section) or []:
            if row.get('code'):
                merged.setdefault(row['code'], dict(row)).update(row)
    # 세 개의 랭킹 목록을 모두 보여주되, 기본정보 API는 거래량 상위 limit개에만
    # 호출한다. 그래야 홈 한 번의 갱신이 종목 기본정보 수십 건을 만들지 않는다.
    volume_codes = {row.get('code') for row in (rank.get('tradeVolume') or [])[:limit]}
    rows = []
    if not merged:
        rows = _fallback_domestic(token, limit)
    for row in merged.values():
        if row.get('code') not in volume_codes:
            item = dict(row)
            item['trade_amount'] = (item.get('price') or 0) * (item.get('trade_volume') or 0)
            rows.append(item)
    rows.extend(_enrich_domestic(token, [row for row in merged.values() if row.get('code') in volume_codes]))
    wics_map = wics_map or {}
    for row in rows:
        info = industry_classification.load_map().get(row.get('code')) or {}
        row['industry'] = industry_classification.label(info) or info.get('sector') or '미분류'
        row['market'] = 'domestic'
        row['currency'] = 'KRW'
    sections = _sections(rows)
    return {
        'market': 'domestic',
        'session': DOMESTIC_SESSION_LABEL,
        'rows': sections['tradeAmount'][:limit],
        'sections': {key: value[:limit] for key, value in sections.items()},
        'updated_at': int(time.time()),
        'source': 'Kiwoom ka10030/ka10017/ka10001',
    }


def _kis_value(row, *names):
    """KIS 응답의 소문자/대문자 필드명을 안전하게 읽는다."""
    if not isinstance(row, dict):
        return None
    lowered = {str(key).lower(): value for key, value in row.items()}
    for name in names:
        value = lowered.get(str(name).lower())
        if value not in (None, ''):
            return value
    return None


def _kis_domestic_row(row):
    code = str(_kis_value(row, 'mksc_shrn_iscd', 'stck_shrn_iscd', 'sht_cd', 'code') or '').strip()
    if not code:
        return None
    price = abs(_number(_kis_value(row, 'stck_prpr', 'cur_prc', 'price')) or 0)
    volume = _number(_kis_value(row, 'acml_vol', 'cntg_vol', 'trde_qty', 'trade_volume')) or 0
    amount = _number(_kis_value(row, 'acml_tr_pbmn', 'trde_prica', 'trade_amount'))
    strength = _number(_kis_value(row, 'tday_rltv'))
    if strength is not None and (not math.isfinite(strength) or strength < 0):
        strength = None
    return {
        'market': 'domestic',
        'code': code,
        'name': _kis_value(row, 'hts_kor_isnm', 'stck_kor_isnm', 'stck_nm', 'name') or code,
        'price': price,
        'change': _number(_kis_value(row, 'prdy_vrss', 'pred_pre', 'change')),
        'change_rate': _number(_kis_value(row, 'prdy_ctrt', 'flu_rt', 'change_rate')) or 0,
        'trade_volume': volume,
        'trade_amount': amount if amount is not None else price * volume,
        'market_cap': _number(_kis_value(row, 'stck_avls', 'market_cap', 'mktcap')) or 0,
        # 거래량순위 응답 하나에 세 지표가 함께 포함된다. 전용 정렬 호출이
        # 휴장·장마감 직후 빈 배열이어도 이 값을 사용해 화면을 채운다.
        'volume_growth_rate': _number(_kis_value(row, 'vol_inrt', 'volume_growth_rate', 'volumeGrowth')),
        'turnover_rate': _number(_kis_value(row, 'vol_tnrt', 'nday_vol_tnrt', 'turnover_rate', 'turnover')),
        'amount_turnover_rate': _number(_kis_value(row, 'tr_pbmn_tnrt', 'nday_tr_pbmn_tnrt', 'amount_turnover_rate', 'amountTurnover')),
        'execution_strength': strength,
        'week52_high': _positive_number(_kis_value(row, 'w52_hgpr', 'd250_hgpr', '250hgst', 'week52_high')),
        'week52_low': _positive_number(_kis_value(row, 'w52_lwpr', 'd250_lwpr', '250lwst', 'week52_low')),
        'industry': '미분류',
        'currency': 'KRW',
    }


def _fill_market_cap(rows):
    """시가총액은 KIS 시가총액 순위에 든 종목만 와서, 나머지는 키움 상장주식수로 채운다."""
    missing = [row['code'] for row in rows if row.get('code') and not row.get('market_cap')]
    if not missing or not broker_quotes.available():
        return rows
    try:
        caps = broker_quotes.fetch_market_caps(missing)
    except Exception:
        logging.getLogger(__name__).warning('market cap fill failed', exc_info=True)
        return rows
    for row in rows:
        if not row.get('market_cap') and caps.get(row.get('code')):
            row['market_cap'] = caps[row['code']]
    return rows


def fetch_domestic_kis(appkey, appsecret, limit=20, wics_map=None):
    """KIS 기반 국내 실시간 종목판.

    거래금액·거래량·거래증가율·거래회전율·거래대금회전율·등락률·시가총액
    순위를 각각 KIS REST로 조회하고,
    동일한 공통 행 모델로 합친다. 기존 fetch_domestic()는 키움 롤백 경로로
    유지한다.
    """
    if not appkey or not appsecret:
        raise RuntimeError('KIS_APPKEY/KIS_APPSECRET가 없습니다.')
    kis_token = kis_client.get_token(appkey, appsecret)
    query_limit = max(12, min(int(limit), 40))

    def with_volume_floor(fetch, **kwargs):
        """거래량 하한을 건 순위를 먼저 받고, 오류·빈 응답이면 예전(하한 없음) 조회로 되돌린다."""
        def run():
            try:
                rows = fetch(kis_token, appkey, appsecret, min_volume=RANK_MIN_VOLUME, **kwargs)
                if rows:
                    return rows
            except Exception as exc:
                logger.info('거래량 하한 순위 조회 실패, 전체 순위로 대체: %s', exc)
            return fetch(kis_token, appkey, appsecret, **kwargs)
        return run

    tasks = {
        # 체결강도·거래증가율은 거래량이 거의 없는 종목이 상한값(999.99/9999.99)으로 상위를 채우므로 거래량 하한을 건다.
        'volumePower': with_volume_floor(kis_client.fetch_domestic_volume_power_rank, limit=query_limit),
        'volumePowerStocks': with_volume_floor(
            kis_client.fetch_domestic_volume_power_rank, limit=query_limit, exclude_etf=True),
        'amount': lambda: kis_client.fetch_domestic_volume_rank(
            kis_token, appkey, appsecret, sort_code='3', limit=query_limit),
        'volume': lambda: kis_client.fetch_domestic_volume_rank(
            kis_token, appkey, appsecret, sort_code='0', limit=query_limit),
        'volumeGrowth': with_volume_floor(
            kis_client.fetch_domestic_volume_rank, sort_code='1', limit=query_limit),
        'turnover': lambda: kis_client.fetch_domestic_volume_rank(
            kis_token, appkey, appsecret, sort_code='2', limit=query_limit),
        'amountTurnover': lambda: kis_client.fetch_domestic_volume_rank(
            kis_token, appkey, appsecret, sort_code='4', limit=query_limit),
        # 2026-10-05: ETF·ETN을 KIS 쪽에서 뺀 순위(홈 "ETF·ETN 제외"용). ETF 비중이 큰 세 탭만 - 호출 수를 아낀다.
        'amountStocks': lambda: kis_client.fetch_domestic_volume_rank(
            kis_token, appkey, appsecret, sort_code='3', limit=query_limit, exclude_etf=True),
        'volumeStocks': lambda: kis_client.fetch_domestic_volume_rank(
            kis_token, appkey, appsecret, sort_code='0', limit=query_limit, exclude_etf=True),
        'volumeGrowthStocks': with_volume_floor(
            kis_client.fetch_domestic_volume_rank, sort_code='1', limit=query_limit, exclude_etf=True),
        # 사용자: "ETF·ETN 제외는 업종 TOP 빼고 전부" - 회전율 두 탭과 상승률·하락률도 ETF·ETN을 뺀 순위를 받는다.
        # 시가총액 순위 TR은 제외 마스크를 받지 않아(공식 예제: '0'만 허용) 화면에서 거른다(ETF가 거의 없음).
        'turnoverStocks': lambda: kis_client.fetch_domestic_volume_rank(
            kis_token, appkey, appsecret, sort_code='2', limit=query_limit, exclude_etf=True),
        'amountTurnoverStocks': lambda: kis_client.fetch_domestic_volume_rank(
            kis_token, appkey, appsecret, sort_code='4', limit=query_limit, exclude_etf=True),
        'risingStocks': lambda: kis_client.fetch_domestic_fluctuation_rank(
            kis_token, appkey, appsecret, limit=query_limit, sort_code='0', exclude_etf=True),
        'fallingStocks': lambda: kis_client.fetch_domestic_fluctuation_rank(
            kis_token, appkey, appsecret, limit=query_limit, sort_code='1', exclude_etf=True),
        'rate': lambda: kis_client.fetch_domestic_fluctuation_rank(
            kis_token, appkey, appsecret, limit=query_limit),
        'cap': lambda: kis_client.fetch_domestic_market_cap_rank(
            kis_token, appkey, appsecret, limit=query_limit),
    }
    rank_rows = {}
    errors = []
    # 순위 7종을 워커 4로 돌리면 2웨이브가 된다. 서로 다른 TR이라 순서 의존이 없고
    # 한 웨이브로 끝내면 가장 느린 1건의 시간만 남는다.
    # 2026-10-05: ETF 제외 순위 3종이 더해져 10건이 한 웨이브로 나간다(KIS 초당 한도 약 20건 안쪽).
    # 한도에 걸려 실패한 순위는 빈 목록이 되고, 화면은 ETF 포함 순위를 걸러 보여주는 예전 방식으로 물러난다.
    with ThreadPoolExecutor(max_workers=len(tasks)) as pool:
        futures = {name: pool.submit(fn) for name, fn in tasks.items()}
        for name, future in futures.items():
            try:
                rank_rows[name] = future.result()
            except Exception as exc:
                errors.append('%s: %s' % (name, exc))
                rank_rows[name] = []
    if not any(rank_rows.values()):
        raise RuntimeError('KIS 국내 순위 응답이 모두 비어 있습니다: ' + '; '.join(errors))

    merged = {}
    for rows in rank_rows.values():
        for raw in rows:
            item = _kis_domestic_row(raw)
            if item:
                current = merged.setdefault(item['code'], {})
                for key, value in item.items():
                    # 시가총액·등락률 순위 응답에는 거래량/가격 필드가 없을 수
                    # 있어, 기본값 0이 먼저 수집한 실데이터를 덮지 않게 한다.
                    if value is None:
                        continue
                    if key in ('price', 'trade_volume', 'trade_amount', 'market_cap',
                               'change_rate', 'volume_growth_rate', 'turnover_rate',
                               'amount_turnover_rate', 'week52_high', 'week52_low') \
                            and value == 0 and current.get(key) not in (None, 0):
                        continue
                    current[key] = value
    wics_map = wics_map or {}
    for row in merged.values():
        info = industry_classification.load_map().get(row['code']) or {}
        row['industry'] = industry_classification.label(info) or info.get('sector') or '미분류'
    # 기본 화면(거래대금 상위)에서 바로 사용할 20개를 우선 보강한다.
    # 순위 API가 52주 필드를 함께 주는 경우에는 추가 호출하지 않는다.
    quote_codes = []
    seen_quote_codes = set()
    for rank_name in ('amount', 'volume', 'volumeGrowth', 'turnover', 'amountTurnover', 'rate', 'cap'):
        for raw in rank_rows.get(rank_name) or []:
            item = _kis_domestic_row(raw)
            code = item.get('code') if item else None
            if code and code not in seen_quote_codes:
                quote_codes.append(code)
                seen_quote_codes.add(code)
    quote_codes = quote_codes[:query_limit]
    if _is_kr_nxt_session() and query_limit >= 40:
        # NXT 초반에는 종목판의 순위·가격을 먼저 보여준다. 52주 값은
        # 캐시에 이미 있으면 유지하고, 비어 있는 값은 다음 정규장 갱신 때 채운다.
        rows_with_week52 = list(merged.values())
    else:
        rows_with_week52 = _enrich_domestic_kis_week52(
            kis_token, appkey, appsecret, list(merged.values()), quote_codes,
        )
    rows_with_week52 = _fill_week52_from_daily_db(rows_with_week52)
    rows_with_week52 = _fill_market_cap(rows_with_week52)
    merged = {row['code']: row for row in rows_with_week52 if row.get('code')}
    sections = _sections(list(merged.values()))
    sections['volumePower'] = []
    sections['volumePowerStocks'] = []

    # KIS 순위 API는 응답 자체가 해당 정렬 순서이므로, 거래증가율·회전율은
    # 공통 행 모델로 합친 뒤 API가 반환한 순서를 유지한다.
    def ordered_section(rank_name):
        result = []
        seen = set()
        for raw in rank_rows.get(rank_name) or []:
            item = _kis_domestic_row(raw)
            code = item.get('code') if item else None
            if code and code in merged and code not in seen:
                result.append(merged[code])
                seen.add(code)
        return result

    metric_keys = {
        'volumePower': 'execution_strength',
        'volumePowerStocks': 'execution_strength',
        'volumeGrowth': 'volume_growth_rate',
        'volumeGrowthStocks': 'volume_growth_rate',
        'turnoverStocks': 'turnover_rate',
        'amountTurnoverStocks': 'amount_turnover_rate',
        'turnover': 'turnover_rate',
        'amountTurnover': 'amount_turnover_rate',
    }
    for section_name, rank_name in (
        ('volumePower', 'volumePower'),
        ('volumePowerStocks', 'volumePowerStocks'),
        ('tradeAmount', 'amount'),
        ('tradeVolume', 'volume'),
        ('volumeGrowth', 'volumeGrowth'),
        ('turnover', 'turnover'),
        ('amountTurnover', 'amountTurnover'),
        ('marketCap', 'cap'),
        ('tradeAmountStocks', 'amountStocks'),
        ('tradeVolumeStocks', 'volumeStocks'),
        ('volumeGrowthStocks', 'volumeGrowthStocks'),
        ('turnoverStocks', 'turnoverStocks'),
        ('amountTurnoverStocks', 'amountTurnoverStocks'),
        ('risingStocks', 'risingStocks'),
        ('fallingStocks', 'fallingStocks'),
    ):
        ordered = ordered_section(rank_name)
        if section_name in metric_keys:
            ordered = [row for row in ordered if row.get(metric_keys[section_name]) is not None]
        # 상한값에 걸렸거나 거래량이 하한에 못 미치는 행은 순위 의미가 없다. 의미 있는 행이 하나라도 있으면 그것만 남기고,
        # 하나도 없으면(예: KIS가 하한을 무시) 예전처럼 그대로 둔다.
        if section_name in RANK_CAP_VALUES:
            cap = RANK_CAP_VALUES[section_name]
            meaningful = [row for row in ordered
                          if (row.get(metric_keys[section_name]) or 0) < cap
                          and (row.get('trade_volume') or 0) >= RANK_MIN_VOLUME]
            if meaningful:
                ordered = meaningful
        if section_name.startswith('volumePower'):
            ordered = sorted([row for row in ordered if not re.search(
                r'스팩|기업인수목적|\bSPAC(?:\b|\d)', str(row.get('name') or ''), re.I)],
                key=lambda row: row['execution_strength'], reverse=True)
        if section_name == 'risingStocks':
            ordered = sorted([row for row in ordered if (row.get('change_rate') or 0) > 0], key=lambda row: row['change_rate'], reverse=True)
        elif section_name == 'fallingStocks':
            ordered = sorted([row for row in ordered if (row.get('change_rate') or 0) < 0], key=lambda row: row['change_rate'])
        if ordered:
            sections[section_name] = ordered

    # 전용 순위 TR이 빈 경우에도 거래량순위(0)가 제공한 지표 필드로
    # 정렬한다. 값이 있는 행만 반환해 빈 화면 대신 실제 순위를 보여준다.
    for section_name, metric_key in (
        ('volumeGrowth', 'volume_growth_rate'),
        ('turnover', 'turnover_rate'),
        ('amountTurnover', 'amount_turnover_rate'),
    ):
        if not sections.get(section_name):
            sections[section_name] = sorted(
                [row for row in merged.values() if row.get(metric_key) is not None],
                key=lambda row: row.get(metric_key) or 0,
                reverse=True,
            )
    return {
        'market': 'domestic',
        'session': DOMESTIC_SESSION_LABEL,
        'rows': sections['tradeAmount'][:limit],
        'sections': {key: value[:limit] for key, value in sections.items()},
        'updated_at': int(time.time()),
        'source': 'KIS 국내 순위(거래금액·거래량·거래증가율·거래회전율·거래대금회전율·등락률·시가총액·체결강도)',
    }


# 증권사 순위는 오전 6시쯤 모든 거래량이 0으로 초기화되고 개장 뒤에야 다시 찬다. 그 사이 화면에는
# 전날 밤(20시 이후 확정값) 저장해 둔 순위를 기준일과 함께 보여준다(2026-12-24 사용자 결정).
# 화면 응답(main.market_board_endpoint)에서만 쓴다. 검색기는 fetch_domestic_kis를 직접 부르므로 전일 값이 섞이지 않는다.
CLOSE_BOARD_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'market_board_close_cache.json')
_CLOSE_SAVE_FROM = 20 * 60 + 5  # 20:05
_CLOSE_SAVE_UNTIL = 5 * 60 + 30  # 다음 날 05:30(초기화 전)


def _has_trades(board):
    rows = ((board or {}).get('sections') or {}).get('tradeAmount') or (board or {}).get('rows') or []
    return any((row.get('trade_volume') or 0) > 0 for row in rows)


def load_close_board():
    try:
        with open(CLOSE_BOARD_FILE, encoding='utf-8') as stream:
            board = json.load(stream)
        return board if board.get('basis_date') and _has_trades(board) else None
    except (OSError, ValueError, AttributeError):
        return None


def close_board_due(now=None):
    """지금 저장해야 할 마감 순위의 거래일('YYYY-MM-DD'). 저장 시간대가 아니거나 이미 저장했으면 None."""
    now = now or market_clock.kst_now()
    minute = now.hour * 60 + now.minute
    if minute < _CLOSE_SAVE_UNTIL:
        now -= timedelta(days=1)
    elif minute < _CLOSE_SAVE_FROM:
        return None
    if not market_clock.is_kr_trading_day(now):
        return None
    day = now.strftime('%Y-%m-%d')
    return None if (load_close_board() or {}).get('basis_date') == day else day


def save_close_board(board, day):
    if not _has_trades(board):
        return False
    snapshot_io.atomic_json(CLOSE_BOARD_FILE, dict(board, basis_date=day))
    return True


def with_last_close(board, limit):
    """오늘 거래가 아직 없으면 저장해 둔 직전 거래일 순위(basis_date 포함)로 바꾼다. 저장본이 없으면 그대로."""
    if _has_trades(board):
        return board
    saved = load_close_board()
    if not saved:
        return board
    return dict(saved, rows=(saved.get('rows') or [])[:limit],
                sections={key: rows[:limit] for key, rows in (saved.get('sections') or {}).items()})


# 종목판을 서버가 미리 받아 두는 주기(초). 국내 1회 16건·미국 1회 27건 이상의 KIS 호출이라 장이 쉬는 시장은 드물게 받는다.
WARM_VISITED_SEC = 20   # 장중, 최근 방문 있음
WARM_IDLE_SEC = 60      # 장중, 방문 없음(처음 여는 사람도 기다리지 않게)
WARM_CLOSED_SEC = 600   # 순위가 움직이지 않는 시간
WARM_RETRY_SEC = 60     # 실패 뒤 다시 시도
WARMED_TTL_OPEN = 90    # 미리 받은 값을 그대로 내보내는 한도(장중)
WARMED_TTL_CLOSED = 900


def ranking_live(market, now=None):
    """그 시장의 순위가 지금 움직이는가. 미국 야간(24시간) 거래는 거래가 얇아 쉬는 시간으로 본다."""
    if market == 'us':
        return market_clock.us_equity_session(now)['phase'] in ('pre', 'regular', 'after')
    return market_clock.kr_market_active(now)


def warm_interval(market, visited, now=None):
    if not ranking_live(market, now):
        return WARM_CLOSED_SEC
    return WARM_VISITED_SEC if visited else WARM_IDLE_SEC


def warmed_ttl(market, now=None):
    return WARMED_TTL_OPEN if ranking_live(market, now) else WARMED_TTL_CLOSED


def fetch_sidebar_rank_kis(appkey, appsecret, limit=5):
    """KIS 기반 사이드바 거래량·상승·하락 순위.

    홈 종목판과 동일한 KIS 병합 결과를 사용해 사이드바만 키움 데이터로
    바뀌는 것을 막는다. 특히 KIS 거래량 순위 API는 시장/장 상태에 따라
    정렬 코드별 응답이 비어 있을 수 있으므로, 개별 호출을 별도로 처리하지
    않고 이미 검증된 공통 종목판 경로를 재사용한다.
    """
    board = fetch_domestic_kis(appkey, appsecret, limit=max(12, min(int(limit), 40)))
    sections = board.get('sections') or {}
    return {
        'tradeVolume': (sections.get('tradeVolume') or [])[:limit],
        'upperLimit': (sections.get('rising') or [])[:limit],
        'lowerLimit': (sections.get('falling') or [])[:limit],
        'source': 'KIS 국내 순위(거래량·등락률)',
    }


_HANGUL_RE = re.compile(r'[가-힣]')


def _normalize_us_names(name_en, name_ko, symbol):
    """미국 종목의 영문명/한글명 칸을 실제 내용에 맞게 정리한다.

    2026-09-04 운영 실측: KIS 해외 순위 응답은 ETF에서 두 칸이 뒤집혀 온다.
    한글명 칸에 영문 정식명이("SOXX" -> "ISHARES SEMICONDUCTOR",
    "RDIV" -> "INVESCO S&P ULTRA DIVIDEND REVENUE"), 영문명 칸에는 티커만 들어온다.
    프론트(js/home-realtime-table.js localizedUsName)는 한글명을 가장 먼저 고르므로
    그대로 두면 종목판에 30자가 넘는 영문 대문자가 표시 이름으로 올라간다.

    한글이 한 글자도 없는 값은 한글명으로 쓰지 않는다. 그때 영문명 칸이 티커뿐이면
    (=정식명을 잃어버리는 경우) 그 값을 영문명으로 옮겨 이름 자체는 보존한다.
    """
    name_en = str(name_en or '').strip()
    name_ko = str(name_ko or '').strip()
    symbol = str(symbol or '').strip()
    if name_ko and not _HANGUL_RE.search(name_ko):
        if not name_en or name_en.upper() == symbol.upper():
            name_en = name_ko
        name_ko = ''
    return name_en or symbol, name_ko


def _us_row(symbol, finnhub_api_key):
    try:
        quote = us_stocks.quote(symbol)
    except Exception as exc:
        logger.info('US broker quote failed for %s; using Yahoo daily fallback: %s', symbol, exc)
        quote = _yahoo_quote(symbol)
    profile = us_analysis.get_profile(symbol, finnhub_api_key) if finnhub_api_key else {}
    price = quote.get('price') or 0
    volume = quote.get('volume') or 0
    name_en = profile.get('name') or quote.get('name') or symbol
    return {
        'market': 'us',
        'code': 'US:' + symbol,
        'symbol': symbol,
        'name': name_en,
        'name_ko': '',
        'name_en': name_en,
        'display_name': name_en,
        'price': price,
        'change': quote.get('change'),
        'change_rate': quote.get('change_rate') or 0,
        'trade_volume': volume,
        'trade_amount': price * volume,
        # Finnhub profile2 may report a foreign primary-listing currency.
        'market_cap': _profile_market_cap(profile),
        'industry': profile.get('finnhubIndustry') or profile.get('gsector') or '미분류',
        'currency': 'USD',
        'volume': volume,
        'trading_value': price * volume,
        # 2026-09-24: us_stocks.quote()가 이미 계산해 두던 값인데(KIS 현재가상세
        # h52p/l52p) 이 함수가 반환 dict에서 빠뜨리고 있었다 - 홈 실시간 종목판
        # 미국 탭에 52주 최고/최저가 안 나온 이유.
        'week52_high': quote.get('week52_high'),
        'week52_low': quote.get('week52_low'),
    }


def _yahoo_quote(symbol):
    chart = us_stocks._yahoo_chart(symbol, 'daily')
    points = chart.get('points') or []
    if not points:
        raise RuntimeError('Yahoo quote points are empty')
    latest = points[-1]
    previous = points[-2] if len(points) > 1 else None
    price = latest.get('price') or latest.get('close') or 0
    change = price - previous.get('close') if previous and previous.get('close') else None
    change_rate = change / previous['close'] * 100 if change is not None and previous.get('close') else None
    return {
        'market': 'us',
        'symbol': symbol,
        'code': 'US:' + symbol,
        'name': symbol,
        'price': price,
        'change': change,
        'change_rate': change_rate,
        'volume': latest.get('volume') or 0,
        'source': 'Yahoo Finance chart fallback',
    }


def _records(payload):
    if isinstance(payload, list):
        return [row for row in payload if isinstance(row, dict)]
    if not isinstance(payload, dict):
        return []
    for key in ('result_list', 'output', 'output1', 'data', 'items', 'rows', 'result'):
        rows = _records(payload.get(key))
        if rows:
            return rows
    return []


def _fetch_us_trade_amount_rank(token, limit):
    """키움 미국주식 전체 거래대금 순위(주식만)를 조회한다."""
    response = kiwoom_client.call_tr(token, 'usa20540', '/api/us/rkinfo', {
        'stex_tp': '0',
        'inds_cd': '000',
        'stk_tp': '1',
        'trde_qty_tp': '0',
        'stk_cnd': '0',
        'pric_cnd': '0',
        'trde_prica_cnd': '0',
    })
    rows = _records(response)
    if not rows:
        raise RuntimeError('usa20540 미국주식 거래대금 순위 응답이 비어 있습니다.')
    return rows[:max(1, min(int(limit), 40))]


def _us_rank_row(rank_row, finnhub_api_key):
    symbol = str(_first(rank_row, 'stk_cd', 'symbol', 'code') or '').upper()
    if not symbol:
        raise ValueError('미국주식 순위 응답에 종목코드가 없습니다.')
    profile = us_analysis.get_profile(symbol, finnhub_api_key) if finnhub_api_key else {}
    price = abs(_number(_first(rank_row, 'cur_prc', 'price')) or 0)
    volume = _number(_first(rank_row, 'acc_trde_qty', 'volume')) or 0
    trade_amount_thousand_usd = _number(_first(rank_row, 'trde_prica', 'trade_amount')) or 0
    name_en, name_ko = _normalize_us_names(
        profile.get('name') or _first(rank_row, 'stk_enm', 'en_name', 'name') or symbol,
        _first(rank_row, 'stk_nm', 'hts_kor_isnm', 'knam') or '',
        symbol,
    )
    return {
        'market': 'us',
        'code': 'US:' + symbol,
        'symbol': symbol,
        'name': name_en,
        'name_ko': name_ko,
        'name_en': name_en,
        'display_name': name_en,
        'price': price,
        'change': _number(_first(rank_row, 'pred_pre', 'change')),
        'change_rate': _number(_first(rank_row, 'flu_rt', 'change_rate')) or 0,
        'trade_volume': volume,
        'trade_amount': trade_amount_thousand_usd * 1000,
        'market_cap': _profile_market_cap(profile),
        'industry': profile.get('finnhubIndustry') or profile.get('gsector') or '미분류',
        'currency': 'USD',
        'exchange': _first(rank_row, 'stex_tp', 'exchange') or '',
        'volume': volume,
        'trading_value': trade_amount_thousand_usd * 1000,
    }


def fetch_us(token, limit=20, finnhub_api_key=''):
    rows = []
    source = 'Kiwoom usa20540 미국주식 거래대금 순위 + Finnhub profile2'
    try:
        rank_rows = _fetch_us_trade_amount_rank(token, limit)
        with ThreadPoolExecutor(max_workers=6) as pool:
            futures = [pool.submit(_us_rank_row, rank_row, finnhub_api_key) for rank_row in rank_rows]
            for future in as_completed(futures):
                try:
                    rows.append(future.result())
                except Exception as exc:
                    logger.info('US board quote failed: %s', exc)
        if not rows:
            raise RuntimeError('US ranking rows could not be enriched')
    except Exception as exc:
        logger.warning('US ranking unavailable; using fallback quotes: %s', exc)
        source = 'Kiwoom/KIS 개별 시세 + Yahoo Finance fallback'
        symbols = US_FALLBACK_SYMBOLS[:max(12, min(int(limit), 40))]
        with ThreadPoolExecutor(max_workers=6) as pool:
            futures = [pool.submit(_us_row, symbol, finnhub_api_key) for symbol in symbols]
            for future in as_completed(futures):
                try:
                    rows.append(future.result())
                except Exception as quote_error:
                    logger.info('US fallback quote failed: %s', quote_error)
    sections = _sections(rows)
    return {
        'market': 'us',
        'session': us_session_label(),
        'rows': sections['tradeAmount'][:limit],
        'sections': {key: value[:limit] for key, value in sections.items()},
        'updated_at': int(time.time()),
        'source': source,
    }


def _kis_us_row(row):
    # 2026-09-03: 예전에는 symb/symbol/rsym/code를 한 번에 읽고 "앞글자가 D면 뗀다"를
    # 무조건 적용했다. 그 규칙은 rsym(예: DNASAAPL = D + 거래소코드 3자 + 티커)의 접두어를
    # 떼려던 것인데, 우선순위가 앞인 symb는 이미 깨끗한 티커라서 D로 시작하는 정상 티커가
    # 첫 글자를 잃었다 - DELL -> ELL, DIS -> IS, DAL -> AL. 화면에 잘못된 티커가 찍히는 건
    # 물론이고 code도 'US:ELL'이 돼 종목 링크가 깨졌다(2026-09-03 사용자 스크린샷에서
    # 델 테크놀로지스가 ELL로 표시됨).
    # 이제 접두어 제거는 rsym에서 값을 가져왔을 때만, 그것도 형식이 맞을 때만 한다.
    symbol = str(_kis_value(row, 'symb', 'symbol', 'code') or '').strip().upper()
    if not symbol:
        rsym = str(_kis_value(row, 'rsym') or '').strip().upper()
        match = re.match(r'^D[A-Z]{3}([A-Z][A-Z.]{0,5})$', rsym)
        symbol = match.group(1) if match else rsym
    if not symbol:
        return None
    price = abs(_number(_kis_value(row, 'last', 'cur_prc', 'price')) or 0)
    volume = _number(_kis_value(row, 'tvol', 'acml_vol', 'volume')) or 0
    amount = _number(_kis_value(row, 'tamt', 'trde_prica', 'trade_amount'))
    name_en, name_ko = _normalize_us_names(
        _kis_value(row, 'en_name', 'enam', 'natn_name', 'eng_name', 'english_name') or symbol,
        _kis_value(row, 'hts_kor_isnm', 'knam', 'name', 'korean_name') or '',
        symbol,
    )
    # 2026-09-09: KIS 해외 순위 응답의 diff(대비)는 **부호 없는 크기**로 내려온다.
    # 방향은 rate(등락률)에만 들어 있다. 그대로 쓰면 하락 종목이 대비 +로 남아
    # 등락률과 부호가 정반대가 된다(2026-09-09 15:53 KST 실측:
    #   SPY  765.96 / diff 4.23  / rate -0.55
    #   NVDA 225.73 / diff 4.63  / rate -2.01
    #   MU  1000.26 / diff 16.33 / rate -1.61
    # 크기는 맞다 - 225.73/(1-0.0201)=230.36, 230.36-225.73=4.63).
    # 화면 여러 곳이 방향은 change로, 숫자는 |change_rate|로 그리므로(예:
    # arrowSymbol(change) + Math.abs(changeRate)) 부호가 어긋나면 하락 종목이
    # 상승 화살표·상승색으로 찍힌다. rate를 방향의 기준으로 삼아 맞춘다.
    change = _number(_kis_value(row, 'diff', 'pred_pre', 'change'))
    change_rate = _number(_kis_value(row, 'rate', 'flu_rt', 'change_rate')) or 0
    if change is not None:
        change = -abs(change) if change_rate < 0 else abs(change)
    return {
        'market': 'us',
        'code': 'US:' + symbol,
        'symbol': symbol,
        'name': name_en,
        'name_ko': name_ko,
        'name_en': name_en,
        'display_name': name_en,
        'price': price,
        'change': change,
        'change_rate': change_rate,
        'trade_volume': volume,
        'trade_amount': amount if amount is not None else price * volume,
        # HHDFS76350100의 tomv는 백만 USD 단위 시가총액이다.
        'market_cap': _number(_kis_value(row, 'tomv', 'mktcap', 'market_cap', 'stck_avls')),
        # KIS 해외 순위 응답에는 업종 필드가 없는 경우가 많다. 호출부에서
        # Finnhub profile2 업종으로 보강하며, 원본에 값이 있으면 우선 보존한다.
        'industry': _first(
            row,
            'finnhubIndustry', 'gsector', 'industry', 'sector',
            'bstp_kor_isnm', 'industry_name',
        ) or '미분류',
        'currency': 'USD',
        'exchange': _kis_value(row, 'excd', 'exchange', '_query_excd') or '',
        'volume': volume,
        'trading_value': amount if amount is not None else price * volume,
    }


def _fetch_us_kis_metric(token, appkey, appsecret, fetcher, limit, **kwargs):
    """KIS 미국 순위 API를 거래소별로 병렬 조회하고 원본 순서를 보존한다."""
    rows = []
    with ThreadPoolExecutor(max_workers=3) as pool:
        futures = {
            exchange: pool.submit(
                fetcher, token, appkey, appsecret, exchange, limit=limit, **kwargs,
            )
            for exchange in ('NYS', 'NAS', 'AMS')
        }
        for exchange, future in futures.items():
            try:
                for raw in future.result():
                    row = dict(raw)
                    # 순위 응답에 거래소 코드가 없을 때도 시총 보강(현재가상세)에
                    # 쓸 수 있게, 실제로 조회한 거래소를 따로 기록한다.
                    row.setdefault('_query_excd', exchange)
                    rows.append(row)
            except Exception as exc:
                logger.info('KIS 미국 순위 %s 조회 실패: %s', exchange, exc)
    return rows


def _normalize_kis_us_rows(rows):
    normalized = {}
    for raw in rows:
        item = _kis_us_row(raw)
        if item:
            normalized.setdefault(item['symbol'], item)
    return list(normalized.values())


def _sort_kis_us_rows(rows, metric):
    """KIS 순위 응답의 지표별 정렬. 신고/신저는 API 순위를 유지한다."""
    if metric in ('newHigh', 'newLow'):
        return rows
    keys = {
        'tradeAmount': lambda row: row.get('trade_amount') or 0,
        'tradeVolume': lambda row: row.get('trade_volume') or 0,
        'marketCap': lambda row: row.get('market_cap') or 0,
        'rising': lambda row: row.get('change_rate') or 0,
        'falling': lambda row: row.get('change_rate') or 0,
        'volumeSurge': lambda row: row.get('_rank_value') or 0,
        'volumePower': lambda row: row.get('_rank_value') or 0,
    }
    key = keys.get(metric, keys['tradeAmount'])
    return sorted(rows, key=key, reverse=metric != 'falling')


def _normalize_kis_us_metric(raw_rows, metric):
    rows = []
    for raw in raw_rows:
        item = _kis_us_row(raw)
        if not item:
            continue
        if metric == 'volumeSurge':
            item['_rank_value'] = _number(_kis_value(raw, 'n_rate', 'n_diff')) or 0
        elif metric == 'volumePower':
            item['_rank_value'] = _number(_kis_value(raw, 'powx', 'tpow')) or 0
        rows.append(item)
    normalized = {}
    for item in rows:
        normalized.setdefault(item['symbol'], item)
    ordered = _sort_kis_us_rows(list(normalized.values()), metric)
    for item in ordered:
        item.pop('_rank_value', None)
    return ordered


def _enrich_us_kis_industries(rows, finnhub_api_key=''):
    """Fill missing KIS US industries from the existing cached profile source.

    KIS rank TRs provide prices and ranking values but commonly omit sector data.
    Use Finnhub only for the final trade-amount universe so the home summary can
    calculate leaders/cautions without multiplying quote requests for every tab.
    """
    if not finnhub_api_key or not rows:
        return
    targets = [row for row in rows if row.get('industry') in (None, '', '미분류') and row.get('symbol')]
    if not targets:
        return
    with ThreadPoolExecutor(max_workers=6) as pool:
        futures = {
            pool.submit(us_analysis.get_profile, row['symbol'], finnhub_api_key): row
            for row in targets
        }
        for future in as_completed(futures):
            row = futures[future]
            try:
                profile = future.result() or {}
            except Exception as exc:
                logger.info('US industry profile failed for %s: %s', row.get('symbol'), exc)
                continue
            industry = _first(profile, 'finnhubIndustry', 'gsector', 'industry', 'sector')
            if industry:
                row['industry'] = industry


def merge_us_kis_metadata(metric_rows):
    """Share stable metadata from the market-cap ranking with every tab.

    KIS's US ranking TRs are metric-specific.  The trade-value and volume
    responses commonly contain a ticker and quote fields, but omit both the
    English company name and ``tomv`` (market capitalization).  The market-cap
    response does contain those fields, so leaving each normalized section
    independent makes the same stock display as ``MRNA`` with a ``-`` cap on
    one tab and ``Moderna Inc`` with a cap on another.  Join by ticker, never
    by the localized/company name, because the latter varies by TR and vendor.

    Public (no leading underscore) because main.py's /market-board endpoint
    calls this a second time after backfilling a metric from Kiwoom when KIS's
    own marketCap section came back empty - the first call inside fetch_us_kis()
    has nothing to merge from in that case (2026-08-20: found via a user report
    that tradeAmount kept showing tickers-only names and a dash market cap even
    though a different tab on the same page showed full names/caps - the
    Kiwoom-sourced backfill has real metadata but arrived too late for the
    first merge pass to use it).
    """
    cap_rows = metric_rows.get('marketCap') or []
    by_symbol = {
        str(row.get('symbol') or '').strip().upper(): row
        for row in cap_rows
        if row.get('symbol')
    }
    if not by_symbol:
        return
    for metric, rows in metric_rows.items():
        if metric == 'marketCap':
            continue
        for row in rows:
            metadata = by_symbol.get(str(row.get('symbol') or '').strip().upper())
            if not metadata:
                continue
            for key in ('market_cap', 'name', 'name_en', 'display_name', 'industry'):
                current = row.get(key)
                symbol = str(row.get('symbol') or '').strip().upper()
                missing_name = key in ('name', 'name_en', 'display_name') and str(current or '').strip().upper() in (symbol, 'US:' + symbol)
                if (current in (None, '', '미분류') or missing_name) and metadata.get(key) not in (None, '', '미분류'):
                    row[key] = metadata[key]


# 시총순위 상위 목록 밖 종목·ETF(예: MRVL, CBRS, SOXX, SGOV)는 merge로 시총을 못 받아
# 거래대금 탭 등에서 '-'로 남았다(2026-12-02 사용자 지적). 빈 종목만 KIS 현재가상세
# (HHDFS76200200)로 상장주수를 받아 채운다. 2026-12-02 실측: tomv는 원 USD이고
# shar×last와 일치(SOXX 255,700,000×144.05=36,833,585,000). 같은 응답에서 단위를
# 검증한 상장주수만 6시간 캐시하고, 시총은 순위 행의 현재가×상장주수로 계산한다.
_US_SHARES_TTL_SEC = 6 * 3600
_US_SHARES_FAIL_TTL_SEC = 10 * 60
_us_shares_cache = {}
_US_CAP_ENRICH_MAX = 60


def _us_listed_shares(token, appkey, appsecret, symbol, exchanges):
    cached = _us_shares_cache.get(symbol)
    now = time.time()
    if cached:
        ttl = _US_SHARES_TTL_SEC if cached[1] else _US_SHARES_FAIL_TTL_SEC
        if now - cached[0] < ttl:
            return cached[1]
    shares = None
    for excd in exchanges:
        try:
            raw = kis_client.fetch_overseas_price(token, appkey, appsecret, excd, symbol)
        except Exception as exc:
            logger.info('US price-detail failed for %s/%s: %s', symbol, excd, exc)
            continue
        if isinstance(raw, list):
            raw = raw[0] if raw else {}
        cap = _number(raw.get('tomv'))
        count = _number(raw.get('shar'))
        last = _number(raw.get('last'))
        if cap and count and last and cap > 0 and count > 0 and last > 0 \
                and 0.98 <= cap / (count * abs(last)) <= 1.02:
            shares = count
            break
    _us_shares_cache[symbol] = (now, shares)
    return shares


def enrich_us_kis_market_caps(token, appkey, appsecret, metric_rows):
    """시총이 빈 미국 행을 KIS 현재가상세 상장주수로 채운다(백만 USD)."""
    targets = {}
    for rows in metric_rows.values():
        for row in rows or []:
            symbol = str(row.get('symbol') or '').strip().upper()
            if symbol and row.get('market_cap') in (None, 0) and (row.get('price') or 0) > 0:
                targets.setdefault(symbol, []).append(row)
    if not targets:
        return
    symbols = list(targets)[:_US_CAP_ENRICH_MAX]

    def exchanges_for(symbol):
        first = str(targets[symbol][0].get('exchange') or '').strip().upper()
        order = [first] if first in ('NAS', 'NYS', 'AMS') else []
        return order + [e for e in ('NAS', 'NYS', 'AMS') if e not in order]

    with ThreadPoolExecutor(max_workers=3) as pool:
        futures = {
            pool.submit(_us_listed_shares, token, appkey, appsecret, symbol, exchanges_for(symbol)): symbol
            for symbol in symbols
        }
        for future in as_completed(futures):
            symbol = futures[future]
            try:
                shares = future.result()
            except Exception as exc:
                logger.info('US market cap enrichment failed for %s: %s', symbol, exc)
                continue
            if not shares:
                continue
            for row in targets[symbol]:
                row['market_cap'] = shares * row['price'] / 1000000




# Sector-map displays use the broker's verified cap ranks. Separate markets
# avoid truncating NAS/KOSDAQ after a combined top-N. Wikipedia S&P membership
# metadata is CC BY-SA and cached (not a paid ETF holding file).
_SP500_MEMBERSHIP_URL = 'https://en.wikipedia.org/wiki/List_of_S%26P_500_companies'
_sp500_membership_cache = {'t': 0.0, 'rows': {}}


def _fetch_domestic_cap_top100(market, limit):
    """Naver market-cap ordered pages, excluding ETFs/preferred shares/SPACs.

    KIS FHPST01740000 currently returns only 30 rows without continuation.
    Reuse the existing Naver JSON transport; at most two 100-row pages per
    cached request, with no polling or per-stock enrichment.
    """
    import market_temp_data
    exchange = 'KOSPI' if market == 'kospi' else 'KOSDAQ'
    wics = industry_classification.load_map()
    custom = {}
    items, seen = [], set()
    for page in (1, 2):
        url = ('https://m.stock.naver.com/api/stocks/marketValue/' + exchange +
               '?page=' + str(page) + '&pageSize=100')
        data = market_temp_data._get_json(url, timeout=10) or {}
        if data.get('stockListCategoryType') != exchange:
            raise ValueError('market-cap exchange mismatch')
        raw_rows = data.get('stocks')
        if not isinstance(raw_rows, list) or not raw_rows:
            raise ValueError('market-cap page unavailable')
        for raw in raw_rows:
            code = str(raw.get('itemCode') or '')
            name = str(raw.get('stockName') or '')
            # Numeric KRX common-share issue codes end in 0. Do not infer
            # unknown/alphanumeric issue types or turn ETFs into companies.
            if (raw.get('stockEndType') != 'stock' or
                    not re.fullmatch(r'\d{5}0', code) or
                    '스팩' in name or code in seen):
                continue
            cap_won = _number(raw.get('marketValueRaw'))
            cap_eok = _number(raw.get('marketValue'))
            price = _number(raw.get('closePriceRaw') or raw.get('closePrice'))
            if (cap_won is None or not math.isfinite(cap_won) or cap_won <= 0 or
                    cap_eok is None or not math.isfinite(cap_eok) or
                    abs(cap_won / 100000000 - cap_eok) > 1 or
                    price is None or not math.isfinite(price) or price <= 0):
                continue
            seen.add(code)
            info = wics.get(code) or {}
            items.append({
                'market': market, 'code': code, 'name': name,
                'price': price, 'market_cap': cap_won / 100000000,
                'change_rate': _number(raw.get('fluctuationsRatio')),
                'trade_volume': _number(raw.get('accumulatedTradingVolumeRaw')),
                'trade_amount': _number(raw.get('accumulatedTradingValueRaw')),
                'quote_time': raw.get('localTradedAt'),
                'sector': _map_sector(code, custom, info)[0],
                'industry': industry_classification.label(info) or '미분류',
                'sector_source': _map_sector(code, custom, info)[1],
            })
        if len(items) >= limit:
            break
    items.sort(key=lambda row: row['market_cap'], reverse=True)
    return {
        'market': market, 'rows': items[:limit],
        'universe': 'NAVER ' + exchange + ' 시총순 최대200행 중 보통주 검증',
        'sector_basis': '9Pay-business-2026-12-05', 'market_cap_unit': '100 million KRW',
        'updated_at': int(time.time()), 'available': len(items[:limit]),
        'source': 'NAVER 시장별 시가총액 순위 / 사이트 공통 세부 섹터(기업개요 기반 참고 분류)',
    }


def fetch_domestic_sector_top20(appkey, appsecret, market='kospi', limit=20):
    """KIS KOSPI/KOSDAQ ordinary-share market-cap top20, with WICS sectors."""
    if market not in ('kospi', 'kosdaq'):
        raise ValueError('unsupported market')
    limit = max(1, min(int(limit), 100))
    if limit > 30:
        return _fetch_domestic_cap_top100(market, limit)
    token = kis_client.get_token(appkey, appsecret)
    market_code = '0001' if market == 'kospi' else '1001'
    raw_rows = kis_client.fetch_domestic_market_cap_rank(
        token, appkey, appsecret, limit=max(20, min(int(limit), 100)), market_code=market_code, common_only=True)
    wics = industry_classification.load_map()
    custom = {}
    seen, items = set(), []
    for raw in raw_rows:
        row = _kis_domestic_row(raw)
        if not row:
            continue
        code = str(row.get('code') or '')
        cap = _number(row.get('market_cap'))
        if not re.fullmatch(r'\d{6}', code) or code in seen or cap is None or cap <= 0:
            continue
        # KIS stck_avls uses 1e8 KRW. Reject inconsistent units if shares given.
        shares = _number(_kis_value(raw, 'lstn_stcn'))
        price = _number(row.get('price'))
        if shares and price and price > 0 and shares > 0:
            expected = shares * price / 100000000
            if expected > 0 and not 0.75 <= cap / expected <= 1.25:
                continue
        seen.add(code)
        info = wics.get(code) or {}
        row['sector'], row['sector_source'] = _map_sector(code, custom, info)
        row['industry'] = industry_classification.label(info) or info.get('sector') or row['sector']
        items.append(row)
    items.sort(key=lambda x: x['market_cap'], reverse=True)
    return {
        'market': market, 'rows': items[:max(1, min(int(limit), 100))], 'universe': 'KIS ' + market_code + ' 보통주',
        'sector_basis': '9Pay-business-2026-12-05', 'market_cap_unit': '100 million KRW',
        'updated_at': int(time.time()),
        'source': 'KIS 국내 시가총액 순위 / 사이트 공통 세부 섹터(기업개요 기반 참고 분류)',
    }


def _load_sp500_sectors():
    """Read public S&P membership names/sectors; never infer from NASDAQ alone."""
    now = time.time()
    if (_sp500_membership_cache['rows'] and
            now - _sp500_membership_cache['t'] < 86400):
        return _sp500_membership_cache['rows']
    from html.parser import HTMLParser

    class Constituents(HTMLParser):
        def __init__(self):
            super().__init__(convert_charrefs=True)
            self.active = False
            self.row = None
            self.cell = None
            self.rows = {}
        def handle_starttag(self, tag, attrs):
            attrs = dict(attrs)
            if tag == 'table' and attrs.get('id') == 'constituents':
                self.active = True
            if self.active and tag == 'tr':
                self.row = []
            if self.active and self.row is not None and tag in ('td', 'th'):
                self.cell = []
        def handle_data(self, data):
            if self.cell is not None:
                self.cell.append(data)
        def handle_endtag(self, tag):
            if self.active and tag in ('td', 'th') and self.cell is not None:
                self.row.append(''.join(self.cell).strip())
                self.cell = None
            if tag == 'tr' and self.active and self.row is not None:
                if len(self.row) >= 3:
                    symbol = self.row[0].replace('\n', '').strip().upper()
                    sector = self.row[2].strip()
                    if re.fullmatch(r'[A-Z][A-Z0-9.\-]{0,8}', symbol) and sector:
                        self.rows[symbol] = sector
                self.row = None
            if tag == 'table' and self.active:
                self.active = False

    req = urllib.request.Request(
        _SP500_MEMBERSHIP_URL,
        headers={'User-Agent': '9Pay market research chart (Wikipedia CC BY-SA attribution; admin-only)',
                 'Accept': 'text/html'})
    with urllib.request.urlopen(req, timeout=10) as response:
        html = response.read(2000000).decode('utf-8', 'replace')
    parser = Constituents()
    parser.feed(html)
    if len(parser.rows) < 450:
        raise ValueError('S&P 500 membership list incomplete')
    _sp500_membership_cache.update({'rows': parser.rows, 't': now})
    return parser.rows


def fetch_sp500_sector_top20(appkey, appsecret, limit=20):
    """S&P 500 confirmed constituents intersect KIS US top-cap data.

    KIS API bounded results per exchange is a finite snapshot, not all 500 symbols.
    This page shows requested highest-cap matched members among that verified pool,
    and retains the limited ranking scope in the response.
    """
    members = _load_sp500_sectors()
    token = kis_client.get_token(appkey, appsecret)
    raw = _fetch_us_kis_metric(token, appkey, appsecret,
                               kis_client.fetch_us_market_cap_rank, max(20, min(int(limit), 100)))
    rows, seen = [], set()
    for record in raw:
        row = _kis_us_row(record)
        if not row:
            continue
        symbol = str(row.get('symbol') or '').upper().strip()
        cap = _number(row.get('market_cap'))
        if symbol not in members or symbol in seen or cap is None or cap <= 0:
            continue
        seen.add(symbol)
        row['sector'] = members[symbol]
        rows.append(row)
    rows.sort(key=lambda r: r['market_cap'], reverse=True)
    return {
        'market': 'sp500', 'rows': rows[:max(1, min(int(limit), 100))],
        'universe': 'KIS NYS/NAS/AMS 시총순위 각 최대100종목(요청 상한; 실제 반환 범위) ∩ S&P 500 편입 검증 명단',
        'verified_members': len(rows), 'membership_count': len(members),
        'sector_basis': 'Wikipedia S&P 500 GICS sector',
        'sector_source': _SP500_MEMBERSHIP_URL,
        'membership_license': 'CC BY-SA 4.0',
        'market_cap_unit': 'million USD', 'updated_at': int(time.time()),
        'source': 'KIS 해외 시가총액 순위 / Wikipedia 구성종목·섹터',
    }



def fetch_us_nasdaq_market_caps(appkey, appsecret, limit=40):
    """KIS market-cap rank for NASDAQ only (not a NASDAQ-100 constituent list).

    Previous /market-board combined NYS/NAS/AMS and truncated that combined
    list to 40, so the browser saw very few NASDAQ stocks. This call obtains
    NASDAQ rows directly without adding another ranking metric or polling loop.
    It is only called by the protected, cached heatmap bootstrap endpoint.
    """
    if not appkey or not appsecret:
        raise RuntimeError('KIS 해외 시가총액 조회 설정이 없습니다.')
    take = max(1, min(int(limit), 40))
    token = kis_client.get_token(appkey, appsecret)
    source_rows = kis_client.fetch_us_market_cap_rank(
        token, appkey, appsecret, 'NAS', limit=take)
    seen, rows = set(), []
    for raw in source_rows:
        if not isinstance(raw, dict):
            continue
        row = _kis_us_row(raw)
        if not row:
            continue
        symbol = str(row.get('symbol') or '').strip().upper()
        market = str(row.get('exchange') or 'NAS').strip().upper()
        cap = _number(row.get('market_cap'))
        if not re.fullmatch(r'[A-Z][A-Z.]{0,7}', symbol):
            continue
        if market not in ('NAS', 'NMS', 'NASDAQ', 'DNAS', 'ND'):
            continue
        if symbol in seen or cap is None or cap <= 0:
            continue
        seen.add(symbol)
        row['exchange'] = 'NAS'
        rows.append(row)
    rows.sort(key=lambda item: item['market_cap'], reverse=True)
    return {
        'market': 'us', 'exchange': 'NAS',
        'rows': rows[:take], 'limit': take,
        'available': len(rows[:take]),
        'updated_at': int(time.time()),
        'source': 'KIS 미국 나스닥 시가총액 순위(HHDFS76350100)',
        'market_cap_unit': 'USD million',
    }


def fetch_us_weekly_rank(appkey, appsecret, limit=30, nday='3'):
    """KIS 해외 상승률/하락률 순위의 N일(기본 3 = 5거래일) 버전. 주간 리포트의 후보 풀 보강용이다(2026-10-18).

    응답의 rate 는 당일 등락이고 n_rate 가 기준가격(N일 전) 대비율이라, 순위 행의 change_rate 를 n_rate 로 바꿔 돌려준다.
    거래량 10만주 이상(VOL_RANG 4)으로 거래가 거의 없는 종목을 거른다. 실패하면 빈 값(호출부가 기존 후보 풀로 계속 진행).
    반환: {'weeklyRising': [...], 'weeklyFalling': [...]}"""
    if not appkey or not appsecret:
        return {}
    token = kis_client.get_token(appkey, appsecret)
    out = {}
    for key, gubn in (('weeklyRising', '1'), ('weeklyFalling', '0')):
        try:
            raw_rows = _fetch_us_kis_metric(token, appkey, appsecret, _weekly_updown_fetcher, limit, gubn=gubn, nday=nday)
        except Exception as exc:
            logger.warning('KIS 미국 주간 %s 순위 실패: %s', key, exc)
            continue
        rows = []
        for raw in raw_rows:
            if not isinstance(raw, dict):
                continue
            raw = dict(raw)
            weekly = _number(_kis_value(raw, 'n_rate'))
            if weekly is None:
                continue
            raw['day_rate'] = raw.get('rate')
            raw['rate'] = weekly
            rows.append(raw)
        items = _normalize_kis_us_rows(rows)
        items.sort(key=lambda row: row.get('change_rate') or 0, reverse=(gubn == '1'))
        out[key] = items[:limit]
    return out


def _weekly_updown_fetcher(token, appkey, appsecret, exchange, limit=20, gubn='1', nday='3'):
    rows = kis_client.fetch_us_updown_rank(token, appkey, appsecret, exchange, gubn=gubn, limit=limit, nday=nday)
    return rows


def fetch_us_kis(appkey, appsecret, limit=20, finnhub_api_key=''):
    """KIS 기반 미국 실시간 종목판.

    KIS 해외 순위 API는 거래소별 조회이므로 NYSE/NASDAQ/AMEX를 병렬 조회한 뒤
    거래대금·거래량·시가총액·등락률·거래량급증·체결강도·신고/신저가 순위를 합친다.
    기존 fetch_us()는 키움/Finnhub 롤백 경로로 유지한다.
    """
    if not appkey or not appsecret:
        raise RuntimeError('KIS_APPKEY/KIS_APPSECRET가 없습니다.')
    kis_token = kis_client.get_token(appkey, appsecret)
    query_limit = max(12, min(int(limit), 40))
    metric_fetchers = {
        'tradeAmount': (kis_client.fetch_us_trade_amount_rank, {}),
        'tradeVolume': (kis_client.fetch_us_trade_volume_rank, {}),
        'marketCap': (kis_client.fetch_us_market_cap_rank, {}),
        'rising': (kis_client.fetch_us_updown_rank, {'gubn': '1'}),
        'falling': (kis_client.fetch_us_updown_rank, {'gubn': '0'}),
        'volumeSurge': (kis_client.fetch_us_volume_surge_rank, {}),
        'volumePower': (kis_client.fetch_us_volume_power_rank, {}),
        'newHigh': (kis_client.fetch_us_new_highlow_rank, {'gubn': '1'}),
        'newLow': (kis_client.fetch_us_new_highlow_rank, {'gubn': '0'}),
    }
    metric_rows = {}
    # 지표별 3개 거래소 조회를 동시에 하되, KIS 호출 폭주를 피하기 위해
    # 바깥 지표 작업은 3개씩만 실행한다(총 9개 HTTP 요청 동시 실행).
    with ThreadPoolExecutor(max_workers=3) as pool:
        futures = {
            metric: pool.submit(
                _fetch_us_kis_metric, kis_token, appkey, appsecret, fetcher,
                query_limit, **kwargs,
            )
            for metric, (fetcher, kwargs) in metric_fetchers.items()
        }
        for metric, future in futures.items():
            try:
                raw_rows = future.result()
                metric_rows[metric] = _normalize_kis_us_metric(raw_rows, metric)
            except Exception as exc:
                logger.warning('KIS 미국 %s 순위 실패: %s', metric, exc)
                metric_rows[metric] = []
    if not metric_rows.get('tradeAmount'):
        raise RuntimeError('KIS 미국 거래대금 순위 응답이 비어 있습니다.')
    merge_us_kis_metadata(metric_rows)
    try:
        enrich_us_kis_market_caps(
            kis_token, appkey, appsecret,
            {metric: rows[:limit] for metric, rows in metric_rows.items()},
        )
    except Exception as exc:
        logger.warning('KIS 미국 시총 보강 실패: %s', exc)
    ordered = metric_rows['tradeAmount']
    _enrich_us_kis_industries(ordered, finnhub_api_key)
    sections = {
        metric: rows[:limit]
        for metric, rows in metric_rows.items()
    }
    return {
        'market': 'us',
        'session': us_session_label(),
        'rows': ordered[:limit],
        'sections': sections,
        'updated_at': int(time.time()),
        'source': 'KIS 미국 순위(거래대금·거래량·시가총액·등락률·급증·체결강도·신고/신저)',
    }
