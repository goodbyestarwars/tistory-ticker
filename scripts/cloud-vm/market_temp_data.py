# -*- coding: utf-8 -*-
"""증시온도 데이터 수집 - gas/ticker-proxy.gs getMarketTemp()의 입력 수집부 이식.

`docs/BACKEND_CONSOLIDATION.md` 1-b단계. 배점은 `market_temp_score.py`가 이미 이식했고
(GAS 응답과 12건 일치 확인) 이 파일은 그 배점에 넣을 값을 모은다.

**VM에 이미 있는 것은 다시 안 받는다** - 이게 이번 일원화의 핵심이다:

| 입력 | GAS가 받던 곳 | VM에서 쓰는 곳 |
|---|---|---|
| VIX | Yahoo `^VIX` | `foreign_futures.py` 폴러가 이미 수집(.VIX) → DB |
| S&P500 선물 | Yahoo `ES=F` | `foreign_futures.py` 폴러(EScv1) → DB |
| 원/달러 | 네이버 marketindex | `domestic_futures.py` 폴러(FX_USDKRW) → DB, **GAS와 같은 소스** |
| 52주 신고저 | VM `/week52-batch` 호출 | 같은 캐시를 직접 읽음 |
| 신용융자 | VM `/kofia-market` 호출 | 같은 모듈을 직접 호출 |
| 섹터 유니버스 | GitHub Pages fetch | `sector_cards.load_static_sector_map()` 로컬 파일 |
| 전종목 시세 | 네이버 polling API | 동일 API(여기서 신규 수집) |
| 수급(KODEX200) | 네이버 종목별 외국인/기관 | 동일(여기서 신규 수집) |

즉 새로 받는 건 시세와 수급 둘뿐이고 나머지 5종은 이미 VM 안에 있다. GAS가 VM을 부르던
홉(`fetchKofiaMarketFromVm_`, `computeWeek52Score_`)이 그대로 사라진다.

**알려진 차이(의도적)**: VIX와 S&P500 선물의 출처가 Yahoo → 네이버로 바뀐다. 같은 지수라
값은 거의 같지만 소수점이 달라 배점 경계(VIX 15/20/25/30)를 스칠 수 있다. 외부 호출을
새로 늘리지 않으려고 기존 폴러 데이터를 쓰기로 했고, 종단 비교에서 점수가 갈리면
경계값 때문인지 먼저 확인할 것.
"""

import json
import logging
import os
import threading
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

import market_temp_score as score

LOGGER = logging.getLogger('market_temp')

NAVER_POLLING_URL = 'https://polling.finance.naver.com/api/realtime?query=SERVICE_ITEM:'
NAVER_BATCH_SIZE = 40      # GAS MARKETCAP_BATCH_SIZE - 40개까지 안정 검증된 값
NAVER_MAX_WORKERS = 8      # GAS는 fetchAll 15개씩 - VM은 스레드라 보수적으로 잡는다
HTTP_TIMEOUT = 12
FLOW_CODE = '069500'       # KODEX 200 - 코스피200 추종 ETF, 수급 대리지표(GAS MT_FLOW_CODE)
USER_AGENT = 'tistory-ticker/1.0'


def _get_json(url, timeout=HTTP_TIMEOUT, encoding='utf-8'):
    request = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        if response.status != 200:
            return None
        return json.loads(response.read().decode(encoding, 'replace'))


# ---- 전종목 시세 ----

def _parse_naver_batch(body):
    """네이버 polling 응답 한 배치를 표준 형태로 편다.

    GAS applyNxtOverride_(장 종료 후 NXT 시간외 단일가 우선)는 여기선 적용하지 않는다 -
    증시온도는 정규장 기준 지표이고, 시간외 가격을 섞으면 GAS와 값이 갈린다.
    (GAS도 isMarketOpenNow()가 참이면 그대로 쓰므로 장중에는 동일하다.)
    """
    areas = ((body or {}).get('result') or {}).get('areas') or []
    item_area = next((a for a in areas if a.get('name') == 'SERVICE_ITEM'), None)
    rows = []
    for d in (item_area or {}).get('datas') or []:
        sign = -1 if d.get('rf') in ('4', '5') else 1
        try:
            price = float(d.get('nv') or 0)
            change = abs(float(d.get('cv') or 0)) * sign
            change_rate = abs(float(d.get('cr') or 0)) * sign
            volume = float(d.get('aq') or 0)
        except (TypeError, ValueError):
            continue
        rows.append({'code': d.get('cd'), 'name': d.get('nm'), 'price': price,
                     'change': change, 'changeRate': change_rate, 'volume': volume})
    return rows


def fetch_quotes(codes):
    """전종목 현재가/등락률/거래량. 키움이 주 소스이고, 실패하면 네이버를 예비로 쓴다
    (네이버는 실패한 배치를 건너뛰고 나머지는 유지한다)."""
    import broker_quotes
    import source_health
    if broker_quotes.available():
        rows = []
        try:
            rows = broker_quotes.fetch_basic(codes)
        except Exception:
            LOGGER.warning('kiwoom quotes failed; using naver', exc_info=True)
        source_health.record('domestic_quotes', bool(rows))
        if rows:
            return rows
    batches = [codes[i:i + NAVER_BATCH_SIZE] for i in range(0, len(codes), NAVER_BATCH_SIZE)]
    out = []

    def one(batch):
        url = NAVER_POLLING_URL + urllib.parse.quote(','.join(batch), safe=',')
        try:
            return _parse_naver_batch(_get_json(url, encoding='euc-kr'))
        except Exception:
            LOGGER.debug('naver polling batch failed', exc_info=True)
            return []

    with ThreadPoolExecutor(max_workers=NAVER_MAX_WORKERS) as pool:
        for rows in pool.map(one, batches):
            out.extend(rows)
    return out


