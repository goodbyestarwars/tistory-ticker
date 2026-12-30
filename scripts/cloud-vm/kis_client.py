# -*- coding: utf-8 -*-
"""한국투자증권(KIS) Open API 클라이언트 - 토큰/웹소켓 접속키 발급+캐싱 + REST 조회.
kiwoom_client.py와 동일한 캐싱 패턴. 코스피200 야간선물(FID_COND_MRKT_DIV_CODE=CM) 전용으로
필요한 만큼만 구현 - 계좌/주문 관련 API는 다루지 않는다(시세 조회만 필요)."""

import json
import logging
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from scanner_observation import measured

logger = logging.getLogger(__name__)

BASE_URL = 'https://openapi.koreainvestment.com:9443'
WS_URL = 'ws://ops.koreainvestment.com:21000'

_token_lock = threading.Lock()
_token_cache = {'token': None, 'expires_at': 0}

_approval_lock = threading.Lock()
_approval_cache = {'key': None, 'issued_at': 0}
_APPROVAL_TTL = 12 * 3600  # 접속키 자체 유효기간은 24h - 여유있게 12h마다 갱신

_KST = timezone(timedelta(hours=9))

# 해외 시세·순위 호출 사이 최소 간격(초). 미국 종목판 1회가 27건 이상이라 한꺼번에 보내면 KIS 초당 한도(EGW00201)를 넘는다.
OVERSEAS_MIN_GAP_SEC = 0.12
_overseas_lock = threading.Lock()
_overseas_next = 0.0


def _wait_overseas_slot():
    """차례를 예약하고 그때까지만 기다린다(대기 중에는 잠금을 쥐지 않는다)."""
    global _overseas_next
    with _overseas_lock:
        now = time.monotonic()
        slot = max(now, _overseas_next)
        _overseas_next = slot + OVERSEAS_MIN_GAP_SEC
    if slot > now:
        time.sleep(slot - now)

# KIS가 "기간이 만료된 token 입니다"로 거절할 때 쓰는 코드. 응답 본문이 예외 메시지에
# 그대로 실려오므로 문자열로 판별한다.
_EXPIRED_TOKEN_MARKERS = ('EGW00123',)


