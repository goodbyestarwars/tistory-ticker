"""관리자 시스템 상태(2026-11-28 사용자 요청): 데이터 원천 동기화 점검 + 서버 가비지 점검·안전 정리.

- inventory(): 화면이 읽는 원천 저장소마다 갱신 방식(일배치·장중 수집·실시간)과 마지막 동기화 시각,
  기대 기준일 대비 판정을 돌려준다. 읽기 전용 SQLite 연결과 파일 시각만 쓰며 외부 API를 부르지 않는다.
- garbage(): 남은 임시 파일, 오래된 진행 파일, 미래 날짜·0원/음수 가격·고가<저가 행, 비정상 작업 기록,
  디스크·WAL 크기를 센다. 결과는 10분 캐시한다(전체 테이블 스캔이 있어 요청마다 돌리지 않는다).
- cleanup(): 지워도 되는 것만 지운다 - 1시간 넘은 원자 저장 임시 파일과, 실행 중이 아닌 작업의 24시간 넘은
  진행 파일. DB 행·잠금 파일·캐시 JSON은 지우지 않는다(원천 재수집으로 고친다).
비밀·명령줄·전체 경로는 응답에 넣지 않는다. 시각은 KST.
"""
import glob
import json
import os
import shutil
import sqlite3
import threading
import time
from datetime import datetime, timedelta

import market_clock
import source_health

KST = market_clock.KST
APP_DIR = os.path.dirname(os.path.abspath(__file__))
REFERENCE_CODE = '005930'  # 일봉·수급 기준일 확인용 대표 종목(전종목 MAX 스캔을 피한다)
TMP_MIN_AGE_SEC = 3600
PROGRESS_MIN_AGE_SEC = 86400
GARBAGE_TTL_SEC = 600
_garbage_lock = threading.Lock()
_garbage_cache = {'at': 0.0, 'data': None}


def _now():
    return datetime.now(KST)


def _iso(dt):
    return dt.astimezone(KST).isoformat(timespec='seconds') if dt else None


def _norm_date(value):
    """'2026-11-27' / '20261127' / '2026-11-27T..' → '2026-11-27'. 해석 못 하면 None."""
    if value is None:
        return None
    digits = ''.join(ch for ch in str(value)[:10] if ch.isdigit())
    if len(digits) != 8:
        return None
    return '%s-%s-%s' % (digits[:4], digits[4:6], digits[6:8])


def _parse_time(value):
    """ISO 문자열·epoch 초를 KST datetime으로. 시간대가 없으면 KST로 본다."""
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return datetime.fromtimestamp(value, KST)
    text = str(value).strip()
    if not text:
        return None
    try:
        dt = datetime.fromisoformat(text.replace('Z', '+00:00'))
    except ValueError:
        day = _norm_date(text)
        if not day:
            return None
        dt = datetime.fromisoformat(day)
    return dt.replace(tzinfo=KST) if dt.tzinfo is None else dt.astimezone(KST)


def expected_trading_date(now, ready_minute):
    """일배치 기대 기준일: 오늘이 거래일이고 준비 시각이 지났으면 오늘, 아니면 직전 거래일."""
    today = now.date()
    if market_clock.is_kr_trading_day(now) and now.hour * 60 + now.minute >= ready_minute:
        return today.isoformat()
    return market_clock.prev_kr_trading_day(today).isoformat()


def _trading_days_behind(data_date, expected):
    """data_date가 expected보다 몇 거래일 뒤인지(같거나 앞서면 0)."""
    if not data_date or not expected:
        return None
    try:
        have = datetime.fromisoformat(data_date).date()
        want = datetime.fromisoformat(expected).date()
    except ValueError:
        return None
    behind = 0
    day = want
    while have < day and behind < 30:
        day = market_clock.prev_kr_trading_day(day)
        behind += 1
    return behind


def _verdict_daily(data_date, expected):
    behind = _trading_days_behind(data_date, expected)
    if behind is None:
        return '미확인'
    return '정상' if behind == 0 else '지연' if behind == 1 else '멈춤'


