# -*- coding: utf-8 -*-
"""OHLC 스냅샷 + 펀더멘탈 + 수급 공유 SQLite DB 스키마.
daily_prices: 종목별 일봉 260일 - daily_scan.py가 INSERT.
fundamentals: DART 재무제표 요약 - migrate_fundamentals.py가 fundamentals_cache.json에서 이관.
investor_flow_daily: 개인/외국인/기관 일별 순매매 - daily_scan.py와 /foreign-flow가 INSERT.
investor_summary: 공매도/대차거래/연기금 요약(ka10014/ka20068/ka10059) - migrate_investor_summary.py가
batch_scan.py의 investor_flow_cache.json에서 이관.
종목 하나씩 SELECT ... WHERE code=?로 커서 순회하면 전체 종목 수와 무관하게 메모리에
종목 1개분만 올라가는 게 SQLite를 고른 핵심 이유(JSON 전체 로드 시 메모리 4배 증폭 실측됨)."""

import os
import json
import sqlite3
from pathlib import Path

DB_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'ohlc_snapshot.db')
SIGNAL_REVIEW_SCHEMA = '''CREATE TABLE IF NOT EXISTS signal_reviews (
    signal_id TEXT PRIMARY KEY, data_date TEXT NOT NULL,
    evaluated_at TEXT NOT NULL, payload TEXT NOT NULL)'''

CHART_HISTORY_SCHEMA = '''
CREATE TABLE IF NOT EXISTS chart_daily_prices (
    code TEXT NOT NULL, date TEXT NOT NULL, open REAL NOT NULL, high REAL NOT NULL,
    low REAL NOT NULL, close REAL NOT NULL, volume INTEGER NOT NULL,
    PRIMARY KEY (code, date)
);
CREATE TABLE IF NOT EXISTS chart_history_state (
    code TEXT PRIMARY KEY, earliest TEXT, extended INTEGER NOT NULL DEFAULT 0,
    checked_at TEXT
);
CREATE TABLE IF NOT EXISTS chart_history_fetches (
    date TEXT NOT NULL, code TEXT NOT NULL, PRIMARY KEY(date, code)
);

'''

