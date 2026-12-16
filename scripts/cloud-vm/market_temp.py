# -*- coding: utf-8 -*-
"""증시온도 조립·저장·백그라운드 계산.

`docs/BACKEND_CONSOLIDATION.md` 1-d단계. 배점(`market_temp_score.py`)과 수집
(`market_temp_data.py`)을 묶어 GAS `?marketTemp=1`과 **같은 형태의 응답**을 만든다.

GAS와 다른 점은 계산 시점 하나다:
- GAS: 요청을 받고 나서 전종목을 긁는다 → 캐시 미스면 방문자가 7초를 문다.
- VM: 백그라운드 스레드가 주기적으로 계산해 저장 → 방문자는 저장된 값만 읽는다(수십 ms).

증시온도는 방문자마다 달라지지 않는 시장 전체 지표라 요청 경로에서 계산할 이유가 없다.
같은 이유로 캐시 워머 같은 보조 장치도 필요 없다 - 애초에 요청이 계산을 유발하지 않는다.

일별 온도 이력은 GAS가 `PropertiesService`에 넣던 것을 SQLite로 옮긴다
(`market_temp_daily` 테이블). 거래대금 이력과 달리 이건 파생 계산이라 재구성이 불가능해
새로 쌓아야 하고, 이력이 없는 동안 `history`는 null이 된다(GAS도 첫날은 같다).
"""

import json
import logging
import os
import threading
import time
from datetime import datetime, timedelta, timezone

import market_temp_data as data
import market_temp_extras
import market_temp_score as score

LOGGER = logging.getLogger('market_temp')
KST = timezone(timedelta(hours=9))

DAILY_HISTORY_MAX = 65          # GAS MT_DAILY_HISTORY_MAX - 40일 흐름 + 30일 기준선 여유분
SPARKLINE_DAYS = 40

REFRESH_INTERVAL_SEC = 180      # 3분. GAS 캐시 TTL은 30분이었지만 방문자가 기다리지
                                # 않으므로 더 자주 갱신해도 체감 비용이 없다.

# 마지막 계산 결과를 디스크에 남긴다. week52_cache.json 등과 같은 관례.
#
# 2026-09-01: 프론트를 GAS에서 이쪽으로 넘기기 전 점검하다 발견한 구멍이다. 결과가
# 메모리에만 있어서 FastAPI가 재시작하면(배포 타이머가 5분마다 새 커밋을 확인하므로
# 배포 때마다) 백그라운드 첫 계산이 끝날 때까지 /market-temp가 503을 냈다. GAS는 그
# 상황에서 직접 계산해 채워줬으니, 그대로 전환하면 배포마다 증시온도가 잠깐 깨진다.
# 요청 경로에서 계산하지 않는다는 원칙(504 사고로 얻은 것)은 그대로 두고, 재시작이
# 값을 잃지 않게만 만든다 - 몇 분 지난 값이라도 빈 화면보다 낫다.
CACHE_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'market_temp_cache.json')

_state = {'result': None, 'computed_at': 0.0, 'error': None}
_lock = threading.Lock()
_started = False


def _save_cache(result, computed_at):
    try:
        tmp = CACHE_FILE + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as handle:
            json.dump({'result': result, 'computed_at': computed_at}, handle,
                      ensure_ascii=False)
        os.replace(tmp, CACHE_FILE)      # 원자적 교체 - 읽는 쪽이 반쪽 파일을 보지 않게
    except Exception:
        LOGGER.debug('market temp 캐시 저장 실패 - 메모리 값은 그대로 쓴다', exc_info=True)


def load_cache():
    """기동 시 마지막 결과를 메모리로 올린다. 없거나 깨졌으면 조용히 넘어간다."""
    try:
        with open(CACHE_FILE, 'r', encoding='utf-8') as handle:
            saved = json.load(handle)
    except FileNotFoundError:
        return None
    except Exception:
        LOGGER.warning('market temp 캐시를 읽지 못했다 - 첫 계산까지 503', exc_info=True)
        return None
    result = saved.get('result')
    if not result:
        return None
    # Preserve market metrics, but never restore an older membership's industry
    # ranks as the current classification. Existing refresh repopulates these.
    if result.get('industryFlow') and (result.get('industryClassification') or {}).get('version') != 'familiar-v3':
        result = dict(result)
        result['industryFlow'] = []
        result['industryFlowPreviousDate'] = None
        result['industryFlowPreviousRanks'] = {}
        result['industryClassification'] = None
    with _lock:
        if _state['result'] is None:     # 이미 새로 계산됐으면 덮지 않는다
            _state['result'] = result
            _state['computed_at'] = saved.get('computed_at') or 0.0
    LOGGER.info('market temp 캐시 복원(계산시각 %s)', result.get('updatedAt'))
    return result