def _verdict_age(last, now, max_age_sec, active, window_start=None):
    if not active:
        return '장 마감'
    if last is None:
        return '미확인'
    # 수집 창이 막 열린 직후에는 직전 세션 값이 남아 있는 것이 정상이다(첫 수집을 기다린다).
    if window_start is not None and last < window_start and (now - window_start).total_seconds() <= max_age_sec:
        return '대기'
    age = (now - last).total_seconds()
    return '정상' if age <= max_age_sec else '지연' if age <= max_age_sec * 4 else '멈춤'


def global_market_open(now):
    """해외 선물 대략 거래 창(KST): 월 08:00 ~ 토 05:00, 매일 05~08시 휴장 구간 제외. 미국 휴장일은 따지지 않는다."""
    day, hour = now.weekday(), now.hour
    if 5 <= hour < 8 or day == 6:
        return False
    if day == 0 and hour < 8:
        return False
    return not (day == 5 and hour >= 5)


def collection_window(now, window):
    """원천별 실제 수집 창(KST 분). (start, end)에서 start < end면 거래일 낮 창, start > end면 거래일 저녁에
    열려 다음 날 새벽에 닫히는 창(야간선물). 열려 있으면 그 창의 시작 시각, 아니면 None.

    2026-12-01: 예전에는 모든 장중 원천을 07:50~20:10(kr_market_active) 하나로 판정해, 15:45에 끝나는
    선물 수급·15:30에 끝나는 체결강도 관측이 마감 뒤 20:10까지 '멈춤'으로 보였다."""
    start, end = window
    minute = now.hour * 60 + now.minute
    midnight = now.replace(hour=0, minute=0, second=0, microsecond=0)
    if start < end:
        if market_clock.is_kr_trading_day(now) and start <= minute < end:
            return midnight + timedelta(minutes=start)
        return None
    if minute >= start and market_clock.is_kr_trading_day(now):
        return midnight + timedelta(minutes=start)
    previous = midnight - timedelta(days=1)
    if minute < end and market_clock.is_kr_trading_day(previous):
        return previous + timedelta(minutes=start)
    return None