SCHEMA = SIGNAL_REVIEW_SCHEMA + ';\n' + '''
CREATE TABLE IF NOT EXISTS volume_power_observations (
    session TEXT NOT NULL, slot INTEGER NOT NULL, observed_ts INTEGER NOT NULL,
    rank INTEGER NOT NULL, code TEXT NOT NULL, name TEXT, price REAL, change_rate REAL,
    strength REAL NOT NULL, trade_amount REAL,
    PRIMARY KEY(session, slot, code)
);
CREATE TABLE IF NOT EXISTS futures_flow_observations (
    session TEXT NOT NULL, observed_ts INTEGER NOT NULL,
    foreign_net INTEGER NOT NULL, institution_net INTEGER NOT NULL, individual_net INTEGER NOT NULL,
    details_json TEXT,
    unit TEXT,
    PRIMARY KEY(session, observed_ts)
);
CREATE TABLE IF NOT EXISTS home_session_reference (
    symbol TEXT NOT NULL, session TEXT NOT NULL, reference REAL NOT NULL,
    ts INTEGER NOT NULL, PRIMARY KEY(symbol,session)
);
CREATE TABLE IF NOT EXISTS us_equity_observations (
    symbol TEXT NOT NULL, trade_date TEXT NOT NULL, phase TEXT NOT NULL,
    slot INTEGER NOT NULL, ts INTEGER NOT NULL, observed_ts INTEGER NOT NULL,
    price REAL NOT NULL, volume REAL, trade_value REAL, bid REAL, ask REAL,
    source TEXT NOT NULL,
    PRIMARY KEY(symbol,trade_date,phase,slot)
);
CREATE INDEX IF NOT EXISTS idx_us_equity_observed ON us_equity_observations(observed_ts);
CREATE INDEX IF NOT EXISTS idx_us_equity_symbol_ts ON us_equity_observations(symbol,ts);
CREATE TABLE IF NOT EXISTS home_session_prices (
    symbol TEXT NOT NULL, session TEXT NOT NULL, slot INTEGER NOT NULL,
    open REAL NOT NULL, high REAL NOT NULL, low REAL NOT NULL, close REAL NOT NULL,
    ts INTEGER NOT NULL, PRIMARY KEY(symbol,session,slot)
);
CREATE TABLE IF NOT EXISTS daily_prices (
    code TEXT NOT NULL,
    date TEXT NOT NULL,
    open REAL,
    high REAL,
    low REAL,
    close REAL,
    volume INTEGER,
    PRIMARY KEY (code, date)
);
CREATE INDEX IF NOT EXISTS idx_daily_prices_code ON daily_prices(code);

-- 요청한 종목만 보존하는 수정주가 차트 이력. 배치/검색기용 daily_prices와 분리한다.
''' + CHART_HISTORY_SCHEMA + '''
CREATE TABLE IF NOT EXISTS fundamentals (
    code TEXT PRIMARY KEY,
    corp_code TEXT,
    updated_at TEXT,
    annual_json TEXT,
    latest_quarter_json TEXT
);

CREATE TABLE IF NOT EXISTS investor_flow_daily (
    code TEXT NOT NULL,
    date TEXT NOT NULL,
    close REAL,
    change_pct REAL,
    ind_net REAL,
    foreign_net REAL,
    inst_net REAL,
    PRIMARY KEY (code, date)
);
CREATE INDEX IF NOT EXISTS idx_investor_flow_daily_code ON investor_flow_daily(code);

CREATE TABLE IF NOT EXISTS investor_summary (
    code TEXT PRIMARY KEY,
    name TEXT,
    updated_at TEXT,
    short_json TEXT,
    loan_json TEXT,
    pension_json TEXT
);

CREATE TABLE IF NOT EXISTS future_prices (
    symbol TEXT PRIMARY KEY,
    name TEXT,
    price REAL,
    change REAL,
    change_rate REAL,
    high REAL,
    low REAL,
    updated_at TEXT
);

CREATE TABLE IF NOT EXISTS future_contracts (
    symbol TEXT PRIMARY KEY,
    contract_code TEXT NOT NULL
);

-- 콜/풋 옵션 수급 요약(전체 만기 합산이 아니라 최근월물 기준 1행씩) - 종목별이 아니라
-- side(CALL/PUT) 단위 집계만 저장. 상세 행사가별 데이터는 저장하지 않는다(온디맨드 집계만 필요).
  CREATE TABLE IF NOT EXISTS option_flow (
      side TEXT PRIMARY KEY,
      volume INTEGER,
      oi INTEGER,
      oi_change INTEGER,
      updated_at TEXT
  );

  -- 코스피200 옵션 최근월물의 행사가별 원자료. 합계 카드와 별도로 보관해
  -- 브라우저에서 콜/풋 OI·거래량 프로파일을 그릴 수 있게 한다.
  CREATE TABLE IF NOT EXISTS option_flow_strike (
      side TEXT NOT NULL,
      strike REAL NOT NULL,
      volume INTEGER,
      oi INTEGER,
      oi_change INTEGER,
      updated_at TEXT,
      PRIMARY KEY (side, strike)
  );
  CREATE INDEX IF NOT EXISTS idx_option_flow_strike_side ON option_flow_strike(side);

CREATE TABLE IF NOT EXISTS future_chart (
    symbol TEXT NOT NULL,
    date TEXT NOT NULL,
    open REAL,
    high REAL,
    low REAL,
    close REAL,
    PRIMARY KEY (symbol, date)
);

CREATE TABLE IF NOT EXISTS future_chart_minute (
    symbol TEXT NOT NULL,
    ts INTEGER NOT NULL,
    open REAL,
    high REAL,
    low REAL,
    close REAL,
    PRIMARY KEY (symbol, ts)
);

-- 2026-07-19: KIS 종목별투자자매매동향(일별, FHPTJ04160001)이 00:00~15:40(KST)엔 TR
-- 자체가 막혀있어서(OPSQ2001 TIME LIMIT, kiwoom_market.py 참고) 그 시간대엔 직전 성공
-- 결과를 재사용해야 하는데, 인메모리 캐시는 배포 때마다(재시작) 사라져서 SQLite로 옮김 -
-- daily_prices/investor_flow_daily과 달리 batch_scan 대상이 아니라 온디맨드로 "그때그때
-- 조회된 종목"만 쌓인다(전종목 아님, 무한정 커지지 않음 - 종목당 기간 선택지가 5개뿐이라
-- 최악의 경우도 "조회된 종목 수 x 5"행 수준). rows_json은 kiwoom_market의 daily 행
-- 리스트를 그대로 직렬화(다른 *_json 컬럼과 동일 패턴, fundamentals.annual_json 등).
CREATE TABLE IF NOT EXISTS kis_flow_cache (
    code TEXT NOT NULL,
    target_days INTEGER NOT NULL,
    updated_at TEXT,
    rows_json TEXT,
    PRIMARY KEY (code, target_days)
);

-- 2026-08-23: 평균 투자의견(invest_opinion.py, KIS 종목투자의견)을 종목분석 페이지에서는
-- 온디맨드 라이브 호출(VM 메모리 캐시)로 쓰지만, 차트검색/전략검색처럼 한 번에 수십 종목을
-- 나열하는 페이지에서 행마다 라이브 호출하면 너무 느려서(사용자 확인) 하루 1회 배치로
-- 미리 계산해 저장해두는 용도 - invest_opinion.summarize_opinions()의 결과를 그대로
-- JSON 직렬화한다(개별 컬럼화 불필요, kis_flow_cache와 동일한 이유).
CREATE TABLE IF NOT EXISTS invest_opinions (
    code TEXT PRIMARY KEY,
    updated_at TEXT,
    summary_json TEXT
);

-- 2026-07-20: 메인 페이지 "투자자별 매매 동향" 위젯(작업지시서 #4) - 시장별(코스피/코스닥)
-- 개인/외국인/기관계 일별 순매수(억원, KIS FHPTJ04040000 1차 소스, investor_trend.py 참고).
-- 2026-07-21: 코스피 단일 시장에서 코스피/코스닥 다중 시장으로 확장하며 market 컬럼 추가
-- (PK를 date 단독에서 (market, date) 복합키로 변경) - _migrate_investor_trend_market()이
-- 기존 배포 DB(컬럼 없음)를 'KOSPI'로 마이그레이션한다.
CREATE TABLE IF NOT EXISTS investor_trend_daily (
    market TEXT NOT NULL,
    date TEXT NOT NULL,
    ind_amt REAL,
    frgn_amt REAL,
    orgn_amt REAL,
    updated_at TEXT,
    index_close REAL,   -- 2026-10-12: KIS 일별 응답의 업종지수 종가(bstp_nmix_prpr). 투자자 누적 순매수와 지수를 같은 기간에 비교하는 화면용
    PRIMARY KEY (market, date)
);

-- Half-hour observations from the existing KIS daily-value poll (억원).
CREATE TABLE IF NOT EXISTS investor_trend_intraday (
    market TEXT NOT NULL,
    date TEXT NOT NULL,
    slot INTEGER NOT NULL,
    ind_amt REAL NOT NULL,
    frgn_amt REAL NOT NULL,
    orgn_amt REAL NOT NULL,
    frgn_high REAL NOT NULL,
    frgn_low REAL NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (market, date, slot)
);

-- 2026-08-05: 종목분석 매물대 카드 "실제 체결가" 뷰(js/foreign-flow.js) - KIS pbar-tratio는
-- "오늘"만 주므로, 조회될 때마다(kis_flow_cache와 동일한 온디맨드 적재 패턴 - 배치 없음)
-- 그날 최신 누적 스냅샷을 가격별로 UPSERT해 여러 거래일치를 자연히 쌓는다. pbar-tratio
-- 자체가 이미 "그 시점까지의 당일 누적치"라 같은 날 안에서는 새 값으로 덮어쓰기만 하면
-- 되고(더하지 않음), 날짜가 바뀌면 그 행은 더 이상 갱신되지 않아 그날의 마감 근접
-- 스냅샷으로 자연히 고정된다. 온디맨드라 "정확히 최근 N거래일"이 아니라 "조회된 적
-- 있는 날짜 중 최근 N개"임을 감안할 것(main.py pbar_tratio 엔드포인트 참고).
CREATE TABLE IF NOT EXISTS volume_profile_daily (
    code TEXT NOT NULL,
    trade_date TEXT NOT NULL,
    price REAL NOT NULL,
    volume REAL,
    updated_at TEXT,
    PRIMARY KEY (code, trade_date, price)
);
CREATE INDEX IF NOT EXISTS idx_volume_profile_daily_code ON volume_profile_daily(code);

-- User-managed 증시온도 카드 구성. 실제 시세/분석 테이블과 분리하고,
-- 작은 설정 JSON을 한 행으로 원자적으로 교체해 읽기 비용과 마이그레이션 복잡도를 낮춘다.
CREATE TABLE IF NOT EXISTS sector_cards_config (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    config_json TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    google_sub TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS watchlist_configs (
    user_id INTEGER PRIMARY KEY,
    config_json TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES app_users(id) ON DELETE CASCADE
);

-- 2026-09-23 사용자 요청(메모 기능 - "DB는 직접 쓰지말고" -> 새 저장소를 새로 만들지
-- 말고 이미 있는 Google 로그인·watchlist_configs와 같은 패턴을 재사용하라는 뜻으로
-- 확인함). 종목별/자유 메모 둘 다 하나의 JSON 배열로 저장 - watchlist_configs와 동일한
-- 사용자당 1행 + revision 낙관적 동시성 패턴.
CREATE TABLE IF NOT EXISTS user_memos (
    user_id INTEGER PRIMARY KEY,
    memos_json TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES app_users(id) ON DELETE CASCADE
);

-- 2026-10-10 차트 도형(직선·동그라미·연필·박스·가로선) 계정 저장. 사용자·종목·봉 주기(day/week/month)당 1행,
-- 행당 64KB 상한(chart_drawings.py). 메모와 같은 revision 낙관적 동시성 패턴.
CREATE TABLE IF NOT EXISTS user_chart_drawings (
    user_id INTEGER NOT NULL,
    code TEXT NOT NULL,
    timeframe TEXT NOT NULL,
    drawings_json TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (user_id, code, timeframe),
    FOREIGN KEY (user_id) REFERENCES app_users(id) ON DELETE CASCADE
);

-- 증시온도 카드의 사용자별 편집본. sector_cards_config는 운영자가 만든 공용 기본값이고,
-- 이 테이블에 행이 생긴 사용자만 기본값에서 분기한다.
CREATE TABLE IF NOT EXISTS user_sector_cards_config (
    user_id INTEGER PRIMARY KEY,
    config_json TEXT NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES app_users(id) ON DELETE CASCADE
);

-- 2026-10-02: 증시온도 '돈이 몰린 섹터' 대표 종목의 2주 추적 기록(money_picks.py). 하루 한 번 15:35 이후
-- 첫 갱신 때 TOP10 테마별 대표 종목 2~3개와 그 시점 현재가(rec_price)를 남긴다.
CREATE TABLE IF NOT EXISTS money_sector_picks (
    rec_date TEXT NOT NULL,
    code TEXT NOT NULL,
    name TEXT NOT NULL,
    theme TEXT NOT NULL,
    theme_rank INTEGER NOT NULL,
    rec_price REAL NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (rec_date, code)
);

-- 2026-10-02: 국내 주요종목 '추가 종목' 카드(활성 섹터 카드의 ＋로 담은 종목)를 기기 간에 맞추는
-- 사용자별 목록. 행이 없으면 아직 동기화한 적 없는 계정이다(빈 목록과 구분).
CREATE TABLE IF NOT EXISTS user_top_picks (
    user_id INTEGER PRIMARY KEY,
    picks_json TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES app_users(id) ON DELETE CASCADE
);

-- 2026-08: 국내 2주 스윙 추천의 재현 가능한 판정 스냅샷(2026-08-22: 4주에서 2주로
-- 운영 기간 축소, T+20 추적 제거 - monitor_swing_recommendations.py 참고). legacy_*는
-- 구 별점 모델과의 회귀 비교용일 뿐 최종 행동을 결정하지 않는다. 결과값은
-- daily_prices가 충분히 쌓인 뒤 monitor_swing_recommendations.py가 T+5/T+10/T+20을 채운다.
CREATE TABLE IF NOT EXISTS swing_recommendation_snapshots (
    as_of_date TEXT NOT NULL,
    code TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    model_version TEXT NOT NULL,
    close REAL,
    chart_regime TEXT,
    current_regime TEXT,
    recent_event TEXT,
    recent_event_stage TEXT,
    auxiliary_states_json TEXT,
    big_wave TEXT,
    mid_wave TEXT,
    small_wave TEXT,
    wave_diagnosis TEXT,
    wave_events_json TEXT,
    turning_point TEXT,
    momentum_state TEXT,
    fundamental_state TEXT,
    risk_state TEXT,
    risk_reasons_json TEXT,
    holder_action TEXT,
    entry_opinion TEXT,
    internal_priority_score REAL,
    legacy_score REAL,
    legacy_stars REAL,
    legacy_label TEXT,
    ma5 REAL,
    ma20 REAL,
    ma60 REAL,
    ma224 REAL,
    relative_strength REAL,
    invalidation_condition TEXT,
    t5_return REAL,
    t10_return REAL,
    t20_return REAL,
    t5_excess_return REAL,
    t10_excess_return REAL,
    t20_excess_return REAL,
    t20_regime TEXT,
    t20_regime_changed INTEGER,
    mfe REAL,
    mae REAL,
    outcome_updated_at TEXT,
    created_at TEXT NOT NULL,
    PRIMARY KEY (as_of_date, code, model_version)
);
CREATE INDEX IF NOT EXISTS idx_swing_snapshots_code_date
    ON swing_recommendation_snapshots(code, as_of_date);
CREATE INDEX IF NOT EXISTS idx_swing_snapshots_regime
    ON swing_recommendation_snapshots(model_version, chart_regime, as_of_date);

-- 2026-09-02: 스캔(전략검색/차트검색) 결과의 사후 성과 추적. 스캔 캐시 JSON은 매일
-- 통째로 덮어써서 "어제 뽑힌 종목이 그 뒤 어떻게 됐는지"를 되짚을 근거가 없었다.
-- 스캔이 돌 때 그날의 히트 종목과 기준가만 여기 남겨두고, 수익률은 조회 시점에
-- daily_prices와 대조해 계산한다(중복 저장 안 함 - 일봉이 정정되면 결과도 따라 정정).
-- scanner는 'strategy:<카테고리id>' / 'pattern:<패턴키>' 형태의 네임스페이스 문자열.
-- 같은 날 재스캔(rescan_patterns.py)이 돌아도 그날 첫 기록의 기준가를 유지한다
-- (INSERT OR IGNORE) - 장중 재스캔가로 덮으면 성과가 실제보다 좋게 보인다.
CREATE TABLE IF NOT EXISTS scan_hits (
    scan_date TEXT NOT NULL,
    scanner TEXT NOT NULL,
    code TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    base_price REAL,
    score REAL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (scan_date, scanner, code)
);
CREATE INDEX IF NOT EXISTS idx_scan_hits_scanner_date ON scan_hits(scanner, scan_date);
CREATE INDEX IF NOT EXISTS idx_scan_hits_code ON scan_hits(code, scan_date);

-- 시장 브리핑(2026-10-23): 국내 거래일 KST 07:00에 서버가 한 번 확정하는 '장 시작 전' 스냅샷.
-- 거래일(target_date)당 1행. status='final'이면 그 거래일 안에는 새로고침·장중 데이터로 덮어쓰지 않는다
-- (정정은 morning_briefing.revise()만 하며 first_confirmed_at 은 그대로 두고 revised_at/revision/revisions_json 에 남긴다).
-- 시각은 전부 KST 'YYYY-MM-DD HH:MM:SS' 문자열. 본문은 snapshot_json(미국 지표·야간선물·신호·통계).
CREATE TABLE IF NOT EXISTS morning_briefing (
    target_date TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    snapshot_json TEXT,
    us_session_date TEXT,
    scheduled_at TEXT NOT NULL,
    first_confirmed_at TEXT,
    revised_at TEXT,
    revision INTEGER NOT NULL DEFAULT 0,
    revisions_json TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    last_attempt_at TEXT,
    next_retry_at TEXT,
    last_error TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
-- 실행 이력(복구·감사용). 시도 1회마다 1행, 오래된 행은 morning_briefing.RUN_KEEP 건만 남기고 지운다.
CREATE TABLE IF NOT EXISTS morning_briefing_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    target_date TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    trigger TEXT NOT NULL,
    outcome TEXT NOT NULL,
    detail TEXT
);
CREATE INDEX IF NOT EXISTS idx_morning_briefing_runs_date ON morning_briefing_runs(target_date, id);

-- AI 시장 코멘트(2026-10-23): 서버가 정량 분석한 사실 객체를 Groq(GAS 경유)에 넘겨 만든 카드별 한 줄 해설.
-- ai_comments: 카드(slot)당 1행 = 지금 화면에 내보낼 확정 코멘트. text 는 검증을 통과한 것만 들어간다.
--   state/sig = 코멘트를 만들 때의 시장 상태, current_state/current_sig = 가장 최근 점검 때의 상태(둘이 다르면 조회 API가 숨긴다).
-- ai_comment_history: 통과한 코멘트 전부(최근 14일 반복 방지·감사용). ai_comment_runs: Groq 호출 1회당 1행(호출량·토큰·오류).
CREATE TABLE IF NOT EXISTS ai_comments (
    slot TEXT PRIMARY KEY,
    group_name TEXT NOT NULL,
    status TEXT NOT NULL,
    text TEXT,
    trade_date TEXT,
    data_asof TEXT,
    state TEXT,
    sig TEXT,
    current_state TEXT,
    current_sig TEXT,
    checked_at TEXT,
    facts_hash TEXT,
    angle TEXT,
    model TEXT,
    prompt_version TEXT,
    run_id INTEGER,
    generated_at TEXT,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ai_comment_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slot TEXT NOT NULL,
    trade_date TEXT NOT NULL,
    text TEXT NOT NULL,
    angle TEXT,
    sig TEXT,
    state TEXT,
    data_asof TEXT,
    generated_at TEXT NOT NULL,
    model TEXT,
    prompt_version TEXT,
    run_id INTEGER,
    similarity REAL
);
CREATE INDEX IF NOT EXISTS idx_ai_comment_history_slot ON ai_comment_history(slot, id);
CREATE TABLE IF NOT EXISTS ai_comment_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    group_name TEXT NOT NULL,
    trade_date TEXT,
    trigger TEXT NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    outcome TEXT NOT NULL,
    calls INTEGER NOT NULL DEFAULT 0,
    slots_requested TEXT,
    slots_accepted TEXT,
    slots_rejected TEXT,
    prompt_tokens INTEGER NOT NULL DEFAULT 0,
    completion_tokens INTEGER NOT NULL DEFAULT 0,
    total_tokens INTEGER NOT NULL DEFAULT 0,
    latency_ms INTEGER,
    model TEXT,
    error TEXT
);
CREATE INDEX IF NOT EXISTS idx_ai_comment_runs_started ON ai_comment_runs(started_at);
'''