# ---- 컴포넌트 조립 ----

MARKET_KEYS = ('KOSPI', 'KOSDAQ')

# ---- 전종목(코스피+코스닥) 등락 종목 수 ----

# KIS 국내업종 현재지수(FHPUP02100000)는 지수와 함께 그 시장 전체의 등락 종목 수를 준다.
# 지금까지 지수·등락률·고저가만 쓰고 나머지를 버리고 있었다. 필드명은 2026-09-02 운영
# 응답 실측으로 확정했다(임시 라우트 /_diag/index-raw로 확인 후 그 라우트는 제거).
#   ascn_issu_cnt 상승 / down_issu_cnt 하락 / stnr_issu_cnt 보합
#   uplm_issu_cnt 상한 / lslm_issu_cnt 하한
# 상한·하한이 상승·하락에 이미 포함된 값인지는 확인되지 않아 합계에 넣지 않는다
# (미검증 필드를 확정값처럼 쓰지 않는다 - CLAUDE.md).
KIS_MARKET_INDEX_CODES = (('KOSPI', '0001'), ('KOSDAQ', '1001'))
BREADTH_TTL_SEC = 60       # 증시온도 갱신 주기(180초)보다 짧게 둬 갱신마다 새 값을 받되,
                           # 다른 호출자가 겹쳐 들어와도 같은 값을 나눠 쓴다.
_breadth_lock = threading.Lock()
_breadth_cache = {'at': 0.0, 'value': None}


def _int_or_none(value):
    try:
        return int(str(value).replace(',', '').strip())
    except (TypeError, ValueError):
        return None


def parse_index_breadth(raw):
    """KIS 업종지수 원본 응답 하나에서 등락 종목 수를 뽑는다. 없으면 None."""
    if not isinstance(raw, dict):
        return None
    up = _int_or_none(raw.get('ascn_issu_cnt'))
    down = _int_or_none(raw.get('down_issu_cnt'))
    flat = _int_or_none(raw.get('stnr_issu_cnt'))
    if up is None or down is None:
        return None
    entry = {'up': up, 'down': down, 'flat': flat or 0}
    entry['total'] = up + down + entry['flat']
    upper = _int_or_none(raw.get('uplm_issu_cnt'))
    lower = _int_or_none(raw.get('lslm_issu_cnt'))
    if upper is not None:
        entry['upperLimit'] = upper
    if lower is not None:
        entry['lowerLimit'] = lower
    return entry


def fetch_market_breadth(kis_appkey=None, kis_appsecret=None, now=None):
    """코스피·코스닥 전종목 등락 종목 수. 키가 없거나 조회에 실패하면 None을 돌려준다
    (증시온도 본체는 이 값 없이도 그대로 계산돼야 한다 - 표시용 부가 정보다).

    같은 KIS 엔드포인트를 코스피/코스닥 2회 호출하므로 짧은 TTL 캐시를 둔다.
    """
    kis_appkey = kis_appkey or os.environ.get('KIS_APPKEY', '').strip()
    kis_appsecret = kis_appsecret or os.environ.get('KIS_APPSECRET', '').strip()
    if not kis_appkey or not kis_appsecret:
        return None

    now = now if now is not None else time.time()
    with _breadth_lock:
        if _breadth_cache['value'] is not None and now - _breadth_cache['at'] < BREADTH_TTL_SEC:
            return _breadth_cache['value']

    try:
        # import까지 try 안에 둔다 - 이게 밖에 있으면 import 실패가 build() 전체로 번져
        # 증시온도 갱신이 통째로 죽고, 옛 캐시만 계속 나간다(표시용 부가 정보 하나 때문에
        # 온도가 멈추면 안 된다).
        import kis_client
        token = kis_client.get_token(kis_appkey, kis_appsecret)
        markets = {}
        for name, iscd in KIS_MARKET_INDEX_CODES:
            entry = parse_index_breadth(
                kis_client.fetch_index_price(token, kis_appkey, kis_appsecret, iscd))
            if entry:
                markets[name] = entry
    except Exception:
        LOGGER.exception('전종목 등락 종목 수 조회 실패 - 증시온도는 그대로 낸다')
        return None

    if not markets:
        return None

    result = {
        'byMarket': markets,
        'total': {
            'up': sum(m['up'] for m in markets.values()),
            'down': sum(m['down'] for m in markets.values()),
            'flat': sum(m['flat'] for m in markets.values()),
            'total': sum(m['total'] for m in markets.values()),
        },
        'source': 'KIS 국내업종 현재지수',
    }
    with _breadth_lock:
        _breadth_cache['at'] = now
        _breadth_cache['value'] = result
    return result



def breadth_by_market(quotes, universe_with_sectors):
    """시장별 상승·하락 종목 수. 통합 집계(score_rise_ratio)와 같은 규칙으로 센다 -
    보합(change == 0)은 상승에도 하락에도 넣지 않고 total에서도 뺀다.

    시장 구분이 KOSPI/KOSDAQ이 아니거나 비어 있는 종목은 어느 쪽에도 넣지 않는다
    (합계가 통합 집계보다 작을 수 있다 - 화면에서 통합 수치를 함께 보여주는 이유).
    """
    market_by_code = {}
    for u in universe_with_sectors or []:
        code = u.get('code')
        if code:
            market_by_code[code] = (u.get('market') or '').strip().upper()

    result = {key: {'up': 0, 'down': 0, 'total': 0} for key in MARKET_KEYS}
    for q in quotes or []:
        market = market_by_code.get(q.get('code'))
        if market not in result:
            continue
        change = q.get('change') or 0
        if change > 0:
            result[market]['up'] += 1
            result[market]['total'] += 1
        elif change < 0:
            result[market]['down'] += 1
            result[market]['total'] += 1
    return result