# ---- 일별 온도 이력(SQLite) ----

def ensure_schema(conn):
    """일별 온도 이력 테이블. **운영 DB 안에** 만든다 - DB 파일을 새로 늘리지 않는다.

    2026-08-31 유지보수 점검에서 이미 SQLite가 5개인데 2개만 관리되고 있던 걸 고쳤다.
    여기서 6번째 파일을 만들면 보존 정리·백업·WAL 체크포인트 대상을 또 늘려야 하고,
    다음 사람이 같은 함정에 빠진다. 기존 운영 DB에 테이블 하나만 추가한다.
    """
    conn.execute('CREATE TABLE IF NOT EXISTS market_temp_daily ('
                 ' date TEXT PRIMARY KEY, temp REAL NOT NULL)')
    # 장중 누적 거래대금 이력(2026-09-07). 거래대금 배점이 "직전 거래일들의 같은 시각까지
    # 누적"과 비교할 수 있게 3분 주기 계산이 지나갈 때마다 5분 버킷으로 남긴다.
    conn.execute('CREATE TABLE IF NOT EXISTS market_temp_intraday ('
                 ' date TEXT NOT NULL, minute INTEGER NOT NULL, total REAL NOT NULL,'
                 ' PRIMARY KEY(date, minute))')
    # 업종 TOP 거래일별 순위(2026-09-14). 순위 변화(계단↑↓·NEW)의 비교 기준을 서버가 들고 있는다.
    conn.execute(data.INDUSTRY_RANK_TABLE_DDL)
    # 2026-09-07: 3축 종합점수(0~100). 옛 40℃ 온도와 스케일이 달라 같은 컬럼에 섞으면
    # 추이 차트가 전환일에 튄다 - 컬럼을 따로 둔다. 과거 행은 NULL이고 화면은 값이 있는
    # 날부터 그린다.
    columns = {row[1] for row in conn.execute('PRAGMA table_info(market_temp_daily)')}
    if 'score100' not in columns:
        conn.execute('ALTER TABLE market_temp_daily ADD COLUMN score100 REAL')
    # 2026-10-04: 지표 10개 검증용 일별 구성값 스냅샷. 총점만 저장해서 지표별 예측력을 과거로 검증할 수 없었다
    # (사용자 요청 "검증해 봐"). 하루 1행(약 4KB)이라 DB 부담이 거의 없고, 장중에는 같은 날짜 행을 덮어써서 마지막 값이 남는다.
    conn.execute('CREATE TABLE IF NOT EXISTS market_temp_snapshot ('
                 ' date TEXT PRIMARY KEY, score100 REAL, axes_json TEXT, components_json TEXT,'
                 ' breadth_json TEXT, updated_at TEXT)')
    # 야간선물 마감값(오전 6시경). 일봉 날짜 기준이 불확실해 코스피와의 관계를 검증하지 못했으므로, 마감 직후의
    # 마지막 분봉과 직전 주간선물 종가를 같이 남긴다. date = 그 야간장이 끝난 아침의 한국 날짜.
    conn.execute('CREATE TABLE IF NOT EXISTS night_futures_close ('
                 ' date TEXT PRIMARY KEY, night_close REAL, night_ts INTEGER, bars INTEGER,'
                 ' day_close REAL, day_ts INTEGER, updated_at TEXT)')
    conn.commit()


# 한국거래소 휴장일. 프론트는 js/skin-shell.js의 MarketHours가 같은 표를 들고 있다 -
# 런타임이 달라 공유할 수 없으니 **해가 바뀌면 두 곳을 같이 갱신**한다.
# 2026-09-07: 토·일에도 온도가 기록돼 "5일 내내 올랐다"처럼 보이던 문제(사용자 리포트)를
# 막으려고 들여왔다. 거래일이 아니면 온도도, 장중 거래대금도 남기지 않는다.
from market_calendar import KRX_HOLIDAYS_2026, is_kr_trading_day