def get_conn(db_file=None, *, read_only=False):
    """timeout=600: daily_scan.py 같은 장시간 배치가 쓰기 트랜잭션을 오래 쥐고 있을 때
    다른 스크립트(migrate_*.py 등)가 즉시 'database is locked' 에러를 내는 대신
    기다렸다가 재시도하도록 함(실제로 겪은 문제 - 2분으로는 부족해서 10분으로 늘림,
    구버전 daily_scan.py가 100종목마다만 커밋해서 API가 느릴 때 그 구간이 5분 넘게 걸림)."""
    if read_only:
        # WAL readers must not request a writer lock or change journal mode.
        uri = Path(db_file or DB_FILE).resolve().as_uri() + '?mode=ro'
        return sqlite3.connect(uri, uri=True, timeout=5)
    conn = sqlite3.connect(db_file or DB_FILE, timeout=600)
    conn.execute('PRAGMA journal_mode=WAL')
    conn.execute('PRAGMA busy_timeout=600000')
    return conn


def _ensure_column(conn, table, column, coltype):
    """CREATE TABLE IF NOT EXISTS는 이미 있는 테이블에 새 컬럼을 추가해주지 않으므로,
    기존 운영 DB(future_prices)에 나중에 컬럼을 늘릴 때(예: OI) 이 헬퍼로 마이그레이션한다."""
    cols = [r[1] for r in conn.execute('PRAGMA table_info(%s)' % table)]
    if column not in cols:
        conn.execute('ALTER TABLE %s ADD COLUMN %s %s' % (table, column, coltype))


def _migrate_investor_trend_market(conn):
    """investor_trend_daily가 PK=date 단독(구버전)이면 PK=(market, date)로 재생성하며
    기존 행은 전부 'KOSPI'로 태깅한다. _ensure_column으로는 PK 자체를 못 바꿔서(SQLite
    한계) 테이블 재생성이 필요 - 이 데이터는 KIS/네이버에서 재수집 가능해 유실 부담이
    없으므로 안전하게 처리."""
    cols = [r[1] for r in conn.execute("PRAGMA table_info(investor_trend_daily)")]
    if not cols or 'market' in cols:
        return
    conn.execute('ALTER TABLE investor_trend_daily RENAME TO investor_trend_daily_old')
    conn.execute('''
        CREATE TABLE investor_trend_daily (
            market TEXT NOT NULL,
            date TEXT NOT NULL,
            ind_amt REAL,
            frgn_amt REAL,
            orgn_amt REAL,
            updated_at TEXT,
            PRIMARY KEY (market, date)
        )
    ''')
    conn.execute('''
        INSERT INTO investor_trend_daily (market, date, ind_amt, frgn_amt, orgn_amt, updated_at)
        SELECT 'KOSPI', date, ind_amt, frgn_amt, orgn_amt, updated_at FROM investor_trend_daily_old
    ''')
    conn.execute('DROP TABLE investor_trend_daily_old')