def build_quote_components(quotes, universe_with_sectors, prior_trading_values,
                           same_time_totals=None, elapsed_ratio=None):
    """시세 하나로 나오는 4개 컴포넌트(거래대금·평균등락·상승비율·섹터강세)를 만든다.

    same_time_totals/elapsed_ratio는 거래대금 배점의 비교 기준이다 -
    `market_temp_score.score_trading_value` 독스트링 참고.
    """
    today_value = sum((q.get('price') or 0) * (q.get('volume') or 0) for q in quotes)
    trading_value = score.score_trading_value(today_value, prior_trading_values,
                                              same_time_totals=same_time_totals,
                                              elapsed_ratio=elapsed_ratio)

    if quotes:
        avg = sum(q.get('changeRate') or 0 for q in quotes) / len(quotes)
        avg_change = score.score_avg_change(avg, len(quotes))
    else:
        avg_change = score.score_avg_change(0, 0)

    up = sum(1 for q in quotes if (q.get('change') or 0) > 0)
    down = sum(1 for q in quotes if (q.get('change') or 0) < 0)
    rise_ratio = score.score_rise_ratio(up, down)
    # 2026-09-02 사용자 요청("상승·하락 코스피/코스닥 따로") - 점수 계산은 통합 그대로
    # 두고(밴드가 바뀌면 과거 온도와 비교가 깨진다) 표시용 내역만 덧붙인다. 시장 구분은
    # sectors-v3.js가 종목마다 들고 있는 market 값을 그대로 쓴다.
    rise_ratio['byMarket'] = breadth_by_market(quotes, universe_with_sectors)

    by_code = {q['code']: q for q in quotes if q.get('code')}
    by_sector = {}
    for u in universe_with_sectors:
        q = by_code.get(u.get('code'))
        if not q:
            continue
        for sector in u.get('sectors') or []:
            bucket = by_sector.setdefault(sector, {'up': 0, 'down': 0, 'sum_change': 0.0, 'total': 0})
            bucket['total'] += 1
            bucket['sum_change'] += q.get('changeRate') or 0
            if (q.get('change') or 0) > 0:
                bucket['up'] += 1
            elif (q.get('change') or 0) < 0:
                bucket['down'] += 1

    strong = 0
    for bucket in by_sector.values():
        avg_change_sector = bucket['sum_change'] / bucket['total'] if bucket['total'] else 0
        rise = bucket['up'] / bucket['total'] if bucket['total'] else 0
        if avg_change_sector > 0:
            strong += 1
        if rise >= 0.5:
            strong += 1
    sector_strength = score.score_sector_strength(len(by_sector), strong)

    return {
        'tradingValue': trading_value,
        'avgChange': avg_change,
        'riseRatio': rise_ratio,
        'sectorStrength': sector_strength,
        'todayTradingValue': today_value,
    }


def prior_trading_values(conn, codes, today_kst, limit=5):
    """직전 거래일들의 유니버스 총 거래대금을 `daily_prices`에서 재구성한다.

    GAS는 이 이력을 `PropertiesService`에 직접 쌓아뒀고(`mt_vol_hist_v2`), 그래서 VM으로
    옮기면 이력이 비어 3영업일간 중립(7.5)이 나오는 줄 알았다. 그런데 `daily_scan.py`가
    이미 **KRX 전종목 일봉을 daily_prices에 넣고 있어** 같은 값을 그냥 계산해낼 수 있다 -
    이관도, 중립 기간도 필요 없다. 오히려 GAS 쪽이 프로퍼티가 초기화되면 이력을 잃는
    구조라 이쪽이 더 튼튼하다.

    `today_kst` 당일은 제외한다(GAS도 오늘을 뺀 직전 5거래일 평균을 쓴다).
    종가×거래량이라 마감된 날 기준이고, 오늘치는 장중 시세로 따로 계산해 비교한다.
    """
    if not codes:
        return []
    placeholders = ','.join('?' * len(codes))
    rows = conn.execute(
        'SELECT date, SUM(close * volume) AS total FROM daily_prices '
        'WHERE code IN (%s) AND date < ? AND close IS NOT NULL AND volume IS NOT NULL '
        'GROUP BY date ORDER BY date DESC LIMIT ?' % placeholders,
        list(codes) + [today_kst, int(limit)],
    ).fetchall()
    # 최신순으로 뽑았으니 되돌려 오래된 날부터 담는다(평균만 쓰므로 순서는 무해하지만
    # 로그·디버깅에서 날짜 순서가 뒤집혀 보이지 않게 한다).
    totals = [r[1] for r in rows if r[1]]
    totals.reverse()
    return totals


# 국내 정규장 09:00~15:30. 장중 누적 거래대금 이력의 시각 버킷과 진행률 계산에 쓴다.
SESSION_OPEN_MINUTE = 9 * 60
SESSION_CLOSE_MINUTE = 15 * 60 + 30
INTRADAY_BUCKET_MINUTES = 5
INTRADAY_RETENTION_DAYS = 15

# 2026-09-14 사용자 지적("순위가 왜 다 New야"): 업종 TOP의 순위 변화를 브라우저
# localStorage에 남긴 '그 브라우저가 마지막으로 본 날' 스냅샷과 비교하고 있었다. 그 날을
# 방문하지 않은 사람(대부분)은 비교 대상이 없어 전부 NEW였고, 방문일이 띄엄띄엄이면
# 열흘 전과 비교되기도 했다(라이브 브라우저 저장분: 8/30·9/01·9/13). 서버가 거래일마다
# 마지막 순위를 남기고 직전 거래일 순위를 내려준다. 운영 DB에 테이블 하나만 추가한다.
INDUSTRY_RANK_RETENTION_DAYS = 15
INDUSTRY_RANK_TABLE_DDL = ('CREATE TABLE IF NOT EXISTS market_temp_familiar_v3_industry_rank ('
                           ' date TEXT NOT NULL, rank INTEGER NOT NULL, industry TEXT NOT NULL,'
                           ' PRIMARY KEY(date, rank))')