# 화면이 읽는 원천 저장소. kind: 일배치 / 주배치 / 장중 수집 / 실시간 / 변경분 갱신.
# expect: ('daily', 준비분) = 거래일 기준일 판정, ('age', 초, (시작분, 끝분)) = 그 원천의 수집 창 안에서만
# 최대 경과로 판정(창 밖은 '장 마감'), None = 시각만 표시.
SOURCES = (
    dict(id='daily_prices', name='종목 일봉', kind='일배치', cadence='거래일 20:10 키움 일봉 수집',
         screens='검색기·종목 차트·마켓 대동여지도 상대강도', expect=('daily', 23 * 60),
         sql="SELECT MAX(date) FROM daily_prices WHERE code=?", args=(REFERENCE_CODE,), value='date'),
    dict(id='investor_flow_daily', name='종목 수급(확정)', kind='일배치', cadence='거래일 21:00 수급 배치',
         screens='종목분석 수급·검색기 수급 근거', expect=('daily', 23 * 60 + 30),
         sql="SELECT MAX(date) FROM investor_flow_daily WHERE code=?", args=(REFERENCE_CODE,), value='date'),
    dict(id='scan_hits', name='검색기 포착 기록', kind='일배치', cadence='거래일 20:10 이후 스캔 직렬 실행',
         screens='검색기·자동매매 후보', expect=('daily', 23 * 60 + 30),
         sql='SELECT MAX(scan_date) FROM scan_hits', args=(), value='date'),
    dict(id='fundamentals', name='재무(DART)', kind='변경분 갱신', cadence='거래일 21:00 배치에서 새 공시만',
         screens='종목분석 펀더멘털·검색기 재무 관문', expect=None,
         sql='SELECT MAX(updated_at) FROM fundamentals', args=(), value='time'),
    dict(id='investor_summary', name='공매도·대차·연기금', kind='일배치', cadence='거래일 21:00 수급 배치',
         screens='종목분석 하방 압력·전략검색 국민연금', expect=None,
         sql='SELECT MAX(updated_at) FROM investor_summary', args=(), value='time'),
    dict(id='investor_trend_daily', name='시장 투자자 동향(일별)', kind='장중 수집', cadence='장중 주기 조회, 마감 뒤 확정',
         screens='시장지표 국내 투자자 수급', expect=('daily', 16 * 60),
         sql='SELECT MAX(date) FROM investor_trend_daily', args=(), value='date'),
    dict(id='investor_trend_intraday', name='시장 투자자 동향(장중)', kind='장중 수집', cadence='장중 30분 슬롯',
         screens='증시온도 오늘 장중 흐름', expect=('daily', 15 * 60 + 40),
         sql='SELECT MAX(date) FROM investor_trend_intraday', args=(), value='date'),
    dict(id='futures_flow', name='선물 투자자 수급 관측', kind='장중 수집', cadence='08:45~15:45 · 네이버 5분 캐시 갱신 때 저장',
         screens='홈 선물 수급', expect=('age', 20 * 60, (8 * 60 + 45, 15 * 60 + 50)),
         sql='SELECT MAX(observed_ts) FROM futures_flow_observations', args=(), value='epoch'),
    dict(id='volume_power', name='체결강도 순위 관측', kind='장중 수집', cadence='09:00~15:30 · 종목판 응답을 5분 슬롯 저장',
         screens='연구 자료(주문·검색기 미사용)', expect=('age', 20 * 60, (9 * 60, 15 * 60 + 35)),
         sql='SELECT MAX(observed_ts) FROM volume_power_observations', args=(), value='epoch'),
    # 2026-12-01: 예전 한 줄(MAX(updated_at) 전 심볼)은 밤에도 갱신되는 환율·코인 때문에 늘 최신으로 보여 판정이 없었다.
    # 화면에서 문제가 된 선물·지수를 심볼별 실제 수집 창으로 나눈다(서버 수신 시각 기준).
    dict(id='future_prices_day', name='코스피200 주간선물 시세', kind='장중 수집',
         cadence='장중(08:45~16:10)만 1분 · 장 밖 갱신 없음 · KIS 실시간, 실패 시 네이버(약 20분 지연)', screens='홈 주간선물 카드·시장지표 선물 표',
         expect=('age', 5 * 60, (9 * 60 + 5, 16 * 60 + 10)),
         sql="SELECT updated_at FROM future_prices WHERE symbol='KOSPI200_DAY'", args=(), value='time'),
    dict(id='future_prices_night', name='코스피200 야간선물 시세', kind='실시간',
         cadence='18:00~익일 06:00 · KIS 실시간 체결(웹소켓)', screens='홈 야간선물 카드·시장지표 선물 표',
         expect=('age', 15 * 60, (18 * 60, 6 * 60)),
         sql="SELECT updated_at FROM future_prices WHERE symbol='KOSPI200_NIGHT'", args=(), value='time'),
    dict(id='future_prices_index', name='코스피·코스닥 지수', kind='장중 수집', cadence='09:00~15:40 · KIS 30초, 실패 시 네이버',
         screens='홈 지수·관심지수 리본', expect=('age', 5 * 60, (9 * 60, 15 * 60 + 40)),
         sql="SELECT MAX(updated_at) FROM future_prices WHERE symbol IN ('KOSPI','KOSDAQ')", args=(), value='time'),
    # 2026-12-23: 해외 시세가 목록에 없어 WTI 중단을 화면에서 알 수 없었다. 묶음 안에서 가장 오래된 시각으로 판정한다.
    dict(id='future_prices_global', name='해외선물·원자재 시세', kind='장중 수집', cadence='평일 해외 선물장 · KIS 우선, 실패 시 지연 시세',
         screens='홈·시장지표 해외선물, WTI·브렌트·금', expect=('global', 60 * 60),
         sql="SELECT MIN(updated_at) FROM future_prices WHERE symbol IN ('NASDAQ100','SP500','DOW','BRENT','WTI','GOLD')",
         args=(), value='time'),
    dict(id='future_prices_macro', name='환율·국채금리·코인', kind='장중 수집', cadence='상시 수집',
         screens='시장지표', expect=('global', 60 * 60),
         sql="SELECT MIN(updated_at) FROM future_prices WHERE symbol IN ('USDKRW','US10Y','BTC')", args=(), value='time'),
    dict(id='morning_briefing', name='시장 브리핑(07:00 확정)', kind='일배치', cadence='거래일 07:00 확정, 재시도 15:30까지',
         screens='증시온도 시장 브리핑', expect=('daily', 8 * 60),
         sql="SELECT MAX(target_date) FROM morning_briefing WHERE status='final'", args=(), value='date'),
)