def create_schema(conn):
    conn.executescript(SCHEMA)
    _ensure_column(conn, 'futures_flow_observations', 'details_json', 'TEXT')
    # 2026-11-30: 관측 단위(네이버 억원 'eok' / 이전 KIS 계약은 NULL='contracts'). 단위가 다른 관측을 한 차트에 섞지 않는다.
    _ensure_column(conn, 'futures_flow_observations', 'unit', 'TEXT')
    # 2026-08-21 코드 감사: fundamentals.fetch_stock()이 dividend 키까지 반환하는데
    # migrate_fundamentals.py의 이관 INSERT와 이 테이블 스키마엔 그걸 담을 컬럼이 없어
    # DART 배당 데이터가 SQLite 이관 과정에서 통째로 누락되고 있었다. 현재 이 테이블을
    # 읽는 서비스 코드는 없어(전부 fundamentals_cache.json을 직접 읽음) 운영 화면 영향은
    # 없지만, 향후 이 테이블을 쓰는 기능이 생겼을 때의 잠재 버그를 미리 막아둔다.
    _ensure_column(conn, 'fundamentals', 'dividend_json', 'TEXT')
    _ensure_column(conn, 'investor_flow_daily', 'ind_net', 'REAL')
    _ensure_column(conn, 'future_prices', 'oi', 'INTEGER')
    _ensure_column(conn, 'future_prices', 'oi_change', 'INTEGER')
    _ensure_column(conn, 'future_prices', 'ask_price', 'REAL')
    _ensure_column(conn, 'future_prices', 'bid_price', 'REAL')
    _ensure_column(conn, 'future_prices', 'ask_qty', 'REAL')
    _ensure_column(conn, 'future_prices', 'bid_qty', 'REAL')
    # 2026-11-30: 공급자가 준 시세 기준 시각(네이버 localTradedAt 등). updated_at은 서버 수신 시각이라 둘을 구분한다.
    _ensure_column(conn, 'future_prices', 'source_at', 'TEXT')
    _ensure_column(conn, 'future_prices', 'source_status', 'TEXT')  # 공급자 장 상태(네이버 marketStatus: OPEN/CLOSE)
    _ensure_column(conn, 'swing_recommendation_snapshots', 'current_regime', 'TEXT')
    _ensure_column(conn, 'swing_recommendation_snapshots', 'recent_event', 'TEXT')
    _ensure_column(conn, 'swing_recommendation_snapshots', 'recent_event_stage', 'TEXT')
    _ensure_column(conn, 'swing_recommendation_snapshots', 'auxiliary_states_json', 'TEXT')
    _ensure_column(conn, 'swing_recommendation_snapshots', 'big_wave', 'TEXT')
    _ensure_column(conn, 'swing_recommendation_snapshots', 'mid_wave', 'TEXT')
    _ensure_column(conn, 'swing_recommendation_snapshots', 'small_wave', 'TEXT')
    _ensure_column(conn, 'swing_recommendation_snapshots', 'wave_diagnosis', 'TEXT')
    _ensure_column(conn, 'swing_recommendation_snapshots', 'wave_events_json', 'TEXT')
    _ensure_column(conn, 'swing_recommendation_snapshots', 't20_regime', 'TEXT')
    _ensure_column(conn, 'swing_recommendation_snapshots', 't20_regime_changed', 'INTEGER')
    _migrate_investor_trend_market(conn)
    # 2026-10-12: 운영 중인 investor_trend_daily 에 업종지수 종가 컬럼을 더한다(없으면 추가). 시장 컬럼 마이그레이션이 테이블을 다시 만든 뒤에 실행한다.
    _ensure_column(conn, 'investor_trend_daily', 'index_close', 'REAL')
    conn.commit()


def upsert_swing_snapshot(conn, snapshot):
    """Persist one recommendation-time assessment without losing old model rows."""
    now = snapshot.get('createdAt') or snapshot.get('created_at') or ''
    chart = snapshot.get('chartRegime') or {}
    momentum = snapshot.get('momentum') or {}
    fundamental = snapshot.get('fundamental') or {}
    risk = snapshot.get('risk') or {}
    legacy = snapshot.get('legacy') or {}
    ma = chart.get('ma') or {}
    current_regime = snapshot.get('currentRegime') or chart.get('currentRegime') or {}
    recent_event = snapshot.get('recentEvent') or chart.get('recentEvent') or {}
    auxiliary_states = snapshot.get('auxiliaryStates') or chart.get('auxiliaryStates') or []
    waves = snapshot.get('waves') or {}
    big_wave = waves.get('big') or {}
    mid_wave = waves.get('mid') or {}
    small_wave = waves.get('small') or {}
    wave_events = waves.get('recentEvents') or []
    conn.execute(
        '''INSERT INTO swing_recommendation_snapshots (
            as_of_date, code, name, model_version, close, chart_regime, current_regime,
            recent_event, recent_event_stage, auxiliary_states_json, big_wave, mid_wave,
            small_wave, wave_diagnosis, wave_events_json, turning_point,
            momentum_state, fundamental_state, risk_state, risk_reasons_json,
            holder_action, entry_opinion, internal_priority_score, legacy_score,
            legacy_stars, legacy_label, ma5, ma20, ma60, ma224, relative_strength,
            invalidation_condition, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(as_of_date, code, model_version) DO UPDATE SET
            name=excluded.name, close=excluded.close, chart_regime=excluded.chart_regime,
            current_regime=excluded.current_regime, recent_event=excluded.recent_event,
            recent_event_stage=excluded.recent_event_stage, auxiliary_states_json=excluded.auxiliary_states_json,
            big_wave=excluded.big_wave, mid_wave=excluded.mid_wave, small_wave=excluded.small_wave,
            wave_diagnosis=excluded.wave_diagnosis, wave_events_json=excluded.wave_events_json,
            turning_point=excluded.turning_point, momentum_state=excluded.momentum_state,
            fundamental_state=excluded.fundamental_state, risk_state=excluded.risk_state,
            risk_reasons_json=excluded.risk_reasons_json, holder_action=excluded.holder_action,
            entry_opinion=excluded.entry_opinion, internal_priority_score=excluded.internal_priority_score,
            legacy_score=excluded.legacy_score, legacy_stars=excluded.legacy_stars,
            legacy_label=excluded.legacy_label, ma5=excluded.ma5, ma20=excluded.ma20,
            ma60=excluded.ma60, ma224=excluded.ma224, relative_strength=excluded.relative_strength,
            invalidation_condition=excluded.invalidation_condition''',
        (
            snapshot.get('asOfDate'), snapshot.get('code'), snapshot.get('name') or '',
            snapshot.get('modelVersion'), snapshot.get('close'), chart.get('key'),
            current_regime.get('key') or current_regime.get('label'),
            recent_event.get('key') or recent_event.get('label'), recent_event.get('stage'),
            json.dumps(auxiliary_states, ensure_ascii=False),
            big_wave.get('key') or big_wave.get('label'), mid_wave.get('key') or mid_wave.get('label'),
            small_wave.get('key') or small_wave.get('label'), waves.get('diagnosis') or snapshot.get('diagnosis'),
            json.dumps(wave_events, ensure_ascii=False),
            chart.get('turningPoint'), momentum.get('state'), fundamental.get('state'),
            risk.get('state'), json.dumps(risk.get('flags') or [], ensure_ascii=False),
            snapshot.get('holderAction'), snapshot.get('entryOpinion'),
            snapshot.get('internalPriorityScore'), legacy.get('score'), legacy.get('stars'),
            legacy.get('label'), ma.get('ma5'), ma.get('ma20'), ma.get('ma60'), ma.get('ma224'),
            chart.get('relativeStrength'), chart.get('invalidation'), now,
        ),
    )


def update_swing_snapshot_outcome(conn, as_of_date, code, model_version, outcomes):
    """Fill forward returns after T+5/T+10 become available.

    2026-08-22: 운영 기간을 4주(T+5/T+10/T+20)에서 2주(T+5/T+10)로 좁히면서
    t20_return/t20_excess_return/t20_regime/t20_regime_changed는 이 UPDATE에서
    완전히 제외했다 - 컬럼 자체는 과거 데이터 호환을 위해 DB 스키마에 그대로 남겨두되
    (옛 4주 모델 시절 데이터가 이미 값을 갖고 있음), 앞으로는 이 함수가 그 컬럼들을
    아예 건드리지 않아서 기존 값이 실수로 NULL로 덮어써질 위험이 없다."""
    fields = ('t5_return', 't10_return', 't5_excess_return', 't10_excess_return', 'mfe', 'mae')
    values = [outcomes.get(field) for field in fields]
    values.extend([outcomes.get('outcomeUpdatedAt') or ''])
    conn.execute(
        '''UPDATE swing_recommendation_snapshots SET
           t5_return=?, t10_return=?, t5_excess_return=?,
           t10_excess_return=?, mfe=?, mae=?, outcome_updated_at=?
           WHERE as_of_date=? AND code=? AND model_version=?''',
        values + [as_of_date, code, model_version],
    )