def read_daily_history(conn):
    rows = conn.execute(
        'SELECT date, temp, score100 FROM market_temp_daily ORDER BY date DESC LIMIT ?',
        (DAILY_HISTORY_MAX,)).fetchall()
    return [{'date': r[0], 'temp': r[1], 'score': r[2]} for r in reversed(rows)]


def recompute_direction_history(conn, history):
    """같은 계산식의 기록만 비교한다. 구성값이 없는 옛 날짜는 빈 점수로 둔다."""
    snapshots = conn.execute(
        'SELECT date, components_json FROM market_temp_snapshot ORDER BY date DESC LIMIT ?',
        (DAILY_HISTORY_MAX,)).fetchall()
    by_date = {}
    for date, raw in snapshots:
        try:
            by_date[date] = score.build_axes(json.loads(raw))['score100']
        except (TypeError, ValueError, KeyError):
            continue
    return [dict(row, score=by_date.get(row['date'])) for row in history]


def upsert_daily_temp(conn, temp, today, trading_day=True, score100=None):
    """오늘 온도를 기록하고 갱신된 이력을 돌려준다(GAS upsertDailyMarketTemp_와 동일).

    2026-09-07: 휴장일에는 기록하지 않는다. 토·일에도 3분마다 값이 들어가 추이 차트에
    금요일 값이 복사된 것 같은 날이 두 개 더 붙었다(사용자 리포트 "5일 내내 올랐나").
    """
    ensure_schema(conn)
    if temp is None or not trading_day:
        return read_daily_history(conn)
    conn.execute('INSERT INTO market_temp_daily(date, temp, score100) VALUES (?, ?, ?) '
                 'ON CONFLICT(date) DO UPDATE SET temp=excluded.temp, '
                 'score100=COALESCE(excluded.score100, market_temp_daily.score100)',
                 (today, temp, score100))
    conn.execute('DELETE FROM market_temp_daily WHERE date NOT IN '
                 '(SELECT date FROM market_temp_daily ORDER BY date DESC LIMIT ?)',
                 (DAILY_HISTORY_MAX,))
    conn.commit()
    return read_daily_history(conn)


SNAPSHOT_KEEP_DAYS = 800


def record_component_snapshot(conn, today, trading_day, summary, components, market_breadth):
    """거래일의 10개 구성값·3축·시장 전체 등락 종목 수를 하루 1행으로 남긴다(실패해도 점수 계산은 계속)."""
    if not trading_day or not summary or summary.get('score100') is None:
        return False
    ensure_schema(conn)
    conn.execute(
        'INSERT INTO market_temp_snapshot(date, score100, axes_json, components_json, breadth_json, updated_at) '
        'VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(date) DO UPDATE SET score100=excluded.score100, '
        'axes_json=excluded.axes_json, components_json=excluded.components_json, '
        'breadth_json=excluded.breadth_json, updated_at=excluded.updated_at',
        (today, summary['score100'],
         json.dumps(summary.get('axes'), ensure_ascii=False),
         json.dumps(components, ensure_ascii=False, default=str),
         json.dumps(market_breadth, ensure_ascii=False, default=str) if market_breadth else None,
         datetime.now(KST).strftime('%Y-%m-%d %H:%M:%S')))
    conn.execute('DELETE FROM market_temp_snapshot WHERE date NOT IN '
                 '(SELECT date FROM market_temp_snapshot ORDER BY date DESC LIMIT ?)',
                 (SNAPSHOT_KEEP_DAYS,))
    conn.commit()
    return True