# 파일 캐시: 갱신 시각(mtime)만 본다. 큰 JSON을 매번 읽지 않는다.
CACHE_FILES = (
    ('daily_scan_cache.json', '기본 패턴 스캔 결과', '일배치', '검색기'),
    ('strategy_scan_cache.json', '비ETF 주간 전략', '주배치', '전략검색'),
    ('week52_cache.json', '52주 후보', '일배치', '전략검색'),
    ('fundamentals_cache.json', '재무 캐시', '일배치', '종목분석'),
    ('investor_flow_cache.json', '수급 캐시', '일배치', '종목분석·검색기'),
    ('market_temp_cache.json', '증시온도 캐시', '장중 수집', '증시온도'),
    ('market_cap_cache.json', '시총 캐시', '장중 수집', '주요섹터 및 종목'),
    ('weekly_report_cache.json', '주간 리포트', '주배치', '홈 휴장'),
    ('weekly_analysis_cache.json', '주간 분석', '주배치', '홈 휴장'),
    ('volume_dip_shadow.json', '거래량 눌림 모의 기록', '일배치', '연구(주문 없음)'),
    ('bar_reclaim_shadow.json', '기준봉 되돌림 회복 모의 기록', '일배치', '연구(주문 없음)'),
    ('supply_return_shadow.json', '매물대 되돌림 모의 기록', '일배치', '연구(주문 없음)'),
    ('theme_rotation_scan.json', '순환매 저녁 눌림', '일배치', '검색기(주문 없음)'),
    ('evening_track.json', '저녁 검색기 두 개 실제 결과', '일배치', '검색기(주문 없음)'),
    ('quiet_turn_shadow.json', '횡보 전환 모의 기록', '일배치', '연구(주문 없음)'),
)


def _connect(db_file):
    uri = 'file:%s?mode=ro' % db_file
    conn = sqlite3.connect(uri, uri=True, timeout=5)
    conn.execute('PRAGMA query_only=ON')
    return conn


def _probe(conn, src, now, kr_active):
    row = {key: src[key] for key in ('id', 'name', 'kind', 'cadence', 'screens')}
    try:
        value = conn.execute(src['sql'], src['args']).fetchone()[0]
    except sqlite3.Error:
        row.update(state='미확인', note='테이블을 읽지 못함')
        return row
    expect = src['expect']
    if src['value'] == 'date':
        data_date = _norm_date(value)
        row['dataDate'] = data_date
        if expect and expect[0] == 'daily':
            row['expectedDate'] = expected_trading_date(now, expect[1])
            row['state'] = _verdict_daily(data_date, row['expectedDate'])
        else:
            row['state'] = '정보' if data_date else '미확인'
        return row
    last = _parse_time(value)
    row['lastAt'] = _iso(last)
    row['ageSec'] = int((now - last).total_seconds()) if last else None
    if expect and expect[0] == 'age':
        row['maxAgeSec'] = expect[1]
        start = collection_window(now, expect[2]) if len(expect) > 2 else None
        active = start is not None if len(expect) > 2 else kr_active
        row['state'] = _verdict_age(last, now, expect[1], active, start)
    elif expect and expect[0] == 'global':
        row['maxAgeSec'] = expect[1]
        row['state'] = _verdict_age(last, now, expect[1], global_market_open(now))
    else:
        row['state'] = '정보' if last else '미확인'
    return row