def load_sector_cards_config(conn):
    row = conn.execute(
        'SELECT config_json, revision, updated_at FROM sector_cards_config WHERE id=1'
    ).fetchone()
    if not row:
        return None
    try:
        sectors = json.loads(row[0])
    except (TypeError, ValueError) as exc:
        raise ValueError('sector_cards_config contains invalid JSON') from exc
    return {'sectors': sectors, 'revision': row[1], 'updatedAt': row[2]}


def save_sector_cards_config(conn, sectors, updated_at, expected_revision=None):
    """Atomically replace the card map and enforce optimistic concurrency."""
    conn.execute('BEGIN IMMEDIATE')
    try:
        current = conn.execute(
            'SELECT revision FROM sector_cards_config WHERE id=1'
        ).fetchone()
        current_revision = current[0] if current else 0
        if expected_revision is not None and int(expected_revision) != current_revision:
            raise RuntimeError('SECTOR_CONFIG_REVISION_CONFLICT')

        next_revision = current_revision + 1 if current else 1
        payload = json.dumps(sectors, ensure_ascii=False, separators=(',', ':'))
        conn.execute(
            'INSERT INTO sector_cards_config (id, config_json, revision, updated_at) '
            'VALUES (1, ?, ?, ?) '
            'ON CONFLICT(id) DO UPDATE SET config_json=excluded.config_json, '
            'revision=excluded.revision, updated_at=excluded.updated_at',
            (payload, next_revision, updated_at),
        )
        conn.commit()
        return {'sectors': sectors, 'revision': next_revision, 'updatedAt': updated_at}
    except Exception:
        conn.rollback()
        raise


def load_user_sector_cards_config(conn, user_id):
    row = conn.execute(
        'SELECT config_json, revision, updated_at FROM user_sector_cards_config WHERE user_id=?',
        (user_id,),
    ).fetchone()
    if not row:
        return None
    try:
        sectors = json.loads(row[0])
    except (TypeError, ValueError) as exc:
        raise ValueError('user_sector_cards_config contains invalid JSON') from exc
    return {
        'sectors': sectors,
        'revision': row[1],
        'updatedAt': row[2],
        'customized': True,
    }


def save_user_sector_cards_config(conn, user_id, sectors, updated_at, expected_revision=None):
    """사용자 편집본만 원자적으로 저장하고 공용 기본 카드에는 손대지 않는다."""
    conn.execute('BEGIN IMMEDIATE')
    try:
        current = conn.execute(
            'SELECT revision FROM user_sector_cards_config WHERE user_id=?',
            (user_id,),
        ).fetchone()
        current_revision = current[0] if current else 0
        if expected_revision is not None and int(expected_revision) != current_revision:
            raise RuntimeError('USER_SECTOR_CONFIG_REVISION_CONFLICT')
        next_revision = current_revision + 1 if current else 1
        payload = json.dumps(sectors, ensure_ascii=False, separators=(',', ':'))
        conn.execute(
            'INSERT INTO user_sector_cards_config (user_id, config_json, revision, updated_at) '
            'VALUES (?, ?, ?, ?) '
            'ON CONFLICT(user_id) DO UPDATE SET config_json=excluded.config_json, '
            'revision=excluded.revision, updated_at=excluded.updated_at',
            (user_id, payload, next_revision, updated_at),
        )
        conn.commit()
        return {
            'sectors': sectors,
            'revision': next_revision,
            'updatedAt': updated_at,
            'customized': True,
        }
    except Exception:
        conn.rollback()
        raise


def load_user_top_picks(conn, user_id):
    """저장된 추가 종목 목록. 행이 없으면 None(미동기화), 있으면 list."""
    row = conn.execute('SELECT picks_json FROM user_top_picks WHERE user_id=?', (user_id,)).fetchone()
    if not row:
        return None
    try:
        picks = json.loads(row[0])
    except (TypeError, ValueError):
        return []
    return picks if isinstance(picks, list) else []


def save_user_top_picks(conn, user_id, picks, updated_at):
    """마지막 저장이 이긴다(목록이 작고 한 사람이 쓰므로 revision 충돌 처리는 두지 않는다)."""
    payload = json.dumps(picks, ensure_ascii=False, separators=(',', ':'))
    conn.execute(
        'INSERT INTO user_top_picks (user_id, picks_json, updated_at) VALUES (?, ?, ?) '
        'ON CONFLICT(user_id) DO UPDATE SET picks_json=excluded.picks_json, updated_at=excluded.updated_at',
        (user_id, payload, updated_at),
    )
    conn.commit()
    return picks


def delete_user_sector_cards_config(conn, user_id):
    conn.execute('DELETE FROM user_sector_cards_config WHERE user_id=?', (user_id,))
    conn.commit()


def find_google_user_id(conn, user):
    row = conn.execute('SELECT id FROM app_users WHERE google_sub=?',
                       (str(user.get('sub', '')).strip(),)).fetchone()
    return row[0] if row else None


def upsert_google_user(conn, user, updated_at):
    google_sub = str(user.get('sub', '')).strip()
    email = str(user.get('email', '')).strip().lower()
    name = str(user.get('name', '')).strip()
    # 네이버 계정(google_sub='naver:<id>')은 이메일 동의를 끌 수 있어 email이 비어도 된다.
    if not google_sub or (not email and not google_sub.startswith('naver:')):
        raise ValueError('Google user identity is incomplete')
    conn.execute(
        'INSERT INTO app_users (google_sub, email, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?) '
        'ON CONFLICT(google_sub) DO UPDATE SET email=excluded.email, name=excluded.name, updated_at=excluded.updated_at',
        (google_sub, email, name, updated_at, updated_at),
    )
    user_id = find_google_user_id(conn, user)
    conn.commit()
    return user_id


def load_watchlist_config(conn, user_id):
    row = conn.execute(
        'SELECT config_json, revision, updated_at FROM watchlist_configs WHERE user_id=?',
        (user_id,),
    ).fetchone()
    if not row:
        return None
    try:
        config = json.loads(row[0])
    except (TypeError, ValueError) as exc:
        raise ValueError('watchlist_configs contains invalid JSON') from exc
    return {
        'items': config.get('items', []),
        'groups': config.get('groups', []),
        'revision': row[1],
        'updatedAt': row[2],
    }


def save_watchlist_config(conn, user_id, config, updated_at, expected_revision=None):
    conn.execute('BEGIN IMMEDIATE')
    try:
        current = conn.execute(
            'SELECT revision FROM watchlist_configs WHERE user_id=?',
            (user_id,),
        ).fetchone()
        current_revision = current[0] if current else 0
        if expected_revision is not None and int(expected_revision) != current_revision:
            raise RuntimeError('WATCHLIST_REVISION_CONFLICT')
        next_revision = current_revision + 1 if current else 1
        payload = json.dumps(config, ensure_ascii=False, separators=(',', ':'))
        conn.execute(
            'INSERT INTO watchlist_configs (user_id, config_json, revision, updated_at) VALUES (?, ?, ?, ?) '
            'ON CONFLICT(user_id) DO UPDATE SET config_json=excluded.config_json, '
            'revision=excluded.revision, updated_at=excluded.updated_at',
            (user_id, payload, next_revision, updated_at),
        )
        conn.commit()
        return {
            'items': config['items'],
            'groups': config['groups'],
            'revision': next_revision,
            'updatedAt': updated_at,
        }
    except Exception:
        conn.rollback()
        raise


def load_user_memos(conn, user_id):
    row = conn.execute(
        'SELECT memos_json, revision, updated_at FROM user_memos WHERE user_id=?',
        (user_id,),
    ).fetchone()
    if not row:
        return None
    try:
        items = json.loads(row[0])
    except (TypeError, ValueError) as exc:
        raise ValueError('user_memos contains invalid JSON') from exc
    return {
        'items': items if isinstance(items, list) else [],
        'revision': row[1],
        'updatedAt': row[2],
    }