def last_saved_breadth(conn, today):
    """장전·휴장에 KIS 업종지수 등락 종목 수가 0이면, 이미 저장해 둔 직전 거래일 값을 asOf 날짜와 함께 돌려준다.
    새로 만든 값이 아니라 market_temp_snapshot.breadth_json에 남은 실제 집계다. 없으면 None."""
    try:
        rows = conn.execute(
            'SELECT date, breadth_json FROM market_temp_snapshot WHERE date < ? AND breadth_json IS NOT NULL '
            'ORDER BY date DESC LIMIT 5', (today,)).fetchall()
    except Exception:
        return None
    for date, raw in rows:
        try:
            saved = json.loads(raw)
            if saved['total']['total'] > 0:
                return dict(saved, asOf=date, stale=True)
        except (TypeError, ValueError, KeyError):
            continue
    return None


def record_night_futures_close(conn, now_kst):
    """화~토 오전 6~9시에 야간선물 마지막 분봉과 직전 주간선물 종가를 그날 날짜로 남긴다.

    future_chart_minute는 1500봉만 읽혀서 며칠만 지나면 마감값이 밀려난다 - 하루 1행으로 따로 보관해
    나중에 "야간선물이 다음날 코스피 시초·종가를 얼마나 예고했나"를 검증할 수 있게 한다.
    """
    if now_kst.weekday() not in (1, 2, 3, 4, 5) or not (6 <= now_kst.hour < 9):
        return False
    boundary = int(now_kst.replace(hour=6, minute=0, second=0, microsecond=0).timestamp())
    ensure_schema(conn)
    night = conn.execute(
        'SELECT close, ts FROM future_chart_minute WHERE symbol=? AND ts<=? AND ts>? ORDER BY ts DESC LIMIT 1',
        ('KOSPI200_NIGHT', boundary, boundary - 14 * 3600)).fetchone()
    if not night or night[0] is None:
        return False
    bars = conn.execute(
        'SELECT COUNT(*) FROM future_chart_minute WHERE symbol=? AND ts<=? AND ts>?',
        ('KOSPI200_NIGHT', boundary, boundary - 14 * 3600)).fetchone()[0]
    day = conn.execute(
        'SELECT close, ts FROM future_chart_minute WHERE symbol=? AND ts<=? ORDER BY ts DESC LIMIT 1',
        ('KOSPI200_DAY', boundary - 14 * 3600 + 3600)).fetchone()
    conn.execute(
        'INSERT INTO night_futures_close(date, night_close, night_ts, bars, day_close, day_ts, updated_at) '
        'VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(date) DO UPDATE SET night_close=excluded.night_close, '
        'night_ts=excluded.night_ts, bars=excluded.bars, day_close=COALESCE(excluded.day_close, night_futures_close.day_close), '
        'day_ts=COALESCE(excluded.day_ts, night_futures_close.day_ts), updated_at=excluded.updated_at '
        'WHERE excluded.night_ts >= COALESCE(night_futures_close.night_ts, 0)',
        (now_kst.strftime('%Y-%m-%d'), night[0], night[1], bars,
         day[0] if day else None, day[1] if day else None, now_kst.strftime('%Y-%m-%d %H:%M:%S')))
    conn.commit()
    return True


def grade_for_temp(temp):
    """GAS gradeForTemp_ 그대로."""
    if temp < 10:
        return {'emoji': '🧊', 'label': '극도의 공포', 'tone': 'extreme-fear'}
    if temp < 20:
        return {'emoji': '🔵', 'label': '공포', 'tone': 'fear'}
    if temp < 28:
        return {'emoji': '🟡', 'label': '중립', 'tone': 'neutral'}
    if temp < 35:
        return {'emoji': '🟠', 'label': '낙관', 'tone': 'greed'}
    return {'emoji': '🔥', 'label': '과열', 'tone': 'extreme-greed'}


def compute_history(current_temp, stored_history, today):
    """전일 대비 / 1주 / 1개월 평균(GAS computeMarketTempHistory_ 그대로)."""
    prior = [h for h in stored_history if h['date'] != today]
    if not prior:
        return None
    yesterday = prior[-1]
    week = prior[-7:]
    month = prior[-30:]

    def avg(items):
        return sum(i['temp'] for i in items) / len(items)

    return {
        'dayChange': score._round_half_up(current_temp - yesterday['temp'], 1),
        'yesterday': yesterday['temp'],
        'weekAvg': score._round_half_up(avg(week), 1),
        'weekDays': len(week),
        'monthAvg': score._round_half_up(avg(month), 1),
        'monthDays': len(month),
    }


