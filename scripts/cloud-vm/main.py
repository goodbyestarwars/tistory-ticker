# -*- coding: utf-8 -*-
"""KIS/키움 조회 전용 REST API 서버.
실행: uvicorn main:app --host 0.0.0.0 --port 8080
필수 환경변수: API_TOKEN(이 서버 자체 인증용, 아무 문자열이나 직접 정해서 사용)
종목판 기본 소스: KIS_APPKEY, KIS_APPSECRET. MARKET_BOARD_SOURCE=kiwoom으로 기존 경로 롤백 가능.
야간선물 웹소켓 사용하려면 `pip install websockets` 필요.
"""

import asyncio
import anyio.to_thread
import gzip as gzip_lib
import hmac
import json
import logging
import os
import re
import secrets
import threading
import time
import urllib.parse
import urllib.request
from collections import OrderedDict, deque
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone

from fastapi import FastAPI, Header, HTTPException, Path, Query, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse, RedirectResponse, Response

import access_policy
import access_trial
import owner_alerts
import discussion_intro
import site_colors
import guestbook_backup
import legacy_gas
import autotrader_control
import account_lock
import bond_yield
import commodity_kis
import fx_koreaexim
import btc_futures
import dart_client
import db_schema
import pattern_detect
import domestic_futures
import domestic_market_indicators
import domestic_news
import domestic_quotes
import earnings_calendar
import finnhub_realtime
import foreign_flow_compute
import investor_daily
import foreign_futures
import home_session_chart
import market_temp
import market_temp_extras
import morning_briefing
import ai_comments
import naver_news
import news_aggregator
import news_window
import news_momentum
import news_keyword_history
import invest_opinion
import research_reports
import broker_news
import fundamentals
import stock_dilution
import stock_disclosures
import stock_ownership
import investor_flow
import investor_trend
import kis_client
import kiwoom_client
import kiwoom_market
import market_rank
import market_board
import chart_drawings
import option_flow
import option_window
import order_book
import kma_weather
import public_data
import binance_flow
import volume_surge_live
import gap_shadow
import volume_dip_shadow
import bar_reclaim_shadow
import supply_return_shadow
import quiet_turn_shadow
import volume_accumulation
import hour_candidates
import hour_validation
import circuit_breaker
import kis_ws_hub
import kiwoom_ws_hub
import kiwoom_9pay_live
import load_probe
import market_clock
import market_atlas_quotes
import market_atlas_rs
import index_daily_history
import realtime_quotes
import toss_ws_hub
import theme_flow
import theme_rotation_scan
import evening_track
import money_picks
import volume_profile_collector
import scan_forward
import schedule_health
import sector_cards
import industry_classification
import industry_compare
import swing_model
import us_analysis
import us_etf_holdings
import alpaca_options
import us_stocks
import broker_quotes
import weekly_analysis
import weekly_report
import watchlist
from google_auth import BrowserLoginBridge, GoogleAuthError, GoogleAuthService
from naver_auth import NaverAuthService

import log_setup
log_setup.configure('kiwoom-api')

try:
    import night_futures_ws
except ImportError:
    # websockets 패키지가 VM에 아직 설치되지 않았을 수 있음(신규 의존성) - 이 기능만
    # 건너뛰고 나머지 API(키움 시세/수급 등, 이미 서비스 중인 것들)는 정상 동작해야 하므로
    # 임포트 실패로 서버 전체가 죽지 않도록 방어.
    night_futures_ws = None

# 2026-11-07 모의진단: Swagger/OpenAPI는 운영 경로 지도를 공개하므로 기본 비활성.
# 개발 중 필요하면 환경변수 ENABLE_API_DOCS=1로만 켠다.
_API_DOCS_ON = os.environ.get('ENABLE_API_DOCS') == '1'
app = FastAPI(
    title="kiwoom-readonly-api",
    docs_url='/docs' if _API_DOCS_ON else None,
    redoc_url='/redoc' if _API_DOCS_ON else None,
    openapi_url='/openapi.json' if _API_DOCS_ON else None,
)

# 2026-08-21 코드 감사: /quote, /order-book, /investor-flow 등 다수 동기(def) 라우트가
# 최대 15초 블로킹되는 외부 API 호출(urllib)을 한다. anyio 기본 스레드풀(기본 40 토큰)을
# 전용 격리 없이 공유하므로, 캐시 미스가 여러 종목에 겹치면 이 슬로우 콜들이 스레드풀
# 슬롯을 오래 점유해 /health나 WebSocket 수립처럼 빨라야 할 요청까지 큐잉될 수 있다.
# 여유 있게 상향(비동기 startup 핸들러 안에서만 현재 이벤트 루프의 limiter를 얻을 수 있음).
_THREAD_POOL_TOTAL_TOKENS = 100


@app.on_event('startup')
async def _tune_thread_pool():
    limiter = anyio.to_thread.current_default_thread_limiter()
    limiter.total_tokens = _THREAD_POOL_TOTAL_TOKENS


@app.on_event('startup')
def _start_futures_collectors():
    """야간선물(KIS)/해외선물(네이버) 백그라운드 수집기 - 프로세스 안에서 스레드로 상시 구동.
    KIS_APPKEY/APPSECRET이 없거나 websockets 미설치면 야간선물만 건너뛰고(나머지 API는
    정상 동작), 로그만 남긴다."""
    conn = db_schema.get_conn()
    db_schema.create_schema(conn)
    if db_schema.load_sector_cards_config(conn) is None:
        seeded = sector_cards.load_static_sector_map()
        db_schema.save_sector_cards_config(
            conn,
            seeded,
            datetime.now(timezone.utc).isoformat(),
        )
        logging.getLogger('main').info('seeded sector card configuration from data/sectors-v3.js')
    conn.close()

    # 국내 뉴스 캐시 인덱스는 최초 생성 때 쓰기 락을 잡으므로 요청 경로가 아니라
    # 여기서 만든다(2026-08-30 /domestic-news 6~13초 문제).
    try:
        domestic_news.ensure_schema()
    except Exception:
        logging.getLogger('main').exception('domestic_news schema/index preparation failed')

    foreign_futures.start_background()
    domestic_futures.start_background()
    btc_futures.start_background()
    bond_yield.start_background()
    alpaca_options.start_background()
    # 한국수출입은행 일별 고시환율(KOREAEXIM_API_KEY가 있을 때만 수집, 요청 경로는 외부 호출 없음). docs/FX_KOREAEXIM.md
    fx_koreaexim.start_background()

    # 경제 종합뉴스 영문 헤드라인 한글 번역 프리워밍 - 무료 번역 엔드포인트가 429를
    # 낼 때 콜드 캐시 방문자가 영어 제목을 보던 문제를 완화한다(SQLite에 영구 저장).
    news_aggregator.start_translation_prewarmer(
        alpha_api_key=os.environ.get('ALPHA_VANTAGE_API_KEY', '').strip(),
        finnhub_api_key=os.environ.get('FINNHUB_API_KEY', '').strip(),
    )

    # 홈 종목판(/market-board) KIS 순위 지연(3~4초)을 방문자가 매번 맞지 않도록,
    # 트래픽이 있는 동안에만 백그라운드로 캐시를 미리 데운다.
    _start_market_board_warmer()

    # 홈 경제뉴스(/domestic-news)도 캐시 미스마다 외부 API 3~4곳을 요청 안에서 동기
    # 호출해 7~14초가 걸렸다. 같은 트래픽 구동형 패턴으로 방문자가 미스를 맞지 않게 한다.
    _start_domestic_news_warmer()

    # 증시온도는 방문자마다 달라지지 않는 시장 전체 지표라 요청 경로에서 계산하지 않는다.
    # 백그라운드로 미리 계산해 두고 /market-temp는 읽기만 한다.
    market_temp.start_background(db_schema.get_conn, WEEK52_CACHE_FILE,
                                 lambda: public_data.fetch_kofia_market(30),
                                 scan_loader=load_daily_scan_cache_cached)

    # 시장 브리핑(국내 거래일 07:00 확정 스냅샷). 별도 타이머 없이 이 프로세스의 가벼운 스레드가 점검한다.
    morning_briefing.start_background(db_schema.get_conn)

    # 2026-10-24: Groq 생성 코멘트는 사용자 요청으로 영구 비활성화.
    # 과거 데이터 조회 엔드포인트는 호환성을 위해 유지하되 백그라운드 Groq 호출은 없음.

    # 코스피/코스닥 현물 지표도 같은 이유로 요청 경로에서 만들지 않는다
    # (캐시 미스 때 방문자가 8.5초를 물던 구조 - 2026-09-01 사용자 리포트).
    _start_domestic_market_indicators_refresher()

    kis_appkey = os.environ.get('KIS_APPKEY')
    kis_appsecret = os.environ.get('KIS_APPSECRET')
    kiwoom_appkey = os.environ.get('KIWOOM_APPKEY')
    kiwoom_secretkey = os.environ.get('KIWOOM_SECRETKEY')
    # investor_trend은 "오늘" 값을 키움(ka10051) 1순위, 과거 이력은 KIS 1순위로 쓰고
    # 둘 다 없으면 네이버로 자동 폴백한다(investor_trend.py 상단 독스트링 참고) - 그래서 위
    # 야간선물/옵션수급과 달리 "미설정 시 건너뜀"이 아니라 항상 시작한다.
    investor_trend.start_background(kis_appkey, kis_appsecret, kiwoom_appkey, kiwoom_secretkey)

    # 2026-09-14: KIS 실시간 WebSocket은 프로세스 전체가 세션 하나를 같이 쓴다(kis_ws_hub.py).
    # 야간선물·주간선물·옵션 수집기와 /ws/quotes 중계는 모두 이 허브에 구독만 한다 - 각자
    # 세션을 열던 구조에서 같은 앱키끼리 충돌해 브라우저 실시간 체결이 0건이었다.
    if kis_appkey and kis_appsecret:
        try:
            kis_ws_hub.start(kis_appkey, kis_appsecret)
        except Exception:
            logging.getLogger('main').exception('KIS 공유 WebSocket 허브 시작 실패')

    # 2026-09-14: 국내 주요종목 "오늘 돈이 몰린 섹터"는 손으로 만든 섹터가 아니라 키움 테마
    # (ka90001/ka90002)로 계산한다. 3분 백그라운드 - 요청 경로에서 키움을 부르지 않는다.
    theme_flow.start_background(kiwoom_appkey, kiwoom_secretkey)

    # 2026-09-15 작업지시서: 바이낸스 국내주식 토큰(SAMSUNGUSDT·SKHYNIXUSDT) 참고 시세.
    # 국내 장이 닫힌 시간 5분·장중 30분 주기의 가벼운 스레드 하나(별도 프로세스 없음, binance_flow.py).
    try:
        binance_flow.start_background()
    except Exception:
        logging.getLogger('main').exception('바이낸스 참고 시세 수집 시작 실패')

    # 2026-10-06 사용자 지적("스캔 시점에는 스캐너가 의미가 없어, 사전포착이야"): 거래량 돌파 탭을 09:05 1회
    # 스냅샷에서 장중 30초 연속 감시로 바꾼다. 거래량 순위 4건/30초, FastAPI 안의 스레드 하나(volume_surge_live.py).
    try:
        volume_surge_live.set_daily_loader(lambda: ((load_daily_scan_cache_cached() or {}).get('patternScan') or {}).get('patterns', {}).get('accumulationBar') or [])
        volume_surge_live.start_background(kis_appkey, kis_appsecret)
    except Exception:
        logging.getLogger('main').exception('거래량 사전포착 시작 실패')

    # Read-only research observer; opt in on VM only. Uses the existing Kiwoom
    # hub and KIS rank samples, never imports account or order modules.
    try:
        kiwoom_9pay_live.start_background(kiwoom_appkey, kiwoom_secretkey)
    except Exception:
        logging.getLogger('main').exception('9Pay 장중 연구 관찰기 시작 실패')

    # 2026-09-15 작업지시서: 메인페이지 VI·사이드카 배지. 서버 한 곳에서만 20초마다 조회(정규장·애프터마켓만),
    # 방문자 브라우저는 /api/circuit-breaker 캐시만 읽는다(circuit_breaker.py).
    try:
        hour_validation.prepare_store()
    except Exception:
        logging.getLogger('main').exception('1시간 방향 검증 기록 초기화 실패')
    try:
        circuit_breaker.start_background(kis_appkey, kis_appsecret,
            on_tick=lambda: hour_validation.run_due(kis_appkey, kis_appsecret))
    except Exception:
        logging.getLogger('main').exception('VI 배지 조회 시작 실패')
    # 2026-10-15 사용자 승인: 시장 전체 사이드카·서킷브레이커는 한국거래소 KIND 시장조치 공시를 30초마다 확인한다(market_halt_kind.py, 거래일 08:50~16:10).
    # 2026-10-15: KIND는 운영 VM(GCP) IP를 403으로 막아 기본 사용하지 않는다(MARKET_HALT_KIND=1일 때만). 대신 기존 KIS 공유 WebSocket 허브에
    # 장운영정보(H0STMKO0)를 구독한다(market_halt_kis.py) - 두 경로가 같은 화면 상태를 덮어쓰지 않게 하나만 시작한다.
    try:
        if os.environ.get('MARKET_HALT_KIND') == '1':
            import market_halt_kind
            market_halt_kind.start_background()
        else:
            import market_halt_kis
            market_halt_kis.start_background(kis_appkey, kis_appsecret)
        import vi_kis
        vi_kis.start_background(kis_appkey, kis_appsecret)
    except Exception:
        logging.getLogger('main').exception('시장조치 수신 시작 실패')

    # 2026-09-15 사용자 결정: 매물대를 나중에 실제 체결가 기준으로 옮길 수 있게, KRX 거래일 장 마감 뒤
    # (18:10~20:00) 하루 한 번 상위·최근 조회 종목의 당일 매물대를 volume_profile_daily에 쌓는다.
    try:
        volume_profile_collector.start_background(kis_appkey, kis_appsecret, _volume_profile_board_codes)
    except Exception:
        logging.getLogger('main').exception('매물대 실제 체결가 수집 시작 실패')

    if night_futures_ws is None:
        logging.getLogger('main').warning('websockets 미설치 - 야간선물 수집 건너뜀(pip install websockets 필요)')
    elif kis_appkey and kis_appsecret:
        night_futures_ws.start_background(kis_appkey, kis_appsecret)
    else:
        logging.getLogger('main').warning('KIS_APPKEY/APPSECRET 미설정 - 야간선물 수집 건너뜀')

    # 옵션 수급(콜/풋)도 야간선물과 같은 KIS 앱키를 쓴다 - 웹소켓이 아니라 REST 폴링이라
    # websockets 패키지 유무와는 무관.
    if kis_appkey and kis_appsecret:
        option_flow.start_background(kis_appkey, kis_appsecret)
    else:
        logging.getLogger('main').warning('KIS_APPKEY/APPSECRET 미설정 - 옵션 수급 수집 건너뜀')

    # 종목판 기본 소스는 KIS로 통일한다. MARKET_BOARD_SOURCE=kiwoom일 때만
    # 기존 키움 백그라운드 랭킹을 다시 활성화해 즉시 롤백할 수 있다.
    if _market_board_source() == 'kiwoom':
        if kiwoom_appkey and kiwoom_secretkey:
            market_rank.start_background(kiwoom_appkey, kiwoom_secretkey)
        else:
            logging.getLogger('main').warning(
                'MARKET_BOARD_SOURCE=kiwoom인데 KIWOOM_APPKEY/KIWOOM_SECRETKEY가 없습니다.')
    elif not (kis_appkey and kis_appsecret):
        logging.getLogger('main').warning(
            'KIS_APPKEY/KIS_APPSECRET 미설정 - 종목판은 키움 폴백을 시도합니다.')
    else:
        logging.getLogger('main').info('실시간 종목판 기본 소스: KIS')

# 2026-07-13: GAS->VM 구간이 간헐적으로 통째로 막히는 원인 불명 현상 때문에, /investor-flow는
# GAS를 거치지 않고 방문자 브라우저(js/foreign-flow.js)가 이 VM을 직접 호출하도록 우회.
# 브라우저 직접 호출이라 X-API-Key를 넘길 수 없어 이 라우트만 인증 없이 열되(공개 시세
# 데이터라 민감정보 아님), CORS로 블로그 도메인에서만 정상 호출되게 제한한다.
# 로그인 쿠키를 함께 받고 관리자 쓰기까지 허용하는 목록이다. 실제로 운영하는 주소만 둔다.
ALLOWED_BROWSER_ORIGINS = [
    'https://ghlee.tistory.com',
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_BROWSER_ORIGINS,
    allow_methods=['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allow_headers=['*'],
    allow_credentials=True,
)

# 2026-07-31: 응답 gzip 압축. 이 서버의 응답은 전부 반복 구조의 JSON(일봉/분봉 배열)이라
# 압축률이 매우 높은데 그동안 무압축으로 내려가고 있었다 - 방문자 회선이 느릴 때 첫 로딩이
# 오래 걸리던 원인 중 하나(관심지수 리본이 /futures 전체를 받는 것까지 같이 개선된다).
# minimum_size 미만(작은 JSON·프리플라이트)은 그대로 두고, 웹소켓(/ws/quotes)은 대상이 아니다.
app.add_middleware(GZipMiddleware, minimum_size=500)

BATCH_CACHE_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'investor_flow_cache.json')
FUNDAMENTALS_CACHE_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fundamentals_cache.json')
DAILY_SCAN_CACHE_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'daily_scan_cache.json')
WEEK52_CACHE_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'week52_cache.json')
STRATEGY_SCAN_CACHE_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'strategy_scan_cache.json')
LATENCY_LOG_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'latency_monitor.log')

# /ohlc, /investor-flow 온디맨드 조회용 메모리 캐시(종목코드 -> (기록시각, 결과)).
# GAS가 이 두 엔드포인트를 호출할 때만 유독 응답이 느려서(타임아웃) 실패하는 현상이 있어
# 재조회는 즉시 응답하도록 방어 - 최초 1회는 여전히 키움 실시간 호출이 필요하다.
# 2026-08-03: 예전엔 개수 상한을 넘으면 cache.clear()로 통째로 비웠는데(무제한 증가 방지),
# 상한에 걸리는 순간 그동안 캐시로 흡수되던 요청이 한꺼번에 콜드패스(키움/KIS 실호출)로
# 몰려 지연 스파이크(thundering herd)를 유발할 수 있었다. OrderedDict 기반 LRU로 바꿔
# 상한 초과 시 가장 오래 전에 쓰인 항목 하나씩만 제거한다 - 나머지 캐시는 그대로 유지되어
# 스파이크 없이 서서히 교체된다.
_LIVE_CACHE_TTL = 300  # 5분
_LIVE_CACHE_MAX_ENTRIES = 500
# 2026-08-05 사용자 리포트: 실시간 시세 분봉 탭이 60초마다 재조회하도록 프론트를 고쳤는데도
# 화면이 최대 5분(_LIVE_CACHE_TTL)까지 그대로였다 - 이 캐시가 프론트 폴링 주기보다 훨씬
# 길어서 대부분의 재요청이 그냥 5분 전 캐시를 그대로 돌려받고 있었다. 분봉만 프론트 폴링
# 주기(60초)에 맞춰 짧게 둔다(다른 엔드포인트의 _LIVE_CACHE_TTL은 그대로 - 분봉만의 문제였음).
_OHLC_MINUTE_CACHE_TTL = 60
_ohlc_cache = OrderedDict()
_ohlc_minute_cache = OrderedDict()  # (code, tic_scope) -> (t, data)
_pbar_tratio_cache = OrderedDict()  # code -> (t, data)
_invest_opinion_cache = OrderedDict()  # code -> (t, data)
_research_reports_cache = OrderedDict()  # code -> (t, data), 공개 리포트 원문 메타데이터
_broker_targets_cache = OrderedDict()  # code -> (t, data), 뉴스 보도 기반 증권사별 목표가
_stock_disclosures_cache = OrderedDict()  # code -> (t, data), DART 종목별 최근 1년 공시
_stock_dilution_cache = OrderedDict()  # code -> (t, data), 미상환 전환사채·신주인수권부사채
_stock_cashflow_cache = OrderedDict()  # code -> (t, data), DART 현금흐름표
_industry_compare_cache = OrderedDict()  # (code, 재무 캐시 버전) -> (t, data)
_stock_ownership_cache = OrderedDict()  # code -> (t, data), DART 5%·임원 지분 보고
# ETF 구성종목(편입 비중)은 하루 중 자주 안 바뀌어서 다른 실시간성 캐시보다 길게 둔다.
_ETF_COMPONENTS_TTL = 10 * 60
_etf_components_cache = OrderedDict()  # code -> (t, data)
_investor_flow_cache_mem = OrderedDict()
_foreign_flow_cache_mem = OrderedDict()
_investor_daily_cache_mem = OrderedDict()
# fundamentals_cache.json 파싱 결과(파일 mtime/크기가 바뀔 때만 재파싱) - /fundamentals/{code}용.
_fundamentals_cache_mem = {}
_daily_scan_cache_mem = {}
_daily_scan_response_cache = {}
_daily_scan_response_lock = threading.Lock()
# 배치 스캔이 파일을 새로 쓴 걸 이 주기 안에 알아채고 사용자보다 먼저 데운다.
_DAILY_SCAN_WARM_INTERVAL_SEC = 30

# 사이드바 랭킹(거래대금/상한가/하한가). 2026-08-05부터 정상 상태에서는 market_rank.py의
# 백그라운드 폴러(market_rank.get_cached())가 요청을 전부 처리하고, 이 캐시는 서버 기동
# 직후(백그라운드가 아직 한 번도 못 채운 순간)에만 쓰는 온디맨드 폴백이다 - 그 좁은 창에서도
# 방문자가 몰리면 키움을 매번 호출하지 않도록 짧은 TTL을 그대로 유지한다.
_MARKET_RANK_TTL = 30
_MARKET_RANK_MAX_LIMIT = 20  # 사이드바 미리보기(5)보다 큰 값은 "더보기" 모달 전용
_market_rank_cache = {}  # limit -> {'t':.., 'data':..} - limit별로 따로 캐시(기동 직후 폴백 전용)
_MARKET_BOARD_TTL = 30
# WebSocket quote ticks use this opt-in path to refresh rankings quickly while
# keeping ordinary home summary requests on the 30-second shared cache.
_MARKET_BOARD_LIVE_TTL = 5
_market_board_cache = {}
_market_board_close_tried_at = 0.0
_us_nasdaq_cap_cache = {'t': 0.0, 'data': None}
_us_nasdaq_cap_lock = threading.Lock()
_sector_top20_cache = {}
_sector_top20_lock = threading.Lock()
_market_board_inflight = {}  # (market, limit) -> threading.Event
_market_board_inflight_lock = threading.Lock()
# KIS 순위 API가 3~4초 걸려서, 30초 캐시가 만료되는 순간의 첫 방문자가 매번 그 지연을
# 그대로 맞는다. 백그라운드로 캐시를 미리 데워 방문자는 항상 캐시 히트가 되게 한다
# (주기는 market_board.warm_interval - 최근 10분 방문이 있으면 더 자주). 조회/폴백 로직 중복을 피하려고 루프백 HTTP로
# 기존 엔드포인트 경로를 그대로 태운다(실패해도 온디맨드 경로가 그대로 동작 - 무해).
_MARKET_BOARD_WARM_ACTIVE_WINDOW_SEC = 600
_market_board_last_real_hit = 0.0
_market_board_warmer_started = False
# 2026-08-30: /domestic-news도 같은 이유로 워머를 붙인다. 이 엔드포인트는 캐시 미스마다
# DART·KIND·RSS·Finnhub/Alpha를 요청 안에서 동기 호출해서 히트 1.3초 / 미스 7~14초였다.
# 트래픽이 적으면 대부분의 방문자가 미스를 맞는 구조라 TTL 조정으로는 못 잡는다.
# 주기 45초는 이 경로가 쓰는 캐시 TTL 중 DART(60초)보다 짧아 DART·일반뉴스(5분)·뉴스
# DB(5분)는 항상 warm으로 유지된다. KIND만 TTL이 30초라 warm 사이에 만료될 수 있지만
# 그 몫은 약 1초라 방문자 체감에서 밀린다. 주기를 더 줄이면 1코어 VM 부하와 외부 API
# 호출량이 그만큼 늘어난다(현재 market-board 워머도 20초 주기로 돌고 있음).
_DOMESTIC_NEWS_WARM_INTERVAL_SEC = 45
_DOMESTIC_NEWS_WARM_ACTIVE_WINDOW_SEC = 180
# 일반뉴스 캐시(news_aggregator.GENERAL_NEWS_CACHE_TTL_SEC = 300)를 워머만 4분에 만료로
# 보고 미리 갱신한다 - 방문자(5분 기준)는 항상 warm. 반드시 300보다 작아야 의미가 있고,
# 너무 작으면 Alpha Vantage/Finnhub 무료 쿼터를 태운다.
_GENERAL_NEWS_WARM_AHEAD_TTL_SEC = 240
_domestic_news_last_real_hit = 0.0
_domestic_news_warmer_started = False
_KOFIA_MARKET_TTL = 30 * 60
_kofia_market_cache = {}
_DOMESTIC_MARKET_INDICATORS_TTL = 60
_domestic_market_indicators_cache = None
_domestic_market_indicators_refresher_started = False
# 2026-09-01: 여기 있던 _domestic_market_chart_cache(2026-08-23 온디맨드 분봉용 60초 캐시)는
# 제거했다. 차트 캐시는 domestic_market_indicators.fetch_chart 안에 인터벌별 TTL로
# 한 곳에만 둔다(day/week 5분, minute 1분).

# 캘린더의 Google Calendar 이벤트와 병합하는 자동 실적발표 피드 캐시.
# 2026-08-03: 다른 메모리 캐시와 달리 상한/정리 로직이 아예 없었다 - year(2000~2100)x
# month(1~12) 조합이 최대 1,212개로 사실상 무한 증가는 아니지만, 나머지 캐시와 동일한
# 방어 수준으로 맞춘다.
_earnings_calendar_cache = OrderedDict()
_EARNINGS_CALENDAR_TTL = 60
_EARNINGS_CALENDAR_MAX_ENTRIES = 200

# 호가창(js/order-book.js) - 프론트가 2초 간격으로 폴링하므로 서버 캐시는 그보다 짧게 걸어
# 같은 종목을 여러 탭/방문자가 동시에 보고 있어도 키움 호출은 한 번으로 묶는다.
_ORDER_BOOK_TTL = 1.5
_order_book_cache = OrderedDict()  # code -> {'t':.., 'data':..}

# /futures는 홈의 관심지수 리본(js/quick-indices.js, 20초 폴링 - 2026-07-27부터 홈에서만
# 렌더)·코스피 선물 페이지(30초 폴링)·GAS AI 해설(gas/ticker-proxy.gs가 서버사이드로 또 호출)이
# 같은 데이터를 각자 조회한다 - 방문자가 여러 명이면 같은 쿼리가 계속 겹쳐 DB를 반복해서
# 읽고 있었다(2026-07-31 "첫 로딩 30초" 신고).
# 2026-09-04: 10초 -> 30초. 수집기 세 개(foreign_futures / domestic_futures / btc_futures)가
# 전부 _REALTIME_POLL_SEC = 30으로 돌기 때문에, 30초보다 짧은 TTL은 **같은 숫자를 다시
# 만들기만 한다** - 신선도는 하나도 못 얻고 1.36MB(days=365 기준) 직렬화만 3배로 한다.
# 이 값이 화면에서 문제가 된 경로(같은 날 사용자 리포트): 캐시가 만료될 때마다 첫 요청이
# TTFB 2.6초를 뒤집어썼고, js/kospi-futures.js·js/overnight-market.js가 이 요청에 10초
# abort를 걸고 있어 휴대폰 회선에서 종종 그 문턱을 넘겼다. TTL을 수집 주기에 맞추면
# 미스 빈도가 1/3로 줄어든다. 아래 test/test_futures_response_cache.py가 이 관계
# (TTL >= 수집 주기)를 고정한다.
# USDKRW·KOSPI200_NIGHT는 라우트 안에서 한 번 더 보정하는데, 그 보정도 결국 30초 주기로
# 갱신되는 소스를 읽으므로 TTL을 늘려도 어긋나지 않는다.
_FUTURES_TTL = 30
_stored_futures_locks = tuple(threading.Lock() for _ in range(32))
_futures_cache = OrderedDict()  # (interval, days, symbols) -> {'t':.., 'raw':.., 'gzip':.., 'data':..}
_macro_refresh_lock = threading.Lock()
_macro_refresh_state = {'running': False, 'started_at': 0.0, 'checked_at': None,
                        'success': 0, 'failed': 0, 'error': False}
_MACRO_REFRESH_COOLDOWN = 300


def _run_macro_refresh():
    try:
        result = bond_yield.refresh_fred_all(bond_yield.MACRO_SYMBOLS)
        with _macro_refresh_lock:
            _macro_refresh_state.update(checked_at=datetime.now(timezone.utc).isoformat(),
                                        success=result['success'], failed=result['failed'],
                                        error=result['success'] == 0)
            _futures_cache.clear()
    except Exception:
        logging.getLogger('main').exception('manual macro refresh failed')
        with _macro_refresh_lock:
            _macro_refresh_state.update(checked_at=datetime.now(timezone.utc).isoformat(), error=True)
    finally:
        with _macro_refresh_lock:
            _macro_refresh_state['running'] = False


@app.put('/futures/refresh-macro')
def request_macro_refresh(request: Request):
    """Queue a bounded FRED check; visitors share one refresh per five minutes."""
    _check_rate_limit('macro_refresh', request, max_per_window=10)
    with _macro_refresh_lock:
        if not _macro_refresh_state['running'] and time.time() - _macro_refresh_state['started_at'] >= _MACRO_REFRESH_COOLDOWN:
            _macro_refresh_state.update(running=True, started_at=time.time(), error=False)
            threading.Thread(target=_run_macro_refresh, name='manual-macro-refresh', daemon=True).start()
        return {'success': True, 'data': dict(_macro_refresh_state)}


@app.get('/futures/refresh-macro')
def macro_refresh_status(request: Request):
    _check_rate_limit('macro_refresh_status', request, max_per_window=60)
    with _macro_refresh_lock:
        return {'success': True, 'data': dict(_macro_refresh_state)}
_MARKET_INDICATOR_SYMBOLS = {
    'KOSPI', 'KOSDAQ', 'NASDAQ_INDEX', 'SP500_INDEX', 'DOW_INDEX',
    'USDKRW', 'VIX', 'US10Y', 'US2Y', 'US30Y', 'KTB3Y', 'WTI', 'GOLD', 'BRENT',
    'US_CPI', 'US_CORE_CPI', 'US_CORE_PCE', 'US_PPI', 'US_PPI_FINAL_DEMAND', 'US_REAL_GDP_GROWTH',
    'US_NONFARM_PAYROLLS', 'US_UNEMPLOYMENT', 'US_JOB_OPENINGS', 'US_RETAIL_SALES',
    'US_CONSUMER_SENTIMENT',
}
_WEEKLY_REPORT_TTL = 15 * 60
_weekly_report_cache = {}
_WEEKLY_REPORT_SNAPSHOT_FILE = os.path.join(
    os.path.dirname(os.path.abspath(__file__)), 'weekly_report_cache.json'
)
_WEEKLY_REPORT_SNAPSHOT_VERSION = 12  # 뉴스 기간을 토 06시~월 06시 KST로 변경한 v11 스냅샷 재생성.
# swing_candidates() reason 문구 축약 - 둘 다 이 버전을 안 올리면 디스크 스냅샷이
# (week_end가 같은 주말 내내) 옛 내용을 계속 서빙해서 "반영이 안 됐다"고 보임(사용자 리포트).
_sector_cards_cache = None


def _load_weekly_report_snapshot(cache_key):
    """VM 재시작 뒤에도 이미 만든 주간 리포트를 즉시 반환한다.

    주간 리포트는 금요일 장 마감 기준으로 고정되므로 메모리 TTL보다 날짜 키가
    더 정확한 유효성 기준이다. 파일은 배포 대상이 아닌 VM 운영 캐시다.
    """
    try:
        with open(_WEEKLY_REPORT_SNAPSHOT_FILE, 'r', encoding='utf-8') as handle:
            snapshot = json.load(handle)
        if (snapshot.get('version') != _WEEKLY_REPORT_SNAPSHOT_VERSION
                or snapshot.get('week_end') != cache_key
                or not isinstance(snapshot.get('data'), dict)):
            return None
        return snapshot['data']
    except (OSError, ValueError, TypeError):
        return None


def _save_weekly_report_snapshot(cache_key, data):
    """주간 스냅샷을 원자적으로 저장해 반쯤 쓴 JSON을 남기지 않는다."""
    temporary = _WEEKLY_REPORT_SNAPSHOT_FILE + '.tmp.%s' % os.getpid()
    try:
        with open(temporary, 'w', encoding='utf-8') as handle:
            json.dump({
                'version': _WEEKLY_REPORT_SNAPSHOT_VERSION,
                'week_end': cache_key,
                'saved_at': datetime.now(timezone.utc).isoformat(),
                'data': data,
            }, handle, ensure_ascii=False)
        os.replace(temporary, _WEEKLY_REPORT_SNAPSHOT_FILE)
    except (OSError, TypeError, ValueError) as exc:
        logging.getLogger('main').warning('weekly report snapshot save failed: %s', type(exc).__name__)
        try:
            os.remove(temporary)
        except OSError:
            pass


def _weekly_series_for_movers(domestic_board, us_board, start, end):
    """2026-10-18: '이번 주 움직인 종목'을 한 주 등락률로 고르기 위한 일봉 종가 모음.
    후보는 순위 바구니에 오른 종목뿐이라 호출 수가 작다(국내는 DB 한 번, 미국은 종목당 일봉 한 번·최대 60종목).
    어느 쪽이든 실패하면 빈 값을 돌려 그 시장은 예전(마지막 거래일 순위) 방식으로 남는다."""
    result = {'domestic': {}, 'us': {}}
    since = (start - timedelta(days=12)).isoformat()
    try:
        codes = list(weekly_report.candidate_pool(domestic_board).keys())
        if codes:
            conn = db_schema.get_conn()
            try:
                for i in range(0, len(codes), 400):
                    chunk = codes[i:i + 400]
                    marks = ','.join('?' * len(chunk))
                    for code, day, close in conn.execute(
                            'SELECT code, date, close FROM daily_prices WHERE code IN (%s) AND date >= ? AND date <= ?' % marks,
                            chunk + [since, end.isoformat()]):
                        result['domestic'].setdefault(code, []).append({'date': day, 'close': close})
            finally:
                conn.close()
    except Exception as exc:
        logging.getLogger('main').warning('weekly movers domestic series failed: %s', type(exc).__name__)
        result['domestic'] = {}
    try:
        symbols = {code: code.split(':', 1)[-1] for code in list(weekly_report.candidate_pool(us_board).keys())[:90]}

        def one(item):
            code, symbol = item
            chart = us_stocks.chart(symbol, timeframe='daily')
            return code, [{'date': p.get('time'), 'close': p.get('close')} for p in chart.get('points') or []
                          if isinstance(p.get('time'), str)]
        # 주 첫 요청에서 nginx(60초)에 막히지 않도록 전체 대기 시간을 25초로 묶는다. 못 받은 종목은 후보에서 빠질 뿐이다.
        deadline = time.time() + 25
        pool = ThreadPoolExecutor(max_workers=6)
        try:
            for future in [pool.submit(one, item) for item in symbols.items()]:
                try:
                    code, points = future.result(timeout=max(0.1, deadline - time.time()))
                    if points:
                        result['us'][code] = points
                except Exception as exc:
                    logging.getLogger('main').info('weekly movers us chart failed: %s', type(exc).__name__)
        finally:
            pool.shutdown(wait=False, cancel_futures=True)
    except Exception as exc:
        logging.getLogger('main').warning('weekly movers us series failed: %s', type(exc).__name__)
        result['us'] = {}
    return result


def _load_daily_scan_for_weekly():
    """Read the domestic chart-gated scan without making another market/API call."""
    try:
        with open(DAILY_SCAN_CACHE_FILE, 'r', encoding='utf-8') as handle:
            payload = json.load(handle)
        return payload.get('swingScan') or {}
    except (OSError, ValueError, TypeError):
        return {}


def _load_past_swing_outcomes(stats_limit=200):
    """2026-08-22 신설: 지난 2주 스윙 후보들이 실제로 T+5/T+10 동안 어떻게 움직였는지
    주간 리포트에 같이 보여주기 위한 조회. monitor_swing_recommendations.py가 채운
    t10_return이 확정된(=null이 아닌) 스냅샷 중 가장 최근 것부터 가져온다 -
    weekly_report.py는 "외부 API를 직접 호출하지 않는 순수 함수" 원칙이라 DB 접근은
    여기(main.py)에서 하고, 포맷팅만 weekly_report.py의 순수 함수들에 넘긴다.

    2026-08-22(2차): 목록에는 최근 8건만 표시하지만, 승률·평균수익률 요약카드는 8건
    만으로는 표본이 너무 작다는 지적을 받아 stats_limit(200)까지 더 넉넉하게 가져와서
    요약 통계는 이 전체 표본으로 계산한다(weekly_report.past_candidate_outcomes가
    목록용 8건으로 다시 자름)."""
    conn = db_schema.get_conn()
    try:
        db_schema.create_schema(conn)
        rows = conn.execute(
            '''SELECT as_of_date, code, name, entry_opinion, t5_return, t10_return
               FROM swing_recommendation_snapshots
               WHERE model_version=? AND t10_return IS NOT NULL
               ORDER BY as_of_date DESC LIMIT ?''',
            (swing_model.MODEL_VERSION, stats_limit),
        ).fetchall()
        return [
            {
                'asOfDate': row[0], 'code': row[1], 'name': row[2], 'entryOpinion': row[3],
                't5ReturnPct': row[4], 't10ReturnPct': row[5],
            }
            for row in rows
        ]
    except Exception:
        logging.getLogger('main').warning('past swing outcomes query failed', exc_info=True)
        return []
    finally:
        conn.close()


def _market_board_source():
    """종목판 데이터 소스. 기본은 KIS이며 장애 시 호출부가 키움으로 폴백한다."""
    source = os.environ.get('MARKET_BOARD_SOURCE', 'kis').strip().lower()
    return 'kiwoom' if source == 'kiwoom' else 'kis'


def _evict_lru(cache, max_entries):
    """OrderedDict 캐시가 max_entries를 넘으면 가장 오래 전에 쓰인 항목부터 하나씩만
    제거한다(2026-08-03, cache.clear() 전량비움 대체 - thundering herd 방지)."""
    while len(cache) > max_entries:
        cache.popitem(last=False)


def _live_cache_get(cache, code, ttl=_LIVE_CACHE_TTL):
    entry = cache.get(code)
    if entry and time.time() - entry[0] < ttl:
        cache.move_to_end(code)
        return entry[1]
    return None


def _live_cache_put(cache, code, value):
    cache[code] = (time.time(), value)
    cache.move_to_end(code)
    _evict_lru(cache, _LIVE_CACHE_MAX_ENTRIES)


# 2026-08-03: /investor-flow, /foreign-flow, /order-book는 인증 없이 공개된 데다(CORS는
# 서버-서버 호출을 막지 못함) 종목코드(+옵션)별로 캐시가 나뉘어 있어, 코드를 기계적으로
# 순회하면 캐시를 우회해 매번 키움/KIS 실호출을 유도할 수 있다(외부 API 쿼터 소진 벡터).
# IP당 라우트별 분당 상한을 넉넉하게 둬서 정상적인 방문자 탐색(수동 클릭)은 막지 않으면서
# 기계적 순회만 걸러낸다. 단일 프로세스 메모리 상태라 재시작 시 초기화되며, 무제한 증가
# 방지로 추적 중인 (라우트,IP) 키 수가 상한을 넘으면 가장 오래 전에 쓰인 키부터 하나씩만
# 제거한다(2026-08-21, 통째로 비우던 방식은 그 순간 제한 걸려 있던 IP까지 초기화시켜
# thundering herd를 유발할 수 있어 다른 캐시들과 동일한 LRU eviction으로 교체 - _evict_lru
# 참고).
_RATE_LIMIT_WINDOW_SEC = 60
_RATE_LIMIT_MAX_PER_WINDOW = 30
_RATE_LIMIT_MAX_TRACKED_KEYS = 5000
_rate_limit_buckets = OrderedDict()  # (route_name, ip) -> deque[timestamp]


def _check_rate_limit(route_name, request, max_per_window=None):
    ip = request.client.host if request.client else 'unknown'
    key = (route_name, ip)
    now = time.time()
    bucket = _rate_limit_buckets.get(key)
    if bucket is None:
        bucket = deque()
        _rate_limit_buckets[key] = bucket
    _rate_limit_buckets.move_to_end(key)
    while bucket and now - bucket[0] > _RATE_LIMIT_WINDOW_SEC:
        bucket.popleft()
    limit = max_per_window if max_per_window is not None else _RATE_LIMIT_MAX_PER_WINDOW
    if len(bucket) >= limit:
        raise HTTPException(status_code=429, detail='요청이 너무 많습니다. 잠시 후 다시 시도해주세요.')
    bucket.append(now)
    _evict_lru(_rate_limit_buckets, _RATE_LIMIT_MAX_TRACKED_KEYS)


def load_dotenv():
    """스크립트 옆의 .env(있으면)를 os.environ에 채운다. 이미 설정된 실제 환경변수는 덮어쓰지 않음."""
    env_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '.env')
    if not os.path.exists(env_path):
        return
    with open(env_path, 'r', encoding='utf-8') as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith('#') or '=' not in line:
                continue
            key, _, value = line.partition('=')
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


load_dotenv()

GOOGLE_AUTH = GoogleAuthService()
GOOGLE_BROWSER_LOGIN = BrowserLoginBridge()
NAVER_AUTH = NaverAuthService()


def envelope(data):
    return {
        'success': True,
        'updatedAt': datetime.now(timezone.utc).isoformat(),
        'data': data,
    }


async def _json_object(request, max_bytes=256 * 1024):
    """쓰기 API 공용 본문 읽기: 다 받기 전에 크기 상한에서 끊고(413), JSON 객체만 돌려준다(400)."""
    raw = bytearray()
    async for chunk in request.stream():
        if len(raw) + len(chunk) > max_bytes:
            raise HTTPException(status_code=413, detail='요청이 너무 큽니다.')
        raw.extend(chunk)
    try:
        body = json.loads(raw)
    except (ValueError, RecursionError):
        raise HTTPException(status_code=400, detail='request body must be valid JSON') from None
    if not isinstance(body, dict):
        raise HTTPException(status_code=400, detail='request body must be an object')
    return body


def require_api_key(x_api_key: str = Header(default=None)):
    expected = os.environ.get('API_TOKEN')
    if not expected:
        raise HTTPException(status_code=500, detail='서버에 API_TOKEN이 설정되지 않았습니다.')
    # 2026-08-03: 일반 문자열 비교(!=)는 단락 평가라 이론적으로 타이밍 사이드채널에 노출될 수
    # 있어 상수시간 비교로 교체. hmac.compare_digest는 두 인자 모두 str 또는 둘 다 bytes여야
    # 하므로 헤더 누락 시 빈 문자열로 맞춘다.
    if not hmac.compare_digest((x_api_key or '').encode('utf-8'), expected.encode('utf-8')):
        raise HTTPException(status_code=401, detail='invalid or missing X-API-Key header')


def _trusted_caller(request: Request):
    """서버 내부 호출(캐시 워머)·서버 간 키·관리자만 True. 강제 갱신과 자유 검색처럼 비용이 드는 요청에 쓴다."""
    if (request.client.host if request.client else '') in ('127.0.0.1', '::1') or _has_server_api_key(request):
        return True
    return GOOGLE_AUTH.configured and GOOGLE_AUTH.is_admin(
        GOOGLE_AUTH.read_session(GOOGLE_AUTH.browser_cookie(request.cookies)))


def require_google_admin(request: Request):
    if not GOOGLE_AUTH.configured:
        raise HTTPException(status_code=503, detail='Google login is not configured on the server')
    session = GOOGLE_AUTH.read_session(GOOGLE_AUTH.browser_cookie(request.cookies))
    if not GOOGLE_AUTH.is_admin(session):
        raise HTTPException(status_code=401, detail='Google admin login is required')
    return session


def require_google_user(request: Request):
    if not GOOGLE_AUTH.configured:
        raise HTTPException(status_code=503, detail='Google login is not configured on the server')
    session = GOOGLE_AUTH.read_session(GOOGLE_AUTH.browser_cookie(request.cookies))
    # 사이트 개인 기능은 Google 세션만 사용한다(read_session에서 구형 외부 공급자 거부).
    if not session or not session.get('sub'):
        raise HTTPException(status_code=401, detail='Google login is required')
    return session


def require_sector_cards_editor(request: Request, x_api_key: str):
    # Keep the legacy token only until Google OAuth is configured. Once the
    # OAuth client is configured, browser writes must use the owner session.
    if GOOGLE_AUTH.configured:
        return require_google_admin(request)
    require_api_key(x_api_key)
    return None


def _google_auth_error_redirect(reason, return_to=None):
    target = urllib.parse.urlsplit(_safe_google_return_url(return_to))
    query = target.query + ('&' if target.query else '') + urllib.parse.urlencode({'google_auth_error': reason})
    return RedirectResponse(target._replace(query=query).geturl(), status_code=303,
                            headers={'Cache-Control': 'no-store'})


def _safe_google_return_url(value):
    fallback = GOOGLE_AUTH.success_redirect
    try:
        parsed = urllib.parse.urlparse(str(value or ''))
    except ValueError:
        return fallback
    if parsed.scheme != 'https' or parsed.netloc != 'ghlee.tistory.com':
        return fallback
    return str(value)


def _load_sector_cards_cached():
    global _sector_cards_cache
    if _sector_cards_cache is not None:
        return _sector_cards_cache
    conn = db_schema.get_conn()
    try:
        config = db_schema.load_sector_cards_config(conn)
        if config is None:
            config = db_schema.save_sector_cards_config(
                conn,
                sector_cards.load_static_sector_map(),
                datetime.now(timezone.utc).isoformat(),
            )
        config['sectors'] = sector_cards.normalize_sector_map(config['sectors'])
        _sector_cards_cache = config
        return config
    finally:
        conn.close()


def get_kiwoom_token():
    appkey = os.environ.get('KIWOOM_APPKEY')
    secretkey = os.environ.get('KIWOOM_SECRETKEY')
    if not appkey or not secretkey:
        raise HTTPException(status_code=500, detail='서버에 KIWOOM_APPKEY/KIWOOM_SECRETKEY가 설정되지 않았습니다.')
    return kiwoom_client.get_token(appkey, secretkey)


def _upstream_http_exception(message, exc):
    """외부 공급자 오류는 서버 로그에만 남기고 안전한 메시지로 변환한다.

    2026-09-17: 예전에는 예외 '이름'만 남겨서, 미국 호가가 502를 뱉는데도 로그만 보고는
    왜인지 알 수 없었다(실제 원인은 키움 토큰 8005였다). 사유와 원인 예외까지 남긴다 -
    공급자 오류 메시지에는 키가 들어가지 않는다.
    """
    cause = getattr(exc, '__cause__', None)
    detail = '%s: %s' % (type(exc).__name__, exc)
    if cause is not None:
        detail += ' <- %s: %s' % (type(cause).__name__, str(cause)[:300])
    logging.getLogger('main').warning('%s: %s', message, detail)
    return HTTPException(status_code=502, detail=message)


# 2026-09-15 사용자 요청("커밋 표시하고"): 전날 밤 장애 때 머지한 수정이 VM에 실제로 반영됐는지
# 밖에서 알 방법이 없어, 실시간 허브의 connectedAt 변화로 재시작을 추측해야 했다.
# deploy_check.sh가 처리한 master 커밋(.last_deployed_sha)과 이 프로세스의 시작 시각을 함께 보여준다.
# js/css만 바뀐 커밋은 재시작 없이 SHA만 기록되므로, "코드가 실제로 올라갔는가"는
# processStartedAt이 deployRecordedAt 이후인지로 본다.
_PROCESS_STARTED_AT = datetime.now(timezone.utc).isoformat(timespec='seconds')
_DEPLOYED_SHA_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), '.last_deployed_sha')
_HEX_CHARS = frozenset('0123456789abcdef')


def _deployed_commit():
    try:
        with open(_DEPLOYED_SHA_FILE, encoding='utf-8') as handle:
            sha = handle.read().strip()
        recorded = datetime.fromtimestamp(os.path.getmtime(_DEPLOYED_SHA_FILE), timezone.utc)
    except OSError:
        return None, None
    # main.py는 re를 import하지 않는다(test_latency_monitor 계약) - 문자 집합으로 검사한다.
    # 2026-09-15: 처음엔 re.fullmatch를 써서 배포 뒤 /health가 NameError로 500을 냈다.
    if not (sha and 7 <= len(sha) <= 40 and set(sha) <= _HEX_CHARS):
        return None, None
    return sha, recorded.isoformat(timespec='seconds')


@app.get('/health')
def health():
    sha, recorded_at = _deployed_commit()
    return envelope({
        'status': 'ok',
        'deployGuardVersion': 2,
        'momentumSchedulerVersion': 'deploy-timer-flock-v1',
        'momentumAggregationVersion': 3,
        'deployedCommit': sha,
        'deployedCommitShort': sha[:7] if sha else None,
        'deployRecordedAt': recorded_at,
        'processStartedAt': _PROCESS_STARTED_AT,
    })


def _ai_comments_job_summary(conn):
    """/health/schedules 의 internalJobs 용 요약(호출량·마지막 성공·오류 상태). 비밀 없음."""
    s = ai_comments.status_summary(conn, market_clock.kst_now())
    return {'id': s['id'], 'name': s['name'], 'state': s['state'], 'lastSuccessAt': s['lastSuccessAt'], 'callsToday': s['callsToday'],
            'tokensToday': s['tokensToday'], 'dailyCallCap': s['dailyCallCap'], 'lastRun': s['lastRun'], 'visibleComments': s['visibleComments']}


@app.get('/health/schedules')
def health_schedules():
    """Expose only timer names and execution times; no commands, paths or credentials."""
    data = dict(schedule_health.snapshot())
    try:
        conn = db_schema.get_conn()
        try:
            data['internalJobs'] = [morning_briefing.status_summary(conn, market_clock.kst_now()),
                                    _ai_comments_job_summary(conn)]
        finally:
            conn.close()
    except Exception:
        logging.getLogger('main').warning('morning briefing status unavailable', exc_info=True)
        data['internalJobs'] = []
    return envelope(data)


@app.get('/health/load')
def health_load(request: Request):
    """VM 부하 스냅샷(읽기 전용) - 스레드별·프로세스별 누적 CPU 초와 메모리.

    2026-09-15: 장애 때 SSH가 열리지 않아 무엇이 부하인지 확인하지 못했다. 두 번 불러 CPU 초
    차이를 보면 그 사이 어떤 수집기·스캔이 CPU를 썼는지 알 수 있다. 명령줄 인자는 내보내지 않는다.
    """
    _check_rate_limit('health_load', request, max_per_window=20)
    return envelope(load_probe.snapshot())


@app.get('/auth/google/start')
def google_auth_start(return_to: str = None, site_challenge: str = None):
    if not GOOGLE_AUTH.configured:
        raise HTTPException(status_code=503, detail='Google login is not configured on the server')
    state = secrets.token_urlsafe(32)
    nonce = secrets.token_urlsafe(32)
    response = RedirectResponse(GOOGLE_AUTH.authorization_url(state, nonce), status_code=302)
    response.set_cookie(
        GOOGLE_AUTH.STATE_COOKIE, state, max_age=600, httponly=True,
        secure=True, samesite='lax', path='/',
    )
    response.set_cookie(
        GOOGLE_AUTH.NONCE_COOKIE, nonce, max_age=600, httponly=True,
        secure=True, samesite='lax', path='/',
    )
    response.set_cookie(
        GOOGLE_AUTH.RETURN_COOKIE, _safe_google_return_url(return_to), max_age=600,
        httponly=True, secure=True, samesite='lax', path='/',
    )
    if GOOGLE_BROWSER_LOGIN.valid_challenge(site_challenge):
        response.set_cookie(GOOGLE_AUTH.CHALLENGE_COOKIE, site_challenge, max_age=600,
                            httponly=True, secure=True, samesite='lax', path='/')
    else:
        response.delete_cookie(GOOGLE_AUTH.CHALLENGE_COOKIE, path='/')
    return response


@app.get('/auth/google/callback')
def google_auth_callback(request: Request, code: str = None, state: str = None, error: str = None):
    return_to = _safe_google_return_url(request.cookies.get(GOOGLE_AUTH.RETURN_COOKIE))
    if error:
        return _google_auth_error_redirect('google_error', return_to)
    saved_state = request.cookies.get(GOOGLE_AUTH.STATE_COOKIE)
    saved_nonce = request.cookies.get(GOOGLE_AUTH.NONCE_COOKIE)
    if not state or not saved_state or not hmac.compare_digest(state.encode('utf-8'), saved_state.encode('utf-8')):
        return _google_auth_error_redirect('invalid_state', return_to)
    if not code or not saved_nonce:
        return _google_auth_error_redirect('missing_code', return_to)
    try:
        user = GOOGLE_AUTH.authenticate_code(code, saved_nonce)
    except GoogleAuthError:
        logging.getLogger('main').warning('Google OAuth callback verification failed')
        log_setup.event('login_fail', '-', p='google')
        return _google_auth_error_redirect('login_failed', return_to)
    log_setup.event('login', log_setup.user_ref(user.get('sub'), GOOGLE_AUTH.session_secret), p='google')
    session_cookie = GOOGLE_AUTH.make_session(user)
    ticket = GOOGLE_BROWSER_LOGIN.issue(request.cookies.get(GOOGLE_AUTH.CHALLENGE_COOKIE), session_cookie)
    if ticket:
        target = urllib.parse.urlsplit(return_to)
        fragment = target.fragment + ('&' if target.fragment else '') + '__nine_login=' + ticket
        return_to = target._replace(fragment=fragment).geturl()
    response = RedirectResponse(return_to, status_code=303, headers={
        'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    })
    response.set_cookie(
        GOOGLE_AUTH.SESSION_COOKIE, session_cookie,
        max_age=7 * 24 * 60 * 60, httponly=True, secure=True,
        # The Tistory page and goodbyestar.cloud are different sites, so the
        # authenticated fetch from the editor requires SameSite=None+Secure.
        samesite='none', path='/',
    )
    response.delete_cookie(GOOGLE_AUTH.STATE_COOKIE, path='/')
    response.delete_cookie(GOOGLE_AUTH.NONCE_COOKIE, path='/')
    response.delete_cookie(GOOGLE_AUTH.RETURN_COOKIE, path='/')
    response.delete_cookie(GOOGLE_AUTH.CHALLENGE_COOKIE, path='/')
    return response


def _google_site_cookie(response, value, max_age):
    response.set_cookie(GOOGLE_AUTH.SITE_SESSION_COOKIE, value, max_age=max_age,
                        httponly=True, secure=True, samesite='none', path='/')
    # Oracle's Python version does not expose the Partitioned Set-Cookie attribute.
    name, content = response.raw_headers[-1]
    response.raw_headers[-1] = (name, content + b'; Partitioned')


@app.post('/auth/google/site-session')
async def google_site_session(request: Request):
    from fastapi.responses import Response
    if request.headers.get('origin') != 'https://ghlee.tistory.com':
        raise HTTPException(status_code=403, detail='site origin required')
    try:
        raw = bytearray()
        async for chunk in request.stream():
            if len(raw) + len(chunk) > 1024:
                raise ValueError()
            raw.extend(chunk)
        body = json.loads(raw)
    except ValueError:
        raise HTTPException(status_code=400, detail='invalid login handoff') from None
    session = GOOGLE_BROWSER_LOGIN.redeem(body.get('ticket'), body.get('verifier')) if isinstance(body, dict) else None
    if not session:
        raise HTTPException(status_code=401, detail='login handoff expired')
    response = Response(status_code=204, headers={'Cache-Control': 'no-store'})
    _google_site_cookie(response, session, 7 * 24 * 60 * 60)
    return response


def _revoke_browser_sessions(request):
    """로그아웃한 브라우저의 로그인 쿠키를 서버에서도 무효로 한다(복사된 쿠키 재사용 차단). 다른 기기 로그인은 유지한다."""
    for name in (GOOGLE_AUTH.SITE_SESSION_COOKIE, GOOGLE_AUTH.SESSION_COOKIE):
        GOOGLE_AUTH.revoke_session(request.cookies.get(name))


@app.post('/auth/google/site-logout')
def google_site_logout(request: Request):
    from fastapi.responses import Response
    if request.headers.get('origin') != 'https://ghlee.tistory.com':
        raise HTTPException(status_code=403, detail='site origin required')
    token = request.cookies.get(account_lock.COOKIE)
    if token:
        session = GOOGLE_AUTH.read_session(GOOGLE_AUTH.browser_cookie(request.cookies))
        if _site_admin(session):
            account_lock.revoke(token, session.get('email'))
    _revoke_browser_sessions(request)
    response = Response(status_code=204, headers={'Cache-Control': 'no-store'})
    _google_site_cookie(response, '', 0)
    _acct_unlock_cookie(response, '', 0)
    return response


@app.get('/auth/naver/start')
def naver_auth_start(return_to: str = None):
    # Preserve old bookmarks but start Google OAuth; never initiate Naver OAuth.
    return google_auth_start(return_to)


@app.get('/auth/naver/callback')
def naver_auth_callback(request: Request, code: str = None, state: str = None, error: str = None):
    # Old in-flight Naver callbacks must not issue a site session or exchange a token.
    response = google_auth_start(_safe_google_return_url(request.cookies.get(NAVER_AUTH.RETURN_COOKIE)))
    response.delete_cookie(NAVER_AUTH.STATE_COOKIE, path='/')
    response.delete_cookie(NAVER_AUTH.RETURN_COOKIE, path='/')
    return response


@app.get('/auth/google/me')
def google_auth_me(request: Request):
    data = GOOGLE_AUTH.status(GOOGLE_AUTH.browser_cookie(request.cookies))
    # 로그인 선택창이 네이버 버튼을 보일지 정한다(키 미설정이면 숨김).
    data['naverConfigured'] = False
    return envelope(data)


def _autotrader_admin(request: Request, write=False):
    """운영센터 제어는 서버가 확인한 Google 관리자 세션만 허용한다. 익명·비관리자·네이버 세션은 403."""
    session = GOOGLE_AUTH.read_session(GOOGLE_AUTH.browser_cookie(request.cookies)) if GOOGLE_AUTH.configured else None
    if not (session and GOOGLE_AUTH.is_admin(session)):
        raise HTTPException(status_code=403, detail='관리자 Google 로그인이 필요합니다.')
    if write and request.headers.get('origin') not in ALLOWED_BROWSER_ORIGINS:
        raise HTTPException(status_code=403, detail='허용되지 않은 요청 출처입니다.')
    return session


def _acct_unlock_cookie(response, value, max_age):
    """계좌관리 잠금 해제 쿠키. 사이트 세션 쿠키와 같은 교차 사이트 속성(Secure·SameSite=None·Partitioned)."""
    response.set_cookie(account_lock.COOKIE, value, max_age=max_age, httponly=True, secure=True, samesite='none', path='/')
    name, content = response.raw_headers[-1]
    response.raw_headers[-1] = (name, content + b'; Partitioned')


def _account_unlocked(request: Request, write=False):
    """계좌 상태·명령은 관리자 Google 세션 + 계좌관리 비밀번호 잠금 해제(2026-12-04)가 모두 있어야 한다. 잠김은 423."""
    session = _autotrader_admin(request, write=write)
    if not account_lock.is_unlocked(request.cookies.get(account_lock.COOKIE), session.get('email')):
        raise HTTPException(status_code=423, detail='계좌관리 비밀번호를 입력해 잠금을 풀어 주세요.')
    return session


@app.get('/autotrader/lock')
def autotrader_lock_view(request: Request):
    from fastapi.responses import JSONResponse
    session = _autotrader_admin(request)
    _check_rate_limit('autotrader_lock_view', request, max_per_window=60)
    data = account_lock.view(request.cookies.get(account_lock.COOKIE), session.get('email'))
    return JSONResponse(envelope(data), headers={'Cache-Control': 'no-store', 'Vary': 'Cookie'})


@app.post('/autotrader/lock')
async def autotrader_lock_action(request: Request):
    """action: setup(최초 설정) | unlock(잠금 해제) | change(변경, 현재 비밀번호 필요) | lock(다시 잠그기)."""
    from fastapi.responses import JSONResponse
    session = _autotrader_admin(request, write=True)
    _check_rate_limit('autotrader_lock_action', request, max_per_window=10)
    body = await _json_object(request, 1024)
    action, email = body.get('action'), session.get('email')
    try:
        if action == 'lock':
            account_lock.revoke(request.cookies.get(account_lock.COOKIE), email)
            token = None
        elif action == 'setup':
            token = account_lock.setup(body.get('password'), email)
        elif action == 'unlock':
            token = account_lock.unlock(body.get('password'), email)
        elif action == 'change':
            token = account_lock.change(body.get('current'), body.get('password'), email)
        else:
            raise HTTPException(status_code=400, detail='알 수 없는 동작입니다.')
    except account_lock.LockError as exc:
        raise HTTPException(status_code=exc.status, detail=exc.detail) from None
    except OSError:
        raise HTTPException(status_code=500, detail='저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.') from None
    logging.getLogger('main').info('account lock %s by admin', action)
    response = JSONResponse(envelope({'unlocked': bool(token), 'ttlSec': account_lock.UNLOCK_TTL_SEC}), headers={'Cache-Control': 'no-store'})
    _acct_unlock_cookie(response, token or '', account_lock.UNLOCK_TTL_SEC if token else 0)
    return response


@app.get('/autotrader/status')
def autotrader_status(request: Request):
    from fastapi.responses import JSONResponse
    session = _account_unlocked(request)
    _check_rate_limit('autotrader_status', request, max_per_window=60)
    response = JSONResponse(envelope(autotrader_control.public_status()), headers={'Cache-Control': 'no-store', 'Vary': 'Cookie'})
    # 화면이 열려 있는 동안(15초 갱신) 잠금 해제를 30분씩 연장한다. 화면을 떠나면 30분 뒤 다시 잠긴다.
    token = account_lock.renew(request.cookies.get(account_lock.COOKIE), session.get('email'))
    if token:
        _acct_unlock_cookie(response, token, account_lock.UNLOCK_TTL_SEC)
    return response


@app.post('/autotrader/command')
async def autotrader_command(request: Request):
    session = _account_unlocked(request, write=True)
    _check_rate_limit('autotrader_command', request, max_per_window=10)
    body = await _json_object(request, 16 * 1024)
    try:
        return envelope(autotrader_control.queue_command(body.get('action'), session.get('email'), params=body))
    except autotrader_control.ControlError as exc:
        raise HTTPException(status_code=exc.status, detail=exc.detail) from None


AGENT_SYNC_MAX_BYTES = 1024 * 1024


@app.post('/autotrader/agent/sync')
async def autotrader_agent_sync(request: Request):
    """Google VM 에이전트 전용(서버 간 HMAC). 브라우저 세션은 받지 않는다."""
    _check_rate_limit('autotrader_agent', request, max_per_window=30)
    raw = await request.body()
    # 2026-11-29: 30분마다 과거 후보(최대 20일)를 싣는 요청이 약 290KB라 256KiB 상한에 걸려 11-25부터 매번 413이었다. 활동 저장은 sanitize_activity가 행 수로 따로 제한한다.
    if len(raw) > AGENT_SYNC_MAX_BYTES:
        raise HTTPException(status_code=413, detail='payload too large')
    try:
        autotrader_control.verify_agent(request.headers.get('x-ts'), request.headers.get('x-sig'), raw)
        payload = json.loads(raw.decode('utf-8'))
        return envelope(autotrader_control.agent_sync(payload if isinstance(payload, dict) else {}))
    except autotrader_control.ControlError as exc:
        raise HTTPException(status_code=exc.status, detail=exc.detail) from None
    except ValueError:
        raise HTTPException(status_code=400, detail='JSON 형식 오류') from None


def _site_admin(session):
    """Site administration uses only the existing Google administrator account."""
    return bool(session and GOOGLE_AUTH.is_admin(session))


def _has_server_api_key(request):
    """서버 내부 호출(GAS·점검·모니터 스크립트)은 비밀 X-API-Key로 이미 인증한다. 브라우저에는 이 키가 없다."""
    import hmac
    expected = os.environ.get('API_TOKEN') or ''
    given = request.headers.get('x-api-key') or ''
    return bool(expected) and hmac.compare_digest(expected.encode('utf-8'), given.encode('utf-8'))


# X-API-Key 대입 공격 차단(2026-12-23 보안 점검): 틀린 키를 10분에 10번 보낸 주소는 맞는 키라도 잠시 거부한다.
# 서버 내부 호출(127.0.0.1)은 세지 않는다. 재시작하면 초기화된다.
_API_KEY_FAIL_WINDOW_SEC = 600
_API_KEY_FAIL_MAX = 10
_api_key_failures = OrderedDict()  # ip -> deque[timestamp]


def _api_key_guess_blocked(request):
    if not request.headers.get('x-api-key'):
        return False
    ip = request.client.host if request.client else 'unknown'
    if ip in ('127.0.0.1', '::1'):
        return False
    now = time.time()
    failures = _api_key_failures.get(ip)
    while failures and now - failures[0] > _API_KEY_FAIL_WINDOW_SEC:
        failures.popleft()
    if failures and len(failures) >= _API_KEY_FAIL_MAX:
        return True
    if not _has_server_api_key(request):
        if failures is None:
            failures = _api_key_failures[ip] = deque()
        failures.append(now)
        _api_key_failures.move_to_end(ip)
        while len(_api_key_failures) > _RATE_LIMIT_MAX_TRACKED_KEYS:
            _api_key_failures.popitem(last=False)
    return False


# 서버 간 읽기 전용 HMAC 허용 경로. 서명 문장이 'GET <경로>'라 경로마다 서명이 달라 다른 경로·메서드에 재사용되지 않는다.
# /volume-surge-live: 자동매매 VM 텔레그램 봇의 거래량 급증 관찰 알림(2026-11-20, 11-11 관리자 전용 전환 뒤 401로 끊겼던 것 복구).
# /owner-alerts: 운영자 본인용 텔레그램 알림 문구(2027-01-01). 보유 종목이 들어 있어 관리자·서명만 읽는다.
AGENT_SIGNED_READ_PATHS = ('/pattern-scan', '/volume-surge-live', '/health/9pay', '/owner-alerts')


def _has_research_scan_signature(request):
    """기존 에이전트 HMAC으로 AGENT_SIGNED_READ_PATHS의 GET 조회만 인증한다."""
    path = request.url.path
    if request.method != 'GET' or path not in AGENT_SIGNED_READ_PATHS:
        return False
    try:
        autotrader_control.verify_agent(
            request.headers.get('x-ts'), request.headers.get('x-sig'),
            ('GET ' + path).encode('utf-8'))
        return True
    except autotrader_control.ControlError:
        return False


@app.middleware('http')
async def restrict_stock_data(request: Request, call_next):
    """종목 단위 시세·분석 REST는 관리자 세션만. 비로그인 401, 일반 회원 403(응답 본문에 데이터 없음).
    CORS/Origin은 보조 검사일 뿐이라 여기서 세션을 직접 확인한다. 인증 설정 오류도 닫힌 채로 둔다."""
    if _api_key_guess_blocked(request):
        return JSONResponse({'detail': 'too many requests'}, status_code=429, headers={'Retry-After': '600'})
    if request.method != 'OPTIONS' and access_policy.is_restricted_path(request.url.path) and not _has_server_api_key(request) and not _has_research_scan_signature(request):
        denied = _access_denied(request)
        if denied is not None:
            return denied
    return await call_next(request)


def _trial_enabled():
    """관리자가 화면 설정에서 시장지표를 일반회원에게 끄면 맛보기도 함께 닫힌다."""
    return bool(access_policy.load_state()['roles'][access_trial.SCREEN]['member'])


def _access_denied(request_like):
    """관리자면 None, 아니면 (401|403|503) JSON 응답. HTTP/WebSocket 공용."""
    from fastapi.responses import JSONResponse
    if not GOOGLE_AUTH.configured:
        return JSONResponse({'detail': 'login unavailable'}, status_code=503)
    session = GOOGLE_AUTH.read_session(GOOGLE_AUTH.browser_cookie(request_like.cookies))
    if not session:
        if _trial_enabled() and access_trial.allows(request_like.cookies.get(access_trial.COOKIE), GOOGLE_AUTH.session_secret,
                                                    request_like.scope.get('method'), request_like.url.path):
            return None  # 비회원 5분 맛보기: 시장 전체 자료 GET만(2027-01-01). 웹소켓은 method가 없어 해당하지 않는다.
        return JSONResponse({'detail': 'login required'}, status_code=401)
    if _site_admin(session):
        return None
    path = getattr(getattr(request_like, 'url', None), 'path', '')
    if access_policy.is_member_data_path(path) and access_policy.is_member(session):
        return None  # 시장 전체 데이터는 허용목록 일반회원도 받는다(2026-12-11).
    return JSONResponse({'detail': 'admin only'}, status_code=403)


@app.get('/gas')
def legacy_gas_get(request: Request):
    """2026-12-08 사라진 GAS 웹앱(ticker-proxy) 대체. gas/ticker-proxy.gs doGet을 그대로 실행한다.
    공개 뉴스와 시장 리본 외에는 서버에서 역할을 확인한다."""
    _check_rate_limit('legacy_gas', request, max_per_window=240)
    params = legacy_gas.clean_params(request.query_params)
    access = legacy_gas.scope(params)
    if access != 'public' and not _has_server_api_key(request):
        session = GOOGLE_AUTH.read_session(GOOGLE_AUTH.browser_cookie(request.cookies)) if GOOGLE_AUTH.configured else None
        if not session:
            raise HTTPException(status_code=401, detail='login required')
        if not _site_admin(session) and not (access == 'member' and access_policy.is_member(session)):
            raise HTTPException(status_code=403, detail='access denied')
    try:
        text = legacy_gas.handle(params, access)
    except legacy_gas.BusyError:
        return JSONResponse({'error': 'GAS_BUSY'}, status_code=503,
                            headers={'Cache-Control': 'no-store', 'Retry-After': '2'})
    except Exception as exc:  # Node 실패·타임아웃은 GAS 오류 응답과 같은 모양으로
        logging.getLogger(__name__).warning('legacy gas failed %s: %s', params.get('action') or sorted(params), exc)
        return JSONResponse({'error': 'GAS_RUNTIME_FAILED'}, status_code=502, headers={'Cache-Control': 'no-store'})
    if params.get('bubble') == '1':
        text = _bubble_with_common_industry(text)
    return Response(text, media_type='application/json', headers={'Cache-Control': 'no-store'})


def _bubble_with_common_industry(text):
    """2026-12-09 사용자 지시("다 통일시켜"): 시총 버블 종목에 공통 업종(familiar-v3)을 덧붙인다.
    기존 `sectors`(내 카테고리 필터용)는 그대로 두고, 홈 주도·주의 업종은 `industry`로 묶는다."""
    try:
        body = json.loads(text)
        payload = body.get('data') if isinstance(body.get('data'), dict) else body
        mapping = industry_classification.load_map()
        for market in ('KOSPI', 'KOSDAQ'):
            for item in payload.get(market) or []:
                info = mapping.get(str(item.get('code') or '')) or {}
                if industry_classification.label(info):
                    item['industry'] = industry_classification.label(info)
        payload['classification'] = {'basis': '9Pay 사업분야', 'version': industry_classification.VERSION, 'asOf': '2026-12-06',
                                     'field': 'industry'}
        return json.dumps(body, ensure_ascii=False)
    except Exception:  # 분류 자산 문제로 기존 응답까지 막지 않는다
        logging.getLogger(__name__).warning('bubble industry relabel failed', exc_info=True)
        return text


@app.get('/discussion-intro')
def discussion_intro_get(request: Request):
    from fastapi.responses import JSONResponse
    _check_rate_limit('discussion_intro_get', request, max_per_window=120)
    try:
        return JSONResponse(envelope(discussion_intro.view()), headers={'Cache-Control': 'no-store'})
    except (OSError, ValueError, TypeError, KeyError):
        raise HTTPException(status_code=503, detail='인트로를 읽을 수 없습니다.') from None


@app.get('/discussion-identity')
def discussion_identity_get(request: Request):
    """대화방 글쓰기·본인 글 삭제용 계정별 이름과 확인번호. 로그인한 본인 것만 준다."""
    from fastapi.responses import JSONResponse
    session = require_google_user(request)
    _check_rate_limit('discussion_identity', request, max_per_window=60)
    data = discussion_intro.identity(session['sub'], _site_admin(session), GOOGLE_AUTH.session_secret)
    return JSONResponse(envelope(data), headers={'Cache-Control': 'no-store', 'Vary': 'Cookie'})


@app.put('/discussion-intro')
async def discussion_intro_put(request: Request):
    session = _autotrader_admin(request, write=True)
    _check_rate_limit('discussion_intro_put', request, max_per_window=20)
    raw = await request.body()
    if len(raw) > 32768:
        raise HTTPException(status_code=413, detail='요청이 너무 큽니다.')
    try:
        return envelope(discussion_intro.update(json.loads(raw), session.get('email')))
    except discussion_intro.Conflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
    except (ValueError, TypeError, KeyError):
        raise HTTPException(status_code=400, detail='문구 형식과 글자 수를 확인해 주세요.') from None
    except OSError:
        raise HTTPException(status_code=500, detail='저장하지 못했습니다. 이전 문구를 유지합니다.') from None




_GUESTBOOK_BACKUP_LOCK = threading.Lock()
_GUESTBOOK_BACKUP_LAST = [0.0]


@app.get('/guestbook-backup/status')
def guestbook_backup_status(request: Request):
    """관리자 전용: 마지막 방명록 백업 시각·건수만(글 내용은 내보내지 않는다)."""
    _autotrader_admin(request)
    _check_rate_limit('guestbook_backup_status', request, max_per_window=30)
    from fastapi.responses import JSONResponse
    return JSONResponse(envelope(guestbook_backup.status()), headers={'Cache-Control': 'no-store'})


@app.post('/guestbook-backup/run')
def guestbook_backup_run(request: Request):
    """관리자 전용 수동 백업. 주 1회 타이머와 같은 guestbook_backup.run을 쓴다(동시 실행·60초 간격 제한)."""
    _autotrader_admin(request, write=True)
    _check_rate_limit('guestbook_backup_run', request, max_per_window=10)
    if time.time() - _GUESTBOOK_BACKUP_LAST[0] < 60:
        raise HTTPException(status_code=429, detail='방금 백업했습니다. 1분 뒤에 다시 시도해 주세요.')
    if not _GUESTBOOK_BACKUP_LOCK.acquire(blocking=False):
        raise HTTPException(status_code=409, detail='백업이 이미 진행 중입니다.')
    try:
        _GUESTBOOK_BACKUP_LAST[0] = time.time()
        summary = guestbook_backup.run()
        return envelope({'summary': summary, 'status': guestbook_backup.status()})
    except Exception:
        raise HTTPException(status_code=502, detail='백업하지 못했습니다. 기존 백업은 그대로입니다.') from None
    finally:
        _GUESTBOOK_BACKUP_LOCK.release()


@app.get('/site-colors')
def site_colors_get(request: Request):
    """모든 방문자가 읽는 공통 색(계정 정보 없음). 저장 이력과 저장한 사람은 응답하지 않는다."""
    from fastapi.responses import JSONResponse
    _check_rate_limit('site_colors_get', request, max_per_window=240)
    try:
        return JSONResponse(envelope(site_colors.view()), headers={'Cache-Control': 'no-cache'})
    except (OSError, ValueError, TypeError, KeyError):
        raise HTTPException(status_code=503, detail='색 설정을 읽을 수 없습니다.') from None


@app.put('/site-colors')
async def site_colors_put(request: Request):
    session = _autotrader_admin(request, write=True)  # 관리자 세션 + 허용 Origin
    _check_rate_limit('site_colors_put', request, max_per_window=30)
    body = await _json_object(request, 8 * 1024)
    try:
        return envelope(site_colors.update(body, session.get('email')))
    except site_colors.Conflict as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None
    except (ValueError, TypeError, KeyError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None
    except OSError:
        raise HTTPException(status_code=500, detail='저장하지 못했습니다. 이전 색을 유지합니다.') from None


@app.get('/access-policy')
def access_policy_get(request: Request):
    from fastapi.responses import JSONResponse
    session = GOOGLE_AUTH.read_session(GOOGLE_AUTH.browser_cookie(request.cookies)) if GOOGLE_AUTH.configured else None
    data = access_policy.view(bool(session), _site_admin(session), access_policy.is_member(session))
    data['naverConfigured'] = False  # 로그인 랜딩의 네이버 버튼 표시용
    screen = data['screens'][access_trial.SCREEN]
    if not session and GOOGLE_AUTH.configured and not screen['allowed'] and _trial_enabled():
        data['trial'] = dict(access_trial.status(request.cookies.get(access_trial.COOKIE), GOOGLE_AUTH.session_secret), screen=access_trial.SCREEN)
        if data['trial']['state'] == 'active':
            screen['allowed'] = True
    return JSONResponse(envelope(data), headers={'Cache-Control': 'no-store', 'Vary': 'Cookie'})


@app.post('/access-trial')
def access_trial_start(request: Request):
    """비회원 시장지표 5분 맛보기 시작. 진행 중이면 남은 시간만, 오늘 이미 썼으면 used를 돌려준다."""
    if request.headers.get('origin') not in ALLOWED_BROWSER_ORIGINS:
        raise HTTPException(status_code=403, detail='허용되지 않은 요청 출처입니다.')
    _check_rate_limit('access_trial', request, max_per_window=10)
    if not GOOGLE_AUTH.configured or not _trial_enabled():
        raise HTTPException(status_code=503, detail='맛보기를 사용할 수 없습니다.')
    secret = GOOGLE_AUTH.session_secret
    value = request.cookies.get(access_trial.COOKIE)
    state = access_trial.status(value, secret)
    fresh = state['state'] == 'available'
    if fresh:
        if access_trial.take_start(request.client.host if request.client else ''):
            value = access_trial.issue(secret)
            state = access_trial.status(value, secret)
        else:
            fresh, state = False, dict(state, state='used')
    response = JSONResponse(envelope(state), headers={'Cache-Control': 'no-store', 'Vary': 'Cookie'})
    if fresh:
        response.set_cookie(access_trial.COOKIE, value, max_age=access_trial.COOKIE_MAX_AGE, httponly=True, secure=True, samesite='none', path='/')
        name, content = response.raw_headers[-1]
        response.raw_headers[-1] = (name, content + b'; Partitioned')
    return response


@app.put('/access-policy')
async def access_policy_put(request: Request):
    session = _autotrader_admin(request, write=True)  # 관리자 세션 + 허용 Origin
    _check_rate_limit('access_policy_put', request, max_per_window=20)
    body = await _json_object(request, 32 * 1024)
    try:
        access_policy.update(body.get('screens'), session.get('email'), roles=body.get('roles'), labels=body.get('labels'))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from None
    except OSError:
        raise HTTPException(status_code=500, detail='저장에 실패해 이전 설정을 유지합니다.') from None
    return envelope(access_policy.view(True, True))


@app.get('/access-policy/members')
def access_members_get(request: Request):
    from fastapi.responses import JSONResponse
    _autotrader_admin(request)
    _check_rate_limit('access_members_get', request, max_per_window=30)
    try:
        return JSONResponse(envelope(access_policy.members_view()), headers={'Cache-Control': 'no-store', 'Vary': 'Cookie'})
    except (OSError, ValueError, TypeError):
        raise HTTPException(status_code=503, detail='회원 목록을 읽을 수 없습니다.') from None


@app.put('/access-policy/members')
async def access_members_put(request: Request):
    session = _autotrader_admin(request, write=True)
    _check_rate_limit('access_members_put', request, max_per_window=20)
    raw = await request.body()
    if len(raw) > 2048:
        raise HTTPException(status_code=413, detail='요청이 너무 큽니다.')
    try:
        body = json.loads(raw)
        if not isinstance(body, dict):
            raise ValueError('요청 형식 오류')
        return envelope(access_policy.update_member(body.get('email'), body.get('action'), session.get('email')))
    except (ValueError, TypeError):
        raise HTTPException(status_code=400, detail='회원 이메일 또는 저장 형식을 확인해 주세요.') from None
    except OSError:
        raise HTTPException(status_code=500, detail='저장에 실패했습니다. 목록을 다시 확인해 주세요.') from None


@app.get('/auth/google/logout')
def google_auth_logout(request: Request, return_to: str = None):
    _revoke_browser_sessions(request)
    response = RedirectResponse(_safe_google_return_url(return_to), status_code=303)
    response.delete_cookie(GOOGLE_AUTH.SESSION_COOKIE, path='/')
    return response


def _load_user_watchlist(request: Request):
    session = require_google_user(request)
    conn = db_schema.get_conn(read_only=True)
    try:
        user_id = db_schema.find_google_user_id(conn, session)
        config = db_schema.load_watchlist_config(conn, user_id) if user_id is not None else None
        if config is None:
            config = watchlist.empty_config()
            config.update({'revision': 0, 'updatedAt': None})
        return config
    finally:
        conn.close()


@app.get('/watchlist')
def watchlist_endpoint(request: Request):
    return envelope(_load_user_watchlist(request))


@app.get('/watchlist/disclosures')
def watchlist_disclosures_endpoint(request: Request):
    """Google 사용자의 국내 관심종목 전체에 대한 최근 7일 KIND/DART 공시."""
    _check_rate_limit('watchlist_disclosures', request, max_per_window=30)
    config = _load_user_watchlist(request)
    domestic_codes = []
    names_by_code = {}
    for item in config.get('items') or []:
        code = str(item.get('code') or '').strip()
        if len(code) == 6 and code.isdigit() and code not in domestic_codes:
            domestic_codes.append(code)
            name = str(item.get('name') or item.get('stockName') or '').strip()
            if name:
                names_by_code[code] = name
    now = datetime.now(timezone(timedelta(hours=9)))
    items = domestic_news.get_watchlist_disclosures(domestic_codes, days=7, now=now, names_by_code=names_by_code)
    return envelope({
        'items': items,
        'watchlistCount': len(domestic_codes),
        'periodStart': (now - timedelta(days=6)).strftime('%Y-%m-%d'),
        'periodEnd': now.strftime('%Y-%m-%d'),
    })


@app.put('/watchlist')
async def update_watchlist(request: Request):
    session = require_google_user(request)
    _check_rate_limit('watchlist_put', request, max_per_window=60)
    body = await _json_object(request)
    try:
        config = watchlist.normalize_config(body)
    except watchlist.WatchlistConfigError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    now = datetime.now(timezone.utc).isoformat()
    conn = db_schema.get_conn()
    try:
        user_id = db_schema.upsert_google_user(conn, session, now)
        try:
            saved = db_schema.save_watchlist_config(
                conn, user_id, config, now, expected_revision=body.get('revision'),
            )
        except (TypeError, ValueError) as exc:
            raise HTTPException(status_code=400, detail='revision must be an integer') from exc
        except RuntimeError as exc:
            if str(exc) == 'WATCHLIST_REVISION_CONFLICT':
                log_setup.event('watchlist_conflict', log_setup.user_ref(session.get('sub'), GOOGLE_AUTH.session_secret))
                raise HTTPException(status_code=409, detail='watchlist changed; reload and try again') from exc
            raise
    finally:
        conn.close()
    log_setup.event('watchlist_save', log_setup.user_ref(session.get('sub'), GOOGLE_AUTH.session_secret))
    return envelope(saved)


@app.get('/chart-drawings')
def chart_drawings_get(request: Request, code: str = Query(..., max_length=20), timeframe: str = Query('day', max_length=8)):
    """로그인한 계정의 차트 도형(종목·봉 주기별 1행). 없으면 drawings=null, revision=0."""
    session = require_google_user(request)
    _check_rate_limit('chart_drawings', request, max_per_window=60)
    try:
        code = chart_drawings.normalize_code(code)
        timeframe = chart_drawings.normalize_timeframe(timeframe)
    except chart_drawings.ChartDrawingsError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    now = datetime.now(timezone.utc).isoformat()
    conn = db_schema.get_conn()
    try:
        user_id = db_schema.upsert_google_user(conn, session, now)
        return envelope(db_schema.load_user_chart_drawings(conn, user_id, code, timeframe))
    finally:
        conn.close()


@app.put('/chart-drawings')
async def chart_drawings_put(request: Request):
    session = require_google_user(request)
    _check_rate_limit('chart_drawings', request, max_per_window=60)
    body = await _json_object(request)
    try:
        code = chart_drawings.normalize_code(body.get('code'))
        timeframe = chart_drawings.normalize_timeframe(body.get('timeframe'))
        drawings = chart_drawings.normalize_drawings(body.get('drawings'))
    except chart_drawings.ChartDrawingsError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    now = datetime.now(timezone.utc).isoformat()
    conn = db_schema.get_conn()
    try:
        user_id = db_schema.upsert_google_user(conn, session, now)
        try:
            saved = db_schema.save_user_chart_drawings(
                conn, user_id, code, timeframe, drawings, now,
                expected_revision=body.get('revision'),
                delete_if_empty=chart_drawings.is_empty(drawings),
                max_rows=chart_drawings.MAX_ROWS_PER_USER,
            )
        except (TypeError, ValueError) as exc:
            raise HTTPException(status_code=400, detail='revision must be an integer') from exc
        except RuntimeError as exc:
            if str(exc) == 'CHART_DRAWINGS_REVISION_CONFLICT':
                raise HTTPException(status_code=409, detail='drawings changed; reload and try again') from exc
            if str(exc) == 'CHART_DRAWINGS_ROW_LIMIT':
                raise HTTPException(status_code=422, detail='too many saved charts') from exc
            raise
    finally:
        conn.close()
    return envelope(saved)


@app.get('/sector-cards')
def sector_cards_endpoint():
    """증시온도 카드/히트맵/분석에서 공통으로 사용하는 사용자 설정."""
    return envelope(_load_sector_cards_cached())


@app.put('/sector-cards')
async def update_sector_cards(request: Request, x_api_key: str = Header(default=None)):
    """관리자 전용 카드 구성 전체 교체 API."""
    require_sector_cards_editor(request, x_api_key)
    body = await _json_object(request)

    raw_sectors = body.get('sectors', body)
    try:
        sectors = sector_cards.normalize_sector_map(raw_sectors)
    except sector_cards.SectorConfigError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    expected_revision = body.get('revision')
    conn = db_schema.get_conn()
    try:
        try:
            saved = db_schema.save_sector_cards_config(
                conn,
                sectors,
                datetime.now(timezone.utc).isoformat(),
                expected_revision=expected_revision,
            )
        except (TypeError, ValueError) as exc:
            raise HTTPException(status_code=400, detail='revision must be an integer') from exc
        except RuntimeError as exc:
            if str(exc) == 'SECTOR_CONFIG_REVISION_CONFLICT':
                raise HTTPException(status_code=409, detail='sector card configuration was changed by another editor') from exc
            raise
    finally:
        conn.close()

    global _sector_cards_cache
    _sector_cards_cache = saved
    return envelope(saved)


def _load_user_sector_cards(request: Request):
    session = require_google_user(request)
    now = datetime.now(timezone.utc).isoformat()
    conn = db_schema.get_conn()
    try:
        user_id = db_schema.upsert_google_user(conn, session, now)
        config = db_schema.load_user_sector_cards_config(conn, user_id)
        if config is not None:
            config['sectors'] = sector_cards.normalize_sector_map(config['sectors'])
            return config
        default_config = _load_sector_cards_cached()
        return {
            'sectors': default_config['sectors'],
            'revision': 0,
            'updatedAt': None,
            'customized': False,
            'defaultRevision': default_config['revision'],
        }
    finally:
        conn.close()


TOP_PICKS_MAX = 100


def _normalize_top_picks(raw):
    """추가 종목 목록 검증: 6자리 코드, 중복 제거, 이름·가격·등락률만 보존."""
    if not isinstance(raw, list):
        raise HTTPException(status_code=400, detail='picks must be a list')
    out = []
    seen = set()
    for item in raw:
        if not isinstance(item, dict):
            continue
        code = str(item.get('code') or '').strip().upper()
        if not re.fullmatch(r'[0-9A-Z]{6}', code) or code in seen:
            continue
        seen.add(code)
        entry = {'code': code, 'name': str(item.get('name') or code).strip()[:40]}
        for key in ('price', 'change_rate'):
            try:
                value = float(item.get(key))
            except (TypeError, ValueError):
                continue
            if value == value and abs(value) < 1e12:
                entry[key] = value
        out.append(entry)
        if len(out) >= TOP_PICKS_MAX:
            break
    return out


@app.get('/top-picks/me')
def get_top_picks(request: Request):
    """국내 주요종목 '추가 종목'을 계정에 맞춘다. picks가 null이면 아직 동기화 전이다."""
    session = require_google_user(request)
    now = datetime.now(timezone.utc).isoformat()
    conn = db_schema.get_conn()
    try:
        user_id = db_schema.upsert_google_user(conn, session, now)
        return envelope({'picks': db_schema.load_user_top_picks(conn, user_id)})
    finally:
        conn.close()


@app.put('/top-picks/me')
async def put_top_picks(request: Request):
    session = require_google_user(request)
    _check_rate_limit('top_picks_put', request, max_per_window=60)
    body = await _json_object(request)
    picks = _normalize_top_picks(body.get('picks'))
    now = datetime.now(timezone.utc).isoformat()
    conn = db_schema.get_conn()
    try:
        user_id = db_schema.upsert_google_user(conn, session, now)
        db_schema.save_user_top_picks(conn, user_id, picks, now)
    finally:
        conn.close()
    return envelope({'picks': picks})


@app.get('/sector-cards/me')
def user_sector_cards_endpoint(request: Request):
    """Google 로그인 사용자의 편집본, 없으면 공용 기본 카드를 반환한다."""
    return envelope(_load_user_sector_cards(request))


@app.put('/sector-cards/me')
async def update_user_sector_cards(request: Request):
    session = require_google_user(request)
    _check_rate_limit('sector_cards_put', request, max_per_window=60)
    body = await _json_object(request)
    try:
        sectors = sector_cards.normalize_sector_map(body.get('sectors', body))
    except sector_cards.SectorConfigError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    now = datetime.now(timezone.utc).isoformat()
    conn = db_schema.get_conn()
    try:
        user_id = db_schema.upsert_google_user(conn, session, now)
        try:
            saved = db_schema.save_user_sector_cards_config(
                conn, user_id, sectors, now, expected_revision=body.get('revision'),
            )
        except (TypeError, ValueError) as exc:
            raise HTTPException(status_code=400, detail='revision must be an integer') from exc
        except RuntimeError as exc:
            if str(exc) == 'USER_SECTOR_CONFIG_REVISION_CONFLICT':
                raise HTTPException(status_code=409, detail='personal sector cards changed; reload and try again') from exc
            raise
    finally:
        conn.close()
    return envelope(saved)


@app.delete('/sector-cards/me')
def reset_user_sector_cards(request: Request):
    """개인 편집본을 지워 다음 조회부터 운영자의 공용 기본 카드로 돌아간다."""
    session = require_google_user(request)
    now = datetime.now(timezone.utc).isoformat()
    conn = db_schema.get_conn()
    try:
        user_id = db_schema.upsert_google_user(conn, session, now)
        db_schema.delete_user_sector_cards_config(conn, user_id)
    finally:
        conn.close()
    return envelope(_load_user_sector_cards(request))


@app.get('/health/overseas-quote')
def overseas_quote_health(request: Request, symb: str = Query('AAPL', min_length=1, max_length=8),
                          excd: str = Query('NAS', min_length=3, max_length=3)):
    """KIS 해외주식 현재가상세(HHDFS76200200) **원본 필드**를 그대로 보여주는 진단용.

    2026-09-08 사용자 리포트("미국 증시 애프터장 반영이 안 된다")를 데이터로 확인하려고
    추가했다. 미국 애프터장(16:00~20:00 ET = KST 05:00~09:00)에 이 값이 실제로 움직이는지,
    움직인다면 어느 필드인지를 알아야 화면을 어떻게 고칠지 정할 수 있다 - KIS가 애프터
    시세를 주는지 자체가 리포에 기록이 없고, 추측으로 파라미터를 바꾸면 헛돈다.

    2026-12-23 보안 점검: 호출마다 실제 KIS 시세를 부르고 원천 시세를 그대로 내보내므로
    관리자 세션 또는 서버 키가 있어야 한다. EXCD는 알려진 미국 거래소 코드만 받는다.
    """
    if not _has_server_api_key(request):
        _autotrader_admin(request)
    _check_rate_limit('health_overseas_quote', request, max_per_window=10)
    exchange = str(excd or '').strip().upper()
    if exchange not in ('NAS', 'NYS', 'AMS'):
        raise HTTPException(status_code=400, detail='excd must be one of NAS, NYS, AMS')
    # main.py는 re를 import하지 않는다 - 티커 검증은 단순 문자 검사로 충분하다.
    symbol = str(symb or '').strip().upper()
    allowed = set('ABCDEFGHIJKLMNOPQRSTUVWXYZ.')
    if not symbol or symbol[0] == '.' or any(ch not in allowed for ch in symbol):
        raise HTTPException(status_code=400, detail='symb must be a US ticker')
    appkey = os.environ.get('KIS_APPKEY', '').strip()
    appsecret = os.environ.get('KIS_APPSECRET', '').strip()
    if not (appkey and appsecret):
        return envelope({'configured': False, 'message': 'KIS 인증정보 미설정'})
    now_kst = datetime.now(timezone(timedelta(hours=9)))
    try:
        token = kis_client.get_token(appkey, appsecret)
        row = kis_client.fetch_overseas_price(token, appkey, appsecret, exchange, symbol)
        if isinstance(row, list):
            row = row[0] if row else {}
    except Exception as exc:
        logging.getLogger('main').warning('overseas quote probe failed: %s', type(exc).__name__)
        return envelope({'configured': True, 'symb': symbol, 'excd': exchange,
                         'error': type(exc).__name__, 'kst': now_kst.isoformat(timespec='seconds')})
    # 애프터장 판정에 쓸 만한 필드만 추려서 앞에 놓고, 원본도 통째로 함께 낸다.
    picked = {key: row.get(key) for key in ('last', 'base', 'open', 'high', 'low',
                                            'tvol', 'tamt', 'rate', 'diff', 'sign')}
    return envelope({
        'configured': True, 'symb': symbol, 'excd': exchange,
        'kst': now_kst.isoformat(timespec='seconds'),
        'picked': picked,
        'raw': row,
    })


def _volume_profile_board_codes():
    """매물대 실제 체결가 수집 대상(volume_profile_collector.py): 종목판 캐시의 국내 순위 종목.
    그날 방문자가 없어 캐시가 비어 있으면 KIS 순위를 한 번 직접 조회한다."""
    def codes_from(data):
        result = []
        for rows in ((data or {}).get('sections') or {}).values():
            for row in rows or []:
                code = str((row or {}).get('code') or '').strip()
                if code:
                    result.append(code)
        return result

    codes = []
    for key, entry in list(_market_board_cache.items()):
        if isinstance(key, tuple) and key and key[0] == 'domestic':
            codes.extend(codes_from((entry or {}).get('data')))
    if codes:
        return codes
    kis_appkey = os.environ.get('KIS_APPKEY', '').strip()
    kis_appsecret = os.environ.get('KIS_APPSECRET', '').strip()
    if not kis_appkey or not kis_appsecret:
        return []
    return codes_from(market_board.fetch_domestic_kis(kis_appkey, kis_appsecret, limit=40))


@app.get('/health/volume-profile')
def health_volume_profile(request: Request):
    """매물대 실제 체결가 일별 수집 상태(마지막 실행일·저장 종목 수·실패 수). 앱키는 담지 않는다."""
    _check_rate_limit('health_volume_profile', request, max_per_window=20)
    return envelope(volume_profile_collector.get_status())


@app.get('/health/system')
def health_system(request: Request):
    """관리자 시스템 상태(2026-11-28): 원천 저장소별 갱신 방식·마지막 동기화·판정 + 예약 작업 + 배포 커밋.

    읽기 전용 SQLite·파일 시각·기존 스냅샷만 쓰고 외부 API를 부르지 않는다. 관리자 Google 세션 전용."""
    from fastapi.responses import JSONResponse
    import system_health
    _autotrader_admin(request)
    _check_rate_limit('health_system', request, max_per_window=30)
    sha, recorded_at = _deployed_commit()
    data = system_health.inventory()
    data['schedules'] = schedule_health.snapshot()
    data['deploy'] = {'deployedCommit': sha, 'deployedCommitShort': sha[:7] if sha else None,
                      'deployRecordedAt': recorded_at, 'processStartedAt': _PROCESS_STARTED_AT}
    return JSONResponse(envelope(data), headers={'Cache-Control': 'no-store', 'Vary': 'Cookie'})


@app.get('/health/system/garbage')
def health_system_garbage(request: Request, force: int = Query(0, ge=0, le=1)):
    """서버 가비지 점검(임시 파일·끝난 작업 진행 파일·미래 날짜·0원 가격·멈춘 작업 기록·디스크). 10분 캐시."""
    from fastapi.responses import JSONResponse
    import system_health
    _autotrader_admin(request)
    _check_rate_limit('health_system_garbage', request, max_per_window=6 if force else 30)
    return JSONResponse(envelope(system_health.garbage(force=bool(force))), headers={'Cache-Control': 'no-store', 'Vary': 'Cookie'})


@app.post('/health/system/cleanup')
def health_system_cleanup(request: Request):
    """안전 정리: 1시간 넘은 임시 파일과 실행 중이 아닌 작업의 24시간 넘은 진행 파일만 지운다. DB 행은 지우지 않는다."""
    import system_health
    _autotrader_admin(request, write=True)
    _check_rate_limit('health_system_cleanup', request, max_per_window=5)
    result = system_health.cleanup()
    logging.getLogger('main').info('system cleanup by admin: removed=%d failed=%d', len(result['removed']), len(result['failed']))
    return envelope(result)


@app.get('/health/system/servers')
def health_system_servers(request: Request):
    """서버 3대(Oracle·google-gcp·google-mcp) 디스크·메모리·로그·정리 후보. 관리자 읽기 전용, 삭제 없음."""
    from fastapi.responses import JSONResponse
    import server_report
    _autotrader_admin(request)
    _check_rate_limit('health_system_servers', request, max_per_window=30)
    return JSONResponse(envelope(server_report.snapshot()), headers={'Cache-Control': 'no-store', 'Vary': 'Cookie'})


@app.post('/health/system/server-report')
async def health_system_server_report(request: Request, x_server_report_token: str = Header(None)):
    """Google 서버의 현황 보고 수신. 전용 토큰 파일이 없거나 다르면 거부한다."""
    import server_report
    _check_rate_limit('health_system_server_report', request, max_per_window=12)
    if not server_report.token_ok(x_server_report_token):
        raise HTTPException(status_code=403, detail='forbidden')
    body = await request.body()
    if len(body) > 65536:
        raise HTTPException(status_code=413, detail='too large')
    try:
        payload = json.loads(body)
        server_report.save(payload.get('name'), payload.get('report'))
    except (ValueError, AttributeError):
        raise HTTPException(status_code=400, detail='invalid report')
    return envelope({'saved': True})


@app.get('/lab/hf-reentry')
def lab_hf_reentry(request: Request):
    """관리자 '시험 데이터'(2026-12-02): KOSPI 외국인 일별 수급으로 헤지펀드 재진입 단계를 날마다 판정한 내역.

    기존 investor_trend_daily를 읽기 전용으로 다시 계산한다(외부 호출·저장 없음). 주문·검색기와 무관."""
    from fastapi.responses import JSONResponse
    import lab_hf_reentry as lab
    _autotrader_admin(request)
    _check_rate_limit('lab_hf_reentry', request, max_per_window=30)
    return JSONResponse(envelope(lab.snapshot()), headers={'Cache-Control': 'no-store', 'Vary': 'Cookie'})


@app.get('/owner-alerts')
def owner_alerts_endpoint(request: Request, response: Response):
    """운영자 본인용 텔레그램 알림 문구. Google VM 봇이 서명해 읽어 보낸다(이 서버는 텔레그램에 접속하지 않는다)."""
    _check_rate_limit('owner_alerts', request, max_per_window=20)
    response.headers['Cache-Control'] = 'no-store'
    return envelope(owner_alerts.snapshot())


@app.get('/health/9pay')
async def health_ninepay():
    """PC signal intake avoids the sync API thread pool and unrelated hub snapshots."""
    return envelope({'ninePayResearch': kiwoom_9pay_live.signal_snapshot()})


@app.get('/health/realtime')
def health_realtime():
    """KIS 실시간 공유 허브 상태 - VM 접속 없이 실시간이 살아 있는지 본다.

    2026-09-14 장애 때 브라우저 실시간이 0건인데도 어디에도 드러나지 않아 사용자가 눈으로
    먼저 발견했다. 연결 여부, 마지막 체결 시각(과 경과 초), 등록·누락된 구독 수, 재접속·
    워치독 횟수, KIS가 마지막으로 돌려준 오류 메시지를 보여준다. 앱키·접속키는 담지 않는다.
    """
    snapshot = kis_ws_hub.health_snapshot()
    # 2026-09-15: KIS 자리를 넘친 종목을 받는 키움 공유 허브 상태(등록 응답·체결 수·접미사)도 함께 본다.
    snapshot['kiwoom'] = kiwoom_ws_hub.health_snapshot()
    snapshot['toss'] = toss_ws_hub.health_snapshot()
    snapshot['ninePayResearch'] = kiwoom_9pay_live.health_snapshot()
    return envelope(snapshot)


@app.get('/health/scanner')
def health_scanner(request: Request):
    """Passive existing-rank/cache diagnostics; never calls a broker API."""
    _check_rate_limit('health_scanner', request, max_per_window=20)
    import scanner_observation
    return envelope(scanner_observation.snapshot())


@app.get('/health/latency')
def latency_health(lines: int = Query(50, ge=1, le=500)):
    """latency_monitor.py(deploy_check.sh가 5분마다 백그라운드로 실행)가 남기는 로컬
    엔드포인트 응답시간 로그의 최근 N줄을 그대로 반환한다. 2026-08-03 VM 장애 진단 때
    "느려진 것 같다"를 확인하려면 매번 VM에 SSH 접속해 직접 curl -w로 재야 했던 걸,
    브라우저·curl로 바로 확인할 수 있게 하려는 목적이다. 인증 없음(민감정보 없는 응답시간
    수치뿐이라 /futures·/market-rank와 동일하게 공개) + CORS는 기본 미들웨어 설정을 그대로 따른다."""
    if not os.path.exists(LATENCY_LOG_FILE):
        return envelope({'lines': [], 'message': '아직 기록이 없습니다(다음 5분 배포 주기부터 쌓입니다).'})
    with open(LATENCY_LOG_FILE, 'r', encoding='utf-8') as f:
        all_lines = f.readlines()
    tail = [line.rstrip('\n') for line in all_lines[-lines:]]
    return envelope({'lines': tail})


_WS_MAX_CONNECTIONS = 200  # 2026-08-03: 동시 연결 수 상한 - Origin 헤더는 브라우저만 신뢰할
# 수 있는 값이라(비-브라우저 클라이언트가 임의로 설정 가능) 완전한 인증은 아니지만, 최소한
# 이 상한으로 키움 실시간 세션/서버 스레드 자원 고갈을 막는다.
_ws_active_connections = 0
_WS_MAX_PER_IP = 20  # 공개 뉴스 소켓의 주소당 상한. 탭 여러 개·공유 회선은 허용한다.

# 경제 종합뉴스는 브라우저마다 5분 REST 요청을 반복하지 않고, 한 번 수집한
# 결과를 연결된 브라우저에 fan-out한다. 뉴스 원천의 캐시 TTL과 맞춰 저빈도로
# 갱신하므로 WebSocket 연결 수가 늘어도 뉴스 제공자 호출 수는 늘지 않는다.
_ECONOMIC_NEWS_WS_INTERVAL_SEC = 5 * 60
_ECONOMIC_NEWS_WS_CACHE_TTL_SEC = 4 * 60
_economic_news_ws_clients = set()
_economic_news_ws_task = None
_economic_news_ws_cache = {}
_DOMESTIC_NEWS_LIMIT = 50
_GLOBAL_NEWS_LIMIT = 20
_US_NEWS_LIMIT = 70
_DOMESTIC_DART_LIMIT = 30

_FLASH_MACRO_RULES = (
    ('CPI', ('cpi', '소비자물가', '물가 지표', '물가지표'), 100),
    ('FOMC', ('fomc', '연방공개시장위원회', '연준 회의', '연준회의'), 100),
    ('미국 금리', ('미국 금리', '기준금리', '금리 결정', '금리결정', '파월', '연준', 'fed rate'), 95),
    ('고용 지표', ('비농업', '고용보고서', '고용 지표', '고용지표', '실업률', 'nonfarm payrolls'), 90),
    ('물가·성장', ('pce', 'gdp', '소매판매', '생산자물가'), 85),
    ('M7 실적', ('m7 실적', 'm7 earnings', 'apple earnings', 'microsoft earnings', 'nvidia earnings', 'amazon earnings', 'alphabet earnings', 'meta earnings', 'tesla earnings', '애플 실적', '마이크로소프트 실적', '엔비디아 실적', '아마존 실적', '알파벳 실적', '메타 실적', '테슬라 실적'), 98),
)
def _economic_news_market():
    # WebSocket의 기본 시장은 시간대 기준이다. 사용자가 시장 탭을 선택하면
    # 프론트가 해당 시장 REST 결과를 사용하고, 다른 시장의 소켓 패킷은 무시한다.
    # js/skin-shell.js MarketHours.homeMarket()과 같은 시각에 미국 뉴스로 넘어간다.
    # KRX 애프터마켓·NXT가 끝나는 20:00부터 미국 뉴스로 전환한다.
    # 2026-09-15: 국내 복귀를 09:00에서 08:00(NXT 프리마켓)으로 앞당겼다.
    now = datetime.now(timezone(timedelta(hours=9)))
    minutes = now.hour * 60 + now.minute
    if now.weekday() == 5:
        # 토요일 오전은 국내장이 없어 08:00 복귀를 적용하지 않는다(09:00 전 미국, 이후 휴장=국내 뉴스).
        return 'domestic' if minutes >= 9 * 60 else 'us'
    if now.weekday() == 6 or (now.weekday() == 0 and minutes < 8 * 60):
        return 'domestic'
    return 'us' if minutes >= 20 * 60 or minutes < 8 * 60 else 'domestic'


def _fetch_economic_news_snapshot(market):
    if market == 'us':
        items = news_aggregator.get_general_news(
            alpha_api_key=os.environ.get('ALPHA_VANTAGE_API_KEY', '').strip(),
            finnhub_api_key=os.environ.get('FINNHUB_API_KEY', '').strip(),
            limit=_US_NEWS_LIMIT,
        )
    else:
        result = domestic_news.get_news(limit=_DOMESTIC_NEWS_LIMIT, item_kind='news')
        items = result.get('items', []) if isinstance(result, dict) else []
    items = news_window.recent_items(items, market)
    flash_news = list(items or [])
    if market == 'domestic':
        # 국내 일반뉴스 50개에 미국·글로벌 거시뉴스 20개를 보강한다.
        flash_news.extend(news_aggregator.get_general_news(
            alpha_api_key=os.environ.get('ALPHA_VANTAGE_API_KEY', '').strip(),
            finnhub_api_key=os.environ.get('FINNHUB_API_KEY', '').strip(),
            limit=_GLOBAL_NEWS_LIMIT,
        ))
    # DART는 국내 공시 원천이다. 미국 시장은 SEC EDGAR 공시를 사용한다.
    disclosures = (
        domestic_news.get_disclosures(limit=_DOMESTIC_DART_LIMIT)
        if market == 'domestic' else news_aggregator.get_sec_filings(limit=_DOMESTIC_DART_LIMIT)
    )
    import news_images
    return {'market': market, 'items': news_images.attach(items),
            'flash': news_images.attach(_build_flash_items(flash_news, disclosures, market)),
            'newsWindowHours': 24, 'newsTimeZone': news_window.MARKET_ZONES[market]}


def _build_flash_items(news_items, disclosures, market='domestic'):
    """속보 레일에 필요한 실적·공시·거시 이벤트를 정규화한다."""
    candidates = []
    for item in disclosures or []:
        title = str(item.get('title') or '').strip()
        text = title.lower()
        if not title:
            continue
        category = '실적' if item.get('category') == '실적' or any(token in text for token in ('실적', '영업이익', '순이익', '매출액', '잠정')) else '공시'
        candidates.append(dict(item, flashType=category, importance=100 if category == '실적' else 80))

    for item in news_window.recent_items(news_items, market):
        if not item or item.get('kind') == 'disclosure':
            continue
        title = str(item.get('title') or '').strip()
        text = title.lower()
        if not title:
            continue
        # '코스피, 美 PCE 부담에도 상승 출발' 같은 국내 시황은 지표 발표가 아니다. 지표 속보로 올리지 않는다.
        subject = (text.split(']', 1)[-1] if text.startswith('[') else text).lstrip(' "\'“‘')
        if market == 'domestic' and subject.startswith(('코스피', '코스닥')):
            continue
        macro = next(((label, weight) for label, terms, weight in _FLASH_MACRO_RULES if any(term in text for term in terms)), None)
        if macro:
            candidates.append(dict(item, flashType=macro[0], importance=macro[1]))

    unique = {}
    for item in candidates:
        key = item.get('id') or item.get('link') or item.get('title')
        if key not in unique or item.get('importance', 0) > unique[key].get('importance', 0):
            unique[key] = item
    result = list(unique.values())
    result.sort(key=lambda item: item.get('pubDate') or '', reverse=True)
    result.sort(key=lambda item: int(item.get('importance') or 0), reverse=True)
    return result[:100]


async def _economic_news_snapshot(market):
    cached = _economic_news_ws_cache.get(market)
    if cached and time.time() - cached['t'] < _ECONOMIC_NEWS_WS_CACHE_TTL_SEC:
        return cached['data']
    data = await asyncio.to_thread(_fetch_economic_news_snapshot, market)
    _economic_news_ws_cache[market] = {'t': time.time(), 'data': data}
    return data


async def _economic_news_broadcast_loop():
    global _economic_news_ws_task
    try:
        while _economic_news_ws_clients:
            await asyncio.sleep(_ECONOMIC_NEWS_WS_INTERVAL_SEC)
            if not _economic_news_ws_clients:
                break
            try:
                payload = await _economic_news_snapshot(_economic_news_market())
            except Exception as exc:
                logging.getLogger('main').warning('경제 종합뉴스 WebSocket 수집 실패: %s', type(exc).__name__)
                continue
            stale = []
            for client in tuple(_economic_news_ws_clients):
                try:
                    await client.send_json({'type': 'economic-news', 'data': payload})
                except Exception:
                    stale.append(client)
            for client in stale:
                _economic_news_ws_clients.discard(client)
    except asyncio.CancelledError:
        raise
    finally:
        _economic_news_ws_task = None


@app.websocket('/ws/economic-news')
async def economic_news_socket(websocket: WebSocket):
    """경제 종합뉴스를 공용 캐시에서 브라우저로 push한다."""
    global _economic_news_ws_task
    origin = websocket.headers.get('origin')
    if origin not in ALLOWED_BROWSER_ORIGINS:
        await websocket.close(code=1008)
        return
    # 공개 소켓이라 한 주소가 전체 자리를 다 차지하지 못하게 한다(2026-12-23 보안 점검).
    ip = websocket.client.host if websocket.client else 'unknown'
    same_ip = sum(1 for ws in _economic_news_ws_clients if ws.client and ws.client.host == ip)
    if len(_economic_news_ws_clients) >= _WS_MAX_CONNECTIONS or same_ip >= _WS_MAX_PER_IP:
        await websocket.close(code=1013)
        return

    await websocket.accept()
    _economic_news_ws_clients.add(websocket)
    try:
        payload = await _economic_news_snapshot(_economic_news_market())
        await websocket.send_json({'type': 'economic-news', 'data': payload})
        if _economic_news_ws_task is None or _economic_news_ws_task.done():
            _economic_news_ws_task = asyncio.create_task(_economic_news_broadcast_loop())
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logging.getLogger('main').warning('경제 종합뉴스 WebSocket 종료: %s', type(exc).__name__)
    finally:
        _economic_news_ws_clients.discard(websocket)


@app.websocket('/ws/quotes')
async def realtime_quote_socket(websocket: WebSocket):
    """관심종목용 실시간 체결가 중계.

    기본은 KIS 국내·미국 WebSocket이며, MARKET_BOARD_SOURCE=kiwoom 또는 KIS
    인증 미설정 시 기존 키움/Finnhub 중계로 폴백한다. 인증키는 서버 밖으로
    전달하지 않는다.
    """
    global _ws_active_connections
    origin = websocket.headers.get('origin')
    if origin != 'https://ghlee.tistory.com':
        await websocket.close(code=1008)
        return
    # 2026-11-11: 종목 실시간 체결은 관리자 세션만(수락 전 거절 - 데이터 미전송).
    if _access_denied(websocket) is not None:
        await websocket.close(code=1008)
        return

    raw_codes = (websocket.query_params.get('codes') or '').split(',')
    # 2026-09-14: 50종목 넘게 여는 화면(국내 주요종목 카드 250종목)도 받는다. 실시간 등록은
    # 앞 50종목까지만 하고 나머지는 REST 통합 시세 폴백으로 "지연" 갱신한다(realtime_quotes).
    domestic_codes = realtime_quotes.normalize_codes(raw_codes, limit=realtime_quotes.MAX_REQUEST_CODES)
    us_codes = []
    seen_us = set()
    for raw_code in raw_codes:
        if not str(raw_code or '').strip().upper().startswith('US:'):
            continue
        try:
            symbol = us_stocks.normalize_symbol(raw_code)
        except ValueError:
            continue
        if symbol not in seen_us:
            seen_us.add(symbol)
            us_codes.append(symbol)
    total_codes = domestic_codes + us_codes
    if not total_codes:
        await websocket.close(code=1008)
        return

    if _ws_active_connections >= _WS_MAX_CONNECTIONS:
        await websocket.close(code=1013)  # Try Again Later
        return

    await websocket.accept()
    _ws_active_connections += 1
    use_kis = (
        _market_board_source() == 'kis'
        and os.environ.get('KIS_APPKEY')
        and os.environ.get('KIS_APPSECRET')
    )
    if use_kis:
        relay_task = asyncio.create_task(
            realtime_quotes.relay_quotes(websocket, domestic_codes, us_codes)
        )
        finnhub_task = None
    else:
        relay_task = asyncio.create_task(
            realtime_quotes.relay_quotes(websocket, domestic_codes)
        ) if domestic_codes else None
        finnhub_task = asyncio.create_task(
            finnhub_realtime.stream_quotes(websocket, us_codes)
        ) if us_codes else None
    receive_task = asyncio.create_task(websocket.receive_text())
    try:
        while True:
            tasks = {task for task in (relay_task, finnhub_task, receive_task) if task}
            done, _ = await asyncio.wait(
                tasks,
                return_when=asyncio.FIRST_COMPLETED,
            )
            if relay_task and relay_task in done:
                await relay_task
                return
            if finnhub_task and finnhub_task in done:
                await finnhub_task
                return
            # 반드시 완료된 수신 태스크를 await해서 WebSocketDisconnect를 회수한다.
            # 회수하지 않으면 클라이언트가 닫힌 뒤에도 예외 태스크가 누적되어
            # "Cannot call receive once a disconnect message has been received"가 반복된다.
            if receive_task in done:
                await receive_task
            receive_task = asyncio.create_task(websocket.receive_text())
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logging.getLogger('main').warning(
            '관심종목 WebSocket 종료: %s', type(exc).__name__
        )
        try:
            await websocket.send_json({'type': 'error', 'message': '실시간 시세 연결이 종료되었습니다.'})
        except Exception:
            pass
    finally:
        _ws_active_connections -= 1
        tasks = [task for task in (relay_task, finnhub_task, receive_task) if task is not None]
        for task in tasks:
            if not task.done():
                task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        try:
            await websocket.close()
        except Exception:
            pass


def _market_indicator_snapshot(symbols):
    wanted = set(symbols or _MARKET_INDICATOR_SYMBOLS) & _MARKET_INDICATOR_SYMBOLS
    conn = db_schema.get_conn()
    try:
        latest = {row['symbol']: row for row in db_schema.load_all_future_prices(conn)}
        brent_contract = db_schema.load_future_contract(conn, 'BRENT') if 'BRENT' in wanted else None
        brent_chart = db_schema.load_future_chart(conn, 'BRENT', limit_days=14) if 'BRENT' in wanted else []
    finally:
        conn.close()
    brent_view = commodity_kis.public_brent_snapshot(latest.get('BRENT'), brent_chart) if 'BRENT' in wanted else {}
    result = []
    for symbol in sorted(wanted):
        row = brent_view if symbol == 'BRENT' else (latest.get(symbol) or {})
        commodity = foreign_futures.commodity_source_label(symbol) if symbol in ('WTI', 'GOLD') else None
        result.append({
            'symbol': symbol,
            'name': (latest.get(symbol) or {}).get('name'),
            'price': row.get('price'),
            'change': row.get('change'),
            'change_rate': row.get('change_rate'),
            'updated_at': row.get('updated_at'),
            'source': commodity[0] if commodity else {'BRENT': 'KIS 공식 해외선물 시세'}.get(symbol),
            'source_delay': commodity[1] if commodity else ('미확인' if symbol == 'BRENT' else None),
            'contract_code': brent_contract if symbol == 'BRENT' else None,
            'stale': row.get('stale', False),
            'market_closed': row.get('market_closed', False),
            'quote_status': row.get('quote_status'),
            'price_kind': row.get('price_kind'),
            'asof_date': row.get('asof_date'),
        })
    return result

# 2026-08-21: 기존엔 연결마다 독립 루프가 5초마다 자기만의 DB 커넥션을 열어 조회했다 -
# /ws/economic-news처럼 단일 브로드캐스트 루프가 공용 캐시를 한 번만 채우고 연결된 모든
# 클라이언트에 fan-out하도록 바꿔, 방문자 수와 무관하게 DB 조회를 한 번만 하도록 한다.
# 클라이언트마다 관심 심볼(symbols)이 다를 수 있어 심볼 집합은 클라이언트별로 들고 있다가
# 공용 스냅샷(항상 전체 심볼)에서 필터링해 보낸다.
_MARKET_INDICATOR_WS_INTERVAL_SEC = 5
_MARKET_INDICATOR_WS_CACHE_TTL_SEC = 4  # 브로드캐스트 주기보다 살짝 짧게 - economic-news와 동일한 이유
_market_indicator_ws_clients = {}  # websocket -> set(symbols)
_market_indicator_ws_task = None
_market_indicator_ws_cache = {'t': 0.0, 'data': None}


async def _market_indicator_snapshot_cached():
    cached = _market_indicator_ws_cache['data']
    if cached is not None and time.time() - _market_indicator_ws_cache['t'] < _MARKET_INDICATOR_WS_CACHE_TTL_SEC:
        return cached
    data = await asyncio.to_thread(_market_indicator_snapshot, _MARKET_INDICATOR_SYMBOLS)
    _market_indicator_ws_cache['t'] = time.time()
    _market_indicator_ws_cache['data'] = data
    return data


async def _market_indicator_broadcast_loop():
    global _market_indicator_ws_task
    try:
        while _market_indicator_ws_clients:
            await asyncio.sleep(_MARKET_INDICATOR_WS_INTERVAL_SEC)
            if not _market_indicator_ws_clients:
                break
            try:
                snapshot = await _market_indicator_snapshot_cached()
            except Exception as exc:
                logging.getLogger('main').warning('시장지표 WebSocket 수집 실패: %s', type(exc).__name__)
                continue
            received_at = datetime.now(timezone.utc).isoformat()
            stale = []
            for client, symbols in list(_market_indicator_ws_clients.items()):
                filtered = [row for row in snapshot if row['symbol'] in symbols]
                try:
                    await client.send_json({'type': 'market-indicators', 'data': filtered, 'receivedAt': received_at})
                except Exception:
                    stale.append(client)
            for client in stale:
                _market_indicator_ws_clients.pop(client, None)
    except asyncio.CancelledError:
        raise
    finally:
        _market_indicator_ws_task = None


@app.websocket('/ws/market-indicators')
async def market_indicators_socket(websocket: WebSocket):
    """시장·글로벌 지표의 서버 중계 스트림.

    브라우저에는 인증키를 내려주지 않고 VM DB의 최신 수집값만 전달한다. REST
    /futures가 초기·장애 시 폴백이고, 이 스트림은 페이지가 보이는 동안 5초마다
    최신 스냅샷과 수신 시각을 보낸다. /ws/economic-news와 동일하게 단일 브로드캐스트
    루프가 공용 캐시를 채워 모든 연결에 fan-out한다(연결마다 DB 재조회하지 않음).
    """
    global _ws_active_connections, _market_indicator_ws_task
    if websocket.headers.get('origin') != 'https://ghlee.tistory.com':
        await websocket.close(code=1008)
        return
    # Origin은 접속 사이트만 확인한다. 실제 시세 재분배는 서버가 검증한 관리자 세션만 허용한다.
    # 미인증/일반 회원/인증 설정 오류는 accept 전에 거절하여 첫 스냅샷도 노출하지 않는다.
    if _access_denied(websocket) is not None:
        await websocket.close(code=1008)
        return
    raw = (websocket.query_params.get('symbols') or '').split(',')
    symbols = {item.strip().upper() for item in raw if item.strip() in _MARKET_INDICATOR_SYMBOLS}
    if not symbols:
        symbols = set(_MARKET_INDICATOR_SYMBOLS)
    if _ws_active_connections >= _WS_MAX_CONNECTIONS:
        await websocket.close(code=1013)
        return
    await websocket.accept()
    _ws_active_connections += 1
    _market_indicator_ws_clients[websocket] = symbols
    try:
        snapshot = await _market_indicator_snapshot_cached()
        filtered = [row for row in snapshot if row['symbol'] in symbols]
        await websocket.send_json({
            'type': 'market-indicators',
            'data': filtered,
            'receivedAt': datetime.now(timezone.utc).isoformat(),
        })
        if _market_indicator_ws_task is None or _market_indicator_ws_task.done():
            _market_indicator_ws_task = asyncio.create_task(_market_indicator_broadcast_loop())
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logging.getLogger('main').warning('시장지표 WebSocket 종료: %s', type(exc).__name__)
    finally:
        _ws_active_connections -= 1
        _market_indicator_ws_clients.pop(websocket, None)
        try:
            await websocket.close()
        except Exception:
            pass


@app.get('/sector-quotes')
def sector_quotes_endpoint(request: Request, codes: str = Query(..., min_length=6, max_length=2099)):
    """카테고리 모니터링용 최대 300코드, 기존 시세 캐시·다운로드 잠금 공유."""
    _check_rate_limit('sector_quotes', request, max_per_window=20)
    try:
        normalized = domestic_quotes.normalize_codes(codes, max_codes=300)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    try:
        return envelope(domestic_quotes.fetch_quotes(normalized))
    except Exception as exc:
        raise _upstream_http_exception('카테고리 시세를 불러오지 못했습니다.', exc) from exc


@app.get('/market-atlas-rs')
def market_atlas_rs_endpoint(request: Request, codes: str = Query(..., min_length=6, max_length=2099)):
    """WICS Market Atlas axis inputs: confirmed DB daily closes, not live quotes.

    One bounded read on the same daily_prices snapshot, no outside I/O, no timer.
    2026-11-22 owner decision: public read (guests included); IP rate limit only.
    """
    _check_rate_limit('market_atlas_rs', request, max_per_window=12)
    try:
        normalized = domestic_quotes.normalize_codes(codes, max_codes=300)
        if any(not code.isdigit() for code in normalized):
            raise ValueError('domestic numeric stock codes only')
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    conn = db_schema.get_conn(read_only=True)
    try:
        snapshots = {market: index_daily_history.peek(market) for market in ('KOSPI', 'KOSDAQ')}
        return envelope(market_atlas_rs.read_snapshot(conn, normalized, snapshots))
    finally:
        conn.close()


@app.get('/market-atlas-quotes')
def market_atlas_quotes_endpoint(request: Request):
    """대동여지도 전종목 시세 묶음(공개). 가진 값을 바로 주고 오래됐으면 뒤에서 새로 받는다."""
    _check_rate_limit('market_atlas_snapshot', request, max_per_window=40)
    try:
        return envelope(market_atlas_quotes.snapshot())
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@app.get('/domestic-quotes')
def domestic_quotes_endpoint(request: Request, codes: str = Query(..., min_length=6, max_length=2099),
                             scope: str = ''):
    """공개 시세. 일반 조회는 30종목, 마켓 대동여지도는 300종목까지."""
    atlas = scope == 'market-atlas'
    if not atlas and len(codes) > 209:
        raise HTTPException(status_code=422, detail='일반 시세 조회는 최대 30종목입니다.')
    if atlas:
        _check_rate_limit('market_atlas_quotes', request, max_per_window=12)
    else:
        _check_rate_limit('domestic_quotes', request, max_per_window=60)
    try:
        normalized = domestic_quotes.normalize_codes(codes, max_codes=300 if atlas else domestic_quotes.MAX_CODES)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    try:
        return envelope(domestic_quotes.fetch_quotes(normalized))
    except Exception as exc:
        raise _upstream_http_exception('현재가를 불러오지 못했습니다.', exc) from exc


@app.get('/quote')
def quote(code: str = Query(..., min_length=6, max_length=6), x_api_key: str = Header(default=None)):
    """종목분석 펀더멘탈용 현재가 스냅샷.

    KIS FHKST01010100을 1차로 사용하고, 응답 실패·미설정 때만 키움 ka10001을
    사용한다. GAS의 기존 valuation 키와 호환되도록 KIS 필드에 키움식 별칭을
    덧붙여 반환한다.
    """
    require_api_key(x_api_key)
    errors = []
    kis_appkey = os.environ.get('KIS_APPKEY', '').strip()
    kis_appsecret = os.environ.get('KIS_APPSECRET', '').strip()
    if kis_appkey and kis_appsecret:
        try:
            token = kis_client.get_token(kis_appkey, kis_appsecret)
            raw = kis_client.fetch_domestic_quote(token, kis_appkey, kis_appsecret, code, market='UN')
            if not raw:
                raise RuntimeError('KIS 현재가 응답이 비어 있습니다.')
            result = dict(raw)
            result.update({
                'stk_nm': raw.get('hts_kor_isnm') or raw.get('stck_kor_isnm') or code,
                'cur_prc': raw.get('stck_prpr'),
                'pred_pre': raw.get('prdy_vrss'),
                'flu_rt': raw.get('prdy_ctrt'),
                'mac': raw.get('stck_avls'),
                'flo_stk': (float(raw['lstn_stcn']) / 1000
                            if raw.get('lstn_stcn') not in (None, '') else None),
                'listed_shares_thousand': (float(raw['lstn_stcn']) / 1000
                                           if raw.get('lstn_stcn') not in (None, '') else None),
                # KIS 계정/상품에 따라 유통주식수 필드가 생략될 수 있다. 가능한
                # 별칭은 그대로 전달해 GAS가 값이 있으면 표시하도록 한다.
                'dstr_stk': raw.get('dstr_stk') or raw.get('free_float_shares'),
                'dstr_rt': raw.get('dstr_rt') or raw.get('free_float_ratio'),
                'for_exh_rt': raw.get('hts_frgn_ehrt'),
            })
            if not result['dstr_stk'] and broker_quotes.available():
                # 2026-12-29: KIS는 유통주식수를 주지 않아 키움 값으로 채운다. 실패해도 나머지 시세는 그대로 보낸다.
                try:
                    result['dstr_stk'], result['dstr_rt'] = broker_quotes.share_float(code, datetime.now(timezone(timedelta(hours=9))))
                except Exception as exc:
                    logging.getLogger('main').warning('유통주식수 조회 실패(%s): %s', code, exc)
            return envelope(result)
        except Exception as exc:
            errors.append(exc)
            logging.getLogger('main').warning('KIS quote 실패(%s), 키움 폴백: %s', code, exc)

    try:
        token = get_kiwoom_token()
        res = kiwoom_client.call_tr(token, 'ka10001', '/api/dostk/stkinfo', {'stk_cd': code})
        return envelope(res)
    except HTTPException:
        raise
    except Exception as exc:
        errors.append(exc)
        primary_error = exc

    # 두 증권사 모두 실패했을 때만 공공데이터를 최종 보조 경로로 사용한다.
    for fallback_fetcher in (public_data.fetch_stock_quote, public_data.fetch_product_quote):
        try:
            fallback = fallback_fetcher(code)
            if fallback:
                return envelope(fallback)
        except Exception as fallback_error:
            logging.getLogger('main').warning(
                'quote 공공데이터 fallback 실패(%s): %s', code, type(fallback_error).__name__,
            )
    raise _upstream_http_exception('주식 시세를 불러오지 못했습니다.', primary_error) from primary_error


@app.get('/us-search')
def us_search(request: Request, q: str = Query(..., min_length=1, max_length=40),
              limit: int = Query(8, ge=1, le=20)):
    """미국주식 티커·회사명 검색 - 공통 종목검색에서 국내 검색과 함께 사용한다."""
    _check_rate_limit('us_search', request, max_per_window=30)
    try:
        return envelope(us_stocks.search(q, limit=limit))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except us_stocks.UsStockUnavailable as exc:
        raise _upstream_http_exception('미국주식 검색을 처리하지 못했습니다.', exc) from exc


@app.get('/us-quote/{symbol}')
def us_quote(request: Request, symbol: str = Path(..., min_length=1, max_length=12)):
    """미국 개별주식 현재가·등락·거래량·장 상태 조회."""
    _check_rate_limit('us_quote', request, max_per_window=60)
    try:
        return envelope(us_stocks.quote(symbol))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except us_stocks.UsStockUnavailable as exc:
        raise _upstream_http_exception('미국주식 시세를 불러오지 못했습니다.', exc) from exc


@app.get('/us-quotes')
def us_quotes(request: Request, symbols: str = Query(..., min_length=1, max_length=600)):
    """관심종목용 미국 시세 일괄 조회.

    브라우저가 종목마다 /us-quote를 동시에 호출하면 MY 페이지와 숨겨진 관심종목
    모듈이 같은 목록을 중복 조회하면서 분당 제한을 소모한다. 한 요청으로 최대
    50종목을 받고 서버 내부에서 제한된 동시성으로 공용 종목 캐시를 재사용한다.
    일부 종목 조회가 실패해도 성공한 종목은 즉시 반환한다.
    """
    _check_rate_limit('us_quotes', request, max_per_window=30)
    requested = []
    seen = set()
    for raw in symbols.split(','):
        try:
            symbol = us_stocks.normalize_symbol(raw)
        except ValueError:
            continue
        if symbol in seen:
            continue
        seen.add(symbol)
        requested.append(symbol)
        if len(requested) >= 50:
            break
    if not requested:
        raise HTTPException(status_code=400, detail='유효한 미국 종목 티커가 없습니다.')

    def load_one(symbol):
        try:
            return us_stocks.quote(symbol), None
        except Exception as exc:
            logging.getLogger('main').warning('미국 시세 일괄 조회 실패(%s): %s', symbol, type(exc).__name__)
            return None, symbol

    with ThreadPoolExecutor(max_workers=min(6, len(requested))) as pool:
        loaded = list(pool.map(load_one, requested))
    items = [row for row, _ in loaded if row]
    failed = [symbol for _, symbol in loaded if symbol]
    return envelope({
        'items': items,
        'requested': len(requested),
        'resolved': len(items),
        'failed': failed,
    })


@app.get('/us-orderbook/{symbol}')
def us_orderbook(request: Request, symbol: str = Path(..., min_length=1, max_length=12)):
    """미국주식 매도·매수 10호가 조회."""
    _check_rate_limit('us_orderbook', request, max_per_window=30)
    try:
        return envelope(us_stocks._kiwoom_orderbook(symbol))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except us_stocks.UsStockUnavailable as exc:
        raise _upstream_http_exception('미국주식 호가를 불러오지 못했습니다.', exc) from exc


@app.get('/us-options/{symbol}')
def us_options_summary(request: Request, symbol: str = Path(..., min_length=1, max_length=12)):
    """사이트 소유자가 요청한 미국 종목을 추적하고 저장된 옵션 결과를 읽는다."""
    denied = _access_denied(request)
    if denied is not None:
        return denied
    _check_rate_limit('us_options', request, max_per_window=20)
    try:
        symbol = alpaca_options.normalize_symbol(symbol)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from None
    alpaca_options.watch(symbol)
    return envelope(alpaca_options.latest(symbol))


@app.get('/us-chart/{symbol}')
def us_chart(request: Request, symbol: str = Path(..., min_length=1, max_length=12),
             timeframe: str = Query('minute', pattern='^(minute|daily)$'),
             tic_scope: str = Query('1')):
    """미국주식 분봉·일봉 차트 조회. 분봉은 1/3/5/30/60분 간격을 지원한다."""
    _check_rate_limit('us_chart', request, max_per_window=30)
    if tic_scope not in ('1', '3', '5', '30', '60'):
        raise HTTPException(status_code=400, detail='tic_scope는 1/3/5/30/60 중 하나여야 합니다.')
    try:
        return envelope(us_stocks.chart(symbol, timeframe=timeframe, tic_scope=tic_scope))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except us_stocks.UsStockUnavailable as exc:
        raise _upstream_http_exception('미국주식 차트를 불러오지 못했습니다.', exc) from exc


@app.get('/us-news/{symbol}')
def us_news(request: Request, symbol: str = Path(..., min_length=1, max_length=12),
            name: str = Query('', max_length=100)):
    """미국주식 종목 관련 최신 뉴스."""
    _check_rate_limit('us_news', request, max_per_window=20)
    try:
        ticker = us_stocks.normalize_symbol(symbol)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    query = ((name or '').strip() + ' ' + ticker).strip()
    items = news_aggregator.get_or_refresh_news(
        ticker,
        naver_fetcher=lambda: naver_news.search_news(
            query,
            os.environ.get('NAVER_APIHUB_CLIENT_ID'),
            os.environ.get('NAVER_APIHUB_CLIENT_SECRET'),
            display=10,
        ),
        alpha_api_key=os.environ.get('ALPHA_VANTAGE_API_KEY', '').strip(),
        finnhub_api_key=os.environ.get('FINNHUB_API_KEY', '').strip(),
        limit=10,
        search_terms=name,
    )
    items = news_window.recent_items(items, 'us')
    providers = sorted(set(item.get('provider') for item in items if item.get('provider')))
    return envelope({
        'symbol': ticker,
        'newsWindowHours': 24,
        'newsTimeZone': 'America/New_York',
        'query': query,
        'items': items,
        'providers': providers,
        'source': ' + '.join(providers) if providers else '뉴스 공급자 없음',
    })


@app.get('/us-analysis/{symbol}')
def us_analysis_endpoint(request: Request, symbol: str = Path(..., min_length=1, max_length=12)):
    """미국주식 재무·실적·전망·내부자 데이터를 캐시에서 조회한다."""
    _check_rate_limit('us_analysis', request, max_per_window=10)
    try:
        ticker = us_stocks.normalize_symbol(symbol)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    instrument = us_stocks.instrument_info(ticker)
    result = dict(us_analysis.get_analysis(
        ticker,
        finnhub_api_key=os.environ.get('FINNHUB_API_KEY', '').strip(),
        instrument_type=instrument['quote_type'],
    ))
    result['instrument'] = instrument
    if instrument['quote_type'] == 'ETF':
        result['etf_holdings'] = us_etf_holdings.get_holdings(ticker, instrument)
    instrument.pop('issuer_hint', None)
    return envelope(result)


@app.get('/ohlc/{code}')
def ohlc(code: str = Path(..., min_length=6, max_length=6), x_api_key: str = Header(default=None)):
    """일봉 OHLC(ka10081) 온디맨드 조회 - 종목분석 가격차트(gas의 getFlowChart)용.
    네이버 sise_day.naver 크롤링(FLOW_CHART_PAGES=74) 대체.
    2026-07-13: 쿼리스트링(?code=)이 붙은 요청만 GAS UrlFetchApp에서 도달 자체가 안 되는
    현상이 확인돼(nginx 액세스 로그에 구글 쪽 요청이 아예 안 찍힘) code를 경로 파라미터로
    옮김 - 원인 불명이지만 쿼리스트링 자체를 피하는 쪽으로 우회. 그래도 여전히 느린(키움
    실시간 호출) 첫 조회는 GAS에서 실패할 수 있어, 5분 메모리 캐시를 추가해 재조회는
    즉시 응답하도록 방어(_live_cache_get/_live_cache_put)."""
    require_api_key(x_api_key)
    cached = _live_cache_get(_ohlc_cache, code)
    if cached is not None:
        return envelope(cached)
    try:
        token = get_kiwoom_token()
        daily = kiwoom_market.fetch_daily_ohlc(token, code, max_days=None)
    except HTTPException:
        raise
    except Exception as primary_error:
        # 주식시세정보는 일별 OHLC를 제공하므로 실시간/분봉 대체가 아니라
        # 일봉 차트가 비어 버리는 상황을 막는 보조 경로로만 사용한다.
        try:
            daily = public_data.fetch_stock_ohlc(code, max_days=None)
        except Exception as fallback_error:
            logging.getLogger('main').warning(
                'ohlc 공공데이터 fallback 실패(%s): %s', code, type(fallback_error).__name__,
            )
            raise _upstream_http_exception('일봉 데이터를 불러오지 못했습니다.', primary_error) from primary_error
    if not daily:
        raise HTTPException(status_code=404, detail='일봉 데이터를 찾을 수 없습니다.')
    _live_cache_put(_ohlc_cache, code, daily)
    return envelope(daily)


# 종목분석 가격차트가 화면에 그릴 최근 캔들 수. gas의 FLOW_CHART_DISPLAY_DAYS와 같은 값이라
# 이관 전후로 차트 길이가 달라지지 않는다.
FLOW_CHART_DISPLAY_DAYS = 500


@app.get('/flow-chart/{code}')
def flow_chart(request: Request, code: str = Path(..., min_length=6, max_length=6),
               history: str = Query('1y', pattern='^(1y|5y)$'),
               market: str = Query('KRX', pattern='^(KRX|UN)$')):
    """종목분석 가격차트(일봉 + MA5/20/60/224 + 지지/저항).

    2026-09-03: gas의 ?action=flowChart를 그대로 옮겨온 것이다. GAS판은 자체 데이터가
    없이 이 VM의 /ohlc를 부른 뒤 이평선·지지저항만 계산해 넘겨주는 중간 경유지였는데,
    운영 실측에서 그 왕복이 28~30초씩 걸리다 타임아웃/404로 끝났다(2026-09-03 API Probe:
    30.4s 타임아웃, 재측정 28.1s → 404). 종목분석이 느린 가장 큰 원인이라 브라우저가
    VM을 직접 보게 한다.

    /investor-flow, /foreign-flow와 같은 공개 모델이다 - X-API-Key 없이 CORS로 블로그
    도메인만 허용하고 레이트리밋을 건다. 키움 호출량은 늘지 않는다: 지금도 GAS가 종목분석
    조회마다 이 VM의 /ohlc를 부르고 있고, 여기서는 그 왕복이 한 단계 줄어들 뿐이며
    _ohlc_cache(5분)를 그대로 공유한다.

    응답 형태는 gas getFlowChart와 동일하다({code, daily, ma, levels}) - 프론트
    (js/foreign-flow.js)가 두 경로를 같은 렌더 함수로 그릴 수 있어야 하기 때문이다.
    """
    _check_rate_limit('flow_chart', request)
    import chart_history
    try:
        daily = chart_history.get_daily(code, extended=(history == '5y'), token_getter=get_kiwoom_token, market=market)
    except chart_history.ChartHistoryBusy:
        raise HTTPException(status_code=503, detail='통합 일봉 조회 대기 중', headers={'Retry-After': '3'})
    if not daily or len(daily) < 30:
        raise HTTPException(status_code=404, detail='일봉 데이터를 찾을 수 없습니다.')

    # 이평선·지지저항은 pattern_detect의 것을 그대로 쓴다 - gas의 movingAverage_/
    # computeSupportResistance_와 같은 연산 순서를 이미 유지하고 있는 구현이라
    # 이관 전후 값이 달라지지 않는다(pattern_detect.moving_average 독스트링 참고).
    ma5 = pattern_detect.moving_average(daily, 'close', 5)
    ma20 = pattern_detect.moving_average(daily, 'close', 20)
    ma60 = pattern_detect.moving_average(daily, 'close', 60)
    ma224 = pattern_detect.moving_average(daily, 'close', 224)
    levels = pattern_detect.compute_support_resistance(daily)

    start = max(0, len(daily) - (1550 if history == '5y' else FLOW_CHART_DISPLAY_DAYS))
    return envelope({
        'code': code.upper(),
        'daily': daily[start:],
        'ma': {
            'ma5': ma5[start:],
            'ma20': ma20[start:],
            'ma60': ma60[start:],
            'ma224': ma224[start:],
        },
        'levels': levels,
        'historyAttempted': chart_history.history_attempted(code, market=market),
        'marketScope': market,
        'dataAsOf': daily[-1].get('date'),
        'source': 'Kiwoom ka10081 adjusted / chart_history',
    })


@app.get('/ohlc-minute/{code}')
def ohlc_minute(request: Request, code: str = Path(..., min_length=6, max_length=6),
                 tic_scope: str = Query('1')):
    """분봉 OHLC(ka10080) 온디맨드 조회 - js/stock-search.js 분봉 탭이 브라우저에서 직접 호출.
    2026-08-03: /ohlc(ka10081, 일봉, GAS 경유)와 달리 이건 /order-book, /foreign-flow와
    동일하게 공개(인증 없음) + CORS(ghlee.tistory.com만) + rate limit 패턴을 쓴다 - VM 시크릿을
    프론트 JS에 박아넣지 않기 위함. 실호출로 필드명(stk_min_pole_chart_qry 등) 검증 완료."""
    _check_rate_limit('ohlc_minute', request)
    if tic_scope not in kiwoom_market.MINUTE_TIC_SCOPES:
        raise HTTPException(status_code=400, detail='tic_scope는 1/3/5/10/15/30/45/60 중 하나여야 합니다.')
    cache_key = (code, tic_scope)
    cached = _live_cache_get(_ohlc_minute_cache, cache_key, ttl=_OHLC_MINUTE_CACHE_TTL)
    if cached is not None:
        return envelope(cached)
    try:
        token = get_kiwoom_token()
        minute = kiwoom_market.fetch_minute_ohlc(token, code, tic_scope=tic_scope)
    except HTTPException:
        raise
    except Exception as e:
        raise _upstream_http_exception('분봉 데이터를 불러오지 못했습니다.', e) from e
    if not minute:
        raise HTTPException(status_code=404, detail='분봉 데이터를 찾을 수 없습니다.')
    _live_cache_put(_ohlc_minute_cache, cache_key, minute)
    return envelope(minute)


_VOLUME_PROFILE_PRUNE_INTERVAL_SEC = 3600
_VOLUME_PROFILE_RETENTION_DAYS = 200  # 120거래일 + 주말/휴장일 여유분
_last_volume_profile_prune = [0.0]  # 리스트에 담아 클로저 밖에서도 재할당 가능하게


def _maybe_prune_volume_profile():
    now = time.time()
    if now - _last_volume_profile_prune[0] < _VOLUME_PROFILE_PRUNE_INTERVAL_SEC:
        return
    _last_volume_profile_prune[0] = now
    conn = None
    try:
        cutoff = (datetime.now(timezone.utc) + timedelta(hours=9) - timedelta(days=_VOLUME_PROFILE_RETENTION_DAYS)).strftime('%Y-%m-%d')
        conn = db_schema.get_conn()
        db_schema.prune_volume_profile_daily(conn, cutoff)
    except Exception:
        logging.getLogger('main').exception('volume_profile_daily 정리 실패')
    finally:
        if conn is not None:
            conn.close()


@app.get('/pbar-tratio/{code}')
def pbar_tratio(request: Request, code: str = Path(..., min_length=6, max_length=6),
                 days: int = Query(1, ge=1, le=120)):
    """가격대별 매물대(KIS FHPST01130000, [국내주식-196]) 온디맨드 조회 - 종목분석 매물대
    카드의 "실제 체결가" 뷰가 브라우저에서 직접 호출(js/foreign-flow.js wireAptTabs).
    KIS pbar-tratio 자체는 "오늘"치만 주지만(days=1과 동일), days>1이면 이 엔드포인트가
    호출될 때마다(=사용자가 실제로 조회한 종목만, 배치 없음) volume_profile_daily에 그날
    최신 누적 스냅샷을 UPSERT해두고, 저장된 과거 거래일과 오늘 실시간 응답을 가격별로
    합산해 반환한다 - 그래서 "최근 N일"은 항상 정확히 최근 N거래일이 아니라 "조회된 적
    있는 날짜 중 최근 N개"다(db_schema.load_volume_profile_days 참고, 뜸하게 조회되는
    종목은 커버리지가 듬성듬성할 수 있음 - 응답의 daysIncluded로 실제 반영된 거래일 수를
    알 수 있다). 응답의 avgPrice는 이 bins(실제 체결가·체결거래량) 기준 거래량 가중평균가
    (VWAP)로, 사용자가 자기 평단과 비교해볼 수 있게 계산해 넣는다. KIS_APPKEY/APPSECRET
    미설정이면(선택 환경변수) 503. /ohlc-minute와 동일하게 공개(인증 없음) + CORS +
    rate limit 패턴."""
    _check_rate_limit('pbar_tratio', request)
    kis_appkey = os.environ.get('KIS_APPKEY')
    kis_appsecret = os.environ.get('KIS_APPSECRET')
    if not kis_appkey or not kis_appsecret:
        raise HTTPException(status_code=503, detail='서버에 KIS_APPKEY/KIS_APPSECRET가 설정되지 않았습니다.')
    cache_key = (code, days)
    cached = _live_cache_get(_pbar_tratio_cache, cache_key)
    if cached is not None:
        return envelope(cached)
    try:
        kis_token = kis_client.get_token(kis_appkey, kis_appsecret)
        summary, rows = kis_client.fetch_pbar_tratio(kis_token, kis_appkey, kis_appsecret, code)
    except HTTPException:
        raise
    except Exception as e:
        raise _upstream_http_exception('매물대 데이터를 불러오지 못했습니다.', e) from e
    today_bins = {}
    for r in rows:
        price = kiwoom_market.to_num(r.get('stck_prpr'))
        volume = kiwoom_market.to_num(r.get('cntg_vol'))
        if price <= 0:
            continue
        today_bins[price] = today_bins.get(price, 0) + volume
    if not today_bins:
        raise HTTPException(status_code=404, detail='매물대 데이터를 찾을 수 없습니다.')

    today_kst = (datetime.now(timezone.utc) + timedelta(hours=9)).strftime('%Y-%m-%d')
    days_included = 1
    conn = None
    try:
        conn = db_schema.get_conn()
        db_schema.upsert_volume_profile_daily(
            conn, code, today_kst,
            [{'price': p, 'volume': v} for p, v in today_bins.items()],
        )
        if days > 1:
            hist_bins, hist_days = db_schema.load_volume_profile_days(conn, code, days - 1, exclude_date=today_kst)
            for h in hist_bins:
                today_bins[h['price']] = today_bins.get(h['price'], 0) + h['volume']
            days_included += hist_days
    except Exception:
        logging.getLogger('main').exception('volume_profile_daily 저장/조회 실패(%s) - 오늘 응답만으로 계속 진행', code)
    finally:
        if conn is not None:
            conn.close()
    _maybe_prune_volume_profile()

    bins = sorted(({'price': p, 'volume': v} for p, v in today_bins.items()), key=lambda b: b['price'])
    total_volume = sum(today_bins.values())
    # 평균단가(VWAP) = Σ(가격×거래량) / Σ(거래량) - price/volume이 실제 체결가·체결거래량
    # 이라 그대로 계산 가능(비중%이 아님, kis_client.fetch_pbar_tratio 독스트링 참고).
    avg_price = (sum(p * v for p, v in today_bins.items()) / total_volume) if total_volume > 0 else None
    result = {
        'currentPrice': kiwoom_market.to_num(summary.get('stck_prpr')) or None,
        'avgPrice': avg_price,
        'daysIncluded': days_included,
        'bins': bins,
    }
    _live_cache_put(_pbar_tratio_cache, cache_key, result)
    return envelope(result)


@app.get('/etf-components/{code}')
def etf_components_endpoint(request: Request, code: str = Path(..., min_length=6, max_length=6)):
    """ETF 구성종목(KIS FHKST121600C0, [국내주식-073] ETF구성종목시세) 온디맨드 조회.

    전략검색 > ETF 수익률 상위에서 ETF를 클릭하면 종목분석 대신 편입 종목·비중을
    보여준다(2026-08-14 요청). 파라미터(FID_COND_MRKT_DIV_CODE=J,
    FID_COND_SCR_DIV_CODE=11216)는 이 저장소에서 처음 쓰는 TR이라 공식 문서로
    확인 못 했지만, VM 실측(probe_etf_components.py, KODEX 200/069500)으로
    정상 응답(rt_cd=0)을 직접 확인했다. 국내주식으로만 구성된 ETF만 지원 -
    해외지수 추종 ETF는 이 TR에서 구성종목이 안 나올 수 있다(KIS 공식 안내,
    이 경우 components가 빈 배열로 온다 - 프론트에서 안내 문구로 처리).
    모의투자 미지원(KIS 공식 안내) - 반드시 실전 앱키로 호출해야 한다."""
    _check_rate_limit('etf_components', request)
    cached = _live_cache_get(_etf_components_cache, code, ttl=_ETF_COMPONENTS_TTL)
    if cached is not None:
        return envelope(cached)
    kis_appkey = os.environ.get('KIS_APPKEY')
    kis_appsecret = os.environ.get('KIS_APPSECRET')
    if not kis_appkey or not kis_appsecret:
        raise HTTPException(status_code=503, detail='서버에 KIS_APPKEY/KIS_APPSECRET가 설정되지 않았습니다.')
    try:
        kis_token = kis_client.get_token(kis_appkey, kis_appsecret)
        data = kis_client._get_domestic_quote(
            kis_token, kis_appkey, kis_appsecret,
            '/uapi/etfetn/v1/quotations/inquire-component-stock-price',
            'FHKST121600C0',
            {'FID_COND_MRKT_DIV_CODE': 'J', 'FID_INPUT_ISCD': code, 'FID_COND_SCR_DIV_CODE': '11216'},
        )
    except HTTPException:
        raise
    except Exception as e:
        raise _upstream_http_exception('ETF 구성종목을 불러오지 못했습니다.', e) from e
    summary = data.get('output1') or {}
    components = []
    for row in data.get('output2') or []:
        # prdy_ctrt(등락률)는 KIS 응답에 이미 부호가 붙어 온다(실측 확인 - 하락 종목은
        # "-2.11"처럼 마이너스가 포함됨) - 별도로 prdy_vrss_sign을 조합할 필요 없다.
        components.append({
            'code': row.get('stck_shrn_iscd'),
            'name': row.get('hts_kor_isnm'),
            'price': kiwoom_market.to_num(row.get('stck_prpr')) or None,
            'changeRatePct': kiwoom_market.to_num(row.get('prdy_ctrt')),
            'weightPct': kiwoom_market.to_num(row.get('etf_cnfg_issu_rlim')),
        })
    components.sort(key=lambda item: -(item['weightPct'] or 0))
    result = {
        'code': code,
        'price': kiwoom_market.to_num(summary.get('stck_prpr')) or None,
        'changeRatePct': kiwoom_market.to_num(summary.get('prdy_ctrt')),
        'nav': kiwoom_market.to_num(summary.get('nav')) or None,
        'navChangeRatePct': kiwoom_market.to_num(summary.get('nav_prdy_ctrt')),
        'componentCount': int(kiwoom_market.to_num(summary.get('etf_cnfg_issu_cnt')) or 0) or None,
        'components': components,
    }
    # 장중/장외 전환 시 KIS가 일시적으로 빈 output2를 반환할 수 있다.
    # 빈 결과를 10분 캐시하면 다음 클릭에서도 구성종목이 계속 없는 것처럼
    # 보이므로, 실제 구성종목이 확인된 응답만 캐시한다.
    if components:
        _live_cache_put(_etf_components_cache, code, result)
    return envelope(result)


@app.get('/investor-flow/{code}')
def investor_flow_endpoint(request: Request, code: str = Path(..., min_length=6, max_length=6), name: str = Query('')):
    """공매도/대차거래/연기금 수급 - scripts/fetch_investor_flow.py 로직 온디맨드 버전.
    2026-07-13: GAS를 거치지 않고 브라우저(js/foreign-flow.js)가 직접 호출하도록 전환됨
    (GAS->VM 구간 간헐적 장애 우회) - 그래서 X-API-Key 인증이 없다(CORS로만 제한, 위 주석
    참고). 2026-07-22: name은 원래 화면표시용 캐스메틱 필드라 안 받았는데, "위험" 승격
    게이트(investor_flow.apply_danger_override)가 KRX 공시 RSS에서 종목명으로 매칭해야 해서
    다시 필요해짐 - 프론트(js/foreign-flow.js)가 검색 시 이미 아는 한글명을 그대로 보내준다.
    캐시 키는 code만 쓰므로(동일 종목은 이름이 바뀌지 않음) name 누락 시(구버전 캐시 프론트 등)
    빈 문자열로 게이트만 조용히 꺼짐. 5분 메모리 캐시 적용."""
    _check_rate_limit('investor_flow', request)
    cached = _live_cache_get(_investor_flow_cache_mem, code)
    if cached is not None:
        return envelope(cached)
    try:
        token = get_kiwoom_token()
        result = investor_flow.fetch_stock(token, code, name, include_series=True)
    except HTTPException:
        raise
    except Exception as e:
        raise _upstream_http_exception('투자자 수급 데이터를 불러오지 못했습니다.', e) from e
    if result is None:
        raise HTTPException(status_code=404, detail='해당 종목의 공매도/대차/수급 데이터를 찾을 수 없습니다.')
    _live_cache_put(_investor_flow_cache_mem, code, result)
    return envelope(result)


FOREIGN_FLOW_DAY_OPTIONS = {5, 10, 20, 42, 63}  # 5일/10일/20일/2개월/3개월(영업일 근사) - 프론트 기간 선택 버튼과 1:1 대응


@app.get('/foreign-flow/{code}')
def foreign_flow_endpoint(request: Request, code: str = Path(..., min_length=6, max_length=6),
                           days: int = Query(kiwoom_market.FLOW_DEFAULT_DAYS)):
    """종목분석 메인 수급 표(개인·외국인·기관 순매매) - 2026-07-13: 네이버 frgn.naver 크롤링을
    1차로 대체하는 API 버전. 네이버 크롤링은 이제 백업 전용 - 프론트(js/foreign-flow.js)가
    이 엔드포인트를 먼저 시도하고 실패할 때만 GAS의 ?action=foreignFlow(네이버 경로)로
    폴백한다. /investor-flow와 동일하게 공개(인증 없음) + CORS 제한 + 5분 메모리 캐시.
    2026-07-19: 종가/거래량/개인/외국인/기관은 KIS(한국투자증권) API로 소스 교체(NXT 포함
    통합 집계라 Toss/키움HTS와 완전히 일치, kiwoom_market.fetch_foreign_inst_daily 독스트링
    참고) - KIS_APPKEY/APPSECRET 미설정이면 예전 키움 ka10045 경로로 자동 폴백.
    2026-07-19(2차): ?days= 로 기간 선택 지원(FOREIGN_FLOW_DAY_OPTIONS 외 값은 기본치로
    보정) - 캐시 키에 days를 같이 넣어야 1개월 조회 캐시가 1년 조회에 잘못 재사용되지
    않는다(코드만으로 캐시하면 서로 다른 기간 요청이 뒤섞임)."""
    _check_rate_limit('foreign_flow', request)
    if days not in FOREIGN_FLOW_DAY_OPTIONS:
        days = kiwoom_market.FLOW_DEFAULT_DAYS
    cache_key = '%s:%d' % (code, days)
    cached = _live_cache_get(_foreign_flow_cache_mem, cache_key)
    if cached is not None:
        return envelope(cached)
    try:
        token = get_kiwoom_token()
        daily = kiwoom_market.fetch_foreign_inst_daily(
            token, code,
            kis_appkey=os.environ.get('KIS_APPKEY'), kis_appsecret=os.environ.get('KIS_APPSECRET'),
            target_days=days,
        )
        conn = db_schema.get_conn()
        try:
            db_schema.upsert_investor_flow_daily(conn, code, daily)
        finally:
            conn.close()
    except HTTPException:
        raise
    except Exception as e:
        # KIS가 장중 제한되거나 일시 실패해도 직전에 저장한 확정 개인 수급을 우선 사용한다.
        conn = db_schema.get_conn()
        try:
            daily = db_schema.load_investor_flow_daily(conn, code)
        finally:
            conn.close()
        if not daily:
            raise _upstream_http_exception('외국인·기관 수급 데이터를 불러오지 못했습니다.', e) from e
        logging.getLogger('main').warning('foreign-flow DB 확정 데이터 폴백(%s): %s', code, type(e).__name__)
    # This endpoint is a display snapshot; before the daily confirmation window,
    # a same-day personal zero from old/fallback caches is not confirmed evidence.
    kst = time.gmtime(time.time() + 9 * 3600)
    today = time.strftime('%Y-%m-%d', kst)
    provisional = bool(daily and daily[0].get('date') == today and time.strftime('%H%M', kst) < '1540')
    if provisional:
        daily = [dict(row) for row in daily]
        daily[0]['ind_net'] = None
    result = foreign_flow_compute.build_result(code, daily)
    if result is None:
        raise HTTPException(status_code=404, detail='수급 데이터를 찾을 수 없습니다.')
    result['retrieved_at'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
    result['data_status'] = 'provisional' if provisional else 'daily'
    _live_cache_put(_foreign_flow_cache_mem, cache_key, result)
    return envelope(result)


@app.get('/foreign-flow/{code}/daily')
def investor_daily_endpoint(request: Request, code: str = Path(..., min_length=6, max_length=6),
                            days: int = Query(investor_daily.YEAR_DAYS)):
    """종목분석 투자자별 일별 매매 1년치(키움 [0796] 구성). 금액은 추정이 아니라 KIS가 주는 실제 금액(백만원)."""
    _check_rate_limit('investor_daily', request)
    code = code.upper()
    if not code.isalnum():
        raise HTTPException(status_code=400, detail='종목코드를 확인해 주세요.')
    days = investor_daily.PAGE_ROWS if days <= investor_daily.PAGE_ROWS else investor_daily.YEAR_DAYS
    cache_key = '%s:%d' % (code, days)
    cached = _live_cache_get(_investor_daily_cache_mem, cache_key)
    if cached is not None:
        return envelope(cached)
    try:
        result = investor_daily.fetch(code, days, os.environ.get('KIS_APPKEY'), os.environ.get('KIS_APPSECRET'), get_kiwoom_token)
    except Exception as e:
        raise _upstream_http_exception('투자자별 일별 매매를 불러오지 못했습니다.', e) from e
    if result['complete']:
        _live_cache_put(_investor_daily_cache_mem, cache_key, result)
    return envelope(result)


@app.get('/invest-opinion/{code}')
def invest_opinion_endpoint(request: Request, code: str = Path(..., min_length=6, max_length=6)):
    """종목분석 "평균 투자의견" 카드(2026-08-23 신설) - 토스증권의 "최근 3개월 애널리스트
    평균 투자의견"(FnGuide/Refinitiv 출처)을 참고한 국내 전용 버전. 우리는 그 유료 데이터
    계약이 없어 KIS 국내주식 종목투자의견(invest_opinion.py, FHKST663300C0)으로 대체 -
    최근 3개월 날짜별 관측치로 목표가 중앙값·매수/중립/매도 분포를 직접 계산한다. 공식
    응답에 증권사명·제목·원문 URL은 없으므로 별도 무료 원문 엔드포인트와 구분한다. 해외 종목은
    KIS에 대응 API가 없어 지원하지 않는다(사용자 확인). KIS_APPKEY/APPSECRET 미설정이면
    503, 그 기간에 리포트가 없는 종목(소형주 등)은 available:false로 응답한다(에러 아님).
    /foreign-flow/{code}와 동일하게 공개(인증 없음) + CORS + 5분 캐시."""
    _check_rate_limit('invest_opinion', request)
    kis_appkey = os.environ.get('KIS_APPKEY')
    kis_appsecret = os.environ.get('KIS_APPSECRET')
    if not kis_appkey or not kis_appsecret:
        raise HTTPException(status_code=503, detail='서버에 KIS_APPKEY/KIS_APPSECRET가 설정되지 않았습니다.')
    cached = _live_cache_get(_invest_opinion_cache, code)
    if cached is not None:
        return envelope(cached)
    try:
        token = kis_client.get_token(kis_appkey, kis_appsecret)
        result = invest_opinion.fetch_recent_opinion_summary(kis_client, token, kis_appkey, kis_appsecret, code)
    except HTTPException:
        raise
    except Exception as e:
        raise _upstream_http_exception('투자의견 데이터를 불러오지 못했습니다.', e) from e
    _live_cache_put(_invest_opinion_cache, code, result)
    return envelope(result)


@app.get('/research-reports/{code}')
def research_reports_endpoint(request: Request, code: str = Path(..., min_length=6, max_length=6)):
    """평균 투자의견 카드의 무료 원문 확인용 메타데이터.

    초기 종목분석 속도를 떨어뜨리지 않도록 카드의 "원문·근거 보기"를 열 때만 호출한다.
    KIS 응답 자체에는 원문 URL이 없으므로 Npay 증권의 공개 종목분석 목록에서 증권사 PDF
    링크를 읽어 제공한다. 두 공급원은 1:1 대응하지 않으며 이 사실도 응답에 명시한다.
    """
    _check_rate_limit('research_reports', request)
    cached = _live_cache_get(_research_reports_cache, code, ttl=60 * 60)
    if cached is not None:
        return envelope(cached)
    try:
        result = research_reports.fetch_recent_reports(code)
    except Exception as e:
        raise _upstream_http_exception('리포트 원문 목록을 불러오지 못했습니다.', e) from e
    _live_cache_put(_research_reports_cache, code, result)
    return envelope(result)


@app.get('/broker-targets/{code}')
def broker_targets_endpoint(request: Request, code: str = Path(..., min_length=6, max_length=6),
                            name: str = Query(..., min_length=1, max_length=30)):
    """종목분석 "증권사별 목표가(뉴스 보도)" - broker_news.py 참고(2026-12-22).

    KIS에는 증권사명이 붙은 의견 데이터가 없어(invest_opbysec 시험 결과 전부 0건), 서버의 네이버 뉴스
    공식 검색에서 "증권사+종목+목표가"가 한 문장에 있는 기사만 뽑는다. 호출마다 네이버 쿼터를 쓰므로
    종목당 1시간 캐시와 IP당 분당 10회 제한을 둔다. 원문 리포트가 아니라는 사실을 응답에 명시한다.
    종목분석 카드의 "산출 근거 보기"를 열 때만 호출한다. 검색 이름은 받은 name이 아니라 상장 목록의 이름을 쓴다.
    """
    _check_rate_limit('broker_targets', request, max_per_window=10)
    name = industry_classification.listed_names().get(code) if code.isdigit() else None
    if not name:
        raise HTTPException(status_code=400, detail='잘못된 종목 코드 또는 이름입니다.')
    client_id = os.environ.get('NAVER_APIHUB_CLIENT_ID')
    client_secret = os.environ.get('NAVER_APIHUB_CLIENT_SECRET')
    if not client_id or not client_secret:
        raise HTTPException(status_code=503, detail='서버에 네이버 뉴스 검색 키가 설정되지 않았습니다.')
    cached = _live_cache_get(_broker_targets_cache, code, ttl=60 * 60)
    if cached is not None:
        return envelope(cached)
    try:
        result = broker_news.fetch_broker_targets(code, name, client_id, client_secret, visitor=not _trusted_caller(request))
    except Exception as e:
        raise _upstream_http_exception('증권사별 목표가를 불러오지 못했습니다.', e) from e
    _live_cache_put(_broker_targets_cache, code, result)
    return envelope(result)


@app.get('/stock-disclosures/{code}')
def stock_disclosures_endpoint(request: Request, code: str = Path(..., min_length=6, max_length=6)):
    """종목분석 "공시" 탭 - 종목 하나의 최근 1년 DART 공시(stock_disclosures.py 참고, 2026-12-22).

    corp_code 한 건으로 list.json을 1~3회 조회하고 10분 캐시한다. 탭을 열 때만 호출하며 IP당 분당 10회
    제한을 둔다. DART 키 미설정이면 503, DART에 종목코드가 없으면 available:false(에러 아님).
    """
    _check_rate_limit('stock_disclosures', request, max_per_window=10)
    if not code.isdigit():
        raise HTTPException(status_code=400, detail='국내 종목 코드는 숫자 6자리여야 합니다.')
    api_key = os.environ.get('DART_API_KEY', '').strip()
    if not api_key:
        raise HTTPException(status_code=503, detail='서버에 DART_API_KEY가 설정되지 않았습니다.')
    cached = _live_cache_get(_stock_disclosures_cache, code, ttl=10 * 60)
    if cached is not None:
        return envelope(cached)
    try:
        result = stock_disclosures.fetch_disclosures(api_key, code)
    except Exception as e:
        raise _upstream_http_exception('공시 목록을 불러오지 못했습니다.', e) from e
    _live_cache_put(_stock_disclosures_cache, code, result)
    return envelope(result)


@app.get('/stock-ownership/{code}')
def stock_ownership_endpoint(request: Request, code: str = Path(..., min_length=6, max_length=6)):
    """종목분석 "내부자·지분" - DART 5% 대량보유와 임원·주요주주 보유 보고(stock_ownership.py, 2026-12-22).

    종목당 DART 2회 호출, 1시간 캐시, IP당 분당 10회. 매매 내역이 아니라 보유 보고임을 응답에 명시한다.
    """
    _check_rate_limit('stock_ownership', request, max_per_window=10)
    if not code.isdigit():
        raise HTTPException(status_code=400, detail='국내 종목 코드는 숫자 6자리여야 합니다.')
    api_key = os.environ.get('DART_API_KEY', '').strip()
    if not api_key:
        raise HTTPException(status_code=503, detail='서버에 DART_API_KEY가 설정되지 않았습니다.')
    cached = _live_cache_get(_stock_ownership_cache, code, ttl=60 * 60)
    if cached is not None:
        return envelope(cached)
    try:
        result = stock_ownership.fetch_ownership(api_key, code)
    except Exception as e:
        raise _upstream_http_exception('지분 보고를 불러오지 못했습니다.', e) from e
    _live_cache_put(_stock_ownership_cache, code, result)
    return envelope(result)


def _dart_detail(route, request, code, cache, ttl, fetch, message):
    """종목분석 탭을 열 때만 부르는 DART 상세 조회의 공통 절차(코드 확인·IP당 분당 10회·메모리 캐시)."""
    _check_rate_limit(route, request, max_per_window=10)
    if not code.isdigit():
        raise HTTPException(status_code=400, detail='국내 종목 코드는 숫자 6자리여야 합니다.')
    api_key = os.environ.get('DART_API_KEY', '').strip()
    if not api_key:
        raise HTTPException(status_code=503, detail='서버에 DART_API_KEY가 설정되지 않았습니다.')
    cached = _live_cache_get(cache, code, ttl=ttl)
    if cached is not None:
        return envelope(cached)
    try:
        result = fetch(api_key)
    except Exception as e:
        raise _upstream_http_exception(message, e) from e
    _live_cache_put(cache, code, result)
    return envelope(result)


@app.get('/stock-dilution/{code}')
def stock_dilution_endpoint(request: Request, code: str = Path(..., min_length=6, max_length=6)):
    """종목분석 공시 탭 "잠재 물량" - 미상환 전환사채·신주인수권부사채(stock_dilution.py, 2026-12-27)."""
    return _dart_detail('stock_dilution', request, code, _stock_dilution_cache, 6 * 60 * 60,
                        lambda key: stock_dilution.fetch_dilution(key, code), '잠재 물량을 불러오지 못했습니다.')


@app.get('/stock-cashflow/{code}')
def stock_cashflow_endpoint(request: Request, code: str = Path(..., min_length=6, max_length=6)):
    """종목분석 기업정보 탭 "현금흐름" - DART 현금흐름표 5개 결산과 올해 누적(fundamentals.fetch_cashflow, 2026-12-27)."""
    def fetch(key):
        corp_code = dart_client.get_corp_code_map(key).get(code)
        data = fundamentals.fetch_cashflow(key, corp_code) if corp_code else {'years': [], 'ytd': None}
        return dict(data, code=code, source='DART 현금흐름표', available=bool(data['years'] or data['ytd']))
    return _dart_detail('stock_cashflow', request, code, _stock_cashflow_cache, 12 * 60 * 60,
                        fetch, '현금흐름을 불러오지 못했습니다.')


@app.get('/industry-compare/{code}')
def industry_compare_endpoint(request: Request, code: str = Path(..., min_length=6, max_length=6)):
    """종목분석 기업정보 탭 "같은 업종 비교" - 재무 캐시와 일봉 종가로만 계산(industry_compare.py, 2026-12-27).
    시세에서 나온 값이라 /fundamentals와 같은 등급으로 보호한다(access_policy.RESTRICTED_PREFIXES)."""
    _check_rate_limit('industry_compare', request, max_per_window=30)
    if not re.fullmatch(r'[0-9A-Z]{6}', code):
        raise HTTPException(status_code=400, detail='잘못된 종목 코드입니다.')
    cache = load_fundamentals_cache_cached()
    if cache is None:
        raise HTTPException(status_code=503, detail='재무 자료가 아직 준비되지 않았습니다.')
    key = (code, cache.get('generatedAt'))
    cached = _live_cache_get(_industry_compare_cache, key, ttl=30 * 60)
    if cached is not None:
        return envelope(cached)

    def closes(codes):
        conn = db_schema.get_conn()
        try:
            return industry_compare.latest_closes(conn, codes)
        finally:
            conn.close()
    listed = market_atlas_quotes.listed_shares()
    result = industry_compare.build(code, cache['data'], closes, listed=listed)
    if listed:  # 상장주식 수가 준비되기 전의 결과는 보관하지 않는다.
        _live_cache_put(_industry_compare_cache, key, result)
    return envelope(result)


@app.get('/investor-flow-batch')
def investor_flow_batch(x_api_key: str = Header(default=None)):
    """batch_scan.py(하루 1회 크론)가 미리 계산해둔 섹터 풀 전체 캐시를 즉시 반환.
    실시간 키움 호출 없음 - GAS의 scanInvestSignal이 237종목을 한 번에 받아가는 용도."""
    require_api_key(x_api_key)
    if not os.path.exists(BATCH_CACHE_FILE):
        raise HTTPException(status_code=503, detail='배치 캐시가 아직 생성되지 않았습니다(batch_scan.py 첫 실행 대기 중).')
    with open(BATCH_CACHE_FILE, 'r', encoding='utf-8') as f:
        cached = json.load(f)
    investor_flow.normalize_cached_credit(cached)
    return envelope(cached)


@app.get('/fundamentals-batch')
def fundamentals_batch(x_api_key: str = Header(default=None)):
    """batch_scan.py(scan_fundamentals)가 하루 1회 미리 계산해둔 DART 재무제표(5년 실적
    추세 + 최근 분기 YoY) 캐시를 즉시 반환. /investor-flow-batch와 동일한 서빙 패턴.
    단일 종목 조회는 /fundamentals/{code}를 쓴다 - 이 엔드포인트는 배치 소비자 전용."""
    require_api_key(x_api_key)
    if not os.path.exists(FUNDAMENTALS_CACHE_FILE):
        raise HTTPException(status_code=503, detail='펀더멘탈 캐시가 아직 생성되지 않았습니다(batch_scan.py 첫 실행 대기 중).')
    with open(FUNDAMENTALS_CACHE_FILE, 'r', encoding='utf-8') as f:
        cached = json.load(f)
    return envelope(cached)


@app.get('/_diag/stock-totqy/{code}')
def stock_totqy_diag(request: Request, code: str = Path(..., min_length=6, max_length=6)):
    """임시 진단용(2026-08) - DART stockTotqySttus(주식의 총수 현황) 원본 응답을 그대로
    노출해 발행주식총수에 해당하는 실제 필드명을 확인한다(공식 문서 사이트가 이 환경에서
    접속 차단돼 필드명 미검증 - scripts/cloud-vm/dart_client.py의 call_stock_totqy 참고).
    필드명이 확정되면 fundamentals.py에 파싱을 붙이고(상장주식수 + 자본총계로 PER/PBR
    계산) 이 엔드포인트는 지운다 - ka10046 체결강도 붙일 때와 동일한 순서
    (docs/WORK_HISTORY.md 참고)."""
    _check_rate_limit('stock_totqy_diag', request, max_per_window=10)
    api_key = os.environ.get('DART_API_KEY', '').strip()
    if not api_key:
        raise HTTPException(status_code=503, detail='DART_API_KEY 환경변수가 설정되지 않았습니다.')
    try:
        corp_map = dart_client.get_corp_code_map(api_key)
        corp_code = corp_map.get(code)
        if not corp_code:
            raise HTTPException(status_code=404, detail='DART corp_code 매핑에 없는 종목코드입니다: %s' % code)
        # 사업보고서(11011)와 반기보고서(11012)를 둘 다 확인 - 최신 정기보고서가 어느 쪽에
        # 실제로 값이 채워지는지도 이 진단에서 같이 확인한다.
        year = datetime.now().year - 1
        annual = dart_client.call_stock_totqy(api_key, corp_code, year, '11011')
        half = dart_client.call_stock_totqy(api_key, corp_code, year, '11012')
    except HTTPException:
        raise
    except Exception as e:
        raise _upstream_http_exception('진단용 종목 데이터를 불러오지 못했습니다.', e) from e
    return envelope({'code': code, 'corp_code': corp_code, 'year': year, 'business_report': annual, 'half_report': half})




def load_fundamentals_cache_cached():
    """fundamentals_cache.json을 mtime이 바뀔 때만 다시 파싱해 메모리에 보관한다.
    전 종목 캐시라 파일이 크고, 단건 조회마다 재파싱하면 응답이 느려진다."""
    global _fundamentals_cache_mem
    if not os.path.exists(FUNDAMENTALS_CACHE_FILE):
        return None
    stat = os.stat(FUNDAMENTALS_CACHE_FILE)
    signature = (stat.st_mtime_ns, stat.st_size)
    if _fundamentals_cache_mem.get('signature') != signature:
        with open(FUNDAMENTALS_CACHE_FILE, 'r', encoding='utf-8') as f:
            cached = json.load(f)
        _fundamentals_cache_mem = {
            'signature': signature,
            'generatedAt': cached.get('generatedAt'),
            'data': cached.get('data') or {},
            'fetchedAt': cached.get('fetchedAt') or {},
        }
    return _fundamentals_cache_mem


@app.get('/fundamentals/{code}')
def fundamentals_single(code: str = Path(..., min_length=6, max_length=6),
                        x_api_key: str = Header(default=None)):
    """종목분석 펀더멘탈 탭용 단건 조회. GAS가 종목 하나를 보여주려고 전 종목 배치
    캐시(/fundamentals-batch, 수 MB)를 통째로 받아 파싱하던 걸 대체한다.
    데이터 소스와 계산은 그대로이고 응답에서 해당 종목만 잘라 준다.
    캐시에 없는 종목(DART 미제출·최근 상장·아직 스캔 전)은 fundamentals: null."""
    require_api_key(x_api_key)
    cache = load_fundamentals_cache_cached()
    if cache is None:
        raise HTTPException(status_code=503, detail='펀더멘탈 캐시가 아직 생성되지 않았습니다(batch_scan.py 첫 실행 대기 중).')
    entry = cache['data'].get(code)
    fetched_at = cache['fetchedAt'].get(code)
    if isinstance(entry, dict):
        # 화면 표시용 수집 시각(원본 캐시는 건드리지 않고 사본에만 넣는다).
        # per_share: 투자지표와 업종 비교가 함께 쓰는 EPS·BPS 기준(2026-12-31).
        entry = dict(entry, collected_at=fetched_at,
                     per_share=fundamentals.per_share(entry, market_atlas_quotes.listed_shares().get(code)))
    return envelope({
        'code': code,
        'fundamentals': entry,
        'fetchedAt': fetched_at,
    })


@app.get('/fundamentals-meta')
def fundamentals_meta(x_api_key: str = Header(default=None)):
    """GAS 캐시 무효화용 가벼운 버전 확인. generatedAt이 바뀌면(배치가 새로 저장하면) GAS의
    종목별 펀더멘탈 캐시 키가 바뀌어 새 공시가 6시간을 기다리지 않고 반영된다."""
    require_api_key(x_api_key)
    cache = load_fundamentals_cache_cached()
    return envelope({'generatedAt': (cache or {}).get('generatedAt')})


@app.get('/daily-scan-batch')
def daily_scan_batch(x_api_key: str = Header(default=None)):
    """daily_scan.py(하루 1회 크론)가 미리 계산해둔 차트패턴(4종)+눌림목+투자시그널
    전종목 스캔 결과를 즉시 반환. gas/ticker-proxy.gs의 getPatternScanResult()/
    getInvestSignalResult()가 이 엔드포인트를 호출해 원래 형태로 재포장한다."""
    require_api_key(x_api_key)
    if not os.path.exists(DAILY_SCAN_CACHE_FILE):
        raise HTTPException(status_code=503, detail='일일 스캔 캐시가 아직 생성되지 않았습니다(daily_scan.py 첫 실행 대기 중).')
    with open(DAILY_SCAN_CACHE_FILE, 'r', encoding='utf-8') as f:
        cached = json.load(f)
    return envelope(cached)


def load_daily_scan_cache_cached():
    """daily_scan_cache.json을 mtime이 바뀔 때만 다시 파싱해 메모리에 보관한다.
    전 종목 스캔 결과라 파일이 수 MB여서, 조회마다 재파싱하면 그 자체가 병목이 된다.
    load_fundamentals_cache_cached와 같은 방식이다."""
    global _daily_scan_cache_mem
    if not os.path.exists(DAILY_SCAN_CACHE_FILE):
        return None
    stat = os.stat(DAILY_SCAN_CACHE_FILE)
    signature = (stat.st_mtime_ns, stat.st_size)
    if _daily_scan_cache_mem.get('signature') != signature:
        with open(DAILY_SCAN_CACHE_FILE, 'r', encoding='utf-8') as f:
            cached = json.load(f)
        _daily_scan_cache_mem = {'signature': signature, 'data': cached}
    return _daily_scan_cache_mem['data']


# 2026-09-03: /flow-chart와 같은 이유로 브라우저가 VM을 직접 보게 하는 두 번째 묶음이다.
# API Probe 실측(GAS 경유): ?investSignal=1 8.59s, ?patternScan=1 24.07s. 같은 응답의
# 전송 바이트는 gzip 후 각각 230KB/22.8KB라 회선이 아니라 GAS 구간이 병목이다
# (VM은 이미 계산해둔 캐시 파일을 그대로 서빙한다).
#
# /investor-flow, /foreign-flow, /flow-chart와 같은 공개 모델이다 - X-API-Key 없이
# CORS로 블로그 도메인만 허용하고 레이트리밋을 건다. 담기는 값은 종목코드·종목명·가격·
# 등락률·차트 국면 같은 공개 시장 데이터뿐이고 계정정보나 키는 없다. 외부 API 호출량도
# 늘지 않는다: 하루 1회 배치가 만든 같은 캐시 파일을 읽을 뿐이다.
#
# 응답 형태는 gas/ticker-proxy.gs의 getInvestSignalResult()/getPatternScanResult()와
# 같아야 한다 - 프론트가 VM과 GAS 두 경로를 같은 렌더 함수로 그리고, VM이 막히면 GAS로
# 폴백하기 때문이다. 아래 재포장은 그 두 함수를 그대로 옮긴 것이다.
def _daily_scan_entry(cache_key, build, source_file=None):
    """일 1회만 바뀌는 응답을 미리 직렬화·압축해두고 그대로 재사용한다.

    2026-09-04 실측(운영, TTFB 기준): /invest-signal이 캐시 파일이 새로 쓰인 뒤
    **첫 호출만 18.5초**, 그 뒤 6연속 호출은 전부 1.00~1.14초로 편차가 없었다. 같은
    시각 /health는 0.30초라 서버 전반이 밀린 것도 아니었다 - 비싼 건 콜드 미스 한 번뿐이다.
    배치 스캔이 매일 파일을 새로 쓰므로, 손대지 않으면 **매일 첫 사용자가 그 18.5초를
    뒤집어쓴다**(프론트 데드라인 8초에 걸려 GAS로 폴백까지 하면 더 길어진다).
    그래서 만들어둔 바이트를 재사용하고, 아래 워머가 사용자보다 먼저 데운다.

    Content-Encoding을 직접 달면 GZipMiddleware는 그 응답을 건드리지 않는다
    (starlette GZipResponder가 기존 content-encoding을 보면 통과시킨다) - 이중 압축이
    나지 않는다. gzip을 못 받는 클라이언트를 위해 원본 바이트도 함께 들고 있는다.

    envelope()의 updatedAt은 호출 시각이라 응답마다 달라져 캐시가 무의미해진다.
    여기서는 대신 캐시 파일의 mtime을 쓴다 - 데이터가 만들어진 시각이라 의미도 더 맞다.

    캐시가 아직 없으면 None. 호출부가 503으로 바꾼다.
    """
    source_file = source_file or DAILY_SCAN_CACHE_FILE
    if not os.path.exists(source_file):
        return None
    stat = os.stat(source_file)
    signature = (stat.st_mtime_ns, stat.st_size)
    entry = _daily_scan_response_cache.get(cache_key)
    if entry and entry['signature'] == signature:
        return entry
    with _daily_scan_response_lock:
        # 락을 기다리는 동안 워머나 다른 요청이 이미 만들었을 수 있다.
        entry = _daily_scan_response_cache.get(cache_key)
        if entry and entry['signature'] == signature:
            return entry
        payload = {
            'success': True,
            'updatedAt': datetime.fromtimestamp(stat.st_mtime, timezone.utc).isoformat(),
            'data': build(),
        }
        raw = json.dumps(payload, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
        entry = {'signature': signature, 'raw': raw, 'gzip': gzip_lib.compress(raw, 6)}
        _daily_scan_response_cache[cache_key] = entry
        return entry


def _warm_daily_scan_responses():
    """캐시 파일이 바뀌면 사용자 요청보다 먼저 응답 바이트를 만들어둔다.

    /domestic-news 인덱스를 요청 경로가 아니라 startup에서 만든 것과 같은 이유다
    (2026-08-30, 6~13초 문제). 여기서는 배치 스캔이 파일을 새로 쓴 직후가 그 시점이라
    startup 한 번으로는 부족해 주기적으로 확인한다."""
    for cache_key, build in (('invest_signal', _build_invest_signal),
                             ('pattern_scan', _build_pattern_scan)):
        try:
            _daily_scan_entry(cache_key, build)
        except Exception:
            logging.getLogger('main').exception('일일 스캔 응답 예열 실패: %s', cache_key)


@app.on_event('startup')
def _warm_us_symbol_list():
    """미국 종목 목록(19,222행, 11.2MB)을 백그라운드로 미리 받아 둔다.

    사용자 요청 안에서 받으면 13초가 걸린다(VM 실측). 여기서 미리 받아 두면 첫 검색부터
    바로 나온다. 실패해도 검색은 야후·티커 폴백으로 동작하므로 서버 기동을 막지 않는다.
    """
    try:
        us_stocks.warm_symbol_list()
    except Exception:
        logging.getLogger('main').exception('미국 종목 목록 예열 시작 실패')


@app.on_event('startup')
def _start_daily_scan_warmer():
    def run():
        while True:
            try:
                # 2026-12-29 순환매 저녁 눌림: 거래일 15:32~15:58에 하루 한 번. 새 결과가 나오면 /pattern-scan 응답을 다시 만든다.
                if theme_rotation_scan.refresh_due():
                    _daily_scan_response_cache.pop('pattern_scan', None)
            except Exception:
                logging.getLogger('main').exception('순환매 저녁 눌림 계산 실패: 2분 뒤 재시도')
            try:
                # 2026-12-29 저녁 검색기 두 개의 날짜별 후보·결과. 분봉 조회는 저녁장이 끝난 뒤에만 몇 종목씩 한다.
                if evening_track.refresh_due():
                    _daily_scan_response_cache.pop('pattern_scan', None)
            except Exception:
                logging.getLogger('main').exception('저녁 검색기 결과 기록 실패')
            _warm_daily_scan_responses()
            try:
                earnings_calendar.refresh_due()
            except Exception:
                logging.getLogger('main').exception('calendar scheduled refresh failed; keeping last verified events')
            time.sleep(_DAILY_SCAN_WARM_INTERVAL_SEC)

    threading.Thread(target=run, name='daily-scan-warmer', daemon=True).start()


def _daily_scan_json_response(request, cache_key, build, source_file=None):
    entry = _daily_scan_entry(cache_key, build, source_file)
    if entry is None:
        raise HTTPException(status_code=503, detail='일일 스캔 캐시가 아직 생성되지 않았습니다(daily_scan.py 첫 실행 대기 중).')

    accepts_gzip = 'gzip' in (request.headers.get('accept-encoding') or '').lower() if request else False
    if accepts_gzip:
        return Response(content=entry['gzip'], media_type='application/json',
                        headers={'Content-Encoding': 'gzip', 'Vary': 'Accept-Encoding'})
    return Response(content=entry['raw'], media_type='application/json',
                    headers={'Vary': 'Accept-Encoding'})


@app.get('/invest-signal')
def invest_signal_result(request: Request):
    _check_rate_limit('invest_signal', request, max_per_window=30)
    return _daily_scan_json_response(request, 'invest_signal', _build_invest_signal)


def _build_invest_signal():
    # 파일 존재 확인은 _daily_scan_json_response가 이미 했다. 그 사이 파일이 사라지는
    # 경우까지만 방어한다 - 그때는 빈 응답이 낫고, 다음 요청에서 503이 된다.
    data = load_daily_scan_cache_cached() or {}
    signal = data.get('investSignal') or {}
    swing_scan = data.get('swingScan') or {}
    buckets = signal.get('buckets') or {}
    return {
        'scannedAt': data.get('generatedAt'),
        'universe': data.get('universe') or 0,
        'scanned': signal.get('scanned') or 0,
        'counts': signal.get('counts') or {},
        'buckets': {
            'activeBuy': buckets.get('적극 매수') or [],
            'buy': buckets.get('매수 우위') or [],
            'hold': buckets.get('보유') or [],
            'reduce': buckets.get('비중축소') or [],
            'sell': buckets.get('매도') or [],
        },
        'swingScan': {
            'modelVersion': swing_scan.get('modelVersion'),
            'scanned': swing_scan.get('scanned') or 0,
            'flowGroups': swing_scan.get('flowGroups') or {},
            'flowAnalysis': swing_scan.get('flowAnalysis'),
            'regimeCounts': swing_scan.get('regimeCounts') or {},
            'eventCounts': swing_scan.get('eventCounts') or {},
            'waveCoverage': swing_scan.get('waveCoverage') or {},
        },
    }


@app.get('/pattern-scan')
def pattern_scan_result(request: Request):
    _check_rate_limit('pattern_scan', request, max_per_window=30)
    return _daily_scan_json_response(request, 'pattern_scan', _build_pattern_scan)


def _build_pattern_scan():
    data = load_daily_scan_cache_cached() or {}
    pattern_scan = data.get('patternScan') or {}
    pullback_scan = data.get('pullbackScan') or {}
    patterns = pattern_scan.get('patterns') or {}
    long_term_items, long_term_summary = pattern_detect.validated_long_term_snapshot(pattern_scan)
    import shape_scan
    shape_selection = shape_scan.public_snapshot(data.get('shapeSelection'), basis=data.get('dataDate'))
    return {
        'shapeSelection': shape_selection,
        'scannedAt': data.get('generatedAt'),
        'universe': data.get('universe') or 0,
        'scanned': pattern_scan.get('scanned') or 0,
        'pullbackScannedAt': data.get('generatedAt'),
        'pullbackScanned': pullback_scan.get('scanned') or 0,
        'firstPullbackBreakoutReady': 'firstPullbackBreakout' in patterns,
        'longTermFilter': long_term_summary,
        'patterns': {
            'risingLows': patterns.get('risingLows') or [],
            # 2026-10-15: 판정·저장(scan_hits)은 되는데 응답에서 빠져 탭이 항상 비던 키.
            'shortTermMaBreakout': patterns.get('shortTermMaBreakout') or [],
            'maCloudBreakout': patterns.get('maCloudBreakout') or [],
            'longTermQuality': long_term_items,
            'doubleBottom': patterns.get('doubleBottom') or [],
            'invHeadShoulders': patterns.get('invHeadShoulders') or [],
            'boxRangeLow': patterns.get('boxRangeLow') or [],
            'openingGap': patterns.get('openingGap') or [],
            'pullback': pullback_scan.get('matches') or [],
            'firstPullbackBreakout': patterns.get('firstPullbackBreakout') or [],
            'angleMomentum': patterns.get('angleMomentum') or [],
            'gongpasan': patterns.get('gongpasan') or [],
            # 2026-09-04: 장중 스냅샷(volume_breakout_scan.py, 2026-09-22부터 09:05). 다른 탭은 전부
            # 장 마감 뒤 일봉 배치라 스캔 시각이 다르다 - 화면이 자체 시각을 쓰도록
            # volumeBreakoutScannedAt을 따로 내려준다.
            # 2026-10-15: '장중 거래량 급증' 검색기는 장중 감시(/volume-surge-live)와 같은 행 모양으로 기존 매집봉 추적(일봉, accumulationBar)을 함께 담는다.
            # 같은 종목은 한 행으로 합친다(volume_accumulation.merge_lists). 새 응답 키는 만들지 않는다.
            'volumeBreakout': volume_accumulation.merge_lists(patterns.get('accumulationBar') or [], patterns.get('volumeBreakout') or []),
        },
        'volumeBreakoutScannedAt': data.get('volumeBreakoutScannedAt'),
        # 2026-12-29 순환매 저녁 눌림: 장 마감 직후 따로 계산해 기준일·시각이 일봉 스캔과 다르다(관찰 전용).
        'themeRotation': theme_rotation_scan.load(),
        # 2026-12-29: 저녁 검색기 두 개의 날짜별 후보와 실제 결과 집계(주문 없음).
        'eveningTrack': evening_track.summary(),
        # 2026-10-15: 각도기·공파산은 일봉 배치가 끝난 뒤 직렬 실행돼 완료 시각이 다르다.
        'angleMomentumScannedAt': data.get('angleMomentumScannedAt'),
        'gongpasanScannedAt': data.get('gongpasanScannedAt'),
        # 2026-10-15: 급락 후 첫 눌림목 4단계(매집 관찰·상승 돌파·눌림 대기). patterns.gongpasan은 최종 지지 확인 전용으로 그대로.
        'gongpasanStages': data.get('gongpasanStages'),
        'angleMomentumBacktest': data.get('angleMomentumBacktest'),
        'gongpasanBacktest': data.get('gongpasanBacktest'),
    }


@app.get('/strategy-scan-batch')
def strategy_scan_batch(x_api_key: str = Header(default=None)):
    """strategy_scan.py(하루 1회 크론, daily_scan.py 20분 뒤)가 전종목을 미리 판정해둔
    결과를 즉시 반환. /daily-scan-batch와 동일한 서빙 패턴(캐시 파일을 그대로 읽어 반환) -
    전략검색 화면(js/strategy-search.js)이 이 엔드포인트를 호출한다. 응답은
    categories(카테고리id -> {name, methodology, sectors}) 구조 - 전략검색은 카테고리
    여러 개를 탭으로 보여주는 틀이고, 지금은 "저평가 종목"(펀더멘탈 점수 + 120일 이평 대비
    이격도 기준, WICS 섹터별 그룹) 1개뿐이지만 계속 추가될 예정이다. 2026-08 전까지는
    kisyaml 프리셋 전략 10개를 서빙했으나(strategy_scan.py docstring 참고) 변별력 부족
    피드백으로 전면 개편됐다."""
    require_api_key(x_api_key)
    if not os.path.exists(STRATEGY_SCAN_CACHE_FILE):
        raise HTTPException(status_code=503, detail='전략 스캔 캐시가 아직 생성되지 않았습니다(strategy_scan.py 첫 실행 대기 중).')
    with open(STRATEGY_SCAN_CACHE_FILE, 'r', encoding='utf-8') as f:
        cached = json.load(f)
    return envelope(cached)


def _build_strategy_scan():
    # Same public field projection as GAS getStrategyScanResult(). No collection.
    with open(STRATEGY_SCAN_CACHE_FILE, encoding='utf-8') as stream:
        cached = json.load(stream)
    fields = ('scanned', 'universe', 'skippedNoData', 'skippedIlliquid', 'skippedNoSector', 'skippedNoFundamentals')
    return industry_classification.display_rows(dict(scannedAt=cached.get('scannedAt'), categories=cached.get('categories') or {},
                **{key: cached.get(key) or 0 for key in fields}))


@app.get('/strategy-scan')
def strategy_scan_public(request: Request):
    _check_rate_limit('strategy_scan', request, max_per_window=30)
    return _daily_scan_json_response(request, 'strategy_scan', _build_strategy_scan, STRATEGY_SCAN_CACHE_FILE)


@app.get('/scan-performance')
def scan_performance(scanner: str = '', since: str = '', horizons: str = '1,3,5',
                     limit: int = 2000, x_api_key: str = Header(default=None)):
    """스캔(전략검색/차트검색) 히트 종목의 사후 수익률.

    scan_hits에 남은 그날의 히트와 기준가를 daily_prices와 대조해 D+거래일 수익률을
    계산한다(scan_forward.py). 수익률은 저장하지 않고 매 조회마다 계산하므로 일봉이
    정정되면 결과도 따라 정정된다.

    기준가는 스캔 시점 종가라 실제 체결가가 아니다. 이 응답은 "조건의 사후 분포"이지
    매매 성과가 아니며, 화면 문구에서 그 구분을 지우면 안 된다.

    scanner: 'strategy:undervalued' / 'pattern:doubleBottom' 같은 단일 스캐너로 좁힌다.
    since: 'YYYY-MM-DD' 이후 스캔분만.
    horizons: 쉼표 구분 거래일 수(기본 1,3,5).
    """
    require_api_key(x_api_key)
    try:
        parsed = [int(h) for h in horizons.split(',') if h.strip()]
    except ValueError:
        raise HTTPException(status_code=400, detail='horizons는 쉼표로 구분한 정수여야 합니다.')
    if not parsed:
        raise HTTPException(status_code=400, detail='horizons가 비어 있습니다.')
    conn = db_schema.get_conn()
    try:
        result = scan_forward.forward_returns(
            conn, scanner=scanner or None, since=since or None,
            horizons=parsed, limit=max(1, min(int(limit), 20000)))
    finally:
        conn.close()
    return envelope(result)


_US_ETF_DAILY_TTL = 15 * 60
_us_etf_cache = {}


def _us_daily_series(symbols):
    """미국 ETF 일봉(us_stocks.chart daily = Yahoo 2년, 심볼별 캐시)을 동시에 받는다. 실패한 심볼은 빈 목록."""
    def one(symbol):
        try:
            return symbol, (us_stocks.chart(symbol, timeframe='daily') or {}).get('points') or []
        except Exception as exc:
            logging.getLogger('main').warning('us etf daily %s failed: %s', symbol, type(exc).__name__)
            return symbol, []
    with ThreadPoolExecutor(max_workers=4) as pool:
        return dict(pool.map(one, symbols))


def _us_etf_payload(kind):
    import us_market_etf
    cached = _us_etf_cache.get(kind)
    if cached and time.time() - cached['t'] < _US_ETF_DAILY_TTL:
        return cached['data']
    if kind == 'rotation':
        symbols = [us_market_etf.BENCHMARK] + [s for s, _ in us_market_etf.SECTOR_ETFS]
        data = us_market_etf.compute_rotation(_us_daily_series(symbols))
    else:
        data = us_market_etf.etf_returns(_us_daily_series([s for s, _ in us_market_etf.MAJOR_ETFS]))
    _us_etf_cache[kind] = {'t': time.time(), 'data': data}
    return data


@app.get('/us-sector-rotation')
def us_sector_rotation_endpoint(request: Request):
    """미국장 업종 로테이션(2026-10-04): SPDR 섹터 ETF 11개를 SPY 대비 상대강도로 유입·주도·둔화·이탈 분류.

    국내판과 같은 분류기·응답 모양(us_market_etf.compute_rotation). 15분 캐시, 공개 읽기 전용.
    """
    _check_rate_limit('us_sector_rotation', request, max_per_window=60)
    return envelope(_us_etf_payload('rotation'))


@app.get('/us-etf-returns')
def us_etf_returns_endpoint(request: Request):
    """홈 미국 시장 카드 아래 주요 ETF 수익률(1일·1주·1개월·연초 이후, 2026-10-04). 15분 캐시."""
    _check_rate_limit('us_etf_returns', request, max_per_window=60)
    payload = _us_etf_payload('returns')
    live = us_stocks.regular_etf_now([it['symbol'] for it in payload.get('items') or []])
    if live is not None:
        payload = dict(payload, live=True, items=[
            # 정규장의 1일은 '지금'과 같은 값(KIS 전일 종가 대비)이다. 일봉 공급처의 오늘 행·빠진 날에 기대지 않는다.
            dict(it, now=live.get(it['symbol']), **({'return1d': live[it['symbol']]['rate']} if it['symbol'] in live else {}))
            for it in payload.get('items') or []])
    return envelope(payload)


@app.get('/sector-rotation')
def sector_rotation_endpoint(request: Request, period: int = 5, day: date | None = Query(default=None, alias='date')):
    """업종 로테이션(유입·주도·둔화·이탈). 일봉 확정값으로 서버에서 계산하고 5분 캐시한다. 공개 읽기 전용."""
    _check_rate_limit('sector_rotation', request, max_per_window=60)
    import sector_rotation
    if period not in (5, 20, 40):
        raise HTTPException(status_code=422, detail='5·20·40일 중 선택해 주세요.')
    if day and day > market_temp_extras.close_basis(datetime.now(market_temp.KST)):
        raise HTTPException(status_code=422, detail='마감된 기준일을 선택해 주세요.')
    now = time.time()
    cache_key = (period, day.isoformat() if day else None)
    if cache_key not in _sector_rotation_cache and len(_sector_rotation_cache) >= 48:
        oldest = min(list(_sector_rotation_cache.items()), key=lambda item: item[1].get('at', 0))[0]
        _sector_rotation_cache.pop(oldest, None)
    slot = _sector_rotation_cache.setdefault(cache_key, {})
    cached = slot.get('payload')
    if cached and now - slot.get('at', 0) < 300:
        return envelope(cached)
    conn = db_schema.get_conn(read_only=day is not None or period != 5)
    try:
        payload = sector_rotation.build_payload(conn, industry_classification.groups(), period=period, as_of=day.isoformat() if day else None)
    finally:
        conn.close()
    slot.update(at=now, payload=payload)
    return envelope(payload)


@app.get('/sector-rotation/{sector}')
def sector_rotation_detail_endpoint(sector: str, request: Request):
    """한 업종의 로테이션 상세와 대표 강세 종목."""
    _check_rate_limit('sector_rotation', request, max_per_window=60)
    import sector_rotation
    conn = db_schema.get_conn()
    try:
        detail = sector_rotation.sector_detail(conn, industry_classification.groups(), sector)
    finally:
        conn.close()
    if not detail:
        raise HTTPException(status_code=404, detail='업종 로테이션 데이터가 없습니다.')
    return envelope(detail)


_sector_rotation_cache = {}


@app.get('/pattern-tracks')
def pattern_tracks_public(request: Request, scanner: str, view: str = 'all',
                          days: int = 90, limit: int = 100):
    """패턴 포착 종목의 사후 추적(포착 스냅샷 + 현재 상태)과 검색기 통계. 공개 읽기 전용.

    view: active(추적 중) / closed / success(돌파 성공) / failed(돌파 실패) / all. 포착 기록은 삭제되지 않는다.
    상태·수익률은 종가 기준 판정이며 매매 성과나 추천이 아니다.
    """
    _check_rate_limit('pattern_tracks', request, max_per_window=30)
    if not scanner.startswith('pattern:') or len(scanner) > 60:
        raise HTTPException(status_code=400, detail='scanner는 pattern:<키> 형식이어야 합니다.')
    if view not in ('active', 'closed', 'success', 'failed', 'all'):
        raise HTTPException(status_code=400, detail='view는 active/closed/success/failed/all 중 하나여야 합니다.')
    import pattern_tracker
    days = max(1, min(int(days), 365))
    conn = db_schema.get_conn()
    try:
        result = {
            'scanner': scanner,
            'stats': pattern_tracker.tracker_stats(conn, scanner, days=days),
            'tracks': pattern_tracker.list_tracks(conn, scanner, view=view, days=days, limit=limit),
        }
    finally:
        conn.close()
    return envelope(result)


@app.get('/scan-performance-public')
def scan_performance_public(request: Request, scanner: str = '', since: str = '',
                            horizons: str = '1,3,5,20', limit: int = 300):
    """브라우저용 스캔 사후 추적 요약.

    /scan-performance는 운영·진단용이라 API 키가 필요하다. 화면의 차트검색/전략검색은
    "언제 추천했고 지금까지 몇 %"를 보여주기 위해 민감정보가 아닌 scan_hits·daily_prices
    계산 결과만 제한된 건수로 공개한다.
    """
    _check_rate_limit('scan_performance_public', request, max_per_window=30)
    try:
        parsed = [int(h) for h in horizons.split(',') if h.strip()]
    except ValueError:
        raise HTTPException(status_code=400, detail='horizons는 쉼표로 구분한 정수여야 합니다.')
    if not parsed:
        raise HTTPException(status_code=400, detail='horizons가 비어 있습니다.')
    parsed = sorted({h for h in parsed if 1 <= h <= 60})
    if not parsed:
        raise HTTPException(status_code=400, detail='horizons는 1~60 거래일 범위여야 합니다.')
    conn = db_schema.get_conn()
    try:
        result = scan_forward.forward_returns(
            conn, scanner=scanner or None, since=since or None,
            horizons=parsed, limit=max(1, min(int(limit), 1500)))
    finally:
        conn.close()
    return envelope(result)


# 분봉을 "읽을 수 있는" 심볼 집합 - domestic_futures.MINUTE_SYMBOLS(주간선물만, 도메스틱
# 수집기 자신이 갱신하는 범위)와 night_futures_ws.py가 별도 소스(KIS 웹소켓)로 채우는
# KOSPI200_NIGHT을 합친 것. 아래 futures() 독스트링 2026-08-05 항목 참고.
_MINUTE_CHART_READ_SYMBOLS = domestic_futures.MINUTE_SYMBOLS | {'KOSPI200_NIGHT'}


def _futures_entry(result):
    """/futures 응답을 미리 직렬화·gzip해서 캐시에 함께 넣는다.

    2026-09-04 실측(운영, GitHub 러너에서): `/futures?days=365`가 TTFB 2.56초,
    `?interval=day&days=250`이 TTFB 3.71초였다. 비압축 본문이 1.36MB / 1.10MB다.
    3초 간격으로 같은 URL을 두 번 불러도 두 번째가 빨라지지 않았다 - `_futures_cache`는
    파이썬 리스트만 들고 있고 `envelope()` 직렬화는 매 요청 다시 했기 때문이다.

    이게 화면에서 문제가 된 경로(2026-09-04 사용자 스크린샷): js/kospi-futures.js와
    js/overnight-market.js가 이 큰 요청을 10초 abort로 건다. 러너에서 2.5~3.7초면
    휴대폰 4G에서는 그 두 배가 쉽게 나오고, 한 번 삐끗하면 10초를 넘겨 차트가 통째로
    비고 "시세를 불러오지 못했어요"가 뜬다.

    /invest-signal에 쓴 것과 같은 방식이다: 만들어둔 바이트를 그대로 재사용하고,
    Content-Encoding을 직접 달아 GZipMiddleware가 건드리지 않게 한다(이중 압축 방지).
    gzip을 못 받는 클라이언트를 위해 원본 바이트도 함께 들고 있는다.
    """
    payload = json.dumps(envelope(result), ensure_ascii=False, default=str).encode('utf-8')
    return {'raw': payload, 'gzip': gzip_lib.compress(payload, 6), 'data': result}


def _futures_response(request, entry):
    accepts_gzip = 'gzip' in (request.headers.get('accept-encoding') or '').lower() if request else False
    headers = {'Vary': 'Accept-Encoding'}
    if entry.get('stored_only'):
        headers['X-Market-Read-Mode'] = 'stored'
    if accepts_gzip:
        headers['Content-Encoding'] = 'gzip'
        return Response(content=entry['gzip'], media_type='application/json',
                        headers=headers)
    return Response(content=entry['raw'], media_type='application/json',
                    headers=headers)


@app.get('/home-session-chart')
def home_session_prices(request: Request):
    """Read-only 30-minute US/night home charts; no provider calls."""
    _check_rate_limit('home-session-chart', request, max_per_window=30)
    return {'success': True, 'data': home_session_chart.get_results()}


# 2026-11-21: 기본 /futures 응답에는 싣지 않고 symbols로 명시 요청할 때만 내려주는 심볼(선물 베이시스용 KOSPI200 현물).
_EXPLICIT_ONLY_FUTURES_SYMBOLS = ('KOSPI200', 'QQQ', 'SPY', 'SOXX') + foreign_futures.EXTRA_EQUITY_ETF_KEYS
_CALENDAR_MACRO_SYMBOLS = ('US_INITIAL_CLAIMS', 'US_DURABLE_GOODS', 'US_FACTORY_ORDERS', 'US_HOUSING_STARTS',
                           'US_NEW_HOME_SALES', 'US_INDUSTRIAL_PRODUCTION', 'US_TRADE_BALANCE', 'US_PRODUCTIVITY')

@app.get('/futures/investor-flow')
def futures_investor_flow_endpoint(request: Request):
    """Admin-only via existing /futures prefix; KOSPI200 whole-market net contracts."""
    _check_rate_limit('futures_investor_flow', request, max_per_window=20)
    result = investor_trend.get_futures_result(os.environ.get('KIS_APPKEY'), os.environ.get('KIS_APPSECRET'))
    return envelope(dict(result, **investor_trend.get_futures_history()))


@app.get('/futures')
def futures(request: Request, interval: str = 'day', days: int = 90, symbols: str = '', stored_only: bool = False):
    """보조지수/코스피 선물 페이지 전용 - 미국 현물지수 3종+선물 3종/SOX/VIX/WTI(네이버) +
    코스피200 주간/야간선물(네이버+KIS) + 원/달러 환율(네이버) 현재가+최근 일봉을 하나로 묶어
    반환. stored_only=True는 기존 DB/캐시만 읽으며 환율 현재가 보강 외부 호출도 하지 않는다.
    방문자 브라우저가 직접 호출(인증 없음, CORS로 블로그 도메인만 제한) - /investor-flow와
    동일한 패턴.
    2026-07-16: order에 'DOW'가 빠져 있던 버그 수정(foreign_futures.py의 SYMBOLS에는 있었지만
    이 목록에 반영이 안 돼 DOW 카드가 계속 '데이터 없음'이었을 것) + domestic_futures.py의
    KOSPI200_DAY/USDKRW 추가.
    2026-07-16(2차): 나스닥종합지수/S&P500지수/다우존스지수(현물) 추가, 코스피 현물지수
    (KOSPI_CASH)는 어느 페이지에서도 안 쓰게 돼 제거.
    2026-07-16(3차): KOSPI_CASH 제거가 "과거 일봉 데이터가 신뢰 불가"라는 잘못된 판단
    때문이었음이 밝혀져 정정 - 코스피/코스닥(KOSPI/KOSDAQ)을 정식으로 다시 추가했다
    (관심지수 리본 미니차트용, domestic_futures.py 상단 주석 참고).
    2026-07-16(4차): 코스피 선물 페이지의 분봉/일봉/주봉 전환 + 일봉 범위 확대 지원.
    days는 기존 호출부(관심지수 리본/보조지수)의 기본 동작을 안 건드리려고 기본값을 90으로
    유지하고, 코스피 선물 페이지만 명시적으로 더 큰 값을 요청한다. interval='minute'는
    _MINUTE_CHART_READ_SYMBOLS에 있는 심볼만 분봉으로 바뀌고 나머지는 그 심볼에 분봉 소스가
    없어 평소처럼 일봉을 반환한다(부분 적용 - 에러 아님).
    2026-07-16(5차): 야간선물도 분봉 지원 추가(MINUTE_SYMBOLS에 KOSPI200_NIGHT 포함) +
    미결제약정(oi/oi_change) 필드 노출(야간선물만 값이 있고 나머지 심볼은 null).
    2026-07-31: symbols(쉼표 구분) 파라미터 추가 - 응답에 실을 심볼을 아래 order 화이트리스트
    안에서만 좁힌다. 코스피 선물 페이지는 선물 2개만 쓰는데 21개 심볼 전체를 매번 받아
    분봉 요청이 브라우저 타임아웃(10초)에 걸리던 문제 대응. 미지정이면 기존과 완전히 동일하게
    전체를 반환하므로 관심지수 리본/보조지수 등 기존 호출부는 영향 없다.
    2026-07-31(2차): 같은 파라미터 조합에 대한 짧은 TTL 메모리 캐시(_FUTURES_TTL) 추가 -
    리본/페이지/GAS가 같은 쿼리를 겹쳐 호출하던 중복 DB 조회를 없앤다.
    2026-08-05: 야간선물 분봉이 아예 응답에 안 실리는 회귀 수정 - 2026-08-03에
    domestic_futures.MINUTE_SYMBOLS에서 KOSPI200_NIGHT을 뺀 건 "도메스틱 수집기 자신이 갱신할
    심볼"(쓰기 범위, night_futures_ws.py가 이미 별도로 채우고 있어 도메스틱 수집기까지 손대면
    서로 덮어쓰는 버그가 있었음)만 좁힌 것이었는데, 아래 분봉 판정이 같은 집합을 "분봉이
    존재할 수 있는 심볼"(읽기 범위) 게이트로도 재사용하고 있어 KOSPI200_NIGHT 분봉까지 통째로
    빠지는 부작용이 있었다. 이제 _MINUTE_CHART_READ_SYMBOLS(아래)로 분리한다."""
    _check_rate_limit('futures', request, max_per_window=30)
    days = max(1, min(days, 500))
    if stored_only:
        # Same-key misses share one DB read and one serialized response.
        key = (interval, days, symbols, stored_only)
        with _stored_futures_locks[hash(key) % len(_stored_futures_locks)]:
            return _read_futures(request, interval, days, symbols, stored_only)
    return _read_futures(request, interval, days, symbols, stored_only)


def _read_futures(request, interval, days, symbols, stored_only):
    started = time.time()
    cache_key = (interval, days, symbols, stored_only)
    cached = _futures_cache.get(cache_key)
    if cached is not None and started - cached['t'] < _FUTURES_TTL:
        _futures_cache.move_to_end(cache_key)
        return _futures_response(request, cached)
    conn = db_schema.get_conn()
    try:
        prices = {p['symbol']: p for p in db_schema.load_all_future_prices(conn)}
        # 주의: 새 심볼을 수집기(foreign_futures.SYMBOLS 등)에 추가하면 이 목록에도 같이
        # 넣어야 응답에 실린다(2026-07-17 GOLD 추가 때 빠뜨려서 한 번 헛배포함).
        order = ['KOSPI', 'KOSDAQ', 'NASDAQ_INDEX', 'SP500_INDEX', 'DOW_INDEX', 'NASDAQ100', 'SP500', 'DOW',
                 'KOSPI200_DAY', 'KOSPI200_NIGHT', 'SOX', 'VIX', 'WTI', 'GOLD', 'BRENT', 'USDKRW',
                 'KTB3Y', 'US10Y', 'US2Y', 'US30Y', 'US_CPI', 'US_CORE_CPI', 'US_CORE_PCE',
                 'US_PPI', 'US_PPI_FINAL_DEMAND', 'US_REAL_GDP_GROWTH', 'US_NONFARM_PAYROLLS', 'US_UNEMPLOYMENT',
                 'US_JOB_OPENINGS', 'US_RETAIL_SALES', 'US_CONSUMER_SENTIMENT', 'BTC', 'ETH', 'USDT']
        # 화이트리스트 교집합만 사용한다 - 모르는 심볼명으로 임의 조회가 되지 않게, 그리고
        # 매칭이 하나도 없으면(오타 등) 빈 응답 대신 기존 전체 동작으로 폴백한다.
        if symbols:
            wanted = set(s.strip().upper() for s in symbols.split(',') if s.strip())
            # 캘린더 발표 결과 전용 FRED 심볼은 명시 요청 때만 싣는다(기본 전체 응답은 그대로).
            narrowed = [s for s in order + list(_CALENDAR_MACRO_SYMBOLS) + list(_EXPLICIT_ONLY_FUTURES_SYMBOLS) if s in wanted]
            if narrowed:
                order = narrowed
        # 메인 대시보드 환율은 GAS가 같은 네이버 exchangeInfo를 직접 읽는다. DB 수집 주기
        # 사이에 /futures가 이전 고시값을 내보내면 두 화면이 1416/1418처럼 갈라지므로,
        # 환율이 응답에 포함될 때만 현재값을 짧은 /futures 캐시 안에서 한 번 보강한다.
        live_fx = None
        if 'USDKRW' in order and not stored_only:
            try:
                live_fx = domestic_futures.fetch_fx_realtime()
            except Exception:
                logging.getLogger('main').exception('USDKRW live quote fetch failed')
        result = []
        for symbol in order:
            p = prices.get(symbol)
            if interval == 'minute' and symbol in _MINUTE_CHART_READ_SYMBOLS:
                chart = db_schema.load_future_chart_minute(conn, symbol)
            else:
                chart = db_schema.load_future_chart(conn, symbol, limit_days=days)
            # 야간선물 WebSocket의 현재가와 분봉 수집은 서로 다른 주기로 갱신될 수 있다.
            # WebSocket 현재가가 오래 멈춘 경우에는 최신 분봉 종가를 우선해 현재가·등락률이
            # 차트와 서로 다른 시점을 가리키지 않도록 한다. 전일 기준값은 WebSocket이 제공한
            # change로 복원한다(예: 1,058.10 - 41.85 = 1,016.25).
            if symbol == 'KOSPI200_NIGHT' and p and p.get('price') is not None:
                minute_rows = db_schema.load_future_chart_minute(conn, symbol)
                latest_minute = minute_rows[-1] if minute_rows else None
                if latest_minute and latest_minute.get('close') is not None:
                    quote_epoch = None
                    try:
                        quote_epoch = datetime.fromisoformat(str(p.get('updated_at') or '').replace('Z', '+00:00')).timestamp()
                    except (TypeError, ValueError, OSError):
                        pass
                    minute_epoch = float(latest_minute.get('ts') or 0)
                    if minute_epoch and (quote_epoch is None or minute_epoch > quote_epoch):
                        previous_close = None
                        try:
                            previous_close = float(p['price']) - float(p['change'])
                        except (KeyError, TypeError, ValueError):
                            pass
                        if previous_close and previous_close > 0:
                            p = dict(p)
                            p['price'] = float(latest_minute['close'])
                            p['change'] = p['price'] - previous_close
                            p['change_rate'] = p['change'] / previous_close * 100
                            p['updated_at'] = datetime.fromtimestamp(minute_epoch, timezone.utc).isoformat()
            if symbol == 'USDKRW':
                # 환율 실시간 API는 현재가/등락만 제공하고 고가·저가는 제공하지 않는다.
                # 카드의 '-' 대신 이미 함께 내려가는 기간 차트의 실제 범위를 표시하되,
                # 프론트가 장중 고가로 오해하지 않도록 범위임을 별도 필드로 알린다.
                quote = dict(p or {'symbol': symbol, 'name': '원/달러'})
                if live_fx:
                    quote.update(live_fx)
                    quote['name'] = quote.get('name') or '원/달러'
                    quote['updated_at'] = datetime.now(timezone.utc).isoformat()
                highs = [float(row['high']) for row in chart if row.get('high') is not None]
                lows = [float(row['low']) for row in chart if row.get('low') is not None]
                if quote.get('high') is None and highs:
                    quote['high'] = max(highs)
                if quote.get('low') is None and lows:
                    quote['low'] = min(lows)
                quote['high_low_scope'] = 'chart_range'
                quote.setdefault('price', None)
                quote.setdefault('change', None)
                quote.setdefault('change_rate', None)
                quote.setdefault('high', None)
                quote.setdefault('low', None)
                quote.setdefault('updated_at', None)
                for field in ('oi', 'oi_change', 'ask_price', 'bid_price', 'ask_qty', 'bid_qty'):
                    quote.setdefault(field, None)
                p = quote
            commodity_source, commodity_delay = (foreign_futures.commodity_source_label(symbol)
                                                 if symbol in ('WTI', 'GOLD') else
                                                 ('KIS 공식 해외선물 시세', '미확인') if symbol == 'BRENT' else (None, None))
            contract_code = db_schema.load_future_contract(conn, symbol) if symbol == 'BRENT' else None
            stale = False
            # 2026-12-22: 네이버 선물(CME) 응답이 12-17부터 비어 시세가 5일간 멈췄는데 stale=false로 내려갔다.
            # 선물이 열려 있어야 할 시간에 서버 수신이 6시간 넘게 멈추면 가격을 비우고 stale로 알린다(주말 휴장 제외).
            if p and symbol in ('NASDAQ100', 'SP500', 'DOW', 'WTI', 'GOLD') and p.get('updated_at'):
                try:
                    last = datetime.fromisoformat(str(p['updated_at']).replace('Z', '+00:00'))
                    if last.tzinfo is None:
                        last = last.replace(tzinfo=timezone.utc)
                    stale = home_session_chart.futures_data_stale(last.timestamp())
                except (TypeError, ValueError):
                    stale = False
            if symbol == 'BRENT':
                # REST와 WebSocket이 완전히 같은 휴장/지연 판정을 사용한다.
                # 휴장일 직전 유효 시세 또는 실제 KIS 일봉 종가만 제한적으로 보여 준다.
                view = commodity_kis.public_brent_snapshot(p, chart)
                p = dict(p or {})
                p.update(view)
                stale = view['stale']
            result.append({
                'symbol': symbol,
                'name': p['name'] if p else None,
                'price': p['price'] if p and not stale else None,
                'change': p['change'] if p and not stale else None,
                'change_rate': p['change_rate'] if p and not stale else None,
                'high': p['high'] if p and not stale else None,
                'low': p['low'] if p and not stale else None,
                'source': 'Naver 미국 ETF 시간외 시세 · 거래 장소 미제공' if (symbol in home_session_chart.EQUITY_ETFS or symbol in foreign_futures.EXTRA_EQUITY_ETF_KEYS) else commodity_source,
                **({'equity_monitor': home_session_chart.equity_monitor_view(conn, symbol)}
                   if symbol in home_session_chart.EQUITY_ETFS else {}),
                'source_delay': commodity_delay,
                'contract_code': contract_code,
                'stale': stale,
                'market_closed': p.get('market_closed', False) if p else False,
                'quote_status': p.get('quote_status') if p else None,
                'price_kind': p.get('price_kind') if p else None,
                'asof_date': p.get('asof_date') if p else None,
                'high_low_scope': p.get('high_low_scope') if p else None,
                'updated_at': p['updated_at'] if p else None,
                # 2026-11-30: 공급자 시세 기준 시각(네이버 FUT는 약 20분 늦은 시계). updated_at은 서버 수신 시각이다.
                'source_at': p.get('source_at') if p else None,
                'source_status': p.get('source_status') if p else None,
                'oi': p['oi'] if p else None,
                'oi_change': p['oi_change'] if p else None,
                'ask_price': p['ask_price'] if p else None,
                'bid_price': p['bid_price'] if p else None,
                'ask_qty': p['ask_qty'] if p else None,
                'bid_qty': p['bid_qty'] if p else None,
                'chart': chart,
            })
    finally:
        conn.close()
    entry = _futures_entry(result)
    entry['stored_only'] = stored_only
    entry['t'] = started
    _futures_cache[cache_key] = entry
    _futures_cache.move_to_end(cache_key)
    _evict_lru(_futures_cache, 50)  # 2026-08-03: 전량비움 대신 LRU 1건씩 제거
    # 첫 로딩이 느릴 때 원인을 로그로 좁히기 위한 측정 - 정상 구간(수백 ms)에서는 조용하다.
    elapsed = time.time() - started
    if elapsed > 1.0:
        logging.getLogger('main').warning(
            '/futures 응답 %.1fs (interval=%s days=%d symbols=%s rows=%d)',
            elapsed, interval, days, symbols or '-', sum(len(r['chart']) for r in result))
    return _futures_response(request, entry)


# 월 단위 응답이 1,900건을 넘고(미국 Finnhub 예정 실적이 대부분) 아래 필드는
# 프론트(home-widgets.js·home-weekly-report.js·stock-calendar.js) 어디서도 안 쓴다.
# merge_month()의 내부 계산에는 필요하지만 HTTP 응답에서는 빼서 전송·파싱 비용을 줄인다
# (표시용 요약은 이미 'result' 문자열로 들어 있음). 계약 테스트: test_earnings_calendar.
_EARNINGS_CLIENT_DROP_FIELDS = frozenset((
    'corp_code', 'report_name', 'receipt_date',
    'eps_actual', 'eps_estimate', 'revenue_actual', 'revenue_estimate',
    'operating_profit_actual', 'net_income_actual',
))


def _slim_calendar_events(events):
    if not isinstance(events, list):
        return events
    return [
        {k: v for k, v in event.items() if k not in _EARNINGS_CLIENT_DROP_FIELDS}
        if isinstance(event, dict) else event
        for event in events
    ]


@app.get('/earnings-calendar')
def earnings_calendar_endpoint(request: Request, year: int = Query(..., ge=2000, le=2100), month: int = Query(default=None, ge=1, le=12)):
    """국내 DART 실적공시와 미국 Finnhub 예정 실적을 캘린더 이벤트로 반환한다.

    month가 없으면 해당 연도 1월~12월 전체를 반환해 연간 검색에 사용한다.

    각 공급자는 10분 캐시를 사용하며, 키가 없거나 외부 조회가 실패해도 다른
    일정과 기존 Google Calendar 일정은 유지한다.
    """
    _check_rate_limit('earnings_calendar', request, max_per_window=30)
    key = '%04d-%02d' % (year, month) if month is not None else '%04d-year' % year
    cached = _earnings_calendar_cache.get(key)
    if cached and time.time() - cached['t'] < _EARNINGS_CALENDAR_TTL:
        return {'success': True, 'data': cached['data'], 'source': 'dart+finnhub', 'cached': True,
                'calendarHealth': earnings_calendar.calendar_health(year, month) if month else None}
    # No external calls in this HTTP path. Legacy year reads expose stored history
    # only; a browser search must never trigger twelve provider requests.
    data = earnings_calendar.read_month(year, month) if month is not None else earnings_calendar._stored_events(lambda e: earnings_calendar._year_matches(e, year))
    data = _slim_calendar_events(data)
    _earnings_calendar_cache[key] = {'t': time.time(), 'data': data}
    _earnings_calendar_cache.move_to_end(key)
    _evict_lru(_earnings_calendar_cache, _EARNINGS_CALENDAR_MAX_ENTRIES)
    return {'success': True, 'data': data, 'source': 'dart+finnhub', 'cached': False,
            'calendarHealth': earnings_calendar.calendar_health(year, month) if month else None}


def _attach_weekly_news_translations(data):
    """휴장 지면 시장 뉴스 카드의 미국 기사 제목에 한국어(title_ko)를 붙인다(2026-10-10 요청).

    캐시된 번역만 조회하고(allow_fetch=False) 빠진 제목은 기존 백그라운드 보충에 맡긴다.
    스냅샷·캐시로 응답하는 경로에서도 매번 호출해 번역이 뒤늦게 채워져도 반영된다.
    """
    try:
        timeline = ((data or {}).get('news') or {}).get('timeline') or []
        us_rows = [row for row in timeline if row.get('market') == '미국']
        if us_rows:
            news_aggregator.translate_news_titles(us_rows, max_items=len(us_rows), allow_fetch=False)
    except Exception as exc:
        logging.getLogger('main').warning('weekly report news translation failed: %s', type(exc).__name__)
    return data


@app.get('/weekly-report')
def weekly_report_endpoint(request: Request, fresh: bool = Query(False)):
    """주말 홈 화면용 한 주 요약.

    지수·환율은 이미 수집 중인 일봉 DB를 사용하고, 뉴스·실적 일정·마지막
    거래일 순위만 필요한 시점에 묶어 반환한다. KIS가 먼저이며 순위 조회가
    실패하면 기존 키움 경로로 내려간다. 브라우저에는 인증키를 노출하지 않는다.
    fresh(저장본 무시)는 관리자·서버 전용이며 방문자가 보내면 저장본을 준다.
    """
    _check_rate_limit('weekly_report', request, max_per_window=10)
    fresh = fresh and _trusted_caller(request)
    start, end = weekly_report.completed_week()
    news_start, news_end = weekly_report.news_window(start, end)
    # 미국장이 열려 있을 때 만든 저장본이 주말 내내 남지 않게, 마감이 확인된 미국 거래일까지 키에 넣는다(2026-12-25).
    # 예전에는 토요일 03:11 방문이 만든 장중 값(나스닥 24,777)이 최종 종가(24,888) 대신 월요일까지 나갔다.
    cache_key = '%s/%s' % (end.isoformat(), min(end, market_clock.last_us_session()).isoformat())
    cached = _weekly_report_cache.get(cache_key)
    now = time.time()
    if cached and not fresh and now - cached['t'] < _WEEKLY_REPORT_TTL:
        return envelope(_attach_weekly_news_translations(cached['data']))
    if not fresh:
        snapshot = _load_weekly_report_snapshot(cache_key)
        if snapshot is not None:
            _weekly_report_cache[cache_key] = {'t': now, 'data': snapshot}
            return envelope(_attach_weekly_news_translations(snapshot))

    def safe_domestic_board():
        wics_map = market_board.load_wics_map()
        try:
            return market_board.fetch_domestic_kis(
                os.environ.get('KIS_APPKEY', '').strip(),
                os.environ.get('KIS_APPSECRET', '').strip(), limit=20,
                wics_map=wics_map,
            )
        except Exception as kis_exc:
            logging.getLogger('main').warning('weekly report domestic KIS rank failed: %s', type(kis_exc).__name__)
            try:
                return market_board.fetch_domestic(
                    get_kiwoom_token(), limit=20, wics_map=wics_map,
                )
            except Exception as fallback_exc:
                logging.getLogger('main').warning('weekly report domestic Kiwoom rank failed: %s', type(fallback_exc).__name__)
                return {}

    def safe_us_board():
        try:
            return market_board.fetch_us_kis(
                os.environ.get('KIS_APPKEY', '').strip(),
                os.environ.get('KIS_APPSECRET', '').strip(), limit=20,
            )
        except Exception as kis_exc:
            logging.getLogger('main').warning('weekly report US KIS rank failed: %s', type(kis_exc).__name__)
            try:
                return market_board.fetch_us(
                    token=get_kiwoom_token(), limit=20,
                    finnhub_api_key=os.environ.get('FINNHUB_API_KEY', '').strip(),
                )
            except Exception as fallback_exc:
                logging.getLogger('main').warning('weekly report US Kiwoom rank failed: %s', type(fallback_exc).__name__)
                return {}

    def safe_futures():
        try:
            symbols = 'KOSPI,KOSDAQ,NASDAQ_INDEX,SP500_INDEX,DOW_INDEX,SOX,USDKRW,US10Y,WTI,GOLD,BTC'
            # 라우트가 Response(직렬화된 바이트)를 돌려주므로 여기서는 캐시 항목의
            # 파이썬 값을 그대로 꺼내 쓴다(바이트를 다시 파싱하지 않는다).
            futures(request, interval='day', days=365,
                    symbols=symbols,
                    stored_only=False)
            entry = _futures_cache.get(
                ('day', 365, symbols, False))
            return (entry or {}).get('data') or []
        except Exception as exc:
            logging.getLogger('main').warning('weekly report futures failed: %s', type(exc).__name__)
            return []

    def safe_domestic_news():
        try:
            archived = domestic_news.get_weekly_news(news_start, news_end, limit=120)
            fresh = (domestic_news.get_news(limit=50, item_kind='news') or {}).get('items') or []
            return domestic_news._collapse_headlines(archived + fresh)
        except Exception as exc:
            logging.getLogger('main').warning('weekly report domestic news failed: %s', type(exc).__name__)
            return []

    def safe_foreign_news():
        try:
            archived = news_aggregator.get_general_news_history(
                news_start, news_end, limit=120,
                alpha_api_key=os.environ.get('ALPHA_VANTAGE_API_KEY', '').strip(),
            )
            current = news_aggregator.get_general_news(
                alpha_api_key=os.environ.get('ALPHA_VANTAGE_API_KEY', '').strip(),
                finnhub_api_key=os.environ.get('FINNHUB_API_KEY', '').strip(), limit=50,
            )
            return archived + current
        except Exception as exc:
            logging.getLogger('main').warning('weekly report foreign news failed: %s', type(exc).__name__)
            return []

    def safe_schedule():
        next_start = end + timedelta(days=3)
        months = {(next_start.year, next_start.month),
                  ((next_start + timedelta(days=6)).year, (next_start + timedelta(days=6)).month)}
        result = []
        for year, month in sorted(months):
            try:
                result.extend(earnings_calendar.read_month(year, month))
            except Exception as exc:
                logging.getLogger('main').warning('weekly report schedule failed: %s', type(exc).__name__)
        return result

    # 첫 진입에서 지수·순위·뉴스·일정을 순차 호출하면 한 외부 공급자의 지연이
    # 전체 화면을 로딩 상태로 붙잡는다. 서로 독립적인 수집은 동시에 실행한다.
    jobs = {
        'futures': safe_futures,
        'domestic_board': safe_domestic_board,
        'us_board': safe_us_board,
        'domestic_news': safe_domestic_news,
        'foreign_news': safe_foreign_news,
        'schedule': safe_schedule,
    }
    results = {}
    with ThreadPoolExecutor(max_workers=len(jobs)) as pool:
        submitted = {name: pool.submit(fn) for name, fn in jobs.items()}
        for name, future in submitted.items():
            try:
                results[name] = future.result()
            except Exception as exc:
                logging.getLogger('main').warning('weekly report %s failed: %s', name, type(exc).__name__)
                results[name] = [] if name != 'domestic_board' and name != 'us_board' else {}

    # 2026-10-18: 미국은 당일 순위 후보만으로는 주중 급등·급락주를 놓치므로 KIS 5거래일 상승/하락률 순위를 후보 풀에 더한다(실패하면 그대로 진행).
    try:
        weekly_rank = market_board.fetch_us_weekly_rank(
            os.environ.get('KIS_APPKEY', '').strip(), os.environ.get('KIS_APPSECRET', '').strip())
        if weekly_rank and isinstance(results.get('us_board'), dict):
            results['us_board'].setdefault('sections', {}).update(weekly_rank)
    except Exception as exc:
        logging.getLogger('main').warning('weekly report US weekly rank failed: %s', type(exc).__name__)
    weekly_series = _weekly_series_for_movers(results['domestic_board'], results['us_board'], start, end)
    data = weekly_report.build_report(
        start, end, futures_rows=results['futures'],
        domestic_news_items=results['domestic_news'],
        foreign_news_items=results['foreign_news'],
        domestic_board=results['domestic_board'], us_board=results['us_board'],
        schedule_events=results['schedule'],
        domestic_swing_scan=_load_daily_scan_for_weekly(),
        past_swing_outcomes=_load_past_swing_outcomes(),
        weekly_series=weekly_series,
    )
    _weekly_report_cache[cache_key] = {'t': time.time(), 'data': data}
    _save_weekly_report_snapshot(cache_key, data)
    return envelope(_attach_weekly_news_translations(data))


@app.get('/weekly-analysis')
def weekly_analysis_endpoint(request: Request):
    """휴장 화면의 주간 분석("지수가 올라서 뭐?"). 저장된 일봉·수급·지수로 계산하며 AI를 부르지 않는다(2026-12-25)."""
    _check_rate_limit('weekly_analysis', request, max_per_window=20)
    start, end = weekly_report.completed_week()
    return envelope(weekly_analysis.current(
        start, end, weekly_report.last_trading_day(end), market_clock.last_us_session(), broker_quotes.fetch_market_caps))


_WEEKEND_US_THEMES_TTL = 30 * 60
_weekend_us_themes_cache = {}


@app.get('/weekend-us-themes')
def weekend_us_themes_endpoint(request: Request):
    """주말 리포트 "미국 주말 뉴스로 본 관심 테마"(2026-10-04 신설).

    /weekly-report는 주 단위 디스크 스냅샷이라 토요일에 만들어지면 일요일 뉴스가 안 들어간다.
    테마는 주말 동안 계속 바뀌므로 따로 30분 메모리 캐시로 둔다. 뉴스는 이미 수집 중인
    미국 일반 뉴스(보관분 + 현재분)를 그대로 쓰고 새 외부 공급자를 부르지 않는다.
    """
    _check_rate_limit('weekend_us_themes', request, max_per_window=20)
    start, end = weekly_report.completed_week()
    news_start, news_end = weekly_report.news_window(start, end)
    cache_key = news_end.isoformat()
    cached = _weekend_us_themes_cache.get(cache_key)
    if cached and time.time() - cached['t'] < _WEEKEND_US_THEMES_TTL:
        return envelope(cached['data'])
    alpha_key = os.environ.get('ALPHA_VANTAGE_API_KEY', '').strip()
    items = []
    try:
        items.extend(news_aggregator.get_general_news_history(news_start, news_end, limit=200, alpha_api_key=alpha_key))
    except Exception as exc:
        logging.getLogger('main').warning('weekend themes news history failed: %s', type(exc).__name__)
    try:
        items.extend(news_aggregator.get_general_news(
            alpha_api_key=alpha_key, finnhub_api_key=os.environ.get('FINNHUB_API_KEY', '').strip(), limit=80))
    except Exception as exc:
        logging.getLogger('main').warning('weekend themes current news failed: %s', type(exc).__name__)
    try:
        sector_map = (_load_sector_cards_cached() or {}).get('sectors') or {}
    except Exception as exc:
        logging.getLogger('main').warning('weekend themes sector map failed: %s', type(exc).__name__)
        sector_map = {}
    data = weekly_report.us_news_themes(items, news_start, news_end, sector_map)
    # 2026-10-04 사용자 요청("번역해서 게시"): 근거 기사 제목에 한국어(title_ko)를 붙인다. 번역 캐시만 보고
    # (방문자를 기다리게 하지 않음) 빠진 제목은 백그라운드로 채운 뒤, 그동안은 캐시를 2분만 둬서 곧 다시 붙게 한다.
    headlines = [h for theme in data.get('themes') or [] for h in theme.get('headlines') or []]
    ttl = _WEEKEND_US_THEMES_TTL
    try:
        news_aggregator.translate_news_titles(headlines, max_items=len(headlines), allow_fetch=False)
        if any(not h.get('title_ko') for h in headlines):
            ttl = 120
    except Exception as exc:
        logging.getLogger('main').warning('weekend themes translation failed: %s', type(exc).__name__)
        ttl = 120
    _weekend_us_themes_cache.clear()
    _weekend_us_themes_cache[cache_key] = {'t': time.time() - (_WEEKEND_US_THEMES_TTL - ttl), 'data': data}
    return envelope(data)


@app.get('/futures/avg')
def futures_avg(symbol: str, days: int = 365):
    """지정 심볼의 최근 N일 종가 평균/최저/최고 - "적정 유가가 있을 텐데 전쟁 나면 오르지
    않냐, 그 기준을 보여달라"는 요청으로 추가(2026-07-18). 객관적으로 확정된 "적정가"라는
    개념 자체가 없어서(OPEC+ 정책·정제마진 등에 따라 계속 바뀜), 대신 우리가 실제로 수집한
    가격의 장기 평균을 참고선으로 제공한다 - 평균을 크게 웃도는 구간이 지정학적 리스크
    프리미엄(전쟁 등)이 낀 구간일 가능성이 높다는 서술적 참고용이지 투자 조언이 아님.
    WTI 전용이 아니라 심볼을 파라미터로 받는 범용 엔드포인트 - foreign_futures.py가
    2026-07-18부터 400일치를 저장해두므로 웬만한 심볼은 1년 평균을 낼 수 있다.
    2026-07-18(2차): row 개수 기준(LIMIT) 대신 실제 달력 날짜(date>=cutoff)로 필터링하도록
    변경 - 채권처럼 주5일만 거래되는 심볼과 BTC처럼 주7일 거래되는 심볼을 같은 row 개수로
    비교하면 실제 기간이 서로 달라짐(사용자 지적: 국고채 채권 4종의 참고 기간이 13~20개월로
    제각각이었음 - 전부 정확히 12개월로 통일하기 위함)."""
    days = max(1, min(days, 1000))
    since_date = (datetime.now() - timedelta(days=days)).strftime('%Y%m%d')
    conn = db_schema.get_conn()
    try:
        rows = db_schema.load_future_chart_since(conn, symbol, since_date)
    finally:
        conn.close()
    closes = [r['close'] for r in rows if r.get('close') is not None]
    if not closes:
        raise HTTPException(status_code=404, detail='해당 심볼의 차트 데이터가 없습니다.')
    return envelope({
        'symbol': symbol,
        'days': len(closes),
        'from': rows[0]['date'],
        'to': rows[-1]['date'],
        'avg': sum(closes) / len(closes),
        'min': min(closes),
        'max': max(closes),
    })


@app.get('/naver-news')
def naver_news_endpoint(query: str = Query(..., min_length=1, max_length=100), x_api_key: str = Header(default=None)):
    """네이버 뉴스 검색 프록시(naver_news.py 참고) - GAS(gas/ticker-proxy.gs getRankingNews)가
    직접 네이버를 부르는 대신 이 VM을 거치게 해서, NCP API HUB의 IP 화이트리스트를 이
    VM의 고정 IP 하나로만 등록할 수 있게 한다. GAS->VM 구간은 X-API-Key로 보호(무제한
    공개 프록시로 남 API 할당량을 소진당하지 않도록 - /futures 같은 공개 엔드포인트와
    달리 호출마다 실제 네이버 API 쿼터를 쓰기 때문)."""
    require_api_key(x_api_key)
    client_id = os.environ.get('NAVER_APIHUB_CLIENT_ID')
    client_secret = os.environ.get('NAVER_APIHUB_CLIENT_SECRET')
    items = naver_news.search_news(query, client_id, client_secret)
    return envelope(news_window.recent_items(items, 'domestic'))


@app.get('/news-image')
def news_image_endpoint(request: Request, url: str = Query(..., min_length=12, max_length=2048)):
    """Public article preview metadata only; bounded, cached, public-address fetch."""
    _check_rate_limit('news_image', request, max_per_window=100)
    import news_images
    return envelope(news_images.lookup(url))


@app.get('/news-images')
def news_images_endpoint(request: Request, u: list[str] = Query(...)):
    """Batch form of /news-image: one request, parallel lookups, same per-URL limits."""
    _check_rate_limit('news_images', request, max_per_window=60)
    if len(u) > 12 or any(len(x) < 12 or len(x) > 2048 for x in u):
        raise HTTPException(status_code=422, detail='invalid url')
    import news_images
    return envelope(news_images.lookup_many(u))


@app.get('/world-indices')
def world_indices_endpoint(request: Request):
    """Public broad-market indices only; no individual-stock or account data."""
    _check_rate_limit('world_indices', request, max_per_window=30)
    import world_indices
    return envelope(world_indices.snapshot())


@app.get('/domestic-news')
def domestic_news_endpoint(
    request: Request,
    code: str = Query('', min_length=0, max_length=6),
    name: str = Query('', max_length=100),
    query: str = Query('', max_length=100),
    kind: str = Query('all', max_length=10),
    limit: int = Query(10, ge=1, le=50),
    fresh: bool = Query(False),
    hours: int = Query(24, ge=1, le=168),
):
    """국내 전체/종목별 뉴스와 DART 공시를 시간순으로 반환한다.

    hours(기본 24, 최대 168): 뉴스 발행시각 창. 종목 작업 화면 종목정보 패널이 24시간 안 자료가
    적을 때 최근 7일을 흐리게 이어 보여 주려고 2026-11-13 추가했다(수집·캐시·호출 예산은 그대로).

    브라우저가 네이버·DART 키를 알 필요 없도록 서버에서 수집하고,
    캐시된 결과를 우선 반환한다. 종목 코드는 국내 6자리 숫자만 허용한다.

    code가 있으면 종목명은 상장 목록에서 찾고 받은 name은 쓰지 않는다. 예전에는 code와 다른 name으로
    찾은 기사가 그 종목 뉴스로 저장됐다(2026-12-27). 목록에 없는 name과 query, fresh는 관리자·서버 전용이다.
    """
    _check_rate_limit('domestic_news', request, max_per_window=20)
    _note_domestic_news_real_hit(request)
    normalized_code = (code or '').strip()
    if normalized_code and (len(normalized_code) != 6 or not normalized_code.isdigit()):
        raise HTTPException(status_code=400, detail='domestic stock code must be 6 digits')
    trusted = _trusted_caller(request)
    fresh = fresh and trusted
    if query.strip() and not trusted:
        raise HTTPException(status_code=403, detail='검색어 조회는 지원하지 않습니다.')
    name = name.strip()
    if normalized_code or name:
        listed = industry_classification.listed_names()
        if normalized_code:
            name = listed.get(normalized_code, '')
        elif not trusted and name not in listed.values():
            raise HTTPException(status_code=400, detail='등록된 종목만 조회할 수 있습니다.')
    item_kind = 'news' if kind.strip().lower() == 'news' else 'all'
    result = domestic_news.get_news(normalized_code, name, query.strip(), limit, item_kind, window_hours=hours,
                                    visitor=not trusted and bool(normalized_code or name))
    result = dict(result or {})
    result['items'] = news_window.recent_items(result.get('items', []), 'domestic', keep_disclosures=True,
                                               window_seconds=hours * 60 * 60)
    result.update(newsWindowHours=hours, newsTimeZone='Asia/Seoul')
    if not normalized_code and not name and not query.strip():
        result['officialItems'] = news_window.recent_items(
            news_aggregator.get_official_news('domestic'), 'domestic', window_seconds=hours * 3600)
    result['sourceStatus'] = news_aggregator.rss_source_status('domestic')
    result['providers'] = sorted({row.get('source') or row.get('provider') for row in result['items']
                                  if row.get('source') or row.get('provider')})
    if not normalized_code and not name and not query.strip():
        domestic_items = result.get('items', []) if isinstance(result, dict) else []
        # 2026-08-30: 이 두 호출이 이 엔드포인트에서 실제로 초 단위를 먹는 구간이다
        # (일반뉴스 5분 TTL ~4.6초, 공시 DART 60초/KIND 30초 TTL ~2~3초).
        # 공시(DART/KIND)는 TTL이 워머 주기(45초)와 비슷해 워머가 매번 강제 갱신한다.
        # 일반뉴스는 TTL이 5분으로 훨씬 길어서 매 회차 강제하면 Alpha Vantage/Finnhub
        # 호출이 45초마다 발생해 무료 쿼터를 태운다. 그래서 강제 대신 **갱신 선행**:
        # 워머만 4분을 만료로 보고 미리 갱신해, 5분 TTL로 읽는 방문자는 항상 warm이다.
        # 외부 호출 빈도는 5분당 1회 -> 4분당 1회로만 바뀐다.
        global_items = news_aggregator.get_general_news(
            alpha_api_key=os.environ.get('ALPHA_VANTAGE_API_KEY', '').strip(),
            finnhub_api_key=os.environ.get('FINNHUB_API_KEY', '').strip(),
            limit=_GLOBAL_NEWS_LIMIT,
            ttl_sec=_GENERAL_NEWS_WARM_AHEAD_TTL_SEC if fresh else None,
        )
        result = dict(result or {})
        result['market'] = 'domestic'
        global_items = news_window.recent_items(global_items, 'us')
        result['flash'] = _build_flash_items(
            list(domestic_items) + list(global_items),
            domestic_news.get_disclosures(limit=_DOMESTIC_DART_LIMIT, fresh=fresh),
            'domestic',
        )
    import news_images
    for key in ('items', 'flash', 'officialItems'):
        if key in result:
            result[key] = news_images.attach(result[key])
    return envelope(result)


@app.get('/domestic-disclosures')
def domestic_disclosures_endpoint(request: Request, limit: int = Query(30, ge=1, le=50)):
    """KIND 속보와 DART 원문을 중복 병합한 국내 공시 피드."""
    _check_rate_limit('domestic_disclosures', request, max_per_window=30)
    return envelope({
        'items': domestic_news.get_disclosures(limit=limit),
        'source': 'KIND + DART',
    })


@app.get('/crypto-news')
def crypto_news_endpoint(request: Request, limit: int = Query(20, ge=1, le=50),
                         hours: int = Query(24, ge=1, le=168)):
    """가상자산 전문 매체 뉴스만 전달한다. 10분 메모리 캐시, 온디맨드 조회."""
    _check_rate_limit('crypto_news', request, max_per_window=20)
    result = dict(news_aggregator.get_crypto_news(limit=limit))
    result['items'] = news_window.recent_items(result.get('items', []), 'crypto', window_seconds=hours * 3600)
    # 2026-12-07 사용자 지시: 미국 뉴스와 같은 번역(title_ko)을 붙인다. 방문자를 막지 않도록 캐시만 쓰고
    # 빠진 제목은 기존 백그라운드 번역으로 넘겨 다음 조회부터 한국어로 나온다(원문 title은 보존).
    result['items'] = news_aggregator.translate_news_titles(result['items'], max_items=limit, allow_fetch=False)
    return envelope(dict(result, market='crypto', newsWindowHours=hours, newsTimeZone='UTC',
                         source='CoinDesk RSS + Cointelegraph RSS'))


@app.get('/fx-rates')
def fx_rates_endpoint(request: Request):
    """한국수출입은행 일별 공식 고시환율(매매기준율·송금 보낼/받을 때). 실시간 시장환율이 아니다. SQLite에 저장된 값만 읽는다."""
    _check_rate_limit('fx_rates', request, max_per_window=30)
    return envelope(fx_koreaexim.snapshot())


@app.get('/fx-rates/history')
def fx_rates_history_endpoint(request: Request,
                              cur: str = Query('USD', pattern='^[A-Za-z]{3}$'),
                              range: str = Query('3m', pattern='^(1m|3m|1y)$')):
    """한 통화의 고시환율 추이. JPY·IDR는 API의 기준 단위(100) 그대로다."""
    _check_rate_limit('fx_rates_history', request, max_per_window=60)
    return envelope(fx_koreaexim.history(cur, range))


@app.get('/foreign-news')
def foreign_news_endpoint(request: Request, limit: int = Query(20, ge=1, le=70),
                          hours: int = Query(24, ge=1, le=168)):
    """미국 세션용 일반 시장·거시경제 뉴스를 Finnhub와 Alpha Vantage에서 합친다."""
    _check_rate_limit('foreign_news', request, max_per_window=20)
    items = news_aggregator.get_general_news(
        alpha_api_key=os.environ.get('ALPHA_VANTAGE_API_KEY', '').strip(),
        finnhub_api_key=os.environ.get('FINNHUB_API_KEY', '').strip(),
        limit=limit,
    )
    if hours > 24:
        # Reuse persisted headlines only; no historical provider/backfill requests.
        from datetime import datetime, timedelta, timezone
        now = datetime.now(timezone.utc)
        archive = news_aggregator.get_general_news_history(
            (now - timedelta(hours=hours, days=1)).date().isoformat(),
            (now + timedelta(days=1)).date().isoformat(), limit=200)
        seen = {row.get('link') for row in items}
        items = items + [row for row in archive if row.get('link') not in seen]
    items = news_window.recent_items(items, 'us', window_seconds=hours * 3600)
    items.sort(key=news_aggregator._published_timestamp, reverse=True)
    items = items[:limit]
    filings = news_aggregator.get_sec_filings(limit=_DOMESTIC_DART_LIMIT)
    import news_images
    return envelope({
        'market': 'us',
        'newsWindowHours': hours,
        'newsTimeZone': 'America/New_York',
        'items': news_images.attach(items),
        'flash': news_images.attach(_build_flash_items(items, filings, 'us')),
        'source': ' + '.join(sorted({row.get('source') or row.get('provider') for row in items
                                      if row.get('source') or row.get('provider')})),
        'providers': sorted({row.get('source') or row.get('provider') for row in items
                             if row.get('source') or row.get('provider')}),
        'sourceStatus': news_aggregator.rss_source_status('us'),
        'officialItems': news_window.recent_items(news_aggregator.get_official_news('us'), 'us', window_seconds=hours * 3600),
    })


@app.get('/news-keyword-history')
def news_keyword_history_endpoint(request: Request,
                                  period: str = Query('week', pattern='^(day|week|month)$'),
                                  date: str = Query('', max_length=10),
                                  market: str = Query('all', pattern='^(all|domestic|us|official|crypto)$')):
    """Public collected-headline keyword facts. SQLite read only; no provider calls."""
    _check_rate_limit('news_keyword_history', request, max_per_window=30)
    try:
        return envelope(news_keyword_history.snapshot(period, date or None, market))
    except ValueError:
        raise HTTPException(status_code=400, detail='invalid date or future date')


@app.get('/news-momentum/{code}')
def news_momentum_endpoint(code: str = Path(..., min_length=6, max_length=6)):
    """배치가 미리 계산한 뉴스 반복 이슈·DataLab 검색 관심도를 종목 단위로 반환한다.
    외부 API를 호출하지 않고 별도 news_momentum.db만 읽는다."""
    enabled = os.environ.get('NEWS_MOMENTUM_ENABLED', '1').strip().lower()
    if enabled not in ('1', 'true', 'yes', 'on'):
        status = None
        batch_status = None
        status_file = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                   'news_momentum_status.json')
        batch_status_file = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                         'news_momentum_batch_status.json')
        if os.path.exists(status_file):
            try:
                with open(status_file, 'r', encoding='utf-8') as source:
                    status = json.load(source)
            except (OSError, ValueError):
                status = None
        if os.path.exists(batch_status_file):
            try:
                with open(batch_status_file, 'r', encoding='utf-8') as source:
                    batch_status = json.load(source)
            except (OSError, ValueError):
                batch_status = None
        return envelope({
            'enabled': False,
            'stockCode': code,
            'stockName': None,
            'dataAsOf': None,
            'coverage': None,
            'deploymentStatus': status,
            'batchStatus': batch_status,
            'topics': [],
        })
    if not os.path.exists(news_momentum.DB_FILE):
        return envelope({
            'enabled': True,
            'stockCode': code,
            'stockName': None,
            'dataAsOf': None,
            'coverage': None,
            'topics': [],
        })
    conn = news_momentum.get_conn()
    try:
        result = news_momentum.load_stock_momentum(conn, code)
    finally:
        conn.close()
    result['enabled'] = True
    return envelope(result)


@app.get('/option-flow')
def option_flow_endpoint():
    """코스피200 옵션(콜/풋) 합계와 최근월물 행사가별 프로파일을 반환한다.

    방문자 브라우저가 직접 호출(인증 없음, CORS로 블로그 도메인만 제한)하며,
    KIS_APPKEY/APPSECRET 미설정이면 합계·상세가 비어 있을 수 있다(정상).
    """
    conn = db_schema.get_conn()
    try:
        rows = db_schema.load_option_flow(conn)
        strikes = db_schema.load_option_flow_strikes(conn)
    finally:
        conn.close()
    data = {r['side']: r for r in rows}
    data['strikes'] = strikes
    maturity = option_flow.nearest_option_maturity_yyyymm()
    data['maturity'] = maturity
    data['maturity_label'] = '%s년 %s월물' % (maturity[:4], maturity[4:])
    data['websocket'] = option_flow.websocket_available()
    data['scope'] = option_window.read_scope()        # ATM 창 / 전광판 100행 폴백 안내(화면에 집계 범위를 밝히는 용도)
    # 2026-09-17: 옵션 실시간을 끄면(기본) WebSocket은 안 쓴다 - 출처 문구도 따라가야 한다.
    data['source'] = ('KIS 옵션 전광판 REST + KIS WebSocket' if data['websocket']
                      else 'KIS 옵션 전광판 REST (5분 스냅샷)')
    return envelope(data)


@app.get('/morning-briefing')
def morning_briefing_endpoint(request: Request, date: str = Query('', pattern=r'^(\d{4}-\d{2}-\d{2})?$')):
    """시장 브리핑 - 국내 거래일 07:00에 서버가 확정해 저장한 '장 시작 전' 스냅샷(2026-10-23).

    DB를 읽기만 한다(요청이 계산·외부 호출을 일으키지 않는다). 확정본은 그 거래일 안에 바뀌지 않으므로
    브라우저·CDN이 짧게 캐시해도 된다. 확정 전(pending)에는 캐시하지 않는다.
    응답: briefing(없으면 null) / next(다음 브리핑 예정) / session(국내 정규장 단계와 개장·마감 시각).
    date=YYYY-MM-DD를 주면 그 거래일 행(과거 확인용).
    """
    _check_rate_limit('morning_briefing', request, max_per_window=60)
    conn = db_schema.get_conn()
    try:
        data = morning_briefing.current_view(conn, market_clock.kst_now(), date or None, preview=True)
    finally:
        conn.close()
    final = bool(data['briefing'] and data['briefing']['status'] == 'final')
    return Response(content=json.dumps(envelope(data), ensure_ascii=False, allow_nan=False),
                    media_type='application/json',
                    headers={'Cache-Control': 'max-age=30, public' if final else 'no-store'})


@app.get('/ai-comments')
def ai_comments_endpoint(request: Request):
    """카드별 AI 시장 코멘트(2026-10-23) - 서버가 만들어 검증·저장한 확정 코멘트를 읽기만 한다(요청이 AI 호출·계산을 일으키지 않는다).

    현재 시장 상태와 어긋난 코멘트, 너무 오래된 코멘트는 응답에서 빠지고 hidden 에 사유만 남는다. 프런트는 없는 카드를 비워 둔다.
    """
    _check_rate_limit('ai_comments', request, max_per_window=60)
    conn = db_schema.get_conn()
    try:
        data = ai_comments.current_view(conn, market_clock.kst_now())
    finally:
        conn.close()
    return Response(content=json.dumps(envelope(data), ensure_ascii=False, allow_nan=False), media_type='application/json',
                    headers={'Cache-Control': 'max-age=30, public'})


@app.get('/health/ai-comments')
def health_ai_comments(request: Request):
    """AI 코멘트 호출량·토큰·묶음별 마지막 성공/오류·화면에 보이는 코멘트 수(비밀 없음)."""
    _check_rate_limit('ai_comments_health', request, max_per_window=30)
    conn = db_schema.get_conn()
    try:
        return envelope(ai_comments.status_summary(conn, market_clock.kst_now()))
    finally:
        conn.close()


@app.post('/morning-briefing/revise')
def morning_briefing_revise(date: str = Query(..., pattern=r'^\d{4}-\d{2}-\d{2}$'),
                            reason: str = Query('수동 정정', max_length=120),
                            x_api_key: str = Header(default=None)):
    """운영자 복구용: 그 거래일 브리핑을 다시 계산해 정정한다(확정 전이면 일반 시도). API 토큰 필요.
    최초 확정 시각은 유지되고 정정 시각·사유·이전 판정이 기록된다."""
    require_api_key(x_api_key)
    try:
        target = datetime.strptime(date, '%Y-%m-%d').date()
    except ValueError:
        raise HTTPException(status_code=400, detail='date 형식이 올바르지 않다.') from None
    now = market_clock.kst_now()
    if not market_clock.is_kr_trading_day(datetime(target.year, target.month, target.day, tzinfo=market_clock.KST))             or target > now.date():
        raise HTTPException(status_code=400, detail='과거·오늘의 국내 거래일만 정정할 수 있다.')
    conn = db_schema.get_conn()
    try:
        row = morning_briefing.revise(conn, target, now, reason)
        return envelope(morning_briefing.current_view(conn, now, target.strftime('%Y-%m-%d')) if row else None)
    finally:
        conn.close()


@app.get('/market-temp/trend')
def market_temp_trend_endpoint(request: Request, start: date, end: date | None = None):
    """Saved period comparison; shares /market-temp authentication/rate ceiling."""
    _check_rate_limit('market_temp', request, max_per_window=30)
    today = datetime.now(market_temp.KST).date()
    end = end or today
    if end > today:
        raise HTTPException(status_code=422, detail='미래 날짜는 조회할 수 없습니다.')
    conn = db_schema.get_conn(read_only=True)
    try:
        result = market_temp_extras.trend_overview(conn, start, end)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from None
    finally:
        conn.close()
    return JSONResponse(envelope(result), headers={'Cache-Control': 'no-store'})


@app.get('/market-temp')
def market_temp_endpoint(request: Request, day: date | None = Query(default=None, alias='date')):
    """오늘의 증시온도. GAS `?marketTemp=1`을 대체한다(docs/BACKEND_CONSOLIDATION.md 1단계).

    GAS는 요청을 받고 나서 전종목을 긁어 캐시 미스면 방문자가 7초를 물었다(2026-08-31
    실측 7,102ms). 여기서는 백그라운드 스레드가 미리 계산해둔 값을 그대로 돌려주므로
    방문자는 계산을 유발하지 않는다 - 워머 같은 보조 장치도 필요 없다.

    2026-08-31: 처음엔 "아직 계산 전이면 그 자리에서 한 번 계산"하게 만들었다가 배포 후
    **504 Gateway Timeout(61~64초)** 을 맞았다. 전종목 시세 수집이 1코어 VM에서 60초를
    넘겨 nginx 타임아웃을 뚫었고, 그동안 요청 스레드도 잡고 있었다. 요청 경로에서 계산하지
    않는다는 게 이 설계의 핵심인데 예외 하나를 열어둔 게 화근이었다 - 그 예외를 없앤다.
    2026-09-01: 결과가 메모리에만 있어서 재시작할 때마다(배포 때마다) 첫 계산이 끝날
    때까지 503이 나갔다. GAS가 그 구멍을 직접 계산으로 메워주고 있었으므로 프론트를
    넘기기 전에 막아야 했다 - `market_temp.load_cache()`가 마지막 결과를 디스크에서
    복원하므로 이제 재시작 직후에도 (몇 분 지난) 값이 나간다. 503은 캐시 파일조차 없는
    최초 기동에만 남는다.
    ?date=YYYY-MM-DD 분기는 저장한 마감 집계를 읽고, 이력이 없으면 원천 공급자 호출 없이
    읽기 전용 DB에서 해당 일자만 집계한다. 두 분기에 기존 관리자·서버 인증과 빈도 제한을 적용한다.
    """
    _check_rate_limit('market_temp', request, max_per_window=30)
    if day is not None:
        if day > market_temp_extras.close_basis(datetime.now(market_temp.KST)):
            raise HTTPException(status_code=422, detail='마감 데이터의 기준일을 선택해 주세요.')
        try:
            overview = market_temp_extras.historical_overview(day)
        except market_temp_extras.HistoryBusy:
            raise HTTPException(status_code=503, detail='다른 날짜를 집계 중입니다. 다시 조회해 주세요.') from None
        import market_day_flow
        conn = db_schema.get_conn()
        try:
            day_flow = market_day_flow.read(conn, day.isoformat())
            sections = market_temp_extras.historical_sections(conn, day)
        finally:
            conn.close()
        return JSONResponse(envelope({'asOf': day.isoformat(), 'closeOverview': overview, 'dayFlow': day_flow, 'historySections': sections}),
                            headers={'Cache-Control': 'no-store'})
    cached = market_temp.get_cached()
    if cached.get('result') is None:
        raise HTTPException(
            status_code=503,
            detail=cached.get('error') or '증시온도를 계산하는 중입니다. 잠시 후 다시 시도해주세요.')
    return envelope(cached['result'])


@app.get('/industry-flow')
def industry_flow_endpoint(request: Request):
    """증시온도 화면의 "오늘 업종 TOP" - 테마별 거래대금·평균등락과 대표 종목.

    2026-09-01 사용자 요청("TOP 10으로, 대표 종목이 너무 적어, 돈이 도는 흐름을 보고싶어").
    그전까지 화면은 `/market-board?limit=40`을 브라우저가 테마로 묶어 썼는데, 실측하니
    돌아오는 30종목 중 17개가 ETF라 업종이 없어 버려지고 개별종목이 13개뿐이었다
    (테마 8개, 테마당 1~3종목). 자세한 배경은 market_temp_data.build_industry_flow 참고.

    여기서는 증시온도 백그라운드 계산이 3분마다 이미 받아둔 238종목(37개 테마)을 그대로
    쓴다 - 외부 호출이 늘지 않고, /market-temp와 같이 요청 경로에서 계산하지 않는다.
    응답도 이 위젯에 필요한 만큼만 담아 market-board(30행 96KB)보다 훨씬 가볍다.
    """
    _check_rate_limit('industry_flow', request, max_per_window=30)
    cached = market_temp.get_cached()
    result = cached.get('result')
    if not result:
        raise HTTPException(
            status_code=503,
            detail=cached.get('error') or '테마 흐름을 계산하는 중입니다. 잠시 후 다시 시도해주세요.')
    return envelope({
        'rows': (result.get('industryFlow') or []) if (result.get('industryClassification') or {}).get('version') == industry_classification.VERSION else [],
        'classification': result.get('industryClassification'),
        'updatedAt': result.get('updatedAt'),
        # 2026-09-14: 순위 변화 기준(직전 거래일 순위). 배포 직후 옛 캐시에는 키가 없어
        # None이 가고, 프론트는 그때만 예전 브라우저 저장분으로 물러난다.
        'previousDate': result.get('industryFlowPreviousDate'),
        'previousRanks': result.get('industryFlowPreviousRanks'),
        # 2026-12-10: 평소(5거래일 평균) 대비 거래대금 배수 기준 HOT 섹터. 옛 캐시는 None.
        'hotVersion': result.get('industryHotVersion'),
        'hotStock': result.get('industryHotStock'),
        'volumeRows': result.get('industryVolumeFlow'),
        'hotSector': result.get('industryHotSector') if (result.get('industryClassification') or {}).get('version') == industry_classification.VERSION else None,
    })


@app.get('/money-picks')
def money_picks_endpoint(request: Request):
    """증시온도 '돈이 몰린 섹터' 대표 종목의 최근 2주 기록(기준가). 수익률은 화면이 현재가로 계산한다."""
    _check_rate_limit('money_picks', request, max_per_window=30)
    now_kst = datetime.now(timezone(timedelta(hours=9)))
    conn = db_schema.get_conn()
    try:
        history = money_picks.load_history(conn, now_kst)
    finally:
        conn.close()
    return envelope({
        'history': history,
        'windowDays': money_picks.HISTORY_DAYS,
        'recordAfter': '15:35',
        'perTheme': money_picks.PICKS_PER_THEME,
    })


@app.get('/theme-list')
def theme_list_endpoint(request: Request):
    """카테고리를 직접 만들 때 고르는 키움 전체 테마 목록(3분 백그라운드가 받아 둔 값)."""
    _check_rate_limit('theme_list', request, max_per_window=30)
    themes = theme_flow.get_theme_list()
    if not themes:
        raise HTTPException(status_code=503, detail='테마 목록을 준비하는 중입니다. 잠시 후 다시 시도해주세요.')
    return envelope({'themes': themes, 'count': len(themes)})


@app.get('/theme-stocks')
def theme_stocks_endpoint(request: Request, code: str = ''):
    """한 키움 테마의 구성종목. 목록에 있는 테마코드만 받고 3분 캐시한다."""
    _check_rate_limit('theme_stocks', request, max_per_window=20)
    try:
        stocks = theme_flow.get_theme_stocks(code)
    except Exception as exc:
        logging.getLogger('main').warning('테마 구성종목 조회 실패: %s', exc)
        raise HTTPException(status_code=502, detail='테마 구성종목을 가져오지 못했습니다.') from exc
    if stocks is None:
        raise HTTPException(status_code=404, detail='알 수 없는 테마입니다.')
    return envelope({'code': code, 'stocks': stocks})


@app.get('/theme-flow')
def theme_flow_endpoint(request: Request):
    """국내 주요종목 "오늘 돈이 몰린 섹터" - 증권사(키움) 테마 기준.

    2026-09-14 사용자 지적("광통신이 상한가 갔는데 하나도 없네, 증권사 섹터로 해"). 예전
    `/industry-flow`는 data/sectors-v3.js(손으로 만든 37개 테마)만 묶어 거기 없는 테마는
    나올 수 없었다. 등락률 상위 키움 테마 20개를 구성종목 거래대금(현재가×누적거래량 추정)
    순으로 준다. 백그라운드가 3분마다 받아 둔 결과만 읽는다(theme_flow.py).
    `/industry-flow`는 증시온도 "오늘 업종 TOP"이 계속 쓴다.
    """
    _check_rate_limit('theme_flow', request, max_per_window=30)
    cached = theme_flow.get_cached()
    result = cached.get('result')
    if not result:
        raise HTTPException(
            status_code=503,
            detail=cached.get('error') or '테마 흐름을 불러오는 중입니다. 잠시 후 다시 시도해주세요.')
    return envelope(result)


@app.get('/hour-direction')
def hour_direction_endpoint(request: Request,
                            code: str = Query(..., pattern='^[0-9A-Z]{6}$'),
                            name: str = Query('', max_length=80)):
    """One manual selection, one unvalidated direction hypothesis for 60 min."""
    _check_rate_limit('hour_candidates', request, max_per_window=3)
    try:
        data = hour_candidates.check_direction(
            code, name=name, key=os.environ.get('KIS_APPKEY', '').strip(),
            secret=os.environ.get('KIS_APPSECRET', '').strip())
    except hour_candidates.BusyError:
        raise HTTPException(status_code=409, detail='다른 확인이 진행 중입니다. 잠시 후 다시 확인해줘.') from None
    except Exception:
        logging.getLogger('main').warning('manual hour direction unavailable')
        raise HTTPException(status_code=503, detail='현재 자료를 받지 못했습니다. 다시 확인해줘.') from None
    return Response(content=json.dumps(envelope(data), ensure_ascii=False, allow_nan=False),
                    media_type='application/json', headers={'Cache-Control': 'no-store'})


@app.get('/hour-direction/performance')
def hour_direction_performance(request: Request, model: str = Query(None, max_length=80),
                              code: str = Query(None, pattern='^[0-9A-Z]{6}$'),
                              group_by: str = Query('model', pattern='^(model|hour|code|direction)$'),
                              scope: str = Query('in-session', pattern='^(in-session|outside-window)$'),
                              start: str = Query(None, pattern=r'^\d{4}-\d{2}-\d{2}$'),
                              end: str = Query(None, pattern=r'^\d{4}-\d{2}-\d{2}$')):
    _check_rate_limit('hour_performance', request, max_per_window=10)
    data = hour_validation.summary(model, code, group_by, start, end, scope)
    return Response(content=json.dumps(envelope(data), ensure_ascii=False, allow_nan=False),
                    media_type='application/json', headers={'Cache-Control': 'no-store'})


@app.get('/hour-direction/records')
def hour_direction_records(after: str = Query('', max_length=128), limit: int = Query(100, ge=1, le=100),
                           x_api_key: str = Header(default=None)):
    require_api_key(x_api_key)
    try:
        data = hour_validation.records(after, limit)
    except ValueError:
        raise HTTPException(status_code=422, detail='invalid record cursor') from None
    return Response(content=json.dumps(envelope(data), ensure_ascii=False, allow_nan=False),
                    media_type='application/json', headers={'Cache-Control': 'no-store'})


@app.get('/hour-candidates')
def hour_candidates_endpoint(request: Request,
                             mode: str = Query('ranked', pattern='^(ranked|selected)$'),
                             code: str = Query(''),
                             name: str = Query('', max_length=80),
                             max_open_rise_pct: float = Query(5.0, ge=1.0, le=10.0),
                             max_minute_jump_pct: float = Query(1.5, ge=0.3, le=5.0)):
    """Manual point-in-time morning checks; never return cached signal rows."""
    _check_rate_limit('hour_candidates', request, max_per_window=3)
    if mode == 'selected' and not re.fullmatch(r'[0-9A-Z]{6}', code):
        raise HTTPException(status_code=400, detail='국내 종목코드 6자리가 필요하다.')
    try:
        data = hour_candidates.scan(
            mode, code=code, name=name if mode == 'selected' else '',
            settings={'maxOpenRisePct': max_open_rise_pct, 'maxMinuteJumpPct': max_minute_jump_pct},
            key=os.environ.get('KIS_APPKEY', '').strip(),
            secret=os.environ.get('KIS_APPSECRET', '').strip())
    except hour_candidates.BusyError:
        raise HTTPException(status_code=409, detail='다른 확인이 진행 중이다. 잠시 후 다시 누른다.') from None
    except Exception:
        logging.getLogger('main').warning('manual hour check unavailable')
        raise HTTPException(status_code=503, detail='현재 자료를 받지 못했다. 잠시 후 다시 누른다.') from None
    return Response(content=json.dumps(envelope(data), ensure_ascii=False, allow_nan=False),
                    media_type='application/json', headers={'Cache-Control': 'no-store'})


@app.get('/volume-surge-live')
def volume_surge_live_endpoint(request: Request):
    """차트검색 "거래량 돌파" 탭의 장중 사전포착 목록(서버 메모리만 읽는 가벼운 GET).

    2026-10-06. items는 /pattern-scan의 패턴 행과 같은 모양(price=감지가). patternDetail.status는
    early(감지가 대비 +3% 미만)·moving(+3~6%), 그 이상 오른 종목은 ranCount로만 센다.
    """
    _check_rate_limit('volume_surge_live', request, max_per_window=60)
    return envelope(volume_surge_live.get_payload())


@app.get('/gap-shadow')
def gap_shadow_endpoint(request: Request):
    """아침 라이브 갭상승 그림자 검색기(2026-10-16, Issue #697)의 규칙·성과 요약·최근 신호. 읽기 전용.

    실제 매매 성과가 아니다(주문 없음). 계좌·주문 정보 없음. 표본 15건 미만은 summary에서 enough=false.
    """
    _check_rate_limit('gap_shadow', request, max_per_window=30)
    return envelope(gap_shadow.get_payload())


@app.get('/volume-dip-shadow')
def volume_dip_shadow_endpoint(request: Request):
    """거래량 폭발 뒤 눌림 매수 모의 기록(2026-12-24~)의 규칙·성과·최근 기록. 저장 파일만 읽는다. 주문 없음."""
    _check_rate_limit('volume_dip_shadow', request, max_per_window=30)
    return envelope(volume_dip_shadow.get_payload())


@app.get('/bar-reclaim-shadow')
def bar_reclaim_shadow_endpoint(request: Request):
    """기준봉 되돌림 뒤 20일선 첫 회복 모의 기록(2026-12-28~)의 규칙·성과·최근 기록. 저장 파일만 읽는다. 주문 없음."""
    _check_rate_limit('bar_reclaim_shadow', request, max_per_window=30)
    return envelope(bar_reclaim_shadow.get_payload())


@app.get('/supply-return-shadow')
def supply_return_shadow_endpoint(request: Request):
    """매물대 강한 돌파 뒤 돌파선 되돌림 모의 기록(2026-12-28~)의 규칙·성과·최근 기록. 저장 파일만 읽는다. 주문 없음."""
    _check_rate_limit('supply_return_shadow', request, max_per_window=30)
    return envelope(supply_return_shadow.get_payload())


@app.get('/quiet-turn-shadow')
def quiet_turn_shadow_endpoint(request: Request):
    """횡보 뒤 전환(거래량 붙기 전) 모의 기록(2026-12-28~)의 규칙·성과·최근 기록. 저장 파일만 읽는다. 주문 없음."""
    _check_rate_limit('quiet_turn_shadow', request, max_per_window=30)
    return envelope(quiet_turn_shadow.get_payload())


@app.get('/api/circuit-breaker')
def circuit_breaker_endpoint(request: Request):
    """메인페이지 VI·사이드카 배지(서버 캐시만 읽는 가벼운 GET).

    2026-09-15 작업지시서. 스키마: sidecar{available, active, market, triggered_at, note},
    vi_active_count, vi_list[{code, name, status(active|released), triggered_at, released_at}](최근 발동 순 최대 10,
    해제 후 5분까지), fetchedAt, error. 사이드카는 확인된 출처가 없어 available=False.
    """
    _check_rate_limit('circuit_breaker', request, max_per_window=60)
    return envelope(circuit_breaker.get_payload())


@app.get('/binance-kr-equity')
def binance_kr_equity_endpoint(request: Request):
    """바이낸스 국내주식 토큰 참고 시세(백그라운드 수집 결과만 읽음).

    2026-09-15 작업지시서. 무기한선물(파생상품) 가격이라 실제 주식 수급이 아닌 참고 지표다.
    서버 위치 제한(HTTP 451)이면 restricted=True와 사유를 그대로 돌려준다.
    """
    _check_rate_limit('binance_kr_equity', request, max_per_window=30)
    return envelope(binance_flow.get_payload())


@app.get('/weather/now')
def weather_now_endpoint(request: Request):
    """서울시청 현재 기온·눈비(기상청 관측, 10분 캐시). 키가 없거나 실패하면 available=false."""
    _check_rate_limit('weather_now', request, max_per_window=30)
    return envelope(kma_weather.current())


@app.get('/kofia-market')
def kofia_market_endpoint(request: Request, days: int = Query(30, ge=7, le=90)):
    """KOFIA 공공데이터 보조지표(신용융자·증시자금) - 30분 캐시.

    키움/KIS의 실시간 시세를 대체하지 않고, 시장 브리핑의 중기 자금 맥락만
    보완한다. 키가 아직 VM에 없으면 빈 보조지표를 정상 응답해 기존 화면을
    막지 않는다.
    """
    _check_rate_limit('kofia_market', request, max_per_window=10)
    global _kofia_market_cache
    now = time.time()
    cached = _kofia_market_cache.get(days)
    if cached is not None and now - cached['t'] < _KOFIA_MARKET_TTL:
        return envelope(cached['data'])
    try:
        result = public_data.fetch_kofia_market(days)
    except public_data.PublicDataUnavailable as exc:
        result = {
            'available': False,
            'source': 'data.go.kr: 금융위원회 금융투자협회 종합통계정보',
            'message': str(exc),
            'series': [],
        }
    except Exception as exc:
        logging.getLogger('main').warning('KOFIA public-data fallback failed: %s', type(exc).__name__)
        result = {
            'available': False,
            'source': 'data.go.kr: 금융위원회 금융투자협회 종합통계정보',
            'message': 'KOFIA 통계를 잠시 불러오지 못했습니다.',
            'series': [],
        }
    _kofia_market_cache[days] = {'t': now, 'data': result}
    return envelope(result)


@app.get('/domestic-market-indicators')
def domestic_market_indicators_endpoint(request: Request, fresh: bool = Query(False)):
    """국내시장지표: 현물 코스피/코스닥 차트, 투자자별 수급, 증시자금.

    지수·수급·증시자금은 KIS 단일 소스를 사용하며, 신용대주·담보융자 두 카드만
    KOFIA 공공데이터를 사용한다.

    2026-09-01: 사용자 리포트 "코스피 주간 현물 차트가 느려(야간·지수는 빠른데)".
    실측하니 캐시 히트는 0.81초인데 **미스가 8.47초**였다 - 60초 TTL이 만료되는 순간의
    방문자가 매번 그 8.5초를 통째로 물던 구조다(2026-08-23에 분봉을 응답에서 빼 크기는
    줄였지만 미스 비용 자체는 그대로였다). 코스피/코스닥 지표는 방문자마다 달라지지 않는
    시장 전체 지표라 요청 경로에서 만들 이유가 없다 - docs/BACKEND_CONSOLIDATION.md 4절과
    같은 판단으로 백그라운드 주기 계산으로 바꾼다. 요청은 저장된 값을 읽기만 하므로
    "캐시 미스"라는 개념 자체가 사라진다.
    """
    _check_rate_limit('domestic_market_indicators', request, max_per_window=20)
    if fresh and _trusted_caller(request):
        # 관리·디버깅용 강제 갱신은 남겨둔다(백그라운드 주기를 기다리지 않고 확인). 방문자에게는 저장된 값을 준다.
        data = _refresh_domestic_market_indicators()
        if data is None:
            raise HTTPException(status_code=502, detail='국내시장지표 데이터를 불러오지 못했습니다.')
        return envelope(data)
    cached = _domestic_market_indicators_cache
    if not cached:
        raise HTTPException(status_code=503,
                            detail='국내시장지표를 준비하는 중입니다. 잠시 후 다시 시도해주세요.')
    return envelope(cached['data'])


def _refresh_domestic_market_indicators():
    """국내시장지표 한 판을 만들어 저장한다(백그라운드 스레드와 ?fresh=1이 공유)."""
    global _domestic_market_indicators_cache
    try:
        data = domestic_market_indicators.build_dashboard(
            kis_appkey=os.environ.get('KIS_APPKEY'),
            kis_appsecret=os.environ.get('KIS_APPSECRET'),
        )
    except Exception as exc:
        logging.getLogger('main').warning('domestic market indicators failed: %s', exc, exc_info=True)
        return None
    _domestic_market_indicators_cache = {'t': time.time(), 'data': data}
    return data


def _domestic_market_indicators_loop():
    while True:
        _refresh_domestic_market_indicators()
        # 2026-09-15 부하 절감: 국내 장이 닫힌 시간(밤·주말·휴장일)에는 15분마다만 갱신한다.
        time.sleep(market_clock.sleep_seconds(market_clock.kr_market_active(),
                                              _DOMESTIC_MARKET_INDICATORS_TTL))


def _start_domestic_market_indicators_refresher():
    global _domestic_market_indicators_refresher_started
    if _domestic_market_indicators_refresher_started:
        return
    _domestic_market_indicators_refresher_started = True
    threading.Thread(target=_domestic_market_indicators_loop,
                     name='domestic-market-indicators', daemon=True).start()
    logging.getLogger('main').info('국내시장지표 백그라운드 갱신 시작(%d초 주기)',
                                  _DOMESTIC_MARKET_INDICATORS_TTL)


@app.get('/domestic-market-indicators/chart')
def domestic_market_indicators_chart_endpoint(
    request: Request,
    market: str = Query(...),
    interval: str = Query('minute'),
    long: int = Query(0),
):
    """코스피·코스닥 현물 분봉 온디맨드 조회 (2026-08-23 신설).

    기본 /domestic-market-indicators 응답에 분봉(1,500봉x2종목)까지 항상 담으면
    응답이 256KB에 달해 기본 활성 탭(일봉)만 보는 대다수 요청에 불필요한 지연을
    줬다(사용자 리포트: "코스피·코스닥 주간현물 차트가 유독 느려"). 사용자가 실제로
    분봉 탭을 눌렀을 때만 이 엔드포인트로 그 시장 하나만 조회한다 - fetch_chart()는
    domestic_market_indicators.py의 기존 함수를 그대로 재사용.
    """
    _check_rate_limit('domestic_market_indicators_chart', request, max_per_window=30)
    market = market.upper()
    if market not in domestic_market_indicators.MARKETS:
        raise HTTPException(status_code=400, detail='market은 KOSPI 또는 KOSDAQ이어야 합니다.')
    if interval not in domestic_market_indicators.INTERVALS:
        raise HTTPException(status_code=400, detail='interval은 minute/day/week 중 하나여야 합니다.')
    # 2026-09-01: 여기 있던 60초 캐시는 걷어냈다. fetch_chart가 인터벌별 TTL로 자체
    # 캐시하므로(day/week 5분, minute 1분) 같은 걸 두 겹으로 두면 다음 사람이 어느 쪽이
    # 진짜 TTL인지 헷갈린다 - 캐시는 한 곳(fetch_chart)에만 둔다.
    try:
        data = domestic_market_indicators.fetch_chart(
            os.environ.get('KIS_APPKEY'), os.environ.get('KIS_APPSECRET'), market, interval,
            long_range=bool(long),
        )
    except Exception as exc:
        logging.getLogger('main').warning('domestic market chart failed: %s', exc, exc_info=True)
        raise HTTPException(status_code=502, detail='차트 데이터를 불러오지 못했습니다.')
    return envelope(data)


@app.on_event('startup')
def _start_index_history_warmer():
    # Read two bounded snapshots. Initial KIS backfill runs in one shared worker;
    # no request handler or application startup waits for the 3-year download.
    def run():
        while True:
            for market in ('KOSPI', 'KOSDAQ'):
                try:
                    domestic_market_indicators.fetch_chart(
                        os.environ.get('KIS_APPKEY'), os.environ.get('KIS_APPSECRET'),
                        market, 'day', long_range=True)
                except Exception:
                    logging.getLogger('main').exception('index history warmer failed')
            time.sleep(60)
    threading.Thread(target=run, name='index-history-warmer', daemon=True).start()


@app.get('/market-rank')
def market_rank_endpoint(request: Request, limit: int = Query(5, ge=1, le=_MARKET_RANK_MAX_LIMIT)):
    """사이드바 실시간 랭킹(거래대금 TOP/상한가/하한가) - 9bolt 우측 사이드바 리디자인
    (작업지시서 2026-07-20). 방문자 브라우저가 직접 호출(인증 없음, CORS로 블로그 도메인만
    제한) - /futures, /option-flow와 동일한 패턴. limit: 기본 5(사이드바 미리보기), "더보기"
    모달은 limit=20으로 같은 엔드포인트를 재사용(js/sidebar-rank.js).

    KIS가 기본 소스이며, KIS 장애·미설정 시 기존 키움 경로로 폴백한다.
    MARKET_BOARD_SOURCE=kiwoom이면 키움 백그라운드 캐시만 사용한다."""
    _check_rate_limit('market_rank', request, max_per_window=30)
    source = _market_board_source()
    if source == 'kiwoom':
        cached = market_rank.get_cached(limit)
        if cached is not None:
            return envelope(cached)

    now = time.time()
    fallback = _market_rank_cache.get(limit)
    if fallback is not None and now - fallback['t'] < _MARKET_RANK_TTL:
        return envelope(fallback['data'])
    try:
        if source == 'kis':
            data = market_board.fetch_sidebar_rank_kis(
                os.environ.get('KIS_APPKEY', '').strip(),
                os.environ.get('KIS_APPSECRET', '').strip(),
                limit=limit,
            )
        else:
            data = market_rank.fetch_sidebar_rank(get_kiwoom_token(), limit=limit)
    except HTTPException:
        raise
    except Exception as e:
        if source == 'kis':
            try:
                logging.getLogger('main').warning('KIS 사이드바 랭킹 실패, 키움 폴백: %s', e)
                data = market_rank.fetch_sidebar_rank(get_kiwoom_token(), limit=limit)
            except Exception as fallback_error:
                raise _upstream_http_exception('사이드바 랭킹을 불러오지 못했습니다.', fallback_error) from fallback_error
        else:
            raise _upstream_http_exception('사이드바 랭킹을 불러오지 못했습니다.', e) from e
    _market_rank_cache[limit] = {'t': now, 'data': data}
    return envelope(data)


def _note_market_board_real_hit(request):
    """실제 방문자가 /market-board를 호출했음을 기록한다(워머 루프백은 제외)."""
    global _market_board_last_real_hit
    ip = (request.client.host if request and request.client else '') or ''
    if ip not in ('127.0.0.1', '::1', 'localhost'):
        _market_board_last_real_hit = time.time()


def _market_board_closed_today(market='domestic'):
    """그 시장이 오늘 하루 통째로 쉬는 날인가. 휴장일엔 외부 순위 API를 부르지 않는다.

    2026-09-21: 예전에는 시장을 안 가리고 `market_clock.skip_scan_today()`(한국 기준
    `is_kr_trading_day`) 하나만 봤다. 그래서 **개천절·한글날처럼 한국만 쉬는 날 미국
    종목판까지 막혔다** - 미국장은 정상 개장인데 화면이 빈다. 시장별로 따로 판정한다.

    미국은 공휴일 달력이 없어(us_stocks._session_date 주석 참고) 주말만 본다. 평일
    공휴일에 한 번 헛호출하는 편이, 열려 있는 장을 닫힌 것으로 보는 것보다 낫다.
    장중·장외 구분은 여기서 하지 않는다 - 이 함수는 "하루 통째로 쉬는가"만 답한다.
    """
    try:
        if market == 'us':
            return datetime.now(us_stocks.NY_TZ).weekday() >= 5
        return market_clock.skip_scan_today()[0]
    except Exception:
        # 휴장 판정 자체가 실패하면 서비스 응답을 막지 않고 기존 경로를 유지한다.
        return False


def _save_market_board_close():
    """거래일 밤 20:05 이후 국내 마감 순위를 하루 한 번 저장한다(방문자가 없어도). 실패하면 5분 뒤 다시 시도."""
    global _market_board_close_tried_at
    day = market_board.close_board_due()
    if not day or time.time() - _market_board_close_tried_at < 300:
        return
    _market_board_close_tried_at = time.time()
    board = market_board.fetch_domestic_kis(
        os.environ.get('KIS_APPKEY', '').strip(), os.environ.get('KIS_APPSECRET', '').strip(),
        limit=40, wics_map=market_board.load_wics_map())
    saved = market_board.save_close_board(board, day)
    logging.getLogger('main').info('국내 종목판 마감 순위 저장 %s: %s', day, '완료' if saved else '거래 없음')


def _warm_market_board(market):
    """기존 엔드포인트를 서버 안에서 불러 캐시를 채운다. 2026-11-11 로그인 검사 뒤로는 서버 키가 있어야 통과한다."""
    port = (os.environ.get('PORT', '') or os.environ.get('APP_PORT', '') or '8080').strip()
    url = 'http://127.0.0.1:%s/market-board?market=%s&limit=40&fresh=1' % (port, market)
    req = urllib.request.Request(url, headers={
        'User-Agent': 'market-board-warmer/1', 'X-API-Key': os.environ.get('API_TOKEN') or ''})
    with urllib.request.urlopen(req, timeout=20) as resp:
        resp.read()


def _market_board_warm_tick(due, failing, now=None):
    """차례가 된 시장만 하나씩 데운다. 두 시장을 동시에 받으면 KIS 초당 한도(약 20건)를 넘는다."""
    log = logging.getLogger('main')
    for market in ('domestic', 'us'):
        started = time.time() if now is None else now
        visited = started - _market_board_last_real_hit <= _MARKET_BOARD_WARM_ACTIVE_WINDOW_SEC
        # 마지막 시작 시각에서 주기를 다시 계산한다 - 방문이 생기거나 장이 열리면 바로 앞당겨진다.
        last = due.get(market)
        interval = market_board.WARM_RETRY_SEC if market in failing else market_board.warm_interval(market, visited)
        if last is not None and started - last < interval:
            continue
        due[market] = started
        try:
            _warm_market_board(market)
        except Exception as exc:
            if market not in failing:  # 조용히 멈춰 있던 일이 있어(2026-11-11~12-24) 첫 실패는 경고로 남긴다.
                log.warning('종목판 미리 받기 실패(%s): %s', market, exc)
            failing.add(market)
        else:
            if market in failing:
                log.info('종목판 미리 받기 회복(%s)', market)
            failing.discard(market)


def _market_board_warm_loop():
    log = logging.getLogger('main')
    due, failing = {}, set()
    time.sleep(5)  # 서버가 요청을 받기 시작한 뒤 첫 갱신
    while True:
        try:
            _market_board_warm_tick(due, failing)
        except Exception:
            log.warning('종목판 미리 받기 루프 오류', exc_info=True)
        try:
            _save_market_board_close()
        except Exception as exc:
            log.warning('국내 종목판 마감 순위 저장 실패: %s', type(exc).__name__)
        time.sleep(2)


def _start_market_board_warmer():
    global _market_board_warmer_started
    if _market_board_warmer_started:
        return
    _market_board_warmer_started = True
    threading.Thread(target=_market_board_warm_loop, name='market-board-warmer', daemon=True).start()
    logging.getLogger('main').info('market-board 캐시 워머 시작(장중 20~60초, 장외 10분 주기)')


def _note_domestic_news_real_hit(request):
    """실제 방문자가 /domestic-news를 호출했음을 기록한다(워머 루프백은 제외)."""
    global _domestic_news_last_real_hit
    ip = (request.client.host if request and request.client else '') or ''
    if ip not in ('127.0.0.1', '::1', 'localhost'):
        _domestic_news_last_real_hit = time.time()


def _domestic_news_warm_loop():
    port = (os.environ.get('PORT', '') or os.environ.get('APP_PORT', '') or '8080').strip()
    log = logging.getLogger('main')
    while True:
        try:
            if time.time() - _domestic_news_last_real_hit <= _DOMESTIC_NEWS_WARM_ACTIVE_WINDOW_SEC:
                # 홈이 실제로 부르는 것과 같은 쿼리에 fresh=1만 붙여 태운다. fresh가 없으면
                # 워머가 TTL이 남은 캐시를 그냥 읽고 가서, 만료 직후 도착한 실제 방문자가
                # 갱신 비용을 뒤집어썼다(워머 도입 후에도 약 20%가 4초였던 원인).
                url = 'http://127.0.0.1:%s/domestic-news?kind=news&limit=50&fresh=1' % port
                req = urllib.request.Request(url, headers={'User-Agent': 'domestic-news-warmer/1'})
                with urllib.request.urlopen(req, timeout=30) as resp:
                    resp.read()
        except Exception:
            log.debug('domestic-news 캐시 워머 갱신 실패', exc_info=True)
        time.sleep(_DOMESTIC_NEWS_WARM_INTERVAL_SEC)


def _start_domestic_news_warmer():
    global _domestic_news_warmer_started
    if _domestic_news_warmer_started:
        return
    _domestic_news_warmer_started = True
    threading.Thread(target=_domestic_news_warm_loop, name='domestic-news-warmer', daemon=True).start()
    logging.getLogger('main').info('domestic-news 캐시 워머 시작(트래픽 있을 때만 45초 주기)')


@app.get('/market-participation')
def market_participation_endpoint(request: Request, response: Response, market: str = Query('domestic')):
    """Index member participation; same-time 5m relative volume over the provider's ten-day basis."""
    if market not in ('domestic', 'us'):
        raise HTTPException(status_code=400, detail='unsupported market')
    _check_rate_limit('market_participation', request, max_per_window=30)
    response.headers['Cache-Control'] = 'public, max-age=30'
    import us_market_breadth
    return envelope(us_market_breadth.get_breadth(market=market))


@app.get('/us-market-breadth')
def us_market_breadth_endpoint(request: Request, response: Response):
    """S&P 500 and Nasdaq Composite component counts; provider-delayed, shared cache."""
    _check_rate_limit('us_market_breadth', request, max_per_window=30)
    response.headers['Cache-Control'] = 'public, max-age=30'
    import us_market_breadth
    return envelope(us_market_breadth.get_breadth())


@app.get('/market-board/sector-top20')
def market_sector_top20_endpoint(request: Request, response: Response,
                                  market: str = Query('kospi'),
                                  limit: int = Query(20, ge=1, le=100)):
    """Market-specific market-cap top20; protected by /market-board prefix."""
    if market not in ('kospi', 'kosdaq', 'sp500'):
        raise HTTPException(status_code=400, detail='unsupported market')
    _check_rate_limit('market_sector_top20', request, max_per_window=15)
    response.headers['Cache-Control'] = 'private, max-age=180'
    cache_key = (market, limit)
    with _sector_top20_lock:
        cached = _sector_top20_cache.get(cache_key)
        if cached and time.time() - cached['t'] < 600:
            return envelope(cached['data'])
        try:
            appkey = os.environ.get('KIS_APPKEY', '').strip()
            appsecret = os.environ.get('KIS_APPSECRET', '').strip()
            if market == 'sp500':
                data = market_board.fetch_sp500_sector_top20(appkey, appsecret, limit=limit)
            else:
                data = market_board.fetch_domestic_sector_top20(
                    appkey, appsecret, market=market, limit=limit)
            if not data.get('rows'):
                raise ValueError('시총순위 또는 확인된 섹터 구성종목이 없습니다.')
        except Exception as exc:
            raise _upstream_http_exception('섹터별 시총 지도를 가져오지 못했습니다.', exc) from exc
        _sector_top20_cache[cache_key] = {'t': time.time(), 'data': data}
        return envelope(data)


@app.get('/market-board/nasdaq-cap')
def us_nasdaq_marketcap_endpoint(request: Request, response: Response):
    """NASDAQ-only KIS market-cap ranking for the manager heatmap.

    The ordinary /market-board endpoint mixes three exchanges before truncating
    each section. The heatmap needs a dedicated NASDAQ ranking, but prices still
    update solely through the pre-existing authenticated /ws/quotes relay.
    AccessPolicy.RESTRICTED_PREFIXES('/market-board') protects this nested path.
    """
    _check_rate_limit('us_nasdaq_marketcap', request, max_per_window=20)
    response.headers['Cache-Control'] = 'private, max-age=180'
    now = time.time()
    with _us_nasdaq_cap_lock:
        cached = _us_nasdaq_cap_cache.get('data')
        if cached is not None and now - _us_nasdaq_cap_cache['t'] < 600:
            return envelope(cached)
        try:
            data = market_board.fetch_us_nasdaq_market_caps(
                os.environ.get('KIS_APPKEY', '').strip(),
                os.environ.get('KIS_APPSECRET', '').strip(),
                limit=40,
            )
            if not data.get('rows'):
                raise ValueError('나스닥 시총순위 응답이 비어 있습니다.')
        except Exception as exc:
            # Empty/unavailable is distinct from current NASDAQ rankings.
            # Do not mislabel combined market-board rankings as NASDAQ-only.
            raise _upstream_http_exception('나스닥 시총순위를 불러오지 못했습니다.', exc) from exc
        _us_nasdaq_cap_cache.update({'t': time.time(), 'data': data})
        return envelope(data)


@app.get('/market-board')
def market_board_endpoint(request: Request,
                          response: Response,
                          market: str = Query('domestic'),
                          limit: int = Query(20, ge=6, le=40),
                          fresh: bool = Query(False)):
    """홈 증권사형 실시간 종목판. 국내·미국 세션별 같은 행 모델을 반환한다."""
    _check_rate_limit('market_board', request, max_per_window=30)
    _note_market_board_real_hit(request)
    # 2026-09-12: 이 응답에는 캐시 헤더가 전혀 없었다. 서버 캐시가 적중해도(0.36~1.0초)
    # 브라우저는 매번 200KB 본문을 다시 받는다 - 탭 전환·재방문·새로고침이 전부 왕복이다.
    # max-age 15초는 서버 TTL(_MARKET_BOARD_TTL=30초)과 프론트 메모리 캐시
    # (js/home-realtime-table.js REFRESH_MS=30초) 안쪽이라 화면에 보이는 신선도를
    # 낮추지 않으면서 그 왕복만 없앤다. fresh=1은 캐시를 일부러 우회하려는 요청
    # (워머·WebSocket 틱)이라 저장하지 않는다.
    response.headers['Cache-Control'] = ('no-store' if fresh
                                         else 'public, max-age=15, stale-while-revalidate=30')
    market = 'us' if str(market).lower() == 'us' else 'domestic'
    key = (market, limit)
    now = time.time()
    if _market_board_closed_today(market) and _market_board_cache.get(key) is not None:
        # 휴장일에는 직전 캐시를 그대로 돌려주고 KIS/키움 네트워크 호출은 하지 않는다.
        # 2026-09-21: 캐시가 없을 때 빈 rows를 내보내던 경로를 없앴다. 이 캐시는 프로세스
        # 메모리라 배포(=재시작)마다 날아가는데, 그때 휴장일이면 화면이 통째로 비었다.
        # 캐시가 없으면 평소 경로로 내려가 한 번만 조회하고 채운다 - 그 뒤로는 다시
        # 캐시가 받아 주므로 "휴장일엔 안 부른다"는 원래 의도도 그대로다.
        return envelope(_market_board_cache[key]['data'])
    cache_ttl = _MARKET_BOARD_LIVE_TTL if fresh else _MARKET_BOARD_TTL
    if not fresh and limit == 40:  # 워머가 미리 채우는 키만 더 길게 쓴다.
        cache_ttl = market_board.warmed_ttl(market)
    cached = _market_board_cache.get(key)
    if cached is not None and now - cached['t'] < cache_ttl:
        return envelope(cached['data'])

    # 홈의 종목판·경제뉴스가 거의 동시에 이 API를 호출한다. 캐시 미스마다 각각
    # KIS/키움 순위 API를 호출하면 외부 API 지연과 스레드풀 점유가 방문자 수만큼
    # 증폭되므로, 같은 (시장, limit)는 첫 요청 하나만 실제 조회하고 나머지는 기다린다.
    with _market_board_inflight_lock:
        cached = _market_board_cache.get(key)
        if cached is not None and now - cached['t'] < cache_ttl:
            return envelope(cached['data'])
        completion = _market_board_inflight.get(key)
        if completion is None:
            completion = threading.Event()
            _market_board_inflight[key] = completion
            is_leader = True
        else:
            is_leader = False

    if not is_leader:
        completion.wait(timeout=25)
        cached = _market_board_cache.get(key)
        if cached is not None and time.time() - cached['t'] < cache_ttl:
            return envelope(cached['data'])
        raise HTTPException(status_code=503, detail='시장 종목판 갱신을 완료하지 못했습니다.')

    try:
        try:
            wics_map = market_board.load_wics_map() if market == 'domestic' else None
            if _market_board_source() == 'kis':
                kis_appkey = os.environ.get('KIS_APPKEY', '').strip()
                kis_appsecret = os.environ.get('KIS_APPSECRET', '').strip()
                if market == 'us':
                    data = market_board.fetch_us_kis(
                        kis_appkey,
                        kis_appsecret,
                        limit=limit,
                        finnhub_api_key=os.environ.get('FINNHUB_API_KEY', '').strip(),
                    )
                    # KIS 순위 API는 지표별로 응답 가능 시간이 달라질 수 있다.
                    # 거래대금 하나만 성공해도 전체 요청은 성공으로 끝나던 기존 구조에서는
                    # 나머지 탭이 빈 화면으로 남았으므로, 비어 있는 기본 지표만 키움으로
                    # 보완한다. KIS 데이터가 있으면 그대로 유지한다.
                    missing_metrics = [
                        metric for metric in ('tradeVolume', 'rising', 'falling', 'marketCap')
                        if not (data.get('sections') or {}).get(metric)
                    ]
                    if missing_metrics:
                        try:
                            kiwoom_data = market_board.fetch_us(
                                token=get_kiwoom_token(),
                                limit=limit,
                                finnhub_api_key=os.environ.get('FINNHUB_API_KEY', '').strip(),
                            )
                            kis_sections = data.setdefault('sections', {})
                            kiwoom_sections = kiwoom_data.get('sections') or {}
                            filled = []
                            for metric in missing_metrics:
                                rows = kiwoom_sections.get(metric) or []
                                if rows:
                                    kis_sections[metric] = rows[:limit]
                                    filled.append(metric)
                            if filled:
                                data['source'] = '%s · 키움 지표별 폴백(%s)' % (
                                    data.get('source') or 'KIS 미국 순위',
                                    ', '.join(filled),
                                )
                                # fetch_us_kis() 안에서 이미 한 번 병합을 시도했지만, 그때는
                                # KIS 자체 marketCap 섹션이 비어 있어(marketCap도 missing_metrics에
                                # 포함된 경우) 병합할 재료가 없어 그냥 통과했다. 방금 키움으로
                                # 채운 marketCap이 있으면 남은 KIS 원본 섹션(tradeAmount 등)에도
                                # 회사명·시가총액을 다시 시도해 채운다(종목코드 기준 매칭이라
                                # KIS/키움 소스가 섞여도 안전).
                                market_board.merge_us_kis_metadata(kis_sections)
                        except Exception as fallback_exc:
                            logging.getLogger('main').warning(
                                'KIS 미국 순위별 폴백 실패: %s', fallback_exc,
                            )
                else:
                    data = market_board.fetch_domestic_kis(
                        kis_appkey, kis_appsecret, limit=limit, wics_map=wics_map,
                    )
            elif market == 'us':
                data = market_board.fetch_us(
                    token=get_kiwoom_token(),
                    limit=limit,
                    finnhub_api_key=os.environ.get('FINNHUB_API_KEY', '').strip(),
                )
            else:
                data = market_board.fetch_domestic(
                    get_kiwoom_token(), limit=limit, wics_map=wics_map,
                )
        except HTTPException:
            raise
        except Exception as exc:
            if _market_board_source() == 'kis':
                try:
                    logging.getLogger('main').warning('KIS 시장 종목판 실패, 키움 폴백: %s', exc)
                    if market == 'us':
                        data = market_board.fetch_us(
                            token=get_kiwoom_token(),
                            limit=limit,
                            finnhub_api_key=os.environ.get('FINNHUB_API_KEY', '').strip(),
                        )
                    else:
                        data = market_board.fetch_domestic(
                            get_kiwoom_token(), limit=limit, wics_map=wics_map,
                        )
                except Exception as fallback_error:
                    raise _upstream_http_exception('시장 종목판을 불러오지 못했습니다.', fallback_error) from fallback_error
            else:
                raise _upstream_http_exception('시장 종목판을 불러오지 못했습니다.', exc) from exc
        if market == 'domestic':
            data = market_board.with_last_close(data, limit)
        _market_board_cache[key] = {'t': now, 'data': data}
        if market == 'domestic':
            try:
                # 2026-11-14 체결강도 순위 연구 기록: 이미 받은 응답을 5분 슬롯마다 한 번 저장(새 호출 없음).
                import volume_power_log
                threading.Thread(target=volume_power_log.capture, args=(data,), name='volume-power-log', daemon=True).start()
            except Exception as exc:
                logging.getLogger('main').warning('volume power log failed: %s', type(exc).__name__)
        return envelope(data)
    finally:
        with _market_board_inflight_lock:
            _market_board_inflight.pop(key, None)
            completion.set()


@app.get('/order-book/{code}')
def order_book_endpoint(request: Request, code: str = Path(..., min_length=6, max_length=6)):
    """호가창(매도/매수 각 10단계) + 최근 체결 - KIS REST 1차, 키움 REST 2차 폴백.
    독립 페이지(js/order-book.js,
    2026-07-27)가 2초 간격 폴링. 방문자 브라우저가 직접 호출(인증 없음, CORS로 블로그
    도메인만 제한) - /futures, /market-rank와 동일한 패턴. KIS는
    FHKST01010200(호가/예상체결), FHKST01010300(체결)을 사용하며, 해당 조회가
    실패할 때만 키움 ka10004/ka10003으로 내려간다. 2초 폴링(분당 30회)이 정상
    트래픽이라 rate limit은 여유를 둬서 분당 60회로 맞춘다."""
    _check_rate_limit('order_book', request, max_per_window=60)
    now = time.time()
    cached = _order_book_cache.get(code)
    if cached is not None and now - cached['t'] < _ORDER_BOOK_TTL:
        return envelope(cached['data'])
    kis_appkey = os.environ.get('KIS_APPKEY', '').strip()
    kis_appsecret = os.environ.get('KIS_APPSECRET', '').strip()
    kiwoom_token = None
    if os.environ.get('KIWOOM_APPKEY') and os.environ.get('KIWOOM_SECRETKEY'):
        try:
            kiwoom_token = get_kiwoom_token()
        except Exception as exc:
            logging.getLogger('main').warning('키움 폴백 토큰 발급 실패: %s', exc)
    try:
        data = order_book.fetch_order_book_full(
            code,
            kis_appkey=kis_appkey,
            kis_appsecret=kis_appsecret,
            kiwoom_token=kiwoom_token,
        )
    except HTTPException:
        raise
    except Exception as e:
        raise _upstream_http_exception('호가 정보를 불러오지 못했습니다.', e) from e
    _order_book_cache[code] = {'t': now, 'data': data}
    _order_book_cache.move_to_end(code)
    _evict_lru(_order_book_cache, 200)  # 2026-08-03: 전량비움 대신 LRU 1건씩 제거
    return envelope(data)


_STOCK_MEMBERS_ACTIVE_TTL = 30
_STOCK_MEMBERS_IDLE_TTL = 10 * 60
_stock_members_cache = OrderedDict()  # code -> {'t':.., 'ttl':.., 'data':..}


@app.get('/stock-members/{code}')
def stock_members_endpoint(request: Request, code: str = Path(..., min_length=6, max_length=6)):
    """종목분석 "거래원 매매 상위"(2026-10-04 신설) - KIS 주식현재가 회원사(FHKST01010600).

    매수·매도 상위 5개 거래원(회원사)과 외국계 합계. 종목 화면을 열 때 한 번 부르므로 장중 30초,
    장 밖 10분 메모리 캐시(e2-micro 부하 고려). 인증 없음(CORS로 블로그 도메인만), /order-book과 같은 패턴.
    """
    _check_rate_limit('stock_members', request, max_per_window=30)
    if not re.fullmatch(r'[0-9A-Z]{6}', code.upper()):
        raise HTTPException(status_code=400, detail='종목코드 형식이 올바르지 않습니다.')
    code = code.upper()
    now = time.time()
    cached = _stock_members_cache.get(code)
    if cached is not None and now - cached['t'] < cached['ttl']:
        return envelope(cached['data'])
    kis_appkey = os.environ.get('KIS_APPKEY', '').strip()
    kis_appsecret = os.environ.get('KIS_APPSECRET', '').strip()
    if not kis_appkey or not kis_appsecret:
        raise HTTPException(status_code=503, detail='거래원 조회 공급자가 설정되지 않았습니다.')
    try:
        token = kis_client.get_token(kis_appkey, kis_appsecret)
        output = kis_client.fetch_domestic_member(token, kis_appkey, kis_appsecret, code, market='J')
    except HTTPException:
        raise
    except Exception as e:
        raise _upstream_http_exception('거래원 정보를 불러오지 못했습니다.', e) from e
    ranking = kis_client.member_ranking(output)
    source = '한국투자증권 Open API(KRX 회원사)'
    if not ranking['buy'] and not ranking['sell'] and os.environ.get('KIWOOM_APPKEY') and os.environ.get('KIWOOM_SECRETKEY'):
        # KIS가 비면(장외·주말 실측) 키움 ka10002(주식거래원요청)로 한 번 더 본다.
        try:
            res = kiwoom_client.call_tr(get_kiwoom_token(), 'ka10002', '/api/dostk/stkinfo', {'stk_cd': code})
            fallback = kis_client.member_ranking_kiwoom(res)
            if fallback['buy'] or fallback['sell']:
                ranking, source = fallback, '키움증권 REST(ka10002)'
        except Exception as exc:
            logging.getLogger('main').warning('stock members kiwoom fallback failed: %s', type(exc).__name__)
    data = {
        'code': code,
        'buy': ranking['buy'],
        'sell': ranking['sell'],
        'foreign': ranking['foreign'],
        'asOf': datetime.now(timezone(timedelta(hours=9))).strftime('%Y-%m-%d %H:%M'),
        'source': source,
    }
    if not data['buy'] and not data['sell']:
        # 실측용: 비었을 때 KIS가 어떤 키를 줬는지(값 없이 키 이름·채워진 개수만) 같이 내려 필드명 불일치인지 장외 공백인지 가른다.
        keys = sorted(output.keys()) if isinstance(output, dict) else []
        data['diag'] = {'keys': keys[:80], 'filled': sum(1 for k in keys if str(output.get(k) or '').strip() not in ('', '0'))}
    active = market_clock.kr_market_active()
    _stock_members_cache[code] = {'t': now, 'ttl': _STOCK_MEMBERS_ACTIVE_TTL if active else _STOCK_MEMBERS_IDLE_TTL, 'data': data}
    _stock_members_cache.move_to_end(code)
    _evict_lru(_stock_members_cache, 300)
    return envelope(data)


_foreign_member_flow_cache = OrderedDict()  # code -> {'t':.., 'ttl':.., 'data':..}


@app.get('/stock-members/{code}/foreign-flow')
def stock_foreign_member_flow_endpoint(request: Request, code: str = Path(..., min_length=6, max_length=6)):
    """종목분석 수급 탭 "외국계 창구 순매수 추이"(2026-12-30) - KIS FHKST644400C0. 장중 60초·장 밖 10분 캐시."""
    _check_rate_limit('stock_foreign_member_flow', request, max_per_window=30)
    code = code.upper()
    if not re.fullmatch(r'[0-9A-Z]{6}', code):
        raise HTTPException(status_code=400, detail='종목코드 형식이 올바르지 않습니다.')
    now = time.time()
    cached = _foreign_member_flow_cache.get(code)
    if cached is not None and now - cached['t'] < cached['ttl']:
        return envelope(cached['data'])
    appkey, appsecret = os.environ.get('KIS_APPKEY', '').strip(), os.environ.get('KIS_APPSECRET', '').strip()
    if not appkey or not appsecret:
        raise HTTPException(status_code=503, detail='외국계 창구 조회 공급자가 설정되지 않았습니다.')
    try:
        raw = kis_client.fetch_foreign_member_flow(kis_client.get_token(appkey, appsecret), appkey, appsecret, code)
    except Exception as e:
        raise _upstream_http_exception('외국계 창구 추이를 불러오지 못했습니다.', e) from e
    now_kst = datetime.now(timezone(timedelta(hours=9)))
    rows = kis_client.foreign_member_flow(raw)
    data = {'code': code, 'date': _foreign_trades_date([{'time': row['time'] + ':00'} for row in rows], now_kst),
            'rows': rows, 'asOf': now_kst.strftime('%Y-%m-%d %H:%M'), 'source': '한국투자증권 종목별 외국계 순매수추이'}
    _foreign_member_flow_cache[code] = {'t': now, 'ttl': 60 if market_clock.kr_market_active(now_kst) else 600, 'data': data}
    _foreign_member_flow_cache.move_to_end(code)
    _evict_lru(_foreign_member_flow_cache, 200)
    return envelope(data)


_FOREIGN_TRADES_ACTIVE_TTL = 10
_FOREIGN_TRADES_IDLE_TTL = 10 * 60
_foreign_trades_cache = OrderedDict()  # (code, market) -> {'t':.., 'ttl':.., 'data':..}
_foreign_trades_lock = threading.Lock()


def _foreign_trades_date(rows, now_kst):
    """응답에 날짜가 없어 가장 늦은 체결시각으로 거래일을 정한다. 휴장일이거나 그 시각이 아직 안 왔으면 직전 거래일이다."""
    if not rows:
        return None
    latest = max(row['time'] for row in rows)
    if market_clock.is_kr_trading_day(now_kst) and latest <= now_kst.strftime('%H:%M:%S'):
        return now_kst.strftime('%Y-%m-%d')
    return market_clock.prev_kr_trading_day(now_kst.date()).isoformat()


@app.get('/foreign-trades')
def foreign_trades_endpoint(request: Request, code: str = Query('', max_length=6), market: str = Query('all')):
    """홈 종목판 '외국계 매매'(2026-12-30) - KIS 회원사 실시간 매매동향(FHPST04320000).

    code가 없으면 시장 전체(all/kospi/kosdaq), 있으면 그 종목의 최근 100건. 화면을 보고 있을 때만 부르며
    같은 조건은 장중 10초·장 밖 10분 동안 한 번만 조회한다(수집 주체를 새로 두지 않는다).
    """
    _check_rate_limit('foreign_trades', request, max_per_window=30)
    code = code.strip().upper()
    market_code = {'all': 'A', 'kospi': 'K', 'kosdaq': 'Q'}.get(market)
    if market_code is None or (code and not re.fullmatch(r'[0-9A-Z]{6}', code)):
        raise HTTPException(status_code=400, detail='종목코드 또는 시장 구분이 올바르지 않습니다.')
    key = (code, '' if code else market)
    with _foreign_trades_lock:
        cached = _foreign_trades_cache.get(key)
        if cached is not None and time.time() - cached['t'] < cached['ttl']:
            return envelope(cached['data'])
        kis_appkey = os.environ.get('KIS_APPKEY', '').strip()
        kis_appsecret = os.environ.get('KIS_APPSECRET', '').strip()
        if not kis_appkey or not kis_appsecret:
            raise HTTPException(status_code=503, detail='외국계 매매 조회 공급자가 설정되지 않았습니다.')
        names = industry_classification.listed_names()
        try:
            token = kis_client.get_token(kis_appkey, kis_appsecret)
            raw = kis_client.fetch_foreign_member_trades(token, kis_appkey, kis_appsecret, code, market_code)
        except Exception as e:
            raise _upstream_http_exception('외국계 매매를 불러오지 못했습니다.', e) from e
        parsed = kis_client.foreign_member_trades(raw, {name: c for c, name in names.items()}, code or None)
        now_kst = datetime.now(timezone(timedelta(hours=9)))
        data = {
            'code': code or None,
            'name': names.get(code) if code else None,
            'market': None if code else market,
            'date': _foreign_trades_date(parsed['rows'], now_kst),
            'rows': parsed['rows'],
            'total': parsed['total'],
            'asOf': now_kst.strftime('%Y-%m-%d %H:%M:%S'),
            'source': '한국투자증권 회원사 실시간 매매동향',
        }
        _foreign_trades_cache[key] = {
            't': time.time(), 'data': data,
            'ttl': _FOREIGN_TRADES_ACTIVE_TTL if market_clock.kr_market_active(now_kst) else _FOREIGN_TRADES_IDLE_TTL,
        }
        _foreign_trades_cache.move_to_end(key)
        _evict_lru(_foreign_trades_cache, 100)
    return envelope(data)


@app.get('/investor-trend')
def investor_trend_endpoint(period: str = Query('week'), market: str = Query('kospi')):
    """메인 페이지 "투자자별 매매 동향" 위젯(작업지시서 #4 + UI개선 지시서 2026-07-21) - 시장별
    (코스피/코스닥) 개인/외국인/기관계 순매수(억원)를 일/주/월 단위로 반환. 방문자 브라우저가
    직접 호출(인증 없음, CORS로 블로그 도메인만 제한) - /futures, /market-rank와 동일한 패턴.
    investor_trend.py의 백그라운드 폴러(1분)가 시장별로 미리 채워둔 SQLite만 읽으므로
    요청마다 실시간 호출을 다시 하지 않는다. market이 모르는 값이면 investor_trend.get_result가
    코스피로 처리한다(선물은 데이터 소스가 없어 미지원 - investor_trend.py 모듈 독스트링 참고)."""
    if period not in ('day', 'week', 'month', 'intraday'):
        period = 'week'
    try:
        result = investor_trend.get_result(period, market)
    except Exception as e:
        raise _upstream_http_exception('투자자 동향을 불러오지 못했습니다.', e) from e
    return envelope(result)


_investor_history_cache = {}
_investor_stock_rank_cache = {'at': 0, 'data': None}


@app.get('/investor-trend/stock-ranks')
def investor_stock_ranks_endpoint(request: Request):
    """KIS 공식 외국인·기관 종목 가집계. 개인 순위는 원자료 검증 전 미지원."""
    _check_rate_limit('investor_stock_ranks', request, max_per_window=30)
    now = time.time()
    cached = _investor_stock_rank_cache
    if cached['data'] is not None and now - cached['at'] < 300:
        return envelope(cached['data'])
    appkey = os.environ.get('KIS_APPKEY', '').strip()
    appsecret = os.environ.get('KIS_APPSECRET', '').strip()
    if not appkey or not appsecret:
        raise HTTPException(status_code=503, detail='KIS 시세 인증 미설정')
    try:
        token = kis_client.get_token(appkey, appsecret)
        ranks = {}
        for investor in ('foreign', 'institution'):
            ranks[investor] = {}
            for side in ('buy', 'sell'):
                ranks[investor][side] = kis_client.fetch_investor_stock_rank(
                    token, appkey, appsecret, investor, side)
    except Exception as exc:
        raise _upstream_http_exception('종목별 투자자 순위를 불러오지 못했습니다.', exc) from exc
    data = {'source': 'KIS FHPTJ04400000', 'metric': 'shares',
            'provisional': True, 'ranks': ranks, 'individual': {'supported': False}}
    cached.update(at=now, data=data)
    return envelope(data)


_foreign_broker_rank_cache = {'at': 0, 'data': None}


@app.get('/investor-trend/foreign-broker-ranks')
def foreign_broker_ranks_endpoint(request: Request):
    """시장지표 '외국계 창구 순매수·순매도 상위'(2026-12-30) - KIS 외국계 매매종목 가집계(FHKST644100C0), 5분 캐시."""
    _check_rate_limit('foreign_broker_ranks', request, max_per_window=30)
    now = time.time()
    cached = _foreign_broker_rank_cache
    if cached['data'] is not None and now - cached['at'] < 300:
        return envelope(cached['data'])
    appkey, appsecret = os.environ.get('KIS_APPKEY', '').strip(), os.environ.get('KIS_APPSECRET', '').strip()
    if not appkey or not appsecret:
        raise HTTPException(status_code=503, detail='KIS 시세 인증 미설정')
    try:
        token = kis_client.get_token(appkey, appsecret)
        ranks = {side: kis_client.foreign_member_rank(
            kis_client.fetch_foreign_member_rank(token, appkey, appsecret, side), side) for side in ('buy', 'sell')}
    except Exception as exc:
        raise _upstream_http_exception('외국계 창구 순위를 불러오지 못했습니다.', exc) from exc
    data = {'source': 'KIS FHKST644100C0', 'provisional': True, 'ranks': ranks,
            'asOf': datetime.now(timezone(timedelta(hours=9))).strftime('%Y-%m-%d %H:%M')}
    cached.update(at=now, data=data)
    return envelope(data)


@app.get('/investor-trend/history')
def investor_trend_history_endpoint(request: Request,
                                    market: str = Query('kospi', pattern='^(kospi|kosdaq)$'),
                                    days: int = Query(260, ge=5, le=300)):
    """국내 증시 자금 흐름(투자자별 일별 순매수·누적·지수 비교)용 일별 이력. 외국인·기관·개인 순매수(억원)와 업종지수 종가를
    날짜 오름차순으로 준다. 총매수·총매도는 원자료(KIS 일별 응답)에 없어 gross.supported=false 로 알린다.
    investor_trend.py 가 SQLite 에 쌓아 둔 값만 읽으므로 요청마다 KIS 를 부르지 않는다(30초 메모리 캐시)."""
    _check_rate_limit('investor_trend_history', request, max_per_window=30)
    key = (market, days)
    now = time.time()
    hit = _investor_history_cache.get(key)
    if hit and now - hit[0] < 30:
        return envelope(hit[1])
    try:
        data = investor_trend.get_history(market, days)
    except Exception as e:
        raise _upstream_http_exception('투자자 자금 흐름 이력을 불러오지 못했습니다.', e) from e
    _investor_history_cache[key] = (now, data)
    return envelope(data)


@app.get('/week52-batch')
def week52_batch(x_api_key: str = Header(default=None)):
    """week52_scan.py(하루 1회 크론)가 섹터 풀(238종목) 대상으로 미리 계산해둔 52주 신고가/
    신저가 캐시를 즉시 반환. js/market-temp.js(오늘의 증시온도)가 이 집계(newHighCount/
    newLowCount)를 사용한다."""
    require_api_key(x_api_key)
    if not os.path.exists(WEEK52_CACHE_FILE):
        raise HTTPException(status_code=503, detail='52주 신고가/신저가 캐시가 아직 생성되지 않았습니다(week52_scan.py 첫 실행 대기 중).')
    with open(WEEK52_CACHE_FILE, 'r', encoding='utf-8') as f:
        cached = json.load(f)
    return envelope(cached)