def _kiwoom_news_row(now):
    """키움 뉴스 저장기(30분 타이머)의 마지막 회차 결과. 뉴스 모멘텀이 저장 기사를 합산한다."""
    row = {'id': 'kiwoom_news', 'name': '키움 뉴스 저장', 'kind': '장중 수집', 'cadence': '30분마다(매시 11·41분)',
           'screens': '뉴스 모멘텀'}
    try:
        with open(os.path.join(APP_DIR, 'kiwoom_news_status.json'), encoding='utf-8') as stream:
            status = json.load(stream)
        last = _parse_time(status.get('finishedAt'))
    except (OSError, ValueError, AttributeError):
        status, last = {}, None
    if last is None:
        row.update(state='미확인', note='실행 기록 없음')
        return row
    row['lastAt'] = _iso(last)
    row['ageSec'] = int((now - last).total_seconds())
    if not status.get('ok'):
        row.update(state='오류', note='키움 뉴스를 받지 못함')
    else:
        row['state'] = _verdict_age(last, now, 75 * 60, True)
        if status.get('pendingDays'):
            row['note'] = '지난 날짜 %d일 채우는 중' % status['pendingDays']
    return row


def _naver_calls_row(now):
    """네이버 뉴스 검색 하루 호출 수(모멘텀·뉴스 화면·목표가 합계). 앱 한도는 하루 5,000회."""
    import naver_news
    row = {'id': 'naver_news_calls', 'name': '네이버 뉴스 호출', 'kind': '호출량', 'cadence': '하루 5,000회 한도',
           'screens': '뉴스·목표가·뉴스 모멘텀'}
    days = dict(naver_news.calls_by_day())
    if not days:
        row.update(state='미확인', note='호출 기록 없음')
        return row
    today = now.astimezone(naver_news.KST).date()
    count = days.get(today.isoformat(), 0)
    row['state'] = '오류' if count >= naver_news.DAILY_CALL_CAP else '정보'
    row['note'] = '오늘 %s회(방문자 %s/%s) · 어제 %s회' % (
        format(count, ','), format(dict(naver_news.calls_by_day(visitor=True)).get(today.isoformat(), 0), ','),
        format(naver_news.VISITOR_DAILY_CAP, ','), format(days.get((today - timedelta(days=1)).isoformat(), 0), ','))
    return row


def _realtime_rows(now, kr_active):
    rows = []
    try:
        import kis_ws_hub
        snap = kis_ws_hub.health_snapshot() or {}
    except Exception:
        snap = {}
    age = snap.get('lastTickAgeSec')
    # 주식 체결은 NXT 프리마켓 08:00 ~ 애프터마켓 20:00에만 들어온다(07:50~08:00·20:00~20:10은 판정하지 않음).
    stock_window = collection_window(now, (8 * 60, 20 * 60)) is not None
    state = '장 마감' if not stock_window else ('미확인' if not snap.get('running') else
                                          '멈춤' if not snap.get('connected') else
                                          '정상' if age is not None and age <= 120 else '지연')
    rows.append({'id': 'kis_ws', 'name': 'KIS 실시간 체결·호가', 'kind': '실시간', 'cadence': 'WebSocket 상시 연결',
                 'screens': '호가창·종목판·관심종목 시세', 'state': state, 'connected': bool(snap.get('connected')),
                 'lastAt': snap.get('lastTickAt'), 'ageSec': int(age) if isinstance(age, (int, float)) else None,
                 'note': '구독 %s/%s · 누락 %s' % (snap.get('registered', '-'), snap.get('maxRegistrations', '-'),
                                                snap.get('droppedCount', '-'))})
    return rows


def _cache_rows(now):
    rows = []
    for name, label, kind, screens in CACHE_FILES:
        path = os.path.join(APP_DIR, name)
        try:
            st = os.stat(path)
        except OSError:
            rows.append({'id': name, 'name': label, 'kind': kind, 'screens': screens, 'state': '미확인',
                         'note': '파일 없음'})
            continue
        last = datetime.fromtimestamp(st.st_mtime, KST)
        rows.append({'id': name, 'name': label, 'kind': kind, 'screens': screens, 'state': '정보',
                     'lastAt': _iso(last), 'ageSec': int((now - last).total_seconds()), 'sizeBytes': st.st_size})
    return rows