def compute_sparkline(current_temp, stored_history, today, current_score=None):
    """추이 차트용 최근 N일. 2026-09-07부터 3축 종합점수(score)를 함께 싣는다.

    옛 40℃ 온도(temp)와 스케일이 달라 화면은 score가 있는 날만 새 기준으로 그린다.
    """
    prior = [h for h in stored_history if h['date'] != today][-SPARKLINE_DAYS:]
    return prior + [{'date': today, 'temp': current_temp, 'score': current_score}]


# ---- 조립 ----

def build(conn, week52_cache_file, kofia, now_kst=None):
    """증시온도 한 판을 계산한다. GAS getMarketTemp()와 같은 형태를 돌려준다.

    conn: 운영 SQLite(daily_prices/future_prices) 연결.
    kofia: `public_data.fetch_kofia_market()` 결과 또는 None - GAS는 이걸 VM에 HTTP로
           물어봤지만(브라우저→GAS→VM) 여기선 호출부가 직접 넘긴다.
    수급은 `investor_trend_daily`(시장 전체)에서 conn으로 직접 읽는다.
    """
    now_kst = now_kst or datetime.now(KST)
    today = now_kst.strftime('%Y-%m-%d')

    universe = data.universe_with_sectors()
    codes = [u['code'] for u in universe]
    quotes = data.fetch_quotes(codes)
    prior_values = data.prior_trading_values(conn, codes, today)

    # 거래대금은 "같은 시각까지 누적"끼리 비교해야 하루 종일 같은 뜻의 숫자가 된다.
    # 장중이 아니거나(마감 후) 휴장이면 예전처럼 종일 총액끼리 비교한다.
    trading_day = is_kr_trading_day(now_kst)
    elapsed_ratio = data.session_elapsed_ratio(now_kst) if trading_day else None
    bucket = data.intraday_bucket(now_kst.hour * 60 + now_kst.minute)
    ensure_schema(conn)
    same_time_totals = (data.intraday_prior_totals(conn, today, bucket)
                        if elapsed_ratio is not None else [])

    quote_parts = data.build_quote_components(quotes, universe, prior_values,
                                              same_time_totals=same_time_totals,
                                              elapsed_ratio=elapsed_ratio)
    if elapsed_ratio is not None:
        data.record_intraday_trading_value(conn, today, bucket,
                                           quote_parts['todayTradingValue'])
    market_parts = data.market_components_from_db(conn, now_kst)
    week52 = data.week52_component(week52_cache_file)
    credit = score.score_kofia_credit(kofia)
    flow, _ratios = data.flow_component_from_market_trend(conn)

    components = {
        'vix': market_parts['vix'],
        'flow': flow,
        'tradingValue': quote_parts['tradingValue'],
        'avgChange': quote_parts['avgChange'],
        'riseRatio': quote_parts['riseRatio'],
        'sectorStrength': quote_parts['sectorStrength'],
        'exchange': market_parts['exchange'],
        'rates': market_parts['rates'],
        'usFutures': market_parts['usFutures'],
        'creditRisk': credit,
        # 52주 신고/신저가는 2026-09-29부터 10개 공식 점수식에서는 제외한다. 과거 캐시·
        # 디버깅 호환을 위해 응답에는 남기되, total_and_temperature/build_axes에는 넣지 않는다.
        'week52': week52,
    }

    credit_available = bool(credit.get('available'))
    totals = score.total_and_temperature(
        [components[k]['score'] for k in score.COMPONENT_MAX
         if k in components and not (k == 'creditRisk' and not credit_available)],
        credit_available)

    # 방향 점수는 수급·가격만 평균한다. 거래대금은 가격·상승 폭·수급으로 확인하고,
    # 위험은 독립 축이다. 기존 온도·원점수 필드는 API 호환을 위해 유지한다.
    summary = score.build_axes(components)
    history_rows = upsert_daily_temp(conn, totals['temp'], today, trading_day=trading_day,
                                     score100=summary['score100'])
    # 테마별 자금 흐름은 위에서 이미 받아둔 시세·유니버스만 쓴다 - 외부 호출이 늘지 않는다.
    # '평소 대비 배수'는 daily_prices에서 종목별 20일 평균 거래대금을 읽어 붙인다(DB만 읽음).
    industry_flow = data.build_industry_flow(quotes, universe)
    market_breadth = data.fetch_market_breadth()
    live_breadth = market_breadth
    if not (market_breadth and (market_breadth.get('total') or {}).get('total')):
        market_breadth = last_saved_breadth(conn, today) or market_breadth
    # 검증용 보관(2026-10-04) - 실패해도 화면 계산은 그대로 낸다.
    try:
        record_component_snapshot(conn, today, trading_day, summary, components, live_breadth)
        record_night_futures_close(conn, now_kst)
    except Exception:
        LOGGER.exception('증시온도 구성값/야간선물 마감 보관 실패 - 점수 계산에는 영향 없음')
    try:
        baselines = data.baseline_trade_amounts(conn, codes, today)
        data.attach_flow_multiple(industry_flow, baselines)
    except Exception:
        LOGGER.exception('테마 평소 대비 배수 계산 실패 - 거래대금 순위는 그대로 낸다')
    # 2026-12-10 사용자 결정: HOT 섹터는 평소(5거래일 평균) 대비 거래대금 배수 1위. 이미 받은 시세·DB만 쓴다.
    hot_sector = hot_stock = None
    volume_flow = []
    try:
        if trading_day and bucket >= data.SESSION_OPEN_MINUTE:
            hot_sector, hot_stock, volume_flow = data.intraday_hot(quotes, universe, conn, today, min(bucket, data.SESSION_CLOSE_MINUTE))
    except Exception:
        LOGGER.exception('HOT 섹터 배수 계산 실패 - 화면은 기존 거래대금 기준으로 물러난다')
    # 순위 변화의 비교 기준(직전 거래일 순위). 실패해도 흐름 자체는 그대로 낸다.
    industry_prev_date, industry_prev_ranks = None, {}
    try:
        session_started = trading_day and (now_kst.hour * 60 + now_kst.minute) >= data.SESSION_OPEN_MINUTE
        industry_prev_date, industry_prev_ranks = data.industry_rank_baseline(
            conn, today, industry_flow, session_started)
    except Exception:
        LOGGER.exception('업종 순위 이력 기록/조회 실패 - 순위 변화 표시만 빠진다')
    history_rows = recompute_direction_history(conn, history_rows)
    prior_score_rows = [h for h in history_rows
                        if h['date'] != today and h.get('score') is not None]
    has_delta = summary['score100'] is not None and bool(prior_score_rows)
    return {
        'score': totals['score'],
        'maxScore': totals['maxScore'],
        'temp': totals['temp'],
        'grade': grade_for_temp(totals['temp']),
        # 3축 요약. 화면은 이 셋과 score100만 크게 보여준다.
        'score100': summary['score100'],
        'scoreMethod': 'direction-v2',
        'axes': summary['axes'],
        'grade3': summary['grade3'],
        # 사람이 반응하는 건 절대값보다 "어제보다 얼마"다. 직전 거래일 종합점수와의 차.
        'scoreDelta': (score._round_half_up(summary['score100'] - prior_score_rows[-1]['score'], 0)
                       if has_delta else None),
        # 2026-09-16: 비교한 날짜. 새벽·주말·연휴에는 "어제"가 달력상 어제가 아니라 직전 거래일이고,
        # 그날 점수는 장 마감 뒤 밤사이 해외지표까지 반영된 마지막 값이다 - 화면이 "9/15 대비"로 밝힌다.
        'scoreDeltaFrom': prior_score_rows[-1]['date'] if has_delta else None,
        'components': components,
        'kofia': kofia,
        'history': compute_history(totals['temp'], history_rows, today),
        'recentDays': compute_sparkline(totals['temp'], history_rows, today,
                                       current_score=summary['score100']),
        'updatedAt': now_kst.strftime('%Y-%m-%d %H:%M:%S'),
        'quoteCount': len(quotes),
        'industryFlow': industry_flow,
        'industryClassification': {'basis': '9Pay 사업분야', 'version': 'familiar-v3', 'asOf': '2026-12-06', 'scope': 'existing-quote-sample'},
        # 직전 거래일 업종 순위({테마: 순위})와 그 날짜. 비교할 날이 없으면 None/{}.
        'industryFlowPreviousDate': industry_prev_date,
        'industryFlowPreviousRanks': industry_prev_ranks,
        # 평소 대비 거래대금 배수 기준 HOT 섹터(없으면 None - 화면이 기존 기준으로 물러난다).
        'industryHotSector': hot_sector,
        'industryHotStock': hot_stock,
        'industryVolumeFlow': volume_flow,
        'industryHotVersion': 2,
        # 전종목(코스피+코스닥) 등락 종목 수. 위 컴포넌트들은 섹터 풀 237종목 기준이라
        # 시장 전체 그림과 다르다 - 화면이 둘을 구분해 보여줄 수 있게 함께 싣는다.
        # 조회 실패·키 미설정이면 None이고, 온도 계산에는 전혀 관여하지 않는다.
        'marketBreadth': market_breadth,
        'marketBreadthLive': bool(live_breadth),
    }