def save_user_memos(conn, user_id, items, updated_at, expected_revision=None):
    conn.execute('BEGIN IMMEDIATE')
    try:
        current = conn.execute(
            'SELECT revision FROM user_memos WHERE user_id=?',
            (user_id,),
        ).fetchone()
        current_revision = current[0] if current else 0
        if expected_revision is not None and int(expected_revision) != current_revision:
            raise RuntimeError('MEMO_REVISION_CONFLICT')
        next_revision = current_revision + 1 if current else 1
        payload = json.dumps(items, ensure_ascii=False, separators=(',', ':'))
        conn.execute(
            'INSERT INTO user_memos (user_id, memos_json, revision, updated_at) VALUES (?, ?, ?, ?) '
            'ON CONFLICT(user_id) DO UPDATE SET memos_json=excluded.memos_json, '
            'revision=excluded.revision, updated_at=excluded.updated_at',
            (user_id, payload, next_revision, updated_at),
        )
        conn.commit()
        return {'items': items, 'revision': next_revision, 'updatedAt': updated_at}
    except Exception:
        conn.rollback()
        raise


def load_user_chart_drawings(conn, user_id, code, timeframe):
    row = conn.execute(
        'SELECT drawings_json, revision, updated_at FROM user_chart_drawings WHERE user_id=? AND code=? AND timeframe=?',
        (user_id, code, timeframe),
    ).fetchone()
    if not row:
        return {'drawings': None, 'revision': 0, 'updatedAt': None}
    try:
        drawings = json.loads(row[0])
    except (TypeError, ValueError) as exc:
        raise ValueError('user_chart_drawings contains invalid JSON') from exc
    return {'drawings': drawings, 'revision': row[1], 'updatedAt': row[2]}


def save_user_chart_drawings(conn, user_id, code, timeframe, drawings, updated_at,
                             expected_revision=None, delete_if_empty=False, max_rows=None):
    """revision이 다르면 CHART_DRAWINGS_REVISION_CONFLICT, 사용자 행 수가 max_rows를 넘으면
    CHART_DRAWINGS_ROW_LIMIT. delete_if_empty이면 도형이 모두 사라진 행은 지운다(공간 회수)."""
    conn.execute('BEGIN IMMEDIATE')
    try:
        current = conn.execute(
            'SELECT revision FROM user_chart_drawings WHERE user_id=? AND code=? AND timeframe=?',
            (user_id, code, timeframe),
        ).fetchone()
        current_revision = current[0] if current else 0
        if expected_revision is not None and int(expected_revision) != current_revision:
            raise RuntimeError('CHART_DRAWINGS_REVISION_CONFLICT')
        if delete_if_empty:
            if current:
                conn.execute(
                    'DELETE FROM user_chart_drawings WHERE user_id=? AND code=? AND timeframe=?',
                    (user_id, code, timeframe),
                )
            conn.commit()
            return {'drawings': drawings, 'revision': current_revision + 1 if current else 0, 'updatedAt': updated_at}
        if not current and max_rows is not None:
            count = conn.execute('SELECT COUNT(*) FROM user_chart_drawings WHERE user_id=?', (user_id,)).fetchone()[0]
            if count >= max_rows:
                raise RuntimeError('CHART_DRAWINGS_ROW_LIMIT')
        next_revision = current_revision + 1
        payload = json.dumps(drawings, ensure_ascii=False, separators=(',', ':'))
        conn.execute(
            'INSERT INTO user_chart_drawings (user_id, code, timeframe, drawings_json, revision, updated_at) '
            'VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, code, timeframe) DO UPDATE SET '
            'drawings_json=excluded.drawings_json, revision=excluded.revision, updated_at=excluded.updated_at',
            (user_id, code, timeframe, payload, next_revision, updated_at),
        )
        conn.commit()
        return {'drawings': drawings, 'revision': next_revision, 'updatedAt': updated_at}
    except Exception:
        conn.rollback()
        raise


def load_daily_prices(conn, code):
    """daily_prices에서 종목의 오름차순 OHLC를 꺼내 kiwoom_market.fetch_daily_ohlc()와
    동일한 행 형식({date, open, high, low, close, volume})으로 반환.
    week52_scan.py/rescan_patterns.py가 공유(API 재호출 없이 이 DB만 읽는 스크립트들)."""
    rows = conn.execute(
        'SELECT date, open, high, low, close, volume FROM daily_prices WHERE code=? ORDER BY date',
        (code,),
    ).fetchall()
    return [
        {'date': r[0], 'open': r[1], 'high': r[2], 'low': r[3], 'close': r[4], 'volume': r[5]}
        for r in rows
    ]


def latest_date(conn, table, code):
    """table(daily_prices 또는 investor_flow_daily)에서 종목의 가장 최근 저장 날짜.
    daily_scan.py가 '오늘자 데이터가 이미 있으면 API 재호출 스킵'을 판단하는 데 씀.
    table은 호출부 코드에 박힌 리터럴만 받는다(사용자 입력 아님) - f-string 조립이라도 안전."""
    assert table in ('daily_prices', 'investor_flow_daily')
    row = conn.execute('SELECT MAX(date) FROM %s WHERE code=?' % table, (code,)).fetchone()
    return row[0] if row else None


def load_investor_flow_daily(conn, code, limit=None):
    """investor_flow_daily에서 종목의 내림차순(최신일 우선) 행을
    kiwoom_market.fetch_foreign_inst_daily()와 동일한 형식({date, close, change_pct,
    ind_net, foreign_net, inst_net})으로 반환. limit은 조회 창만 제한하며 저장 이력은 보존한다."""
    query = (
        'SELECT date, close, change_pct, ind_net, foreign_net, inst_net FROM investor_flow_daily '
        'WHERE code=? ORDER BY date DESC')
    params = (code,)
    if limit is not None:
        if int(limit) < 1:
            raise ValueError('flow window must be positive')
        query += ' LIMIT ?'
        params += (int(limit),)
    rows = conn.execute(query, params).fetchall()
    return [
        {'date': r[0], 'close': r[1], 'change_pct': r[2], 'ind_net': r[3], 'foreign_net': r[4], 'inst_net': r[5]}
        for r in rows
    ]


def upsert_investor_flow_daily(conn, code, flow_rows):
    """KIS 확정 개인 수급을 포함한 종목별 일별 수급을 영속 저장한다.
    개인 데이터가 아직 잠정치로 None이면 기존에 저장된 확정치를 덮어쓰지 않는다."""
    if not flow_rows:
        return
    conn.executemany(
        'INSERT INTO investor_flow_daily (code, date, close, change_pct, ind_net, foreign_net, inst_net) '
        'VALUES (?, ?, ?, ?, ?, ?, ?) '
        'ON CONFLICT(code, date) DO UPDATE SET close=excluded.close, change_pct=excluded.change_pct, '
        'ind_net=COALESCE(excluded.ind_net, investor_flow_daily.ind_net), '
        'foreign_net=excluded.foreign_net, inst_net=excluded.inst_net',
        [(code, r['date'], r['close'], r['change_pct'], r.get('ind_net'), r['foreign_net'], r['inst_net'])
         for r in flow_rows],
    )


def set_future_contract(conn, symbol, contract_code):
    """월물 교체 시 이전 월물 일봉을 보이지 않게 한다."""
    conn.execute('CREATE TABLE IF NOT EXISTS future_contracts ('
                 'symbol TEXT PRIMARY KEY, contract_code TEXT NOT NULL)')
    previous = conn.execute('SELECT contract_code FROM future_contracts WHERE symbol=?', (symbol,)).fetchone()
    if previous and previous[0] != contract_code:
        conn.execute('DELETE FROM future_chart WHERE symbol=?', (symbol,))
    conn.execute('INSERT INTO future_contracts (symbol, contract_code) VALUES (?, ?) '
                 'ON CONFLICT(symbol) DO UPDATE SET contract_code=excluded.contract_code',
                 (symbol, contract_code))
    conn.commit()


def load_future_contract(conn, symbol):
    try:
        row = conn.execute('SELECT contract_code FROM future_contracts WHERE symbol=?', (symbol,)).fetchone()
    except Exception:
        return None
    return row[0] if row else None


def upsert_future_price(conn, symbol, name, price, change, change_rate, high, low, updated_at, oi=None, oi_change=None,
                        source_at=None, source_status=None):
    """oi/oi_change(미결제약정/증감)는 KIS 소스(야간선물)만 제공 - 없는 심볼은 None 그대로 저장.
    source_at은 공급자가 준 시세 기준 시각, source_status는 공급자 장 상태(없으면 None). updated_at(서버 수신 시각)과 섞지 않는다."""
    conn.execute(
        'INSERT INTO future_prices (symbol, name, price, change, change_rate, high, low, updated_at, oi, oi_change, '
        'source_at, source_status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) '
        'ON CONFLICT(symbol) DO UPDATE SET '
        'name=excluded.name, price=excluded.price, change=excluded.change, '
        'change_rate=excluded.change_rate, high=excluded.high, low=excluded.low, '
        'updated_at=excluded.updated_at, oi=excluded.oi, oi_change=excluded.oi_change, '
        'source_at=excluded.source_at, source_status=excluded.source_status',
        (symbol, name, price, change, change_rate, high, low, updated_at, oi, oi_change, source_at, source_status),
    )
    conn.commit()