def intraday_bucket(minute_of_day):
    """분 단위 시각을 5분 버킷으로 내림한다(3분 주기 계산이 버킷을 촘촘히 채우지 않게)."""
    return int(minute_of_day) // INTRADAY_BUCKET_MINUTES * INTRADAY_BUCKET_MINUTES


def session_elapsed_ratio(now_kst):
    """정규장 진행률(0~1). 장 시작 전·마감 후에는 None.

    None이면 호출부가 "장중이 아니다"로 읽는다 - 마감 후에는 오늘 값도 종일 총액이라
    예전처럼 종일끼리 비교하는 게 맞다.
    """
    minute = now_kst.hour * 60 + now_kst.minute
    if minute <= SESSION_OPEN_MINUTE or minute >= SESSION_CLOSE_MINUTE:
        return None
    return (minute - SESSION_OPEN_MINUTE) / float(SESSION_CLOSE_MINUTE - SESSION_OPEN_MINUTE)


def record_intraday_trading_value(conn, date, bucket, total):
    """장중 누적 거래대금을 (날짜, 5분 버킷)으로 남긴다.

    이 이력이 있어야 다음부터 "직전 거래일들의 같은 시각까지 누적"과 비교할 수 있다.
    같은 버킷이 다시 들어오면 큰 값으로 갱신한다 - 누적이라 단조증가여야 한다.
    """
    if not total:
        return
    conn.execute('INSERT INTO market_temp_intraday(date, minute, total) VALUES (?, ?, ?) '
                 'ON CONFLICT(date, minute) DO UPDATE SET total=MAX(total, excluded.total)',
                 (date, int(bucket), float(total)))
    conn.execute('DELETE FROM market_temp_intraday WHERE date NOT IN '
                 '(SELECT DISTINCT date FROM market_temp_intraday ORDER BY date DESC LIMIT ?)',
                 (INTRADAY_RETENTION_DAYS,))
    conn.commit()


def record_industry_ranks(conn, date, rows):
    """그날의 테마 TOP 순위를 남긴다. 3분마다 통째로 덮어써서 마지막 계산이 그날 값이 된다."""
    names = [r.get('industry') for r in (rows or []) if r and r.get('industry')]
    if not names:
        return
    conn.execute('DELETE FROM market_temp_familiar_v3_industry_rank WHERE date = ?', (date,))
    conn.executemany('INSERT INTO market_temp_familiar_v3_industry_rank(date, rank, industry) VALUES (?, ?, ?)',
                     [(date, index + 1, name) for index, name in enumerate(names)])
    conn.execute('DELETE FROM market_temp_familiar_v3_industry_rank WHERE date NOT IN '
                 '(SELECT DISTINCT date FROM market_temp_familiar_v3_industry_rank ORDER BY date DESC LIMIT ?)',
                 (INDUSTRY_RANK_RETENTION_DAYS,))
    conn.commit()


def _latest_rank_date_before(conn, date):
    row = conn.execute('SELECT MAX(date) FROM market_temp_familiar_v3_industry_rank WHERE date < ?',
                       (date,)).fetchone()
    return row[0] if row and row[0] else None


def industry_rank_baseline(conn, today, rows, session_started):
    """지금 화면의 순위를 무엇과 비교할지 정하고 (비교 날짜, {테마: 순위})를 돌려준다.

    - 장이 열린 거래일(session_started): 오늘 순위를 기록하고 직전 거래일과 비교한다.
    - 장 시작 전·주말·휴장: 시세가 아직 직전 거래일 마감값이라 오늘 날짜로 기록하지 않는다
      (기록하면 금요일 순위에 월요일 날짜가 찍힌다). 화면 값이 가리키는 마지막 거래일을
      기준으로 그 전 거래일과 비교한다.
    비교할 날이 없으면(기록 시작 직후) (None, {})이다 - 호출부는 'NEW'로 칠하지 않는다.
    """
    if session_started:
        record_industry_ranks(conn, today, rows)
        base = today
    else:
        base = _latest_rank_date_before(conn, today)
    if not base:
        return None, {}
    previous = _latest_rank_date_before(conn, base)
    if not previous:
        return None, {}
    ranks = {industry: rank for rank, industry in conn.execute(
        'SELECT rank, industry FROM market_temp_familiar_v3_industry_rank WHERE date = ? ORDER BY rank',
        (previous,))}
    return previous, ranks


def intraday_prior_totals(conn, date, bucket, limit=5):
    """직전 거래일들의 "그 시각까지 누적" 목록. 오늘은 뺀다.

    정확히 같은 버킷이 없을 수 있어(계산이 걸러진 주기 등) `minute <= bucket` 중 최댓값을
    쓴다 - 누적값이라 그 시각까지의 마지막 관측치가 된다.
    """
    rows = conn.execute(
        'SELECT date, MAX(total) FROM market_temp_intraday '
        'WHERE date < ? AND minute <= ? GROUP BY date ORDER BY date DESC LIMIT ?',
        (date, int(bucket), int(limit))).fetchall()
    return [r[1] for r in rows if r[1]]


def us_futures_time_weight(now_kst=None):
    """미국 선물 반영 가중치(GAS usFuturesTimeWeight_ 그대로).

    국내 장이 열려 있는 동안만 미국 선물을 반영하고, 시간이 갈수록 비중을 줄인다.
    15:30 이후엔 None - 호출부가 중립(2.5)으로 처리한다.
    """
    import datetime
    if now_kst is None:
        now_kst = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9)))
    hm = now_kst.hour * 100 + now_kst.minute
    if hm < 1100:
        return 1.0
    if hm < 1300:
        return 0.7
    if hm < 1530:
        return 0.3
    return None