# ---- 백그라운드 계산 ----

def get_cached():
    with _lock:
        return dict(_state)


def refresh_once(conn_factory, week52_cache_file, kofia_factory, scan_loader=None):
    try:
        conn = conn_factory()
        try:
            kofia = None
            try:
                kofia = kofia_factory()
            except Exception:
                LOGGER.debug('kofia fetch failed - creditRisk 없이 계산', exc_info=True)
            now_kst = datetime.now(KST)
            result = build(conn, week52_cache_file, kofia, now_kst)
            # 20:00~저녁 배치 완료 사이에는 오늘 종목 일봉·검색기 결과가 없다. 그동안 화면은
            # 직전 거래일 마감 집계를 보이고(각 카드의 asOf로 날짜 표시), 이력은 오늘 것만 저장한다(2026-12-02).
            scan_cache = None
            if scan_loader is not None:
                try:
                    scan_cache = scan_loader()
                except Exception:
                    LOGGER.exception('검색기 포착 현황 집계 실패')
            basis, extras, shown = market_temp_extras.close_overview(conn, scan_cache, now_kst, LOGGER)
            result['closeOverview'] = shown
            import market_day_flow
            try:
                result['dayFlow'] = market_day_flow.update(conn, result, now_kst, is_kr_trading_day(now_kst))
            except Exception:
                LOGGER.exception('15분 시장 흐름 기록 실패 - 기존 시장 자료는 유지')
                result['dayFlow'] = {'date': now_kst.strftime('%Y-%m-%d'), 'intervalMinutes': 15, 'rows': [], 'error': True}
            try:
                market_temp_extras.ensure_history_schema(conn)
                market_temp_extras.save_history(conn, basis.isoformat(), extras)
            except Exception:
                LOGGER.exception('증시온도 마감 집계 이력 저장 실패')
        finally:
            conn.close()
        computed_at = time.time()
        with _lock:
            _state['result'] = result
            _state['computed_at'] = computed_at
            _state['error'] = None
        _save_cache(result, computed_at)
        return result
    except Exception as exc:
        LOGGER.exception('market temp refresh failed')
        with _lock:
            _state['error'] = str(exc)
        return None


def start_background(conn_factory, week52_cache_file, kofia_factory,
                     interval=REFRESH_INTERVAL_SEC, scan_loader=None):
    """주기 계산 스레드. 다른 폴러(foreign_futures 등)와 같은 패턴이다.

    방문자 요청이 계산을 유발하지 않으므로 캐시 워머가 필요 없다.
    """
    global _started
    if _started:
        return
    _started = True

    load_cache()        # 첫 계산이 끝나기 전까지 지난 값으로 버틴다

    def loop():
        import market_clock
        while True:
            refresh_once(conn_factory, week52_cache_file, kofia_factory, scan_loader=scan_loader)
            # 2026-09-15 부하 절감: 국내 장이 닫힌 시간에는 15분마다만 다시 계산한다
            # (238종목 시세 조회 + DB 계산이라 이 프로세스에서 무거운 축에 든다).
            time.sleep(market_clock.sleep_seconds(market_clock.kr_market_active(), interval))

    threading.Thread(target=loop, name='market-temp', daemon=True).start()
    LOGGER.info('market-temp 백그라운드 계산 시작(%d초 주기)', interval)