def upsert_future_orderbook(conn, symbol, ask_price, bid_price, ask_qty, bid_qty, updated_at):
    """KIS WebSocket 선물/옵션 1단계 호가를 저장한다.

    가격 틱과 호가 틱은 서로 다른 TR로 도착하므로, 호가만 갱신할 때 가격·등락
    데이터가 지워지지 않도록 별도 UPDATE를 사용한다.
    """
    cursor = conn.execute(
        'UPDATE future_prices SET ask_price=?, bid_price=?, ask_qty=?, bid_qty=?, updated_at=? WHERE symbol=?',
        (ask_price, bid_price, ask_qty, bid_qty, updated_at, symbol),
    )
    if cursor.rowcount == 0:
        conn.execute(
            'INSERT INTO future_prices '
            '(symbol, name, ask_price, bid_price, ask_qty, bid_qty, updated_at) '
            'VALUES (?, ?, ?, ?, ?, ?, ?)',
            (symbol, symbol, ask_price, bid_price, ask_qty, bid_qty, updated_at),
        )
    conn.commit()


def upsert_future_chart_rows(conn, symbol, rows):
    """rows: [{date, open, high, low, close}, ...]. 중복 INSERT는 PRIMARY KEY(symbol,date) UPSERT로 방지."""
    def normalize_date(value):
        return str(value or '').replace('-', '')[:8]

    conn.executemany(
        'INSERT INTO future_chart (symbol, date, open, high, low, close) VALUES (?, ?, ?, ?, ?, ?) '
        'ON CONFLICT(symbol, date) DO UPDATE SET '
        'open=excluded.open, high=excluded.high, low=excluded.low, close=excluded.close',
        [(symbol, normalize_date(r['date']), r['open'], r['high'], r['low'], r['close']) for r in rows],
    )
    conn.commit()


def _canonical_future_chart_rows(rows):
    """구형 YYYY-MM-DD 행과 표준 YYYYMMDD 행이 섞인 기간을 정렬·중복 제거한다."""
    by_date = {}
    for row in rows:
        date = str(row[0] or '').replace('-', '')[:8]
        if len(date) != 8 or not date.isdigit():
            continue
        item = {'date': date, 'open': row[1], 'high': row[2], 'low': row[3], 'close': row[4]}
        if date not in by_date or str(row[0]) == date:
            by_date[date] = item
    return [by_date[key] for key in sorted(by_date)]


def load_future_chart(conn, symbol, limit_days=90):
    rows = conn.execute(
        'SELECT date, open, high, low, close FROM future_chart WHERE symbol=?',
        (symbol,),
    ).fetchall()
    return _canonical_future_chart_rows(rows)[-limit_days:]


def load_future_chart_since(conn, symbol, since_date):
    """since_date: 'YYYYMMDD'. date >= since_date인 행만 - 위 load_future_chart의 limit_days는
    row 개수 제한이라 거래일 밀도가 다른 심볼끼리(채권은 주5일, BTC는 주7일) 'N일치' 의미가
    달라지는 문제가 있었음(예: 국고채 벤치마크가 20개월, 미국채는 13개월로 들쭉날쭉 - 2026-07-18
    사용자 지적으로 발견) - main.py의 /futures/avg가 심볼과 무관하게 정확히 같은 달력 기간을
    비교하고 싶을 때 이 함수를 쓴다."""
    rows = conn.execute(
        'SELECT date, open, high, low, close FROM future_chart WHERE symbol=?',
        (symbol,),
    ).fetchall()
    return [row for row in _canonical_future_chart_rows(rows) if row['date'] >= since_date]


def upsert_future_chart_minute_rows(conn, symbol, rows):
    """rows: [{ts, open, high, low, close}, ...], ts는 UTC epoch초(정수)."""
    conn.executemany(
        'INSERT INTO future_chart_minute (symbol, ts, open, high, low, close) VALUES (?, ?, ?, ?, ?, ?) '
        'ON CONFLICT(symbol, ts) DO UPDATE SET '
        'open=excluded.open, high=excluded.high, low=excluded.low, close=excluded.close',
        [(symbol, r['ts'], r['open'], r['high'], r['low'], r['close']) for r in rows],
    )
    conn.commit()


def load_future_chart_minute(conn, symbol, limit_bars=1500):
    """최근 limit_bars개 1분봉(대략 최근 3~4거래일치, 하루 정규장 기준 약 390개)."""
    rows = conn.execute(
        'SELECT ts, open, high, low, close FROM future_chart_minute WHERE symbol=? ORDER BY ts DESC LIMIT ?',
        (symbol, limit_bars),
    ).fetchall()
    rows.reverse()
    return [{'ts': r[0], 'open': r[1], 'high': r[2], 'low': r[3], 'close': r[4]} for r in rows]


def load_all_future_prices(conn):
    rows = conn.execute(
        'SELECT symbol, name, price, change, change_rate, high, low, updated_at, oi, oi_change, '
        'ask_price, bid_price, ask_qty, bid_qty, source_at, source_status FROM future_prices'
    ).fetchall()
    return [
        {'symbol': r[0], 'name': r[1], 'price': r[2], 'change': r[3], 'change_rate': r[4],
         'high': r[5], 'low': r[6], 'updated_at': r[7], 'oi': r[8], 'oi_change': r[9],
         'ask_price': r[10], 'bid_price': r[11], 'ask_qty': r[12], 'bid_qty': r[13], 'source_at': r[14],
         'source_status': r[15]}
        for r in rows
    ]


def upsert_option_flow(conn, side, volume, oi, oi_change, updated_at):
    conn.execute(
        'INSERT INTO option_flow (side, volume, oi, oi_change, updated_at) VALUES (?, ?, ?, ?, ?) '
        'ON CONFLICT(side) DO UPDATE SET '
        'volume=excluded.volume, oi=excluded.oi, oi_change=excluded.oi_change, updated_at=excluded.updated_at',
        (side, volume, oi, oi_change, updated_at),
    )
    conn.commit()


def load_option_flow(conn):
    rows = conn.execute('SELECT side, volume, oi, oi_change, updated_at FROM option_flow').fetchall()
    return [
        {'side': r[0], 'volume': r[1], 'oi': r[2], 'oi_change': r[3], 'updated_at': r[4]}
        for r in rows
    ]


def replace_option_flow_strikes(conn, rows):
    """최근월물 행사가별 옵션 수급 스냅샷을 교체한다.

    API가 최근월물 전체를 매번 내려주므로 이전 만기 행사가가 섞이지 않도록
    기존 상세 행을 한 번에 지운 뒤 새 스냅샷을 넣는다. 합계 option_flow 행은
    별도로 유지해 기존 카드·AI 해설과의 호환성을 보장한다.
    """
    conn.execute('DELETE FROM option_flow_strike')
    if rows:
        conn.executemany(
            'INSERT INTO option_flow_strike (side, strike, volume, oi, oi_change, updated_at) '
            'VALUES (?, ?, ?, ?, ?, ?)',
            rows,
        )
    conn.commit()


def load_option_flow_strikes(conn):
    rows = conn.execute(
        'SELECT side, strike, volume, oi, oi_change, updated_at '
        'FROM option_flow_strike ORDER BY strike'
    ).fetchall()
    return [
        {'side': r[0], 'strike': r[1], 'volume': r[2], 'oi': r[3], 'oi_change': r[4], 'updated_at': r[5]}
        for r in rows
    ]


def upsert_kis_flow_cache(conn, code, target_days, rows, updated_at):
    """kiwoom_market._daily_rows_from_kis_with_fallback_cache()가 KIS 성공 시 저장.
    rows는 json.dumps로 그대로 직렬화(dict/list라 별도 컬럼화 불필요)."""
    import json
    conn.execute(
        'INSERT INTO kis_flow_cache (code, target_days, updated_at, rows_json) VALUES (?, ?, ?, ?) '
        'ON CONFLICT(code, target_days) DO UPDATE SET '
        'updated_at=excluded.updated_at, rows_json=excluded.rows_json',
        (code, target_days, updated_at, json.dumps(rows, ensure_ascii=False)),
    )
    conn.commit()


def load_kis_flow_cache(conn, code, target_days):
    """(rows, updated_at) 튜플 또는 저장된 게 없으면 (None, None)."""
    import json
    row = conn.execute(
        'SELECT rows_json, updated_at FROM kis_flow_cache WHERE code=? AND target_days=?',
        (code, target_days),
    ).fetchone()
    if not row:
        return None, None
    return json.loads(row[0]), row[1]