def market_components_from_db(conn, now_kst=None):
    """VIX·원달러·미국선물 - 이미 폴러가 DB에 넣어둔 값을 읽어 점수만 낸다.

    GAS는 이 셋을 Yahoo/네이버에서 매번 새로 받았다. VM은 `foreign_futures.py`와
    `domestic_futures.py`가 상시 폴링해 `future_prices`에 넣고 있으므로 읽기만 하면 된다
    (외부 왕복 3회 제거). 원달러는 GAS와 **같은 소스**(네이버 marketindex)라 값이 같고,
    VIX·S&P500 선물만 Yahoo → 네이버로 출처가 바뀐다(문서의 "알려진 차이" 참고).
    """
    import db_schema
    prices = {p['symbol']: p for p in db_schema.load_all_future_prices(conn)}

    vix_row = prices.get('VIX') or {}
    vix = score.score_vix(vix_row.get('price'))

    # 원/달러는 DB 값이 뒤처질 수 있다. `/futures`가 이미 같은 함정을 알고 우회하고 있다
    # (main.py: "DB 수집 주기 사이에 이전 고시값을 내보내면 두 화면이 1416/1418처럼
    #  갈라지므로") - 실제로 종단 비교에서 VM 1418.5 vs GAS 1368.4로 50원이나 벌어졌다.
    # 같은 방식으로 실시간 고시값을 한 번 보강하고, 실패하면 DB 값으로 떨어진다.
    fx_row = prices.get('USDKRW') or {}
    fx_price = fx_row.get('price')
    fx_change_rate = fx_row.get('change_rate')
    try:
        import domestic_futures
        live_fx = domestic_futures.fetch_fx_realtime()
        if live_fx and live_fx.get('change_rate') is not None:
            fx_price = live_fx.get('price', fx_price)
            fx_change_rate = live_fx.get('change_rate')
    except Exception:
        LOGGER.debug('USDKRW 실시간 고시 조회 실패 - DB 값 사용', exc_info=True)
    exchange = score.score_exchange(fx_change_rate, fx_price)

    sp_row = prices.get('SP500') or {}
    weight = us_futures_time_weight(now_kst)
    us_futures = score.score_us_futures(sp_row.get('change_rate'), sp_row.get('price'), weight)

    ktb_row = prices.get('KTB3Y') or {}
    us10_row = prices.get('US10Y') or {}
    rates = score.score_interest_rates(
        ktb3y=ktb_row.get('price'), ktb3y_change=ktb_row.get('change'),
        us10y=us10_row.get('price'), us10y_change=us10_row.get('change'),
    )

    return {'vix': vix, 'exchange': exchange, 'usFutures': us_futures, 'rates': rates}


def week52_component(cache_file):
    """52주 신고가/신저가 - `week52_scan.py`가 만든 캐시 파일을 직접 읽는다.

    GAS는 이걸 VM `/week52-batch`를 HTTP로 불러 썼다(브라우저 → GAS → VM). 같은 프로세스
    안이니 파일을 그대로 읽으면 홉이 사라진다.
    """
    try:
        with open(cache_file, 'r', encoding='utf-8') as fh:
            cached = json.load(fh)
    except (OSError, ValueError):
        return score.score_week52(None, None)
    return score.score_week52(cached.get('newHighCount'), cached.get('newLowCount'),
                              cached.get('scanned'))


def flow_ratio_from_daily(daily_nets, net5):
    """일별 순매매에서 -1~+1 순매수강도를 낸다(GAS computeFlowRatioFromData_ 그대로).

    최근 20일 |일별 순매매| 평균 × 5를 기준선으로 잡고, 5일 합산을 그 기준선으로 나눈다.
    즉 "평소 5일치만큼 샀으면 1.0"이라는 상대 강도다.
    """
    if not daily_nets:
        return None
    window = daily_nets[:20]
    avg_daily = sum(abs(v or 0) for v in window) / len(window) if window else 0
    baseline = avg_daily * 5
    if baseline <= 0:
        return {'ratio': 0, 'v5': net5}
    return {'ratio': max(-1.0, min(1.0, (net5 or 0) / baseline)), 'v5': net5}


def _flow_ratio_to_score100(ratio):
    """GAS flowRatioToScore100_ - 중립 50, ±1이 0/100."""
    if ratio is None:
        return 50
    return score._clamp(int(score._round_half_up(50 + ratio * 50)), 0, 100)


def flow_component(foreign_ratio, inst_ratio):
    """수급 - KODEX 200(069500) 기준, 외국인 75% + 기관 25% 가중합산."""
    return score.score_flow(_flow_ratio_to_score100(foreign_ratio),
                            _flow_ratio_to_score100(inst_ratio))


def _has_investor_data(row):
    """개인·외국인·기관이 **모두** 0/None인 행은 거래가 없는 자리표시자로 본다.

    2026-09-01 확인: `investor_trend_daily`에는 개장 전에도 당일 행이 0으로 들어가 있다
    (그날 06시에 조회하니 09.01이 0/0/0). 이 행을 그대로 두면 두 방향으로 어긋난다.
      - 5일 합산: 실질 4일치를 5일로 취급해 수급 신호가 희석된다.
      - 20일 기준선: 0을 한 날로 세어 평균 |순매매|가 낮아지고 비율이 부풀려진다.
    실제 거래일이 개인·외국인·기관 셋 다 정확히 0.0이 되는 일은 없으므로 이 조건으로
    자리표시자만 안전하게 걸러진다. 장이 열려 값이 들어오면 자연히 다시 포함된다.
    """
    return any((row.get(k) or 0) != 0 for k in ('ind', 'frgn', 'orgn'))