def inventory(db_file=None, now=None):
    now = now or _now()
    kr_active = bool(market_clock.kr_market_active(now))
    out = {'asOf': _iso(now), 'krMarketActive': kr_active, 'sources': [], 'caches': [], 'realtime': []}
    try:
        import db_schema
        conn = _connect(db_file or db_schema.DB_FILE)
    except (sqlite3.Error, ImportError, OSError):
        out['error'] = '원천 DB를 열지 못함'
        conn = None
    if conn is not None:
        try:
            out['sources'] = [_probe(conn, src, now, kr_active) for src in SOURCES]
        finally:
            conn.close()
    out['sources'].append(_kiwoom_news_row(now))
    out['sources'].append(_naver_calls_row(now))
    out['caches'] = _cache_rows(now)
    out['realtime'] = _realtime_rows(now, kr_active) + source_health.rows(now)
    counts = {}
    for row in out['sources'] + out['realtime']:
        counts[row.get('state', '미확인')] = counts.get(row.get('state', '미확인'), 0) + 1
    out['summary'] = counts
    return out


# ---- 가비지 점검 ----
def _old_files(pattern, min_age_sec, now_ts):
    hits = []
    for path in glob.glob(os.path.join(APP_DIR, pattern)):
        try:
            st = os.stat(path)
        except OSError:
            continue
        if os.path.isfile(path) and now_ts - st.st_mtime >= min_age_sec:
            hits.append((path, st.st_size, st.st_mtime))
    return hits


def _running_jobs():
    try:
        with open(os.path.join(APP_DIR, 'scheduled_jobs.json'), encoding='utf-8') as stream:
            data = json.load(stream)
    except (OSError, ValueError):
        return {}, {}
    running = {key for key, row in data.items() if isinstance(row, dict) and row.get('state') == 'running'}
    return running, data


def _orphan_progress(now_ts):
    running, _ = _running_jobs()
    out = []
    for path, size, mtime in _old_files('scan_progress_*.json', PROGRESS_MIN_AGE_SEC, now_ts):
        job = os.path.basename(path)[len('scan_progress_'):-len('.json')]
        if job not in running:
            out.append((path, size, mtime))
    return out


def _stuck_jobs(now):
    _, data = _running_jobs()
    try:
        from scheduled_job import CONTRACTS
    except ImportError:
        CONTRACTS = {}
    stuck = []
    for key, row in data.items():
        if not isinstance(row, dict) or row.get('state') != 'running':
            continue
        started = _parse_time(row.get('startedAt'))
        limit = (CONTRACTS.get(key) or {}).get('maxRun', 6 * 3600)
        if started and (now - started).total_seconds() > limit + 3600:
            stuck.append({'job': key, 'startedAt': _iso(started), 'limitSec': limit})
    return stuck


DB_CHECKS = (
    ('daily_prices_future', '종목 일봉 미래 날짜', "SELECT COUNT(*) FROM daily_prices WHERE replace(substr(date,1,10),'-','') > ?", 'today'),
    ('daily_prices_bad_price', '종목 일봉 0원·음수·결측 종가', 'SELECT COUNT(*) FROM daily_prices WHERE close IS NULL OR close <= 0', None),
    ('daily_prices_high_low', '종목 일봉 고가 < 저가', 'SELECT COUNT(*) FROM daily_prices WHERE high < low', None),
    ('investor_flow_future', '종목 수급 미래 날짜', "SELECT COUNT(*) FROM investor_flow_daily WHERE replace(substr(date,1,10),'-','') > ?", 'today'),
    ('scan_hits_future', '검색기 기록 미래 날짜', "SELECT COUNT(*) FROM scan_hits WHERE replace(scan_date,'-','') > ?", 'today'),
    ('chart_prices_bad', '긴 차트 일봉 0원·음수', 'SELECT COUNT(*) FROM chart_daily_prices WHERE close <= 0 OR low <= 0', None),
)


def _db_findings(db_file, today_digits):
    rows = []
    try:
        conn = _connect(db_file)
    except sqlite3.Error:
        return [{'id': 'db_open', 'name': '원천 DB 열기', 'count': None, 'state': '미확인'}]
    try:
        for key, label, sql, arg in DB_CHECKS:
            started = time.monotonic()
            try:
                count = conn.execute(sql, (today_digits,) if arg == 'today' else ()).fetchone()[0]
                state = '정상' if count == 0 else '주의'
            except sqlite3.Error:
                count, state = None, '미확인'
            rows.append({'id': key, 'name': label, 'count': count, 'state': state,
                         'tookMs': int((time.monotonic() - started) * 1000), 'cleanable': False})
    finally:
        conn.close()
    return rows