def _post_json(path, body):
    req = urllib.request.Request(
        BASE_URL + path,
        data=json.dumps(body).encode('utf-8'),
        headers={'Content-Type': 'application/json; charset=UTF-8'},
        method='POST',
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as res:
            return json.loads(res.read().decode('utf-8'))
    except urllib.error.HTTPError as e:
        raise RuntimeError('%s HTTP %s: %s' % (path, e.code, e.read().decode('utf-8', 'ignore')))


def get_token(appkey, appsecret):
    """접근토큰(access_token) 캐시. 유효 24h, 만료 10분 전이면 재발급.
    KIS는 짧은 간격 재호출 시 직전 토큰을 그대로 돌려주므로 캐시가 없어도 안전하지만,
    불필요한 API 호출을 줄이기 위해 캐싱한다."""
    with _token_lock:
        now = time.time()
        if _token_cache['token'] and now < _token_cache['expires_at'] - 600:
            return _token_cache['token']
        data = _post_json('/oauth2/tokenP', {
            'grant_type': 'client_credentials',
            'appkey': appkey,
            'appsecret': appsecret,
        })
        token = data.get('access_token')
        if not token:
            raise RuntimeError('KIS 토큰 발급 실패: ' + json.dumps(data, ensure_ascii=False))
        expires_in = int(data.get('expires_in') or 86400)
        # 2026-09-11: 만료를 now+expires_in으로만 잡으면 **이미 발급된 토큰을 돌려받았을 때**
        # 실제 남은 수명보다 늦게 만료된다고 믿는다(이 함수 docstring이 전제하는 재사용 동작).
        # 그 차이만큼 캐시가 죽은 토큰을 계속 내주고, 그 워커의 KIS 호출은 전부 실패한다
        # (2026-09-09 실측: /health/overseas-quote가 EGW00123을 반복 반환하는 동안 같은 시각
        # 다른 워커의 순위 조회는 성공 - 워커별 캐시가 따로라 생기는 간헐 실패).
        expires_at = now + expires_in
        absolute = _parse_kst_expiry(data.get('access_token_token_expired'))
        if absolute is not None and now < absolute < expires_at:
            expires_at = absolute
        # 파싱이 어긋나도 매 호출 재발급으로 번지지 않게 최소 수명을 둔다(KIS는 토큰 발급을
        # 분당 1회로 제한한다).
        _token_cache['token'] = token
        _token_cache['expires_at'] = max(expires_at, now + 60)
        return token


def _parse_kst_expiry(value):
    """KIS 토큰 응답의 절대 만료 시각('YYYY-MM-DD HH:MM:SS', KST)을 epoch로 바꾼다.

    이 필드의 형식·의미는 리포에서 검증된 값이 아니므로 **캐시를 줄이는 쪽으로만** 쓴다
    (get_token에서 now+expires_in보다 이를 때만 채택). 읽을 수 없으면 None을 돌려
    기존 계산을 그대로 쓰게 한다.
    """
    text = str(value or '').strip()
    if not text:
        return None
    try:
        parsed = datetime.strptime(text, '%Y-%m-%d %H:%M:%S')
    except (ValueError, TypeError):
        return None
    return parsed.replace(tzinfo=_KST).timestamp()


def is_expired_token_error(exc):
    """예외가 '만료된 토큰' 거절인지 본다. 응답 본문이 예외 메시지에 실려 있다."""
    return any(marker in str(exc) for marker in _EXPIRED_TOKEN_MARKERS)


def invalidate_token(stale_token=None):
    """만료된 토큰을 캐시에서 버려 다음 get_token이 재발급하게 한다.

    ``stale_token``을 주면 캐시에 든 값이 그것과 같을 때만 버린다. 여러 스레드가 같은
    만료 토큰으로 동시에 실패했을 때, 먼저 재발급한 스레드의 새 토큰을 뒤늦게 지워
    발급을 또 부르는 일을 막는다(KIS 발급은 분당 1회 제한).
    """
    with _token_lock:
        if stale_token and _token_cache['token'] != stale_token:
            return False
        _token_cache['token'] = None
        _token_cache['expires_at'] = 0
        return True


def _with_token_retry(call, token, appkey, appsecret):
    """만료 토큰으로 실패하면 캐시를 버리고 **한 번만** 재발급해 다시 부른다.

    호출부는 보통 get_token을 한 번 불러 받은 토큰을 여러 조회에 돌려쓴다. 그 토큰이
    도중에 죽으면 호출부는 스스로 회복할 방법이 없으므로, 공통 호출기가 여기서 받아낸다.
    만료 외의 실패는 그대로 올린다.
    """
    try:
        return call(token)
    except RuntimeError as exc:
        if not is_expired_token_error(exc):
            raise
        logger.info('KIS 토큰 만료 - 재발급 후 1회 재시도한다.')
        invalidate_token(token)
        return call(get_token(appkey, appsecret))


def get_approval_key(appkey, appsecret):
    """웹소켓 접속키 캐시. 세션 연결 시 최초 1회만 필요하지만, 서비스 재시작 시마다
    새로 발급받아야 하므로 여기서 캐싱해 재사용."""
    with _approval_lock:
        now = time.time()
        if _approval_cache['key'] and now < _approval_cache['issued_at'] + _APPROVAL_TTL:
            return _approval_cache['key']
        data = _post_json('/oauth2/Approval', {
            'grant_type': 'client_credentials',
            'appkey': appkey,
            'secretkey': appsecret,  # 필드명이 appsecret이 아니라 secretkey(값은 동일) - KIS 문서 표기 그대로
        })
        key = data.get('approval_key')
        if not key:
            raise RuntimeError('KIS 웹소켓 접속키 발급 실패: ' + json.dumps(data, ensure_ascii=False))
        _approval_cache['key'] = key
        _approval_cache['issued_at'] = now
        return key


def fetch_period_chart(token, appkey, appsecret, mrkt_div_code, iscd, date1, date2, period_div_code='D'):
    """선물옵션기간별시세(일/주/월/년), TR FHKIF03020100. 최대 100건.
    mrkt_div_code: CM=야간선물, F=지수선물 등. date1/date2: YYYYMMDD.
    week/month는 date1/date2를 HHMMSS까지 붙인 YYYYMMDDHHMMSS가 아니라 이 API는 day만
    YYYYMMDD로 충분함(실측 확인됨, 네이버 API와는 다른 규격)."""
    path = ('/uapi/domestic-futureoption/v1/quotations/inquire-daily-fuopchartprice'
            '?FID_COND_MRKT_DIV_CODE=%s&FID_INPUT_ISCD=%s&FID_INPUT_DATE_1=%s&FID_INPUT_DATE_2=%s&FID_PERIOD_DIV_CODE=%s'
            % (mrkt_div_code, iscd, date1, date2, period_div_code))
    req = urllib.request.Request(
        BASE_URL + path,
        headers={
            'Content-Type': 'application/json; charset=utf-8',
            'authorization': 'Bearer ' + token,
            'appkey': appkey,
            'appsecret': appsecret,
            'tr_id': 'FHKIF03020100',
            'custtype': 'P',
        },
        method='GET',
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as res:
            data = json.loads(res.read().decode('utf-8'))
    except urllib.error.HTTPError as e:
        raise RuntimeError('FHKIF03020100 HTTP %s: %s' % (e.code, e.read().decode('utf-8', 'ignore')))
    if data.get('rt_cd') != '0':
        raise RuntimeError('FHKIF03020100 실패: ' + json.dumps(data, ensure_ascii=False))
    return data.get('output1') or {}, data.get('output2') or []


def fetch_time_chart(token, appkey, appsecret, mrkt_div_code, iscd, date1, hour1, hour_cls_code='60'):
    """선물옵션 분봉조회, TR FHKIF03020200 (2026-07-16 실측 확인).
    date1: 조회 기준일 YYYYMMDD, hour1: 조회 기준시각 HHMMSS(보통 현재 시각) - 이 시각
    "이전" 최근 분봉들을 내려준다. 야간선물은 자정을 넘어가는 시각을 24:00~29:xx처럼
    30시간제로 표기해서 온다(stck_bsop_date는 그대로, stck_cntg_hour만 24 이상)."""
    path = ('/uapi/domestic-futureoption/v1/quotations/inquire-time-fuopchartprice'
            '?FID_COND_MRKT_DIV_CODE=%s&FID_INPUT_ISCD=%s&FID_HOUR_CLS_CODE=%s'
            '&FID_PW_DATA_INCU_YN=Y&FID_FAKE_TICK_INCU_YN=N&FID_INPUT_DATE_1=%s&FID_INPUT_HOUR_1=%s'
            % (mrkt_div_code, iscd, hour_cls_code, date1, hour1))
    req = urllib.request.Request(
        BASE_URL + path,
        headers={
            'Content-Type': 'application/json; charset=utf-8',
            'authorization': 'Bearer ' + token,
            'appkey': appkey,
            'appsecret': appsecret,
            'tr_id': 'FHKIF03020200',
            'custtype': 'P',
        },
        method='GET',
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as res:
            data = json.loads(res.read().decode('utf-8'))
    except urllib.error.HTTPError as e:
        raise RuntimeError('FHKIF03020200 HTTP %s: %s' % (e.code, e.read().decode('utf-8', 'ignore')))
    if data.get('rt_cd') != '0':
        raise RuntimeError('FHKIF03020200 실패: ' + json.dumps(data, ensure_ascii=False))
    return data.get('output1') or {}, data.get('output2') or []


def fetch_option_board(token, appkey, appsecret, mtrt_yyyymm):
    """옵션 시세판(콜+풋), TR FHPIF05030100 (2026-07-16 실측 확인). mtrt_yyyymm: 만기 YYYYMM.
    output1=콜옵션, output2=풋옵션으로 추정(요청 파라미터 순서 FID_MRKT_CLS_CODE=CO/
    FID_MRKT_CLS_CODE1=PO와 일치). 필드에 명시적인 콜/풋 구분자가 없어 100% 문서화된 사실은
    아니라서, 매 호출마다 delta_val 부호(콜은 0~+1, 풋은 -1~0)로 실제 순서를 교차검증하고
    뒤집혀 있으면 함수 끝에서 바로잡는다(풋옵션 거래량이 비정상적으로 낮게 잡히던 원인 -
    2026-07-16 발견)."""
    path = ('/uapi/domestic-futureoption/v1/quotations/display-board-callput'
            '?FID_COND_MRKT_DIV_CODE=O&FID_COND_SCR_DIV_CODE=20503&FID_MRKT_CLS_CODE=CO'
            '&FID_MTRT_CNT=%s&FID_MRKT_CLS_CODE1=PO&FID_COND_MRKT_CLS_CODE=' % mtrt_yyyymm)
    req = urllib.request.Request(
        BASE_URL + path,
        headers={
            'Content-Type': 'application/json; charset=utf-8',
            'authorization': 'Bearer ' + token,
            'appkey': appkey,
            'appsecret': appsecret,
            'tr_id': 'FHPIF05030100',
            'custtype': 'P',
        },
        method='GET',
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as res:
            data = json.loads(res.read().decode('utf-8'))
    except urllib.error.HTTPError as e:
        raise RuntimeError('FHPIF05030100 HTTP %s: %s' % (e.code, e.read().decode('utf-8', 'ignore')))
    if data.get('rt_cd') != '0':
        raise RuntimeError('FHPIF05030100 실패: ' + json.dumps(data, ensure_ascii=False))
    output1 = data.get('output1') or []
    output2 = data.get('output2') or []
    # 2026-08-03: 풋 거래량 0 버그 조사용 TEMP DEBUG 블록(2026-07-20, 매 5분 옵션수급 폴링마다
    # 원본 응답 전체를 로깅 + fetch_option_quote로 개별 종목 교차검증 API를 추가 호출)을
    # 제거했다. 원인 조사는 이미 아래 delta_val 부호 기반 자동 교정 로직으로 마무리됐고
    # (콜/풋이 뒤집혀 있으면 여기서 바로잡음), 디버그 블록만 상시 실행 상태로 남아있었다
    # (불필요한 KIS API 호출 + 매 폴링 응답 원문 로깅, 2026-08-03 리뷰에서 발견).
    # 콜 델타는 0~+1, 풋 델타는 -1~0(금융공식상 항상 성립) - 요청 파라미터 순서만 믿지 않고
    # 실측 delta_val 부호로 한 번 더 교차검증한다. 순서가 뒤집혀 있으면 여기서 바로잡는다.
    if _avg_delta(output1) < 0 and _avg_delta(output2) > 0:
        logger.warning('option board output1/output2 reversed vs expected call/put order - swapping')
        output1, output2 = output2, output1
    return output1, output2


def fetch_option_quote(token, appkey, appsecret, code):
    """옵션 개별 시세(선물옵션 시세, FHMIF10000000)의 output1. 없는 코드는 rt_cd 0이지만 acpr가 0으로 온다(2026-10-16 실측)."""
    data = _get_domestic_quote(
        token, appkey, appsecret,
        '/uapi/domestic-futureoption/v1/quotations/inquire-price',
        'FHMIF10000000',
        {'FID_COND_MRKT_DIV_CODE': 'O', 'FID_INPUT_ISCD': code},
    )
    return data.get('output1') or {}


def fetch_investor_trade_daily(token, appkey, appsecret, code, date1, mrkt_div_code='UN'):
    """종목별 투자자매매동향(일별), TR FHPTJ04160001 - 종목분석 메인 수급 표
    (kiwoom_market.fetch_foreign_inst_daily)의 1차 데이터소스(2026-07-19부터).
    mrkt_div_code: J=KRX, NX=NXT, UN=통합(KRX+NXT). 키움 ka10045/ka10059는 이 두 TR에
    거래소구분 파라미터 자체가 없어서 NXT 체결분이 빠진 축소된 거래량/수급만 나왔는데
    (005930 2026-07-16 실측: 키움 27,001,478주 vs 실제 44,712,225주, stex_tp 파라미터를
    넣어봐도 무시됨 확인됨), KIS는 UN으로 명시 조회하면 종가·거래량·개인·기관이 Toss/
    키움HTS와 정확히 일치함(실측 확인). 외국인은 frgn_reg_ntby_qty(등록 외국인)를 써야
    Toss와 일치 - frgn_ntby_qty(등록+비등록 전체)는 다른 값이니 혼동 주의.
    한 번 호출로 date1 기준 최근 30영업일치가 output2에 옴(output1은 당일 시세 요약 1건)."""
    path = ('/uapi/domestic-stock/v1/quotations/investor-trade-by-stock-daily'
            '?FID_COND_MRKT_DIV_CODE=%s&FID_INPUT_ISCD=%s&FID_INPUT_DATE_1=%s&FID_ORG_ADJ_PRC=&FID_ETC_CLS_CODE='
            % (mrkt_div_code, code, date1))
    req = urllib.request.Request(
        BASE_URL + path,
        headers={
            'Content-Type': 'application/json; charset=utf-8',
            'authorization': 'Bearer ' + token,
            'appkey': appkey,
            'appsecret': appsecret,
            'tr_id': 'FHPTJ04160001',
            'custtype': 'P',
        },
        method='GET',
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as res:
            data = json.loads(res.read().decode('utf-8'))
    except urllib.error.HTTPError as e:
        raise RuntimeError('FHPTJ04160001 HTTP %s: %s' % (e.code, e.read().decode('utf-8', 'ignore')))
    if data.get('rt_cd') != '0':
        raise RuntimeError('FHPTJ04160001 실패: ' + json.dumps(data, ensure_ascii=False))
    return data.get('output1') or {}, data.get('output2') or []


def fetch_market_investor_daily(token, appkey, appsecret, date1, date2, market_iscd='KSP', inds_cd='0001'):
    """시장별 투자자매매동향(일별), TR FHPTJ04040000 [국내주식-075] - 한국투자 HTS(eFriend Plus)
    [0404] 시장별 일별동향 화면과 1:1 대응. 2026-07-20 kis-code-assistant-mcp로 공식 예제를
    확인해 추가(코드 검색 전용 MCP라 실호출 검증은 못 함, 아래 단위 가정은 배포 후 실측 필요).
    공식 예제는 FID_INPUT_DATE_1=FID_INPUT_DATE_2(동일 날짜)만 검증된 사용법이라 이 함수도
    그 방식만 지원 - date1/date2에 다른 날짜를 넣으면 범위 조회가 될지는 미검증(향후 최적화
    여지, investor_trend.py가 현재 날짜별로 반복 호출하는 이유).
    market_iscd: 'KSP'=코스피, 'KSQ'=코스닥.
    inds_cd(FID_INPUT_ISCD/FID_INPUT_ISCD_2, 업종코드): 2026-07-21 발견 - 처음엔 '0001'(코스피
    종합)로 시장 무관하게 고정했었는데, 코스닥 조회 시 이 값이 여전히 '0001'로 남아있어
    "KSQ 시장 + 0001(코스피 종합) 업종" 조합이 유효하지 않은 채 200 OK/rt_cd=0으로 응답만
    비어있게(모든 금액 필드 0) 돌아오는 문제를 실측으로 확인(investor_trend.py가 4개월치를
    전부 0으로 백필함). KRX 업종코드 관례(코스피 0으로 시작/코스닥 1로 시작, 예: 지수 조회
    TR들의 0001/1001 패턴)를 따라 코스닥은 '1001'으로 호출하도록 investor_trend.py에서
    분기 - 배포 후 실측으로 값이 정상 출력됨을 확인(2026-07-21).
    응답 output은 날짜 1건짜리 리스트(dict 1개). 금액 필드(*_ntby_tr_pbmn)는 백만원 단위
    (2026-07-20 실측 확정, investor_trend.py 참고)."""
    path = ('/uapi/domestic-stock/v1/quotations/inquire-investor-daily-by-market'
            '?FID_COND_MRKT_DIV_CODE=U&FID_INPUT_ISCD=%s&FID_INPUT_DATE_1=%s&FID_INPUT_ISCD_1=%s'
            '&FID_INPUT_DATE_2=%s&FID_INPUT_ISCD_2=%s' % (inds_cd, date1, market_iscd, date2, inds_cd))
    req = urllib.request.Request(
        BASE_URL + path,
        headers={
            'Content-Type': 'application/json; charset=utf-8',
            'authorization': 'Bearer ' + token,
            'appkey': appkey,
            'appsecret': appsecret,
            'tr_id': 'FHPTJ04040000',
            'custtype': 'P',
        },
        method='GET',
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as res:
            data = json.loads(res.read().decode('utf-8'))
    except urllib.error.HTTPError as e:
        raise RuntimeError('FHPTJ04040000 HTTP %s: %s' % (e.code, e.read().decode('utf-8', 'ignore')))
    if data.get('rt_cd') != '0':
        raise RuntimeError('FHPTJ04040000 실패: ' + json.dumps(data, ensure_ascii=False))
    return data.get('output') or []


def fetch_pbar_tratio(token, appkey, appsecret, code, hour1=''):
    """국내주식 매물대/거래비중, TR FHPST01130000 [국내주식-196] - 한국투자 HTS(eFriend Plus)
    [0113] 당일가격대별 매물대 화면과 1:1 대응. 2026-08-04 공식 GitHub 예제
    (koreainvestment/open-trading-api, examples_llm/domestic_stock/pbar_tratio/pbar_tratio.py)로
    요청 파라미터와 응답 컬럼명을 확인해 추가했고, 실호출로 정상 응답(005930)까지 검증 완료.
    **주의: 이건 "당일"(오늘 하루) 가격대별 체결거래량이지, js/foreign-flow.js의
    computeVolumeProfile(최근 120거래일 근사치)처럼 여러 날에 걸친 매물대가 아니다.**
    output1(dict, 요약 1건): 종목명/현재가/전일대비/누적거래량 등.
    output2(list, 가격대별): data_rank(순위), stck_prpr(그 가격대의 실제 체결가),
    cntg_vol(그 가격 체결거래량), acml_vol_rlim(누적거래량 대비 비중%).
    hour1(FID_INPUT_HOUR_1)은 조회 기준 시각 - 비워두면(기본) 현재 시각 기준."""
    path = ('/uapi/domestic-stock/v1/quotations/pbar-tratio'
            '?FID_COND_MRKT_DIV_CODE=J&FID_INPUT_ISCD=%s&FID_COND_SCR_DIV_CODE=20113&FID_INPUT_HOUR_1=%s'
            % (code, hour1))
    req = urllib.request.Request(
        BASE_URL + path,
        headers={
            'Content-Type': 'application/json; charset=utf-8',
            'authorization': 'Bearer ' + token,
            'appkey': appkey,
            'appsecret': appsecret,
            'tr_id': 'FHPST01130000',
            'custtype': 'P',
        },
        method='GET',
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as res:
            data = json.loads(res.read().decode('utf-8'))
    except urllib.error.HTTPError as e:
        raise RuntimeError('FHPST01130000 HTTP %s: %s' % (e.code, e.read().decode('utf-8', 'ignore')))
    if data.get('rt_cd') != '0':
        raise RuntimeError('FHPST01130000 실패: ' + json.dumps(data, ensure_ascii=False))
    return data.get('output1') or {}, data.get('output2') or []


def fetch_overseas_price(token, appkey, appsecret, excd, symb):
    """해외주식 현재가상세(v1_해외주식-029, HHDFS76200200)를 조회한다.

    미국주식은 KIS 무료시세 정책상 지연체결가일 수 있으나, 공개 중계 소스가
    아니라 KIS 계정에 연결된 공식 Open API 응답을 사용한다.

    2026-09-01: 원래는 현재체결가(HHDFS00000300)를 썼는데 그 응답에는 현재가·전일종가·
    거래량만 있고 시가/고가/저가/52주/시가총액이 아예 없다. 그래서 미국 종목 화면의
    "오늘 고가·저가"와 "52주 범위"가 계속 `-`로 남아 있었다(2026-08-25에 같은 증상을
    차트 쪽에서 고쳤지만 이 경로는 남아 있었다). 현재가상세는 같은 인증으로 한 번만
    부르면 되고 아래 필드를 모두 준다:
        open 시가 · high 고가 · low 저가 · last 현재가 · base 전일종가
        h52p 52주최고가 · l52p 52주최저가 · tomv 시가총액 · shar 상장주수
        tvol 거래량 · tamt 거래대금 · perx/pbrx/epsx/bpsx
    """
    path = ('/uapi/overseas-price/v1/quotations/price-detail'
            '?AUTH=&EXCD=%s&SYMB=%s' % (excd, symb))

    def call(tok):
        _wait_overseas_slot()
        req = urllib.request.Request(
            BASE_URL + path,
            headers={
                'Content-Type': 'application/json; charset=utf-8',
                'authorization': 'Bearer ' + tok,
                'appkey': appkey,
                'appsecret': appsecret,
                'tr_id': 'HHDFS76200200',
                'custtype': 'P',
            },
            method='GET',
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as res:
                data = json.loads(res.read().decode('utf-8'))
        except urllib.error.HTTPError as e:
            raise RuntimeError('HHDFS76200200 HTTP %s: %s' % (e.code, e.read().decode('utf-8', 'ignore')))
        if data.get('rt_cd') not in (None, '0', 0):
            raise RuntimeError('HHDFS76200200 실패: ' + json.dumps(data, ensure_ascii=False))
        return data.get('output') or data.get('output1') or {}

    return _with_token_retry(call, token, appkey, appsecret)


def _get_domestic_quote(token, appkey, appsecret, path, tr_id, params,
                        tr_cont='', return_continuation=False, timeout=15):
    """KIS 국내 시세 API를 호출한다.

    ``tr_cont``는 KIS의 연속조회 헤더다. 기본 반환값은 기존 호출부와 호환되도록
    응답 본문만 유지하고, 기간별 시세처럼 여러 페이지가 필요한 호출만
    ``return_continuation=True``로 다음 페이지 여부를 함께 받는다.
    """
    query = urllib.parse.urlencode(params)

    def call(tok):
        headers = {
            'Content-Type': 'application/json; charset=utf-8',
            'authorization': 'Bearer ' + tok,
            'appkey': appkey,
            'appsecret': appsecret,
            'tr_id': tr_id,
            'custtype': 'P',
        }
        if tr_cont:
            headers['tr_cont'] = tr_cont
        req = urllib.request.Request(
            BASE_URL + path + '?' + query,
            headers=headers,
            method='GET',
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as res:
                data = json.loads(res.read().decode('utf-8'))
                continuation = (res.headers.get('tr_cont') or '').strip()
        except urllib.error.HTTPError as e:
            raise RuntimeError('%s HTTP %s: %s' % (tr_id, e.code, e.read().decode('utf-8', 'ignore')))
        if data.get('rt_cd') != '0':
            raise RuntimeError('%s 실패: %s' % (tr_id, json.dumps(data, ensure_ascii=False)))
        if return_continuation:
            return data, continuation
        return data

    result = _with_token_retry(call, token, appkey, appsecret)
    if path.endswith('/inquire-ccnl') and params.get('FID_COND_MRKT_DIV_CODE') == 'J':
        try:
            import hour_validation
            data = result[0] if return_continuation else result
            hour_validation.observe_trades(params.get('FID_INPUT_ISCD'), data.get('output') or [])
        except Exception:
            logger.warning('hour validation existing trade reuse unavailable')
    return result


def fetch_index_period_chart(token, appkey, appsecret, iscd, date1, date2, period='D', max_pages=10):
    """KIS 국내업종 기간별 시세를 연속조회까지 모아 반환한다.

    ``FHKUP03500100``은 한 응답에 최근 약 50개 일봉만 내려줄 수 있다. KIS 공식
    연속조회 헤더 ``tr_cont``가 ``M``/``F``일 때는 ``tr_cont=N``으로 다음 페이지를
    요청한다. 다만 실운영 응답에는 해당 헤더가 비어 있는 경우도 있어, 일봉은 가장
    오래된 봉의 전날로 종료일을 옮겨 다시 조회하는 방식까지 병행한다. 그래서 넓은
    조회 기간을 줘도 앞부분 일봉이 사라지지 않는다.
    """
    params = {
        'FID_COND_MRKT_DIV_CODE': 'U',
        'FID_INPUT_ISCD': iscd,
        'FID_INPUT_DATE_1': date1,
        'FID_INPUT_DATE_2': date2,
        'FID_PERIOD_DIV_CODE': period,
    }
    output1 = {}
    rows = []
    continuation = ''
    used_continuation = False
    requested_end_dates = set()
    for _ in range(max_pages):
        data, next_continuation = _get_domestic_quote(
            token, appkey, appsecret,
            '/uapi/domestic-stock/v1/quotations/inquire-daily-indexchartprice',
            'FHKUP03500100', dict(params),
            tr_cont=continuation,
            return_continuation=True,
        )
        if not output1:
            output1 = data.get('output1') or {}
        page_rows = data.get('output2') or []
        rows.extend(page_rows if isinstance(page_rows, list) else [page_rows])
        # A short incremental request may still return 50 rows and tr_cont=M.
        # Its lower bound is already covered: never paginate confirmed history.
        covered_dates = [str((row or {}).get('stck_bsop_date') or (row or {}).get('dt') or '')[:8]
                         for row in (page_rows if isinstance(page_rows, list) else [page_rows])]
        covered_dates = [day for day in covered_dates if len(day) == 8 and day.isdigit()]
        if period == 'D' and covered_dates and min(covered_dates) <= date1:
            break
        if str(next_continuation).upper() in ('M', 'F'):
            continuation = 'N'
            used_continuation = True
            continue

        # KIS가 연속조회 헤더를 누락해도 일봉 이력을 확보한다. 반환되는 50개 중
        # 가장 이른 거래일 전날을 다음 종료일로 잡으면 같은 구간을 반복하지 않는다.
        # 표준 연속조회를 이미 쓴 뒤 헤더가 끝난 경우에는 KIS가 마지막 페이지를
        # 알려준 것이므로 날짜 이동 조회를 추가로 하지 않는다.
        if used_continuation:
            break
        if period != 'D':
            break
        page_dates = []
        for row in page_rows if isinstance(page_rows, list) else [page_rows]:
            value = str((row or {}).get('stck_bsop_date') or (row or {}).get('dt') or '')[:8]
            if len(value) == 8 and value.isdigit():
                page_dates.append(value)
        if not page_dates:
            break
        earliest = min(page_dates)
        if earliest <= date1 or earliest in requested_end_dates:
            break
        next_end = (datetime.strptime(earliest, '%Y%m%d') - timedelta(days=1)).strftime('%Y%m%d')
        if next_end < date1:
            break
        requested_end_dates.add(earliest)
        params['FID_INPUT_DATE_2'] = next_end
        continuation = ''
    return output1, rows


def fetch_index_time_chart(token, appkey, appsecret, iscd, interval='60'):
    """KIS domestic index minute candles (FHPUP02110200)."""
    data = _get_domestic_quote(
        token, appkey, appsecret,
        '/uapi/domestic-stock/v1/quotations/inquire-index-timeprice',
        'FHPUP02110200',
        {
            'FID_INPUT_HOUR_1': interval,
            'FID_INPUT_ISCD': iscd,
            'FID_COND_MRKT_DIV_CODE': 'U',
        },
    )
    return {}, data.get('output') or []


def fetch_index_turnover_chart(token, appkey, appsecret, iscd):
    """KIS FHKUP03500200: regular-session 30m bars, cumulative amount in million KRW.

    One bounded page includes enough same-time observations for five preceding
    sessions; do not add pagination or per-stock requests for the home panel.
    """
    data = _get_domestic_quote(
        token, appkey, appsecret,
        '/uapi/domestic-stock/v1/quotations/inquire-time-indexchartprice',
        'FHKUP03500200',
        {'FID_COND_MRKT_DIV_CODE': 'U', 'FID_ETC_CLS_CODE': '1',
         'FID_INPUT_ISCD': iscd, 'FID_INPUT_HOUR_1': '1800', 'FID_PW_DATA_INCU_YN': 'Y'},
    )
    return data.get('output2') or []


def fetch_index_price(token, appkey, appsecret, iscd):
    """KIS 국내업종 현재지수(FHPUP02100000)를 반환한다.

    ``iscd``는 코스피 0001, 코스닥 1001처럼 KIS 업종 코드다. 공식 API
    ``inquire-index-price``는 이 두 지수를 포함한 국내 업종 현재가·등락·고저가를
    같은 응답으로 제공한다.
    """
    data = _get_domestic_quote(
        token, appkey, appsecret,
        '/uapi/domestic-stock/v1/quotations/inquire-index-price',
        'FHPUP02100000',
        {
            'FID_COND_MRKT_DIV_CODE': 'U',
            'FID_INPUT_ISCD': iscd,
        },
    )
    output = data.get('output') or {}
    return output[0] if isinstance(output, list) and output else output


def fetch_market_funds(token, appkey, appsecret, date=''):
    """KIS market funds aggregate (FHKST649100C0, values in 100m KRW).

    This endpoint uses the uppercase FID query-key convention, unlike several
    other KIS quote endpoints.
    """
    data = _get_domestic_quote(
        token, appkey, appsecret,
        '/uapi/domestic-stock/v1/quotations/mktfunds',
        'FHKST649100C0',
        {'FID_INPUT_DATE_1': date},
    )
    output = data.get('output') or []
    return output if isinstance(output, list) else [output]


def fetch_program_trading_daily(token, appkey, appsecret, start_date, end_date, market='K'):
    """KIS 프로그램매매 종합현황(일별)을 기간 단위로 조회한다.

    KIS 공식 API `comp-program-trade-daily`의 계약 그대로 사용한다.
    ``market``은 KOSPI(K) 또는 KOSDAQ(Q)이고, 국내 주식/NX 통합 시장 구분은
    ``J``로 고정한다. 응답의 ``*_tr_pbmn`` 거래대금은 이 대시보드가 표시하는
    백만원 단위 순매수 금액이다.
    """
    data = _get_domestic_quote(
        token, appkey, appsecret,
        '/uapi/domestic-stock/v1/quotations/comp-program-trade-daily',
        'FHPPG04600001',
        {
            'FID_COND_MRKT_DIV_CODE': 'J',
            'FID_MRKT_CLS_CODE': market,
            'FID_INPUT_DATE_1': start_date,
            'FID_INPUT_DATE_2': end_date,
        },
    )
    output = data.get('output') or []
    return output if isinstance(output, list) else [output]


def fetch_invest_opinion(token, appkey, appsecret, code, date1, date2):
    """KIS 국내주식 종목투자의견(FHKST663300C0, /uapi/domestic-stock/v1/quotations/invest-opinion).

    날짜1~날짜2(YYYYMMDD) 구간의 날짜별 투자의견 관측치를 그대로 돌려준다. KIS 공식
    응답에는 증권사명·리포트 제목·원문 URL이 없으므로 개별 증권사 리포트라고 단정하면
    안 된다. 호출부(invest_opinion.py)가 이 리스트로 목표가 중앙값·의견 분포를 계산한다.
    필드명은 KIS 공식 예제(invest_opinion.py) 그대로: invt_opnn
    (투자의견 텍스트), hts_goal_prc(목표가), stck_bsop_date(리포트 기준일) 등."""
    data = _get_domestic_quote(
        token, appkey, appsecret,
        '/uapi/domestic-stock/v1/quotations/invest-opinion',
        'FHKST663300C0',
        {
            'FID_COND_MRKT_DIV_CODE': 'J',
            'FID_COND_SCR_DIV_CODE': '16633',
            'FID_INPUT_ISCD': code,
            'FID_INPUT_DATE_1': date1,
            'FID_INPUT_DATE_2': date2,
        },
    )
    output = data.get('output') or []
    return output if isinstance(output, list) else [output]


def _avg_delta(rows):
    vals = []
    for r in rows:
        try:
            vals.append(float(r.get('delta_val') or 0))
        except (TypeError, ValueError):
            continue
    return sum(vals) / len(vals) if vals else 0.0


# ---------------------------------------------------------------------------
# 실시간 종목판용 순위 조회
# ---------------------------------------------------------------------------

def _get_overseas_rank(token, appkey, appsecret, path, tr_id, params):
    """KIS 해외주식 순위 REST 공통 호출기."""
    query = urllib.parse.urlencode(params)

    def call(tok):
        _wait_overseas_slot()
        req = urllib.request.Request(
            BASE_URL + path + '?' + query,
            headers={
                'Content-Type': 'application/json; charset=utf-8',
                'authorization': 'Bearer ' + tok,
                'appkey': appkey,
                'appsecret': appsecret,
                'tr_id': tr_id,
                'custtype': 'P',
            },
            method='GET',
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as res:
                data = json.loads(res.read().decode('utf-8'))
        except urllib.error.HTTPError as e:
            raise RuntimeError('%s HTTP %s: %s' % (tr_id, e.code, e.read().decode('utf-8', 'ignore')))
        if data.get('rt_cd') not in (None, '0', 0):
            raise RuntimeError('%s 실패: %s' % (tr_id, json.dumps(data, ensure_ascii=False)))
        return data

    return _with_token_retry(call, token, appkey, appsecret)


def fetch_domestic_quote(token, appkey, appsecret, code, market='UN'):
    """국내주식 현재가 시세(v1_국내주식-008), TR FHKST01010100."""
    data = _get_domestic_quote(
        token, appkey, appsecret,
        '/uapi/domestic-stock/v1/quotations/inquire-price',
        'FHKST01010100',
        {
            'FID_COND_MRKT_DIV_CODE': market,
            'FID_INPUT_ISCD': code,
        },
    )
    return data.get('output') or {}


def fetch_domestic_member(token, appkey, appsecret, code, market='J'):
    """국내주식 현재가 회원사(v1_국내주식-013), TR FHKST01010600 - 거래원 매수·매도 상위 5.

    KIS 공식 예제(examples_llm/domestic_stock/inquire_member)의 계약 그대로다. 시장 구분은
    J(KRX)·NX(NXT)만 문서에 있어 KRX(J)를 쓴다. 응답 output은 한 객체이며 화면용 정리는
    member_ranking()이 한다.
    """
    data = _get_domestic_quote(
        token, appkey, appsecret,
        '/uapi/domestic-stock/v1/quotations/inquire-member',
        'FHKST01010600',
        {
            'FID_COND_MRKT_DIV_CODE': market,
            'FID_INPUT_ISCD': code,
        },
    )
    output = data.get('output') or {}
    # 공식 예제는 output을 한 객체로 다루지만, 목록으로 오면 첫 행을 쓴다(2026-10-04 장외 실측에서 빈 응답 - 모양 확인용).
    if isinstance(output, list):
        output = output[0] if output and isinstance(output[0], dict) else {}
    return output if isinstance(output, dict) else {}


def fetch_foreign_member_trades(token, appkey, appsecret, code='', market='A'):
    """회원사 실시간 매매동향(틱), TR FHPST04320000 - 외국계 거래원의 매매를 시각순으로 최대 100건.

    code를 주면 그 종목만, 비우면 시장 전체(market: A 전체, K 코스피, Q 코스닥)다. 회원사 99999는 외국계 전체.
    연속조회(tr_cont=N)는 같은 100건을 다시 준다(2026-12-30 실측). 화면용 정리는 foreign_member_trades()가 한다.
    """
    return _get_domestic_quote(
        token, appkey, appsecret,
        '/uapi/domestic-stock/v1/quotations/frgnmem-trade-trend',
        'FHPST04320000',
        {
            'FID_COND_SCR_DIV_CODE': '20432',
            'FID_COND_MRKT_DIV_CODE': 'J',
            'FID_INPUT_ISCD': code,
            'FID_INPUT_ISCD_2': '99999',
            'FID_MRKT_CLS_CODE': '' if code else market,
            'FID_VOL_CNT': '',
        },
    )


def foreign_member_trades(data, code_by_name=None, code=None):
    """FHPST04320000 응답 → {'rows': [...], 'total': {...}|None}.

    응답에는 종목코드가 없어 이름으로 찾고, 못 찾으면 None이다. qty는 매수 +, 매도 -.
    순매수금액도 없어 '거래원 누적순매수 × 그때 체결가'로 추정한다(amountEst). 빈 값은 0이 아니라 None이다.
    """
    data = data if isinstance(data, dict) else {}
    names = code_by_name or {}
    rows = []
    for item in data.get('output2') or []:
        if not isinstance(item, dict):
            continue
        clock = str(item.get('bsop_hour') or '').strip()
        name = str(item.get('hts_kor_isnm') or '').strip()
        qty = _member_int(item.get('cntg_vol'))
        if len(clock) != 6 or not clock.isdigit() or not name or not qty:
            continue
        price = _member_int(item.get('stck_prpr')) or None
        diff = _member_int(item.get('prdy_vrss'))
        if diff is not None:
            # 부호 코드: 1 상한 2 상승 3 보합 4 하한 5 하락
            diff = -abs(diff) if str(item.get('prdy_vrss_sign') or '').strip() in ('4', '5') else abs(diff)
        base = price - diff if price is not None and diff is not None else None
        net = _member_int(item.get('acml_ntby_qty'))
        rows.append({
            'time': '%s:%s:%s' % (clock[:2], clock[2:4], clock[4:]),
            'code': code or names.get(name),
            'name': name,
            'member': str(item.get('mbcr_name') or '').strip() or None,
            'qty': qty,
            'price': price,
            'rate': round(diff * 100.0 / base, 2) if base else None,
            'memberNet': net,
            'foreignNet': _member_int(item.get('glob_ntby_qty')),
            'amountEst': net * price if net is not None and price is not None else None,
        })
    total = data.get('output1')
    total = total[0] if isinstance(total, list) and total else total
    if code and isinstance(total, dict) and total:
        sell, buy = _member_int(total.get('total_seln_qty')), _member_int(total.get('total_shnu_qty'))
        total = {'sellQty': sell, 'buyQty': buy, 'netQty': buy - sell if buy is not None and sell is not None else None}
    else:
        total = None
    return {'rows': rows, 'total': total}


def fetch_foreign_member_flow(token, appkey, appsecret, code):
    """종목별 외국계 순매수추이, TR FHKST644400C0 - 그날 외국계 증권사 창구 합계의 시각별 누적."""
    return _get_domestic_quote(
        token, appkey, appsecret,
        '/uapi/domestic-stock/v1/quotations/frgnmem-pchs-trend',
        'FHKST644400C0',
        {'FID_COND_MRKT_DIV_CODE': 'J', 'FID_INPUT_ISCD': code, 'FID_INPUT_ISCD_2': '99999'},
    )


def foreign_member_flow(data):
    """FHKST644400C0 응답 → 시각 오름차순 [{'time','price','buyQty','sellQty','netQty'}].

    순매수(glob_ntby_qty)가 비면 매수-매도로 구하고, 둘 다 없는 시각은 뺀다(0으로 채우지 않는다).
    """
    rows = {}
    for item in (data.get('output') if isinstance(data, dict) else None) or []:
        if not isinstance(item, dict):
            continue
        clock = str(item.get('bsop_hour') or '').strip()
        if not clock.isdigit() or len(clock) not in (4, 6):
            continue
        buy, sell = _member_int(item.get('frgn_shnu_vol')), _member_int(item.get('frgn_seln_vol'))
        net = _member_int(item.get('glob_ntby_qty'))
        if net is None and buy is not None and sell is not None:
            net = buy - sell
        if net is None:
            continue
        time_text = '%s:%s' % (clock[:2], clock[2:4])
        # 응답은 최신순이라 같은 분에 여러 건이면 먼저 온 것이 가장 늦은 값이다.
        full = clock.ljust(6, '0')
        if time_text in rows and rows[time_text][0] >= full:
            continue
        rows[time_text] = (full, {'time': time_text, 'price': _member_int(item.get('stck_prpr')) or None,
                                  'buyQty': buy, 'sellQty': sell, 'netQty': net})
    return [rows[key][1] for key in sorted(rows)]


def fetch_foreign_member_rank(token, appkey, appsecret, side):
    """외국계 매매종목 가집계, TR FHKST644100C0 - 전체 시장, 금액순."""
    if side not in ('buy', 'sell'):
        raise ValueError('unsupported foreign member rank')
    return _get_domestic_quote(
        token, appkey, appsecret,
        '/uapi/domestic-stock/v1/quotations/frgnmem-trade-estimate',
        'FHKST644100C0',
        {'FID_COND_MRKT_DIV_CODE': 'J', 'FID_COND_SCR_DIV_CODE': '16441', 'FID_INPUT_ISCD': '0000',
         'FID_RANK_SORT_CLS_CODE': '0', 'FID_RANK_SORT_CLS_CODE_2': '0' if side == 'buy' else '1'},
    )


def foreign_member_rank(data, side, limit=10):
    """FHKST644100C0 응답 → [{'code','name','quantity','amountEst'}]. 순매수 = 총매수 - 총매도.

    제공처 금액순(순매수금액)을 그대로 쓰되, 방향이 다른 종목은 뺀다. 금액은 응답에 없어 수량×현재가로 추정한다.
    """
    rows = []
    for item in (data.get('output') if isinstance(data, dict) else None) or []:
        if not isinstance(item, dict):
            continue
        code = str(item.get('stck_shrn_iscd') or '').strip()
        name = str(item.get('hts_kor_isnm') or '').strip()
        buy, sell = _member_int(item.get('glob_total_shnu_qty')), _member_int(item.get('glob_total_seln_qty'))
        if not re.fullmatch(r'[0-9A-Z]{6}', code) or not name or buy is None or sell is None:
            continue
        net = buy - sell
        if net == 0 or (net > 0) != (side == 'buy'):
            continue
        price = _member_int(item.get('stck_prpr')) or None
        rows.append({'code': code, 'name': name, 'quantity': net, 'amountEst': net * abs(price) if price else None})
    return rows[:limit]


def member_ranking_kiwoom(res):
    """키움 ka10002(주식거래원요청) 응답 → member_ranking과 같은 모양.

    필드(키움 REST 문서): 매수 buy_trde_ori_nm_{n}/buy_trde_ori_{n}(거래원 코드)/buy_trde_qty_{n},
    매도 sel_ 접두어. 키움은 수량에 +/- 부호를 붙여 보내는 경우가 있어 절댓값을 쓴다. 비중·외국계 여부는 없다.
    """
    res = res if isinstance(res, dict) else {}

    def side(prefix):
        rows = []
        for n in range(1, 6):
            name = str(res.get('%s_trde_ori_nm_%d' % (prefix, n)) or '').strip()
            if not name:
                continue
            qty = _member_int(res.get('%s_trde_qty_%d' % (prefix, n)))
            rows.append({'rank': n, 'name': name, 'code': str(res.get('%s_trde_ori_%d' % (prefix, n)) or '').strip(),
                         'qty': abs(qty) if qty is not None else None, 'share': None, 'change': None, 'foreign': False})
        return rows

    return {'buy': side('buy'), 'sell': side('sel'), 'foreign': {'buyQty': None, 'sellQty': None, 'netQty': None}}


def _member_int(value):
    try:
        return int(float(str(value).replace(',', '').strip()))
    except (TypeError, ValueError):
        return None


def _member_float(value):
    try:
        return float(str(value).replace(',', '').strip())
    except (TypeError, ValueError):
        return None


def member_ranking(output):
    """FHKST01010600 output → {'buy': [...], 'sell': [...], 'foreign': {...}}.

    필드는 공식 예제의 COLUMN_MAPPING 기준: 매도 seln_mbcr_name{n}/total_seln_qty{n}/seln_mbcr_rlim{n}
    (비중)/seln_qty_icdc{n}(증감)/seln_mbcr_glob_yn_{n}(외국계 여부), 매수는 shnu_ 접두어.
    수량 단위는 주(株), 비중은 % 값으로 내려오는지 실측 전이라 받은 숫자를 그대로 넘긴다.
    이름이 빈 칸은 버린다.
    """
    output = output if isinstance(output, dict) else {}

    def side(prefix, qty_key):
        rows = []
        for n in range(1, 6):
            name = str(output.get('%s_mbcr_name%d' % (prefix, n)) or '').strip()
            if not name:
                continue
            rows.append({
                'rank': n,
                'name': name,
                'code': str(output.get('%s_mbcr_no%d' % (prefix, n)) or '').strip(),
                'qty': _member_int(output.get('%s%d' % (qty_key, n))),
                'share': _member_float(output.get('%s_mbcr_rlim%d' % (prefix, n))),
                'change': _member_int(output.get('%s_qty_icdc%d' % (prefix, n))),
                'foreign': str(output.get('%s_mbcr_glob_yn_%d' % (prefix, n)) or '').strip().upper() == 'Y',
            })
        return rows

    return {
        'buy': side('shnu', 'total_shnu_qty'),
        'sell': side('seln', 'total_seln_qty'),
        'foreign': {
            'buyQty': _member_int(output.get('glob_total_shnu_qty')),
            'sellQty': _member_int(output.get('glob_total_seln_qty')),
            'netQty': _member_int(output.get('glob_ntby_qty')),
        },
    }


def fetch_domestic_order_book(token, appkey, appsecret, code, market='UN'):
    """국내주식 호가/예상체결(v1_국내주식-011), TR FHKST01010200.

    output1은 10단계 호가, output2는 예상체결 정보다. 화면의 초기 호가와
    마지막 체결 스냅샷을 함께 채울 수 있도록 두 응답을 그대로 반환한다.
    """
    data = _get_domestic_quote(
        token, appkey, appsecret,
        '/uapi/domestic-stock/v1/quotations/inquire-asking-price-exp-ccn',
        'FHKST01010200',
        {
            'FID_COND_MRKT_DIV_CODE': market,
            'FID_INPUT_ISCD': code,
        },
    )
    return data.get('output1') or {}, data.get('output2') or {}


def fetch_domestic_trade(token, appkey, appsecret, code, market='UN'):
    """국내주식 현재가 체결(v1_국내주식-009), TR FHKST01010300."""
    data = _get_domestic_quote(
        token, appkey, appsecret,
        '/uapi/domestic-stock/v1/quotations/inquire-ccnl',
        'FHKST01010300',
        {
            'FID_COND_MRKT_DIV_CODE': market,
            'FID_INPUT_ISCD': code,
        },
    )
    rows = data.get('output') or []
    if isinstance(rows, dict):
        return [rows]
    return rows if isinstance(rows, list) else []


@measured('kis.volume_rank')
def fetch_domestic_volume_rank(token, appkey, appsecret, sort_code='3', limit=20, exclude_etf=False, min_volume=0):
    """국내주식 순위분석[v1_국내주식-047].

    sort_code: 0 평균거래량, 1 거래증가율, 2 평균거래회전율,
               3 거래금액순, 4 평균거래금액회전율.
    exclude_etf: 2026-10-05 - KIS 순위는 한 번에 30개까지인데 거래대금·거래량 상위의 절반 이상이
    ETF·ETN이라 홈 종목판 "ETF·ETN 제외"에서 12개만 남았다. 대상 제외 마스크(10자리, 공식 예제 순서:
    투자위험·경고·주의/관리/정리매매/불성실공시/우선주/거래정지/ETF/ETN/신용주문불가/SPAC)의
    7·8번째(ETF·ETN)를 1로 두면 서버가 처음부터 일반 종목만 30개를 준다.
    """
    data = _get_domestic_quote(
        token, appkey, appsecret,
        '/uapi/domestic-stock/v1/quotations/volume-rank',
        'FHPST01710000',
        {
            # 순위분석 TR은 통합(UN)도 문서상 지원하지만, 거래증가율·
            # 회전율 계열은 KRX(J)로 요청해야 응답하는 경우가 있다.
            'FID_COND_MRKT_DIV_CODE': 'J',
            'FID_COND_SCR_DIV_CODE': '20171',
            'FID_INPUT_ISCD': '0000',
            'FID_DIV_CLS_CODE': '0',
            'FID_BLNG_CLS_CODE': sort_code,
            # 9자리 대상/10자리 제외 마스크를 명시한다. 0 하나만 넣으면
            # 거래대금순은 오더라도 거래증가율·회전율 순위가 빈 응답이 된다.
            'FID_TRGT_CLS_CODE': '111111111',
            'FID_TRGT_EXLS_CLS_CODE': '0000001100' if exclude_etf else '0000000000',
            'FID_INPUT_PRICE_1': '',
            'FID_INPUT_PRICE_2': '',
            # 거래증가율 순위(sort_code=1)는 거래량이 몇 주뿐인 종목·스팩이 상한값 9999.99로 상위를 채운다 -
            # min_volume 으로 거래량 하한을 건다(0이면 예전처럼 전체).
            'FID_VOL_CNT': str(int(min_volume)) if min_volume else '',
            'FID_INPUT_DATE_1': '',
        },
    )
    rows = data.get('output') or []
    if not isinstance(rows, list):
        rows = [rows] if isinstance(rows, dict) else []
    return rows[:max(1, min(int(limit), 100))]


def fetch_domestic_volume_power_rank(token, appkey, appsecret, limit=30, exclude_etf=False, min_volume=0):
    """KRX strength ranking, FHPST01680000; tday_rltv is the reported strength.

    min_volume > 0 이면 FID_VOL_CNT(거래량 이상)로 거른다. 거르지 않으면 체결이 몇 건뿐인 종목이
    매수 체결만으로 상한값 999.99를 찍어 순위 상위를 전부 차지한다(2026-12-21 실측 30개 중 24~30개).

    SPAC and ETF/ETN exclusion masks verified against live KIS on 2026-10-19.
    """
    data = _get_domestic_quote(token, appkey, appsecret,
        '/uapi/domestic-stock/v1/ranking/volume-power', 'FHPST01680000', {
            'FID_TRGT_EXLS_CLS_CODE': '0000001101' if exclude_etf else '0000000001', 'FID_COND_MRKT_DIV_CODE': 'J',
            'FID_COND_SCR_DIV_CODE': '20168', 'FID_INPUT_ISCD': '0000',
            'FID_DIV_CLS_CODE': '0', 'FID_INPUT_PRICE_1': '',
            'FID_INPUT_PRICE_2': '', 'FID_VOL_CNT': str(int(min_volume)) if min_volume else '',
            'FID_TRGT_CLS_CODE': '0',
        })
    rows = data.get('output') or []
    if isinstance(rows, dict):
        rows = [rows]
    return rows[:max(1, min(int(limit), 40))] if isinstance(rows, list) else []


def fetch_investor_stock_rank(token, appkey, appsecret, investor, side):
    """KIS FHPTJ04400000 외국인/기관 종목별 순매수 수량 순위."""
    if investor not in ('foreign', 'institution') or side not in ('buy', 'sell'):
        raise ValueError('unsupported investor rank')
    data = _get_domestic_quote(
        token, appkey, appsecret,
        '/uapi/domestic-stock/v1/quotations/foreign-institution-total',
        'FHPTJ04400000', {
            'FID_COND_MRKT_DIV_CODE': 'V',
            'FID_COND_SCR_DIV_CODE': '16449',
            'FID_INPUT_ISCD': '0000',
            'FID_DIV_CLS_CODE': '0',  # 수량순
            'FID_RANK_SORT_CLS_CODE': '0' if side == 'buy' else '1',
            'FID_ETC_CLS_CODE': '1' if investor == 'foreign' else '2',
        })
    rows = data.get('output')
    if not isinstance(rows, list):
        return []
    field = 'frgn_ntby_qty' if investor == 'foreign' else 'orgn_ntby_qty'
    result = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        code = str(row.get('mksc_shrn_iscd') or '').strip()
        name = str(row.get('hts_kor_isnm') or '').strip()
        raw = str(row.get(field) or '').replace(',', '').strip()
        if not (code.isdigit() and len(code) == 6 and name and re.fullmatch(r'-?\d+', raw)):
            continue
        quantity = int(raw)
        if quantity == 0:
            continue
        result.append({'code': code, 'name': name, 'quantity': quantity})
    return result[:10]


@measured('kis.fluctuation_rank')
def fetch_domestic_fluctuation_rank(token, appkey, appsecret, limit=20, sort_code='0', exclude_etf=False):
    """국내주식 등락률 순위[v1_국내주식-088].

    sort_code: 0 상승률순, 1 하락률순. 당일 전일 종가 대비율을 조회한다.
    INPUT_CNT_1은 반환 개수가 아니라 누적일수(0=당일), PRC_CLS_CODE=1은 종가 대비다.
    2026-10-08 운영 대조: 40/0은 펩트론 누락, 0/1은 -29.94% 하락률 1위.
    exclude_etf는 거래량순위와 같은
    10자리 대상 제외 마스크(ETF·ETN 자리 = 7·8번째)를 쓴다(2026-10-05, 홈 종목판 "ETF·ETN 제외").
    """
    data = _get_domestic_quote(
        token, appkey, appsecret,
        '/uapi/domestic-stock/v1/ranking/fluctuation',
        'FHPST01700000',
        {
            'FID_RSFL_RATE2': '',
            'FID_COND_MRKT_DIV_CODE': 'J',
            'FID_COND_SCR_DIV_CODE': '20170',
            'FID_INPUT_ISCD': '0000',
            'FID_RANK_SORT_CLS_CODE': str(sort_code),
            'FID_INPUT_CNT_1': '0',
            'FID_PRC_CLS_CODE': '1' if str(sort_code) in ('0', '1') else '0',
            'FID_INPUT_PRICE_1': '',
            'FID_INPUT_PRICE_2': '',
            'FID_VOL_CNT': '',
            'FID_TRGT_CLS_CODE': '0',
            'FID_TRGT_EXLS_CLS_CODE': '0000001100' if exclude_etf else '0',
            'FID_DIV_CLS_CODE': '0',
            'FID_RSFL_RATE1': '',
        },
    )
    rows = data.get('output') or []
    if not isinstance(rows, list):
        rows = [rows] if isinstance(rows, dict) else []
    return rows[:max(1, min(int(limit), 100))]


def fetch_domestic_market_cap_rank(token, appkey, appsecret, limit=20, market_code='0000', common_only=False):
    """국내주식 시가총액 상위[v1_국내주식-091]."""
    if market_code not in ('0000', '0001', '1001', '2001'):
        raise ValueError('unsupported KIS market_code')
    data = _get_domestic_quote(
        token, appkey, appsecret,
        '/uapi/domestic-stock/v1/ranking/market-cap',
        'FHPST01740000',
        {
            'FID_INPUT_PRICE_2': '',
            'FID_COND_MRKT_DIV_CODE': 'J',
            'FID_COND_SCR_DIV_CODE': '20174',
            'FID_DIV_CLS_CODE': '1' if common_only else '0',
            'FID_INPUT_ISCD': market_code,
            'FID_TRGT_CLS_CODE': '0',
            'FID_TRGT_EXLS_CLS_CODE': '0',
            'FID_INPUT_PRICE_1': '',
            'FID_VOL_CNT': '',
        },
    )
    rows = data.get('output') or []
    if not isinstance(rows, list):
        rows = [rows] if isinstance(rows, dict) else []
    return rows[:max(1, min(int(limit), 100))]


def fetch_us_trade_amount_rank(token, appkey, appsecret, exchange, limit=20):
    """해외주식 거래대금순위[해외주식-044]의 거래소별 결과."""
    data = _get_overseas_rank(
        token, appkey, appsecret,
        '/uapi/overseas-stock/v1/ranking/trade-pbmn',
        'HHDFS76320010',
        {
            'EXCD': exchange,
            'NDAY': '0',
            'VOL_RANG': '0',
            'AUTH': '',
            'KEYB': '',
            'PRC1': '',
            'PRC2': '',
        },
    )
    rows = data.get('output2') or data.get('output') or []
    if not isinstance(rows, list):
        rows = [rows] if isinstance(rows, dict) else []
    return rows[:max(1, min(int(limit), 100))]


def _fetch_us_rank_rows(token, appkey, appsecret, exchange, path, tr_id, params, limit=20):
    """해외주식 순위 API의 output2를 공통으로 꺼낸다.

    2026-12-09 20:25 KST부터 KIS가 KEYB(NEXT KEY BUFF, 다음 페이지 키)가 빠진 요청을
    'OPSQ2001 ERROR INPUT FIELD NOT FOUND [KEYB]'로 거절한다(상승률·신고신저가·거래량 순위 실측).
    공식 예제처럼 첫 페이지는 빈 값으로 항상 보낸다."""
    params = dict(params, EXCD=exchange)
    params.setdefault('KEYB', '')
    data = _get_overseas_rank(token, appkey, appsecret, path, tr_id, params)
    rows = data.get('output2') or data.get('output') or []
    if not isinstance(rows, list):
        rows = [rows] if isinstance(rows, dict) else []
    return rows[:max(1, min(int(limit), 100))]


def fetch_us_trade_volume_rank(token, appkey, appsecret, exchange, limit=20):
    """해외주식 거래량순위[해외주식-043], TR HHDFS76310010."""
    return _fetch_us_rank_rows(
        token, appkey, appsecret, exchange,
        '/uapi/overseas-stock/v1/ranking/trade-vol', 'HHDFS76310010',
        {'NDAY': '0', 'PRC1': '', 'PRC2': '', 'VOL_RANG': '0', 'AUTH': ''}, limit,
    )


def fetch_us_market_cap_rank(token, appkey, appsecret, exchange, limit=20):
    """HHDFS76350100: CURR_GB=1 gives native US dollars, not millions.

    Keep the market_board contract in million USD. Verified live:
    AAPL 14,532,200,000 shares * $356.27 = $5,177,386,894,000.
    """
    rows = _fetch_us_rank_rows(
        token, appkey, appsecret, exchange,
        '/uapi/overseas-stock/v1/ranking/market-cap', 'HHDFS76350100',
        {'VOL_RANG': '0', 'AUTH': '', 'KEYB': '', 'CURR_GB': '1'}, limit,
    )
    out = []
    for raw in rows:
        row = dict(raw)
        try:
            cap = float(str(row.get('tomv') or '').replace(',', ''))
            shares = float(str(row.get('shar') or '').replace(',', ''))
            price = float(str(row.get('last_org') or row.get('last') or '').replace(',', ''))
            # Units are checked against the same response, never inferred from
            # a magnitude threshold or a current price from another source.
            valid = (0 < cap < float('inf') and 0 < shares < float('inf') and
                     0 < price < float('inf') and 0.98 <= cap / (shares * price) <= 1.02)
        except (ValueError, TypeError, ZeroDivisionError):
            valid = False
        row['tomv'] = cap / 1000000 if valid else None
        out.append(row)
    return out


def fetch_us_updown_rank(token, appkey, appsecret, exchange, gubn='1', limit=20, nday='0'):
    """해외주식 상승율/하락율[해외주식-041], TR HHDFS76290000.

    nday: 0 당일, 1 2일, 2 3일, 3 5일, 4 10일, 5 20일, 6 30일, 7 60일, 8 120일, 9 1년(기준가격 대비 등락은 응답의 n_rate).
    vol_rang 은 필수값이다(0 전체). 빈 문자열로 보내면 응답이 비어 와 폴백으로 떨어지던 것으로 보인다(2026-10-18)."""
    return _fetch_us_rank_rows(
        token, appkey, appsecret, exchange,
        '/uapi/overseas-stock/v1/ranking/updown-rate', 'HHDFS76290000',
        {'GUBN': gubn, 'NDAY': str(nday), 'VOL_RANG': '0', 'AUTH': ''}, limit,
    )


def fetch_us_volume_surge_rank(token, appkey, appsecret, exchange, limit=20):
    """해외주식 거래량급증[해외주식-039], TR HHDFS76270000."""
    return _fetch_us_rank_rows(
        token, appkey, appsecret, exchange,
        '/uapi/overseas-stock/v1/ranking/volume-surge', 'HHDFS76270000',
        {'MINX': '0', 'VOL_RANG': '0', 'AUTH': ''}, limit,
    )


def fetch_us_volume_power_rank(token, appkey, appsecret, exchange, limit=20):
    """해외주식 매수체결강도상위[해외주식-040], TR HHDFS76280000."""
    return _fetch_us_rank_rows(
        token, appkey, appsecret, exchange,
        '/uapi/overseas-stock/v1/ranking/volume-power', 'HHDFS76280000',
        {'NDAY': '0', 'VOL_RANG': '0', 'AUTH': ''}, limit,
    )


def fetch_us_new_highlow_rank(token, appkey, appsecret, exchange, gubn='1', limit=20):
    """해외주식 신고/신저가[해외주식-042], TR HHDFS76300000."""
    return _fetch_us_rank_rows(
        token, appkey, appsecret, exchange,
        '/uapi/overseas-stock/v1/ranking/new-highlow', 'HHDFS76300000',
        {'GUBN': gubn, 'GUBN2': '1', 'NDAY': '6', 'VOL_RANG': '0', 'AUTH': ''}, limit,
    )


def fetch_futures_investors(token, appkey, appsecret):
    """KOSPI200 futures market (K2I/F001), whole market cumulative contracts; read-only."""
    return _get_domestic_quote(
        token, appkey, appsecret,
        '/uapi/domestic-stock/v1/quotations/inquire-investor-time-by-market',
        'FHPTJ04030000', {'FID_INPUT_ISCD': 'K2I', 'FID_INPUT_ISCD_2': 'F001'})