def flow_component_from_market_trend(conn, market='KOSPI'):
    """수급 - **시장 전체** 외국인/기관 순매매(investor_trend_daily)로 낸다.

    2026-09-01: GAS는 KODEX 200(069500) ETF를 시장 수급의 대리지표로 썼다. VM으로 옮기며
    같은 ETF를 KIS 종목별투자자매매동향으로 받아봤더니 **과거 이력을 주지 않았다**
    (64일 중 63일이 0, 오늘 장중 실시간 한 줄만 값이 있음). 그러면 기준선
    (최근 20일 |순매매| 평균 x5)이 무너져 비율이 항상 ±1.0으로 포화된다 -
    실제로 종단 비교에서 VM 15점 vs GAS 13점으로 갈렸다.

    ETF 하나를 대리로 쓴 건 GAS가 시장 전체 수급을 구할 방법이 없어서였다. VM에는
    `investor_trend_daily`에 코스피/코스닥 **시장 전체** 일별 수급이 최대 140행 쌓여 있고
    (`/investor-trend`가 이미 쓰는 데이터) 시장 전체 온도에는 이쪽이 개념적으로 맞다.
    배점 공식(20일 기준선, 외국인75%+기관25%)은 GAS 그대로 두고 입력만 바꾼다.

    사용자 승인 후 교체(2026-09-01). GAS와 수급 점수가 달라질 수 있고 그만큼 온도도
    바뀔 수 있다 - 더 정확해지는 방향이다.
    """
    import db_schema
    rows = db_schema.load_investor_trend_daily(conn, market, limit_days=40)
    rows = [r for r in rows if _has_investor_data(r)]
    if not rows:
        return flow_component(None, None), {'foreign': None, 'inst': None}
    recent = list(reversed(rows))          # 최신일 우선 - GAS daily 배열과 같은 순서
    ratios = {}
    for field, key in (('foreign', 'frgn'), ('inst', 'orgn')):
        nets = [r.get(key) for r in recent]
        net5 = sum(v for v in nets[:5] if v is not None)
        got = flow_ratio_from_daily(nets, net5)
        ratios[field] = got['ratio'] if got else None
        ratios[field + '_v5'] = net5
    component = flow_component(ratios['foreign'], ratios['inst'])
    component['foreign'] = {'score100': _flow_ratio_to_score100(ratios['foreign']),
                            'ratio': ratios['foreign'], 'v5': ratios['foreign_v5']}
    component['inst'] = {'score100': _flow_ratio_to_score100(ratios['inst']),
                         'ratio': ratios['inst'], 'v5': ratios['inst_v5']}
    component['note'] = ('코스피 시장 전체 5일 합산 수급 기준, 외국인75%+기관25% 가중합산'
                         '(GAS는 KODEX200 ETF 대리지표를 썼으나 과거 이력이 없어 교체)')
    return component, ratios


def universe_with_sectors():
    """`data/sectors-v3.js`에서 (코드, 업종목록)을 만든다 - GAS는 이 파일을 GitHub Pages에서
    받아왔지만 VM엔 저장소가 그대로 있으므로 로컬에서 읽는다."""
    import sector_cards
    parsed = sector_cards.load_static_sector_map()
    by_code = {}
    for category, stocks in (parsed or {}).items():
        for stock in stocks:
            code = stock.get('code')
            if not code:
                continue
            entry = by_code.setdefault(code, {'code': code, 'name': stock.get('name'),
                                              'market': stock.get('market'), 'sectors': []})
            if category not in entry['sectors']:
                entry['sectors'].append(category)
    return list(by_code.values())


# ---- 테마별 자금 흐름(증시온도 화면의 "오늘 업종 TOP") ----

# 테마가 아니라 시가총액 묶음인 카테고리. 거래대금 상위 종목이 그대로 모여 있어 매일
# 상단을 차지하는데, "오늘 어디로 돈이 도는가"에는 아무 정보가 없다(2026-09-01 사용자
# 지시 "3대장은 빼"). 우리가 관리하는 `data/sectors-v3.js`의 카테고리명이라 이름으로
# 거르는 게 취약하지 않다. 새 묶음이 생기면 여기에 추가한다.
BROAD_MARKET_BUCKETS = frozenset({'코스피 3대장'})


def build_industry_flow(quotes, universe, top_n=10, stocks_per=8):
    """테마별 거래대금·평균등락과 대표 종목을 만든다.

    2026-09-01 사용자 요청("TOP 10으로, 대표 종목이 너무 적어, 돈이 도는 흐름을 보고싶어").
    그때까지 화면은 `/market-board?limit=40`(거래대금 상위)을 브라우저가 테마로 묶어
    썼는데, 실측해보니 돌아오는 30종목 중 **17개가 ETF**(KODEX 200, TIGER 미국S&P500 등)라
    업종이 없어 통째로 버려지고 개별종목이 13개뿐이었다. 그래서 테마가 8개에 그치고
    테마당 종목도 1~3개였다. `market-board`의 limit 상한을 올리는 방법도 있지만 캐시
    키가 (시장, limit)이라 새 limit은 워머 밖이고, 방문자가 KIS 순위 조회와 종목별
    시세를 그만큼 더 물어야 한다.

    여기서는 증시온도가 이미 3분마다 받아두는 238종목(`data/sectors-v3.js`의 37개 테마)을
    그대로 재사용한다 - 외부 호출이 늘지 않는다.

    한 종목이 여러 테마에 속할 수 있다(238개 중 14개, 6%. 삼성전자=코스피 3대장+반도체).
    화면의 막대가 '1위 대비 비율'이라 합이 100%일 필요가 없으므로 중복을 그대로 각
    테마에 계상한다 - 어느 테마를 버릴지 임의로 정하지 않기 위해서다.
    """
    import industry_classification
    classification = industry_classification.load_map()
    by_code = {q.get('code'): q for q in (quotes or []) if q.get('code')}
    groups = {}

    for entry in (universe or []):
        quote = by_code.get(entry.get('code'))
        if not quote:
            continue
        price = quote.get('price') or 0
        volume = quote.get('volume') or 0
        amount = price * volume
        if amount <= 0:
            continue
        info = classification.get(entry.get('code')) or {}
        for theme in ([info['industry']] if info.get('industry') else []):
            if theme in BROAD_MARKET_BUCKETS:
                continue
            group = groups.setdefault(theme, {'industry': theme, 'trade_amount': 0.0,
                                              'rate_total': 0.0, 'stock_count': 0, 'stocks': []})
            group['trade_amount'] += amount
            group['rate_total'] += quote.get('changeRate') or 0
            group['stock_count'] += 1
            group['stocks'].append({
                'code': entry.get('code'),
                'name': entry.get('name') or quote.get('name') or entry.get('code'),
                'price': price,
                'change_rate': quote.get('changeRate'),
                'trade_amount': amount,
                'volume': volume,
            })

    rows = []
    for group in groups.values():
        group['stocks'].sort(key=lambda s: -(s['trade_amount'] or 0))
        rows.append({
            'industry': group['industry'],
            'trade_amount': group['trade_amount'],
            'avg_change_rate': (group['rate_total'] / group['stock_count']) if group['stock_count'] else 0,
            'stock_count': group['stock_count'],
            'volume': sum(stock['volume'] for stock in group['stocks']),
            'stocks': group['stocks'][:max(1, int(stocks_per))],
        })
    rows.sort(key=lambda r: (-(r['trade_amount'] or 0), -(r['avg_change_rate'] or 0)))
    return rows[:max(1, int(top_n))]