def _sizes(db_file):
    out = {}
    try:
        usage = shutil.disk_usage(APP_DIR)
        out['disk'] = {'totalBytes': usage.total, 'freeBytes': usage.free,
                       'usedPct': round(100 * (usage.total - usage.free) / usage.total, 1) if usage.total else None}
    except OSError:
        pass
    files = []
    for path in sorted(glob.glob(os.path.join(APP_DIR, '*.db')) + glob.glob(os.path.join(APP_DIR, '*.db-wal'))):
        try:
            files.append({'name': os.path.basename(path), 'sizeBytes': os.path.getsize(path)})
        except OSError:
            continue
    out['dbFiles'] = files
    return out


def garbage(db_file=None, now=None, force=False):
    with _garbage_lock:
        mono = time.monotonic()
        if not force and _garbage_cache['data'] is not None and mono - _garbage_cache['at'] < GARBAGE_TTL_SEC:
            return _garbage_cache['data']
    now = now or _now()
    now_ts = now.timestamp()
    try:
        import db_schema
        db_file = db_file or db_schema.DB_FILE
    except ImportError:
        pass
    tmp = _old_files('*.tmp', TMP_MIN_AGE_SEC, now_ts) + _old_files('.*.tmp', TMP_MIN_AGE_SEC, now_ts)
    progress = _orphan_progress(now_ts)
    sample = lambda items: [os.path.basename(p) for p, _, _ in items[:5]]
    findings = [
        {'id': 'tmp_files', 'name': '중단된 저장이 남긴 임시 파일(1시간 경과)', 'count': len(tmp),
         'bytes': sum(s for _, s, _ in tmp), 'sample': sample(tmp), 'state': '정상' if not tmp else '주의', 'cleanable': True},
        {'id': 'orphan_progress', 'name': '끝난 작업의 진행 표시 파일(24시간 경과)', 'count': len(progress),
         'bytes': sum(s for _, s, _ in progress), 'sample': sample(progress), 'state': '정상' if not progress else '주의',
         'cleanable': True},
    ]
    stuck = _stuck_jobs(now)
    findings.append({'id': 'stuck_jobs', 'name': '실행 중으로 남은 작업 기록(제한 시간+1시간 초과)', 'count': len(stuck),
                     'sample': [s['job'] for s in stuck], 'state': '정상' if not stuck else '주의', 'cleanable': False})
    if db_file:
        findings += _db_findings(db_file, now.strftime('%Y%m%d'))
    data = {'asOf': _iso(now), 'findings': findings, 'storage': _sizes(db_file),
            'policy': 'DB 행은 지우지 않는다(원천 재수집으로 고친다). 정리 버튼은 임시 파일과 끝난 작업의 진행 파일만 지운다.'}
    with _garbage_lock:
        _garbage_cache.update(at=time.monotonic(), data=data)
    return data


def cleanup(now=None):
    """안전 항목만 삭제한다. 다시 계산한 목록을 기준으로 지우고 결과를 돌려준다."""
    now = now or _now()
    now_ts = now.timestamp()
    targets = (_old_files('*.tmp', TMP_MIN_AGE_SEC, now_ts) + _old_files('.*.tmp', TMP_MIN_AGE_SEC, now_ts)
               + _orphan_progress(now_ts))
    removed, failed, freed = [], [], 0
    for path, size, _ in targets:
        # APP_DIR 바로 아래 파일만(하위 폴더·심볼릭 링크 제외).
        if os.path.dirname(os.path.abspath(path)) != APP_DIR or os.path.islink(path):
            continue
        try:
            os.unlink(path)
            removed.append(os.path.basename(path))
            freed += size
        except OSError:
            failed.append(os.path.basename(path))
    with _garbage_lock:
        _garbage_cache.update(at=0.0, data=None)
    return {'asOf': _iso(now), 'removed': removed, 'failed': failed, 'freedBytes': freed}