def upsert_invest_opinion(conn, code, summary, updated_at):
    """invest_opinion_scan.py(하루 1회 배치)가 종목 하나의 요약을 저장. 차트검색/전략검색이
    행마다 KIS를 라이브로 호출하지 않고 이 값을 그대로 재사용한다."""
    import json
    conn.execute(
        'INSERT INTO invest_opinions (code, updated_at, summary_json) VALUES (?, ?, ?) '
        'ON CONFLICT(code) DO UPDATE SET updated_at=excluded.updated_at, summary_json=excluded.summary_json',
        (code, updated_at, json.dumps(summary, ensure_ascii=False)),
    )
    conn.commit()


def load_invest_opinions(conn, codes=None):
    """{code: summary_dict} - codes를 주면 그 종목들만, 생략하면 저장된 전체를 반환한다."""
    import json
    if codes:
        placeholders = ','.join('?' for _ in codes)
        rows = conn.execute(
            'SELECT code, summary_json FROM invest_opinions WHERE code IN (%s)' % placeholders,
            list(codes),
        ).fetchall()
    else:
        rows = conn.execute('SELECT code, summary_json FROM invest_opinions').fetchall()
    result = {}
    for code, summary_json in rows:
        try:
            result[code] = json.loads(summary_json)
        except (TypeError, ValueError):
            continue
    return result


def upsert_investor_trend_rows(conn, market, rows):
    """market: 'KOSPI'/'KOSDAQ'. rows: [{date('YYYYMMDD'), ind, frgn, orgn, index(선택)}, ...], 금액 단위 억원.
    이미 확정된 과거일 값은 바뀌지 않지만 당일(장중) 행은 재조회 때마다 갱신돼야 하므로 UPSERT.
    index(업종지수 종가)가 없는 호출(네이버·키움 폴백 등)이 이미 저장된 지수 종가를 지우지 않게 COALESCE 한다."""
    from datetime import datetime, timezone
    now_iso = datetime.now(timezone.utc).isoformat()
    _ensure_column(conn, 'investor_trend_daily', 'index_close', 'REAL')  # 마이그레이션 전 DB 에도 안전하게(이미 있으면 아무 일도 안 함)
    conn.executemany(
        'INSERT INTO investor_trend_daily (market, date, ind_amt, frgn_amt, orgn_amt, updated_at, index_close) '
        'VALUES (?, ?, ?, ?, ?, ?, ?) '
        'ON CONFLICT(market, date) DO UPDATE SET '
        'ind_amt=excluded.ind_amt, frgn_amt=excluded.frgn_amt, orgn_amt=excluded.orgn_amt, '
        'updated_at=excluded.updated_at, index_close=COALESCE(excluded.index_close, investor_trend_daily.index_close)',
        [(market, r['date'], r['ind'], r['frgn'], r['orgn'], now_iso, r.get('index')) for r in rows],
    )
    conn.commit()


def delete_investor_trend_non_trading(conn, market, first_date, last_date, trading_dates):
    """first_date~last_date(YYYYMMDD) 사이에서 trading_dates(거래소가 실제로 돌려준 거래일)에 없는 날짜의 행을 지운다.
    예전 날짜별 백필이 주말·휴장일에 주간 합계 같은 값을 잘못 저장한 행(2026-10-12 운영 코스닥에서 주말 8행 확인)을 바로잡는다.
    거래일 목록은 KIS 가 한 번에 준 약 300영업일이므로 그 구간 안의 비거래일만 지우고, 구간 밖은 건드리지 않는다. 지운 날짜 목록을 돌려준다."""
    trading = set(trading_dates)
    rows = conn.execute('SELECT date FROM investor_trend_daily WHERE market=? AND date>=? AND date<=?',
                        (market, first_date, last_date)).fetchall()
    stale = sorted(r[0] for r in rows if r[0] not in trading)
    if stale:
        conn.executemany('DELETE FROM investor_trend_daily WHERE market=? AND date=?', [(market, d) for d in stale])
        conn.commit()
    return stale


def load_investor_trend_daily(conn, market, limit_days=140):
    """market 하나의 오름차순(날짜순) 최근 limit_days개 - investor_trend.py의 주/월 집계가
    이 위에서 돈다. index_close 는 2026-10-12 에 덧붙은 값이라 없으면 None."""
    # index_close 컬럼은 create_schema 가 한 번 돌아야 생긴다. 아직 마이그레이션 전인 DB(배포 직후 다른 프로세스 등)도 읽을 수 있게 NULL 로 대신한다.
    has_index = 'index_close' in [c[1] for c in conn.execute('PRAGMA table_info(investor_trend_daily)')]
    rows = conn.execute(
        'SELECT date, ind_amt, frgn_amt, orgn_amt, updated_at, %s FROM investor_trend_daily '
        'WHERE market=? ORDER BY date DESC LIMIT ?' % ('index_close' if has_index else 'NULL'),
        (market, limit_days),
    ).fetchall()
    rows.reverse()
    return [
        {'date': r[0], 'ind': r[1], 'frgn': r[2], 'orgn': r[3], 'updated_at': r[4], 'index': r[5]}
        for r in rows
    ]


def upsert_volume_profile_daily(conn, code, trade_date, bins):
    """bins: [{price, volume}, ...] - 그날의 최신 누적 스냅샷으로 덮어쓴다(더하지 않음,
    pbar-tratio 응답 자체가 이미 그 시점까지의 누적치라서 - 스키마 주석 참고)."""
    from datetime import datetime, timezone
    now_iso = datetime.now(timezone.utc).isoformat()
    if not bins:
        return
    conn.executemany(
        'INSERT INTO volume_profile_daily (code, trade_date, price, volume, updated_at) '
        'VALUES (?, ?, ?, ?, ?) '
        'ON CONFLICT(code, trade_date, price) DO UPDATE SET '
        'volume=excluded.volume, updated_at=excluded.updated_at',
        [(code, trade_date, b['price'], b['volume'], now_iso) for b in bins],
    )
    conn.commit()


def load_volume_profile_days(conn, code, days, exclude_date=None):
    """code에 저장된 거래일 중 최신순 최대 days개(exclude_date가 있으면 그 날짜는 제외 -
    보통 오늘 날짜를 넘겨 호출부의 실시간 응답과 이중 반영되지 않게 한다)를 골라 가격별로
    거래량을 합산해 반환한다. 반환값: [{price, volume}, ...], 실제 반영된 거래일 수는
    len(dates)로 호출부에서 따로 알 수 있게 (rows, date_count) 튜플로 준다."""
    if exclude_date:
        date_rows = conn.execute(
            'SELECT DISTINCT trade_date FROM volume_profile_daily WHERE code=? AND trade_date<>? '
            'ORDER BY trade_date DESC LIMIT ?',
            (code, exclude_date, days),
        ).fetchall()
    else:
        date_rows = conn.execute(
            'SELECT DISTINCT trade_date FROM volume_profile_daily WHERE code=? ORDER BY trade_date DESC LIMIT ?',
            (code, days),
        ).fetchall()
    dates = [r[0] for r in date_rows]
    if not dates:
        return [], 0
    placeholders = ','.join('?' * len(dates))
    rows = conn.execute(
        'SELECT price, SUM(volume) FROM volume_profile_daily WHERE code=? AND trade_date IN (%s) '
        'GROUP BY price' % placeholders,
        [code] + dates,
    ).fetchall()
    return [{'price': r[0], 'volume': r[1]} for r in rows], len(dates)


def prune_volume_profile_daily(conn, cutoff_date):
    """cutoff_date('YYYY-MM-DD')보다 이전인 행을 지운다 - 배치 없이 조회할 때마다 쌓이기만
    하는 걸 막는 정리용(main.py가 주기적으로 호출)."""
    conn.execute('DELETE FROM volume_profile_daily WHERE trade_date<?', (cutoff_date,))
    conn.commit()


def list_volume_profile_codes(conn, since_date):
    """since_date('YYYY-MM-DD') 이후 volume_profile_daily에 저장된 적 있는 종목코드, 최근 저장일 순.
    volume_profile_collector.py가 "최근 조회·수집된 종목"을 매일 수집 대상에 넣을 때 쓴다."""
    rows = conn.execute(
        'SELECT code, MAX(trade_date) AS last_date FROM volume_profile_daily WHERE trade_date>=? '
        'GROUP BY code ORDER BY last_date DESC, code',
        (since_date,),
    ).fetchall()
    return [r[0] for r in rows]


if __name__ == '__main__':
    conn = get_conn()
    create_schema(conn)
    conn.close()
    print('스키마 생성/확인 완료: %s' % DB_FILE)