BASELINE_DAYS = 20          # "평소"의 기준 창. 한 달 남짓 거래일.
MIN_BASELINE_DAYS = 5       # 이보다 이력이 적은 종목은 기준선에서 뺀다(신규 상장 등)


def baseline_trade_amounts(conn, codes, today_kst, days=BASELINE_DAYS, min_days=MIN_BASELINE_DAYS):
    """종목별 '평소 하루 거래대금'(최근 days 거래일 평균)을 낸다.

    2026-09-02 사용자 요청("돈이 도는 흐름을 보고싶어"). 거래대금 절대액만 보면 덩치
    순서라 매일 같은 테마가 1등이고(반도체가 2위의 5배) 오늘 어디로 돈이 새로 들어왔는지는
    안 보인다. 오늘 값을 이 평소값으로 나누면 '평소의 몇 배'가 나와서 대형주 편향이 사라진다.

    오늘은 제외한다(장중이라 아직 안 끝났고, 비교 대상은 마감된 날들이다).
    종가×거래량이라 `prior_trading_values`와 같은 정의이며, 거기는 유니버스 합계를
    날짜별로 내는 반면 여기는 종목별 평균이 필요해 따로 둔다.
    """
    if not codes:
        return {}
    placeholders = ','.join('?' * len(codes))
    rows = conn.execute(
        'SELECT code, AVG(amt) AS avg_amt, COUNT(*) AS n FROM ('
        '  SELECT code, close * volume AS amt,'
        '         ROW_NUMBER() OVER (PARTITION BY code ORDER BY date DESC) AS rn'
        '  FROM daily_prices'
        '  WHERE code IN (%s) AND date < ? AND close IS NOT NULL AND volume IS NOT NULL'
        ') WHERE rn <= ? GROUP BY code' % placeholders,
        list(codes) + [today_kst, int(days)],
    ).fetchall()
    out = {}
    for code, avg_amt, n in rows:
        if avg_amt and n >= min(int(min_days), int(days)):
            out[code] = avg_amt
    return out


def attach_flow_multiple(rows, baselines):
    """테마별 '평소 대비 배수'를 붙인다.

    테마의 평소값 = 그 테마에 든 종목들의 평소 하루 거래대금 합. 오늘 값과 같은 종목
    집합으로 계산해야 비율이 성립하므로, 기준선이 없는 종목(신규 상장 등)은 오늘 값에서도
    빼고 비교한다 - 분자에만 있고 분모에 없으면 배수가 부풀려진다.
    """
    for row in rows:
        base = 0.0
        today = 0.0
        covered = 0
        for stock in row.get('stocks') or []:
            b = baselines.get(stock.get('code'))
            if not b:
                continue
            base += b
            today += stock.get('trade_amount') or 0
            covered += 1
        row['baseline_trade_amount'] = base or None
        row['baseline_stock_count'] = covered
        row['flow_multiple'] = (today / base) if base > 0 else None
    return rows


# ---- 오늘의 HOT 섹터(2026-12-10 사용자 결정) ----
# 거래대금 절대값 1위는 덩치 순서라 매일 삼성전자·SK하이닉스가 든 반도체가 뽑혔다.
# 사용자 결정: 섹터별 '오늘 거래대금 ÷ 최근 5거래일 평균 하루 거래대금' 배수로 순위를 매긴다(20일 대신 5일).
HOT_BASELINE_DAYS = 5
HOT_MIN_BASELINE_DAYS = 3          # 5일 중 3일 이상 이력이 있어야 평소값으로 쓴다(신규 상장 등 제외)
HOT_MIN_BASELINE_AMOUNT = 500e8    # 안전장치 1: 평소 하루 500억 미만 섹터는 배수만 튀기 쉬워 제외
HOT_MIN_STOCKS = 2                 # 안전장치 2: 기준선이 있는 종목 2개 이상(한 종목 뉴스가 섹터 HOT이 되지 않게)


def hot_sector(quotes, universe, conn, today_kst):
    """평소(최근 5거래일 평균) 대비 오늘 거래대금 배수가 가장 큰 섹터를 고른다.

    오늘 값은 장중 누적이고 평소값은 하루 전체라 장중 배수는 1보다 작게 나올 수 있다.
    모든 섹터가 같은 시각 기준이라 순위 비교에는 문제가 없으며, 화면은 '장중 누적'임을 함께 적는다.
    분자·분모는 기준선이 있는 같은 종목 집합으로 계산한다(attach_flow_multiple과 같은 규칙).
    평균 상승 섹터를 먼저 고르고, 없으면 배수 1위를 하락 섹터로 표시하도록 rising=False로 낸다.
    """
    rows = build_industry_flow(quotes, universe, top_n=1000, stocks_per=1000)
    if not rows:
        return None
    codes = sorted({s['code'] for r in rows for s in r['stocks'] if s.get('code')})
    baselines = baseline_trade_amounts(conn, codes, today_kst, days=HOT_BASELINE_DAYS,
                                       min_days=HOT_MIN_BASELINE_DAYS)
    attach_flow_multiple(rows, baselines)
    amount_rank = {r['industry']: i + 1 for i, r in enumerate(rows)}
    eligible = [r for r in rows
                if r.get('flow_multiple') is not None
                and (r.get('baseline_trade_amount') or 0) >= HOT_MIN_BASELINE_AMOUNT
                and (r.get('baseline_stock_count') or 0) >= HOT_MIN_STOCKS]
    if not eligible:
        return None
    eligible.sort(key=lambda r: (-r['flow_multiple'], -(r['trade_amount'] or 0)))
    rising = [r for r in eligible if (r.get('avg_change_rate') or 0) > 0]
    pick = (rising or eligible)[0]
    return {
        'industry': pick['industry'],
        'flow_multiple': pick['flow_multiple'],
        'baseline_days': HOT_BASELINE_DAYS,
        'baseline_trade_amount': pick['baseline_trade_amount'],
        'trade_amount': pick['trade_amount'],
        'avg_change_rate': pick['avg_change_rate'],
        'stock_count': pick['stock_count'],
        'baseline_stock_count': pick['baseline_stock_count'],
        'amount_rank': amount_rank.get(pick['industry']),
        'multiple_rank': eligible.index(pick) + 1,
        'rising': bool(rising),
        'eligible_count': len(eligible),
        'rule': {'minBaselineAmount': HOT_MIN_BASELINE_AMOUNT, 'minStocks': HOT_MIN_STOCKS,
                 'minBaselineDays': HOT_MIN_BASELINE_DAYS},
        'stocks': pick['stocks'][:8],
    }


def intraday_hot(quotes, universe, conn, date, bucket):
    """Compare cumulative trade value in the same five-minute window."""
    rows = build_industry_flow(quotes, universe, top_n=1000, stocks_per=1000)
    conn.execute("""CREATE TABLE IF NOT EXISTS industry_hot_intraday (
        date TEXT, bucket INTEGER, code TEXT, amount REAL,
        PRIMARY KEY (date, bucket, code))""")
    dates = [r[0] for r in conn.execute(
        "SELECT DISTINCT date FROM industry_hot_intraday WHERE date < ? "
        "ORDER BY date DESC LIMIT 5", (date,))]
    history = {}
    for day in dates:
        for code, amount in conn.execute(
            "SELECT code, amount FROM industry_hot_intraday WHERE date=? AND bucket=?",
            (day, bucket)):
            history.setdefault(code, []).append(amount)
    baselines = {code: sum(values) / len(values) for code, values in history.items()
                 if len(values) >= 3}
    conn.executemany("INSERT OR REPLACE INTO industry_hot_intraday VALUES (?,?,?,?)",
                     [(date, bucket, stock['code'], stock['trade_amount'])
                      for row in rows for stock in row['stocks']])
    conn.execute("DELETE FROM industry_hot_intraday WHERE date < date(?, '-30 days')", (date,))
    conn.commit()
    sector_hot, stock_hot = [], []
    for rank, row in enumerate(rows, 1):
        comparable = [stock for stock in row['stocks'] if baselines.get(stock['code'], 0) > 0]
        rising = [stock for stock in comparable if (stock['change_rate'] or 0) > 0]
        common = dict(row, amount_rank=rank, baseline_kind='same_time',
                      stocks=row['stocks'][:8])
        if len(comparable) >= 2 and len(rising) >= 2 and len(rising) > len(row['stocks']) / 2 and row['avg_change_rate'] > 0:
            amount = sum(stock['trade_amount'] for stock in comparable)
            ratio = amount / sum(baselines[stock['code']] for stock in comparable)
            if amount >= 100e8 and ratio >= 1.5:
                sector_hot.append(dict(common, flow_multiple=ratio,
                                       rising_count=len(rising), baseline_stock_count=len(comparable)))
        for stock in row['stocks']:
            if (stock['change_rate'] or 0) <= 0 or stock['trade_amount'] < 30e8:
                continue
            baseline = baselines.get(stock['code'], 0)
            ratio = stock['trade_amount'] / baseline if baseline else None
            if ratio is None or ratio >= 1.5:
                stock_hot.append(dict(common, hot_stock=stock, flow_multiple=ratio,
                                      baseline_kind='same_time' if ratio is not None else 'absolute'))
    sector = max(sector_hot, key=lambda r: (r['flow_multiple'], r['trade_amount']), default=None)
    stock = max(stock_hot, key=lambda r: (r['flow_multiple'] is not None,
                    r['flow_multiple'] or 0, r['hot_stock']['trade_amount']), default=None)
    volume_rows = sorted(rows, key=lambda r: -r['volume'])
    volume_ranks = {r['industry']: i for i, r in enumerate(volume_rows, 1)}
    for row in (sector, stock):
        if row:
            row['volume_rank'] = volume_ranks[row['industry']]
    return sector, stock, [dict(row, stocks=row['stocks'][:8]) for row in volume_rows[:10]]
