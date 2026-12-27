# -*- coding: utf-8 -*-
"""일봉 OHLC(ka10081, ka10045는 미사용 - fetch_institution_trend 참고)와 종목별 기관/외국인
일별 매매추이(fetch_foreign_inst_daily, KIS 우선/ka10045 폴백) 조회.
gas/ticker-proxy.gs의 fetchDailyOhlc_/getForeignFlow(네이버 크롤링)를 대체하는
공식 키움/KIS API 버전 - daily_scan.py(패턴/눌림목/투자시그널 배치)가 사용한다."""

import logging
import math
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import db_schema
import kis_client
import kiwoom_client

logger = logging.getLogger('kiwoom_market')

OHLC_MIN_DAYS = 100   # gas의 PATTERN_PAGES(10p*10행=100영업일)와 동일 기준
OHLC_SNAPSHOT_DAYS = 500  # daily_scan.py가 SQLite(daily_prices)에 저장하는 일수 - 일목균형표 구름대/224일선 스캐너 + 장기 추세 분석 여유분(260->500, 2026-07-14). 디스크 실측 550일=290MB(daily_prices+investor_flow_daily 합산)라 30GB 기준 부담 없음. ka10081 단일 호출로 최대 ~600영업일까지 나와서 API 추가 호출 없이 커버됨.
FLOW_LOOKBACK_DAYS = 60  # 달력일 기준 - 영업일로 환산하면 40영업일(gas FRGN_PAGES=2*20행)를 넉넉히 커버
# 2026-07-19(3차): 기간 선택 최댓값을 1년(252)->3개월(63)로 축소(사용자 피드백 - 1년까지는
# 필요 없고 5일/10일/20일/2개월/3개월이 실제로 쓰는 단위). 기본치도 63으로 올려서(예전
# 30) 표의 "3개월 합산" 행이 최초 로드 때부터 항상 데이터를 갖도록 함 - 표 집계 구간은
# 기간 선택 버튼과 무관하게 항상 최신 기준으로 고정이라(foreign_flow_compute.py) 기본
# 로드 시 최소 63일치가 있어야 3개월 합산이 온전하다.
FLOW_DEFAULT_DAYS = 63
SCAN_FLOW_DAYS = 25
FLOW_MAX_KIS_PAGES = 5  # 최댓값 3개월(63영업일)=KIS 3회 호출이면 충분, 여유분 포함 5회 상한
KIS_PAGE_THROTTLE_SEC = 0.15

# 2026-07-19(4차): KIS FHPTJ04160001(종목별투자자매매동향(일별))이 00:00~15:40(KST) 사이엔
# 아예 막혀있다는 걸 실측으로 확인(OPSQ2001 "TIME LIMIT 00:00 ~ 15:40" - KIS 고객센터
# 확인 결과 유량제한이 아니라 이 TR 고유의 정책. 일별 확정 데이터라 장중엔 집계가 안
# 끝나서 그런 것으로 추정). 하루의 약 65%가 이 시간대라 그때마다 키움 폴백(NXT 미포함,
# 부정확)으로 떨어지는 건 아쉬워서 - KIS가 열려있을 때(15:40~24:00) 받은 결과를 넉넉히
# 캐싱해뒀다가 막힌 시간대엔 재사용한다. 과거 확정일 데이터라 안 바뀌므로 안전.
# 2026-07-19(5차): 처음엔 인메모리 dict로 짰는데, kiwoom-deploy.timer가 git push마다
# 서비스를 재시작해서(개발 중엔 하루에도 여러 번) 캐시가 계속 날아가는 문제를 사용자가
# 바로 발견(재배포 직후 재현 테스트 중) - db_schema.kis_flow_cache(SQLite)로 옮겨서
# 재시작에도 살아남게 함.
_KIS_SUCCESS_TTL_SEC = 20 * 3600  # 다음날 15:40 이전까지 버틸 수 있게 넉넉히


def to_num(v):
    try:
        return float(str(v).replace(',', '').replace('+', ''))
    except (TypeError, ValueError):
        return 0.0


def chart_market_code(code, market=None):
    """명시적 시장 조회용 코드. 기존 호출(None)은 원래 종목코드를 그대로 유지한다.

    공식 ka10081/ka10080: KRX bare, NXT _NX, SOR _AL.
    UN은 서비스 내부 통합시장 이름이다. 다른 시장으로 자동 폴백하지 않는다.
    """
    if market is None:
        return code
    suffix = {'KRX': '', 'NXT': '_NX', 'UN': '_AL'}.get(market)
    if suffix is None or not re.fullmatch(r'[0-9A-Z]{6}', str(code)):
        raise ValueError('invalid chart market or base stock code')
    return code + suffix


def fetch_daily_ohlc(token, code, max_days=OHLC_MIN_DAYS, max_pages=1, *, market=None):
    """일봉 OHLC를 오름차순(과거->최신)으로 반환. gas의 fetchDailyOhlc_()와 동일한 행 형식
    ({date, open, high, low, close, volume})을 쓴다. 데이터가 max_days에 못 미치면
    (신규상장 등) 있는 만큼만 반환 - 호출부가 길이 체크로 스킵 여부를 판단한다.
    max_days=None이면 ka10081 한 번 호출로 나오는 만큼(종목마다 다르지만 보통 600영업일 안팎,
    2년 반 정도) 전부 반환 - 종목분석 가격차트(getFlowChart)용.
    market=UN은 통합시장 검증용 명시적 조회이며 기존 KRX 저장소에 혼합 금지."""
    body = {
        'stk_cd': chart_market_code(code, market),
        'base_dt': datetime.now().strftime('%Y%m%d'),
        'upd_stkpc_tp': '1',
    }
    pages = (kiwoom_client.call_tr_pages(token, 'ka10081', '/api/dostk/chart', body,
                                         max_pages=max_pages, gap_sec=0.35)
             if max_pages > 1 else [kiwoom_client.call_tr(token, 'ka10081', '/api/dostk/chart', body)])
    rows = [row for page in pages for row in (page.get('stk_dt_pole_chart_qry') or [])]

    out = []
    seen = set()
    for r in rows:
        dt = r.get('dt')
        if not dt or dt in seen:
            continue
        seen.add(dt)
        out.append({
            'date': '%s-%s-%s' % (dt[0:4], dt[4:6], dt[6:8]),
            'open': abs(to_num(r.get('open_pric'))),
            'high': abs(to_num(r.get('high_pric'))),
            'low': abs(to_num(r.get('low_pric'))),
            'close': abs(to_num(r.get('cur_prc'))),
            'volume': abs(to_num(r.get('trde_qty'))),
        })

    out.sort(key=lambda r: r['date'])  # 오름차순(과거->최신) - gas fetchDailyOhlc_와 동일
    if max_days and len(out) > max_days:
        out = out[-max_days:]
    return out


MINUTE_TIC_SCOPES = ('1', '3', '5', '10', '15', '30', '45', '60')


def fetch_minute_ohlc(token, code, tic_scope='1', max_bars=None, *, market=None):
    """분봉 OHLC(ka10080)를 오름차순(과거->최신)으로 반환. fetch_daily_ohlc와 같은 행 형식에
    시각(time, 'HH:MM')만 추가. tic_scope는 분단위(1/3/5/10/15/30/45/60) 문자열.
    2026-08-04: 응답 필드(stk_min_pole_chart_qry, cntr_tm 등)를 실호출로 검증 완료
    (005930 1분봉 정상 수신). 한 번 호출에 최근 며칠치가 오며, 정규장 마감 후
    15:20~15:30 구간(종가 단일가)에는 거래량이 비정상적으로 크게 찍히니(누적치로 추정,
    이 필드 자체는 여전히 미검증) 프론트에서 그대로 캔들/거래량 축에 반영하지 않도록
    주의(js/stock-search.js minuteRowsToBars 참고).
    market=UN은 통합시장 검증용 조회이며 기존 정규장 필터/캐시에 혼합 금지."""
    res = kiwoom_client.call_tr(token, 'ka10080', '/api/dostk/chart', {
        'stk_cd': chart_market_code(code, market),
        'tic_scope': tic_scope,
        'upd_stkpc_tp': '1',
    })
    rows = res.get('stk_min_pole_chart_qry')
    if rows is None:
        raise RuntimeError(
            'ka10080 응답에 stk_min_pole_chart_qry가 없음 - return_code=%s return_msg=%s 응답 키: %s'
            % (res.get('return_code'), res.get('return_msg'), list(res.keys()))
        )

    out = []
    seen = set()
    for r in rows:
        tm = r.get('cntr_tm') or r.get('dt')
        if not tm or tm in seen:
            continue
        seen.add(tm)
        out.append({
            'date': '%s-%s-%s' % (tm[0:4], tm[4:6], tm[6:8]),
            'time': '%s:%s' % (tm[8:10], tm[10:12]) if len(tm) >= 12 else '',
            'open': abs(to_num(r.get('open_pric'))),
            'high': abs(to_num(r.get('high_pric'))),
            'low': abs(to_num(r.get('low_pric'))),
            'close': abs(to_num(r.get('cur_prc'))),
            'volume': abs(to_num(r.get('trde_qty'))),
        })

    out.sort(key=lambda r: r['date'] + r['time'])
    if max_bars and len(out) > max_bars:
        out = out[-max_bars:]
    return out


def fetch_institution_trend(token, code):
    """**미사용(2026-07-20부로 daily_scan.py에서 fetch_foreign_inst_daily로 교체됨) - 코드만
    유지.** ka10045 기반이라 NXT 체결분이 빠진 축소 거래량만 나오는 구조적 한계가 있었고,
    이 함수가 계산한 수급 랭킹(TOP20)이 KIS 기반 종목분석 페이지와 부호까지 다르게 나오는
    문제가 실측 확인되어 교체됨(예: SK하이닉스 5일 외국인 순매수 +16,830,892 vs -783,700).
    외국인/기관 일별 순매매 추이를 최신일 우선(내림차순)으로 반환. gas의
    getForeignFlow()가 반환하는 daily 배열과 같은 필드({date, close, change_pct,
    foreign_net, inst_net})를 쓴다(foreign_shares/foreign_ratio는 이 TR에 없어 생략 -
    invest_signal.py의 점수 계산은 그 두 필드를 쓰지 않아 무해)."""
    end = datetime.now()
    start = end - timedelta(days=FLOW_LOOKBACK_DAYS)
    res = kiwoom_client.call_tr(token, 'ka10045', '/api/dostk/mrkcond', {
        'stk_cd': code,
        'strt_dt': start.strftime('%Y%m%d'),
        'end_dt': end.strftime('%Y%m%d'),
        'orgn_prsm_unp_tp': '1',
        'for_prsm_unp_tp': '1',
    })
    rows = res.get('stk_orgn_trde_trnsn') or []

    out = []
    seen = set()
    for r in rows:
        dt = r.get('dt')
        if not dt or dt in seen:
            continue
        seen.add(dt)
        out.append({
            'date': '%s-%s-%s' % (dt[0:4], dt[4:6], dt[6:8]),
            'close': abs(to_num(r.get('close_pric'))),
            'change_pct': to_num(r.get('flu_rt')),
            'foreign_net': to_num(r.get('for_daly_nettrde_qty')),
            'inst_net': to_num(r.get('orgn_daly_nettrde_qty')),
        })

    out.sort(key=lambda r: r['date'], reverse=True)  # 최신일 우선 - gas getForeignFlow와 동일
    return out


def _fetch_ka10059_rows(token, code, end_dt):
    """ka10059(종목별투자자기관별요청) 원본 행 목록 - dt=오늘로 호출해도 최근 ~100영업일치가
    한 번에 옴(2026-07-18 실측 확인). 개인(ind_invsr) 순매매는 ka10045에 없어서 이 TR에서만
    구할 수 있는데, 굳이 별도 호출을 또 만들지 않고 아래 두 소비 함수(오늘 실시간 행 /
    개인 순매매 날짜별 시리즈)가 이 한 번의 응답을 나눠 쓴다.
    2026-07-15 실측 확인: amt_qty_tp='1'은 "수량"이 아니라 "금액"(백만원 단위)이었음 -
    '2'(수량)로 바꿔야 진짜 주식수가 나온다. unit_tp='1'로 호출하면(이 코드처럼) 이미
    "천주" 아닌 정확한 주식수 그대로 내려온다(Toss/키움HTS 실측과 소수 오차 내로 일치
    확인됨) - 별도 *1000 배율이 필요 없다(처음엔 MCP 도구로 확인했을 때 "-19" 같은 천주
    단위 값을 봐서 *1000이 맞다고 착각했는데, 그 MCP 도구는 unit_tp를 노출 안 해서 내부
    기본값이 여기와 달랐던 것 - 실제 배포 후 -19,259,000처럼 1000배 부풀려진 걸 보고
    발견해 되돌림). 외국인은 이 수정 후에도 Toss 대비 다소 차이가 있는데, 이건 "순수
    외국인"과 "외국계 전체"(ka10063의 frgn_all 파라미터로 미루어 실존하는 구분) 집계
    기준 차이로 보이며 파라미터로 해소되지 않아 알려진 한계로 남겨둠."""
    try:
        res = kiwoom_client.call_tr(token, 'ka10059', '/api/dostk/stkinfo', {
            'stk_cd': code, 'dt': end_dt, 'amt_qty_tp': '2', 'trde_tp': '0', 'unit_tp': '1',
        })
    except Exception:
        return []
    return res.get('stk_invsr_orgn') or []


def _live_investor_row_from(rows, end_dt):
    """ka10059 응답에서 '오늘' 행만 뽑는다 - ka10045는 '일별' 확정 TR이라 당일 값이 정산
    전에는 안 채워지는데, ka10059는 장중 누적치를 실시간으로 반환하기 때문. 최신 행의
    dt가 end_dt(오늘)와 다르면(휴장일 등) None을 돌려줘 호출부가 ka10045 결과를 그대로
    쓰게 한다.
    2026-08-03 실측 리포트: 개장 직후(누적거래량 0)엔 ka10059가 이미 오늘 날짜 행을
    내려주지만 orgn/frgnr_invsr/ind_invsr이 아직 집계 전이라 값이 비어 있고, to_num()이
    이를 실제 순매매 0으로 오인해 종목분석 표에 "당일" 행이 개인·외국인·기관 전부 0으로
    뜨는 문제가 있었다(진짜 0인지 아직 집계 전인지 구분 불가능한 값을 확정치처럼 보여줌).
    누적거래량이 0이면 그날 아직 아무 체결도 없었다는 뜻이라 투자자별 순매매도 집계될
    수 없으므로, 이 경우엔 None을 돌려줘 호출부가 '당일' 행을 만들지 않고 직전 확정일을
    그대로 보여주게 한다(실측 확인 전 필드를 확정값처럼 쓰지 않는다).
    2026-08-03(2차) 실측 리포트: 거래가 시작된 뒤에도 투자자 유형별 집계는 외국인·기관·
    개인이 동시에 채워지지 않는다 - 외국인은 실제 순매매가 찍히는데 기관·개인 필드는
    여전히 빈 문자열(아직 집계 전)인 채로 남아 있어, to_num()이 그 둘만 0으로 오인해
    "외국인만 있고 개인·기관은 0"으로 보이는 문제가 있었다. 빈 문자열 가드를 추가했었다.
    2026-08-03(3차) 실측 리포트: 그런데도 재현됨 - 이번엔 외국인·기관은 실제 순매매(예:
    -1,000 / +10,000)가 찍히는데 개인만 정확히 0으로 남았다. ka10059가 개인 필드를
    "집계 전"에도 빈 문자열이 아니라 문자열 "0"으로 내려주는 것으로 보여(2차 가드가 못
    잡음), 값만으로는 "진짜 개인 순매매 0"과 "아직 계산 안 됨"을 구분할 방법이 없다.
    같은 패턴(외국인·기관은 0이 아닌데 개인만 0)이 서로 다른 두 종목에서 반복 관측된 점을
    보고 처음엔 "실측 정황 증거"로만 판단했는데, 이후 KRX 투자자별 매매동향 공식 집계
    스케줄을 확인해 구조적 근거를 찾았다(키움 HTS 도움말 [0796] 종목별투자자,
    download.kiwoom.com/hero4_help_new/0796.htm) - 당일 잠정정보 집계시각은 09:30(외국인만
    제공)·10:00·11:30·13:20·14:30이고, 확정정보는 KRX 15:35(NXT 20:05)에 나온다. 외국인·
    기관은 거래소에 등록된 계좌라 체결 건별로 집계 가능해 이 잠정 스케줄보다 촘촘하게
    갱신되는 반면, 개인은 등록 태그가 없어 "전체 - 외국인 - 기관 - 기타법인" 잔차로만
    산출되므로 거래소 공식 집계 이전에는 계산 자체가 불가능하다. 그래서 이 실시간 패치에서는
    개인 순매매를 아예 신뢰하지 않기로 한다 - ind_invsr 값은 쓰지 않고 항상 None으로 둬
    (호출부가 '당일' 행의 ind_net을 None으로 채움) 프론트가 기존 규칙대로 "-"로 표시하게
    한다(개인 열이 구조적으로 없는 네이버 폴백과 동일한 처리 - 원본을 신뢰할 수 없는 값은
    0으로 채우지 않는다). 외국인·기관은 등록 계좌 기반이라 계속 신뢰한다. 개인의 확정치는
    KIS 일별 TR이 열리는 15:40(KST) 이후 다음 조회부터 정상 반영된다."""
    if not rows:
        return None
    today = sorted(rows, key=lambda r: r.get('dt', ''), reverse=True)[0]
    if today.get('dt') != end_dt:
        return None
    if to_num(today.get('acc_trde_qty')) == 0:
        return None
    if any(today.get(f) in (None, '') for f in ('orgn', 'frgnr_invsr')):
        return None
    return {
        'close': abs(to_num(today.get('cur_prc'))),
        # ka10059의 flu_rt는 ka10045와 달리 소수점 없는 100배 정수 문자열("+627"=6.27%)이라 /100 필요
        'change_pct': to_num(today.get('flu_rt')) / 100,
        'volume': abs(to_num(today.get('acc_trde_qty'))),
        'inst_net': to_num(today.get('orgn')),
        'foreign_net': to_num(today.get('frgnr_invsr')),
        'ind_net': None,
    }


def _by_date_from(rows, field):
    """ka10059 응답 전체에서 날짜별 특정 필드만 뽑는다. 반환 키는 'YYYYMMDD'."""
    return {r['dt']: to_num(r.get(field)) for r in rows if r.get('dt')}


def _individual_by_date_from(rows):
    """KIS 응답에서 개인 수급이 비어 있을 때 사용할 키움 확정 행의 보조 맵.

    to_num()은 일반 API 숫자 필드의 빈 문자열을 0으로 정규화하므로, 개인 필드만은
    빈 값과 실제 0을 먼저 구분한다. 그래야 KIS의 일부 날짜 누락을 키움 ka10059의
    확정 개인 수급으로 보완하면서도 미집계 값을 0으로 만들어버리지 않는다.
    """
    out = {}
    for row in rows or []:
        dt = row.get('dt')
        raw = row.get('ind_invsr')
        if not dt or raw is None or str(raw).strip() == '':
            continue
        try:
            out[dt] = float(str(raw).replace(',', '').replace('+', ''))
        except (TypeError, ValueError):
            continue
    return out


def _frgn_by_date_from_ka10008(frgn_res):
    """ka10008(외국인 보유주수/비중) 응답을 날짜별 dict로. KIS 전환 후에도 이 TR만은 그대로
    쓴다 - KIS의 종목별투자자매매동향(일별)엔 보유주수/비중 필드가 없음(2026-07-19 확인)."""
    out = {}
    for r in (frgn_res.get('stk_frgnr') or []):
        dt = r.get('dt')
        if dt:
            out[dt] = r
    return out


KA10008_PAGE_ROWS = 50  # 1회 응답 행수(2026-12-27 실측). 날짜 매개변수는 무시되고 연속조회로만 과거가 온다


def _fetch_ka10008(token, code, target_days):
    """ka10008을 target_days를 덮을 만큼만 받는다. 50일 이하는 예전처럼 한 번, 그보다 길면
    연속조회로 이어 받는다(63일이면 1회 추가). 이어받기가 실패하면 첫 쪽만이라도 쓴다."""
    path, body = '/api/dostk/frgnistt', {'stk_cd': code}
    if target_days > KA10008_PAGE_ROWS:
        rows = []

        def enough(payload):
            rows.extend(payload.get('stk_frgnr') or [])
            return len(rows) >= target_days

        try:
            kiwoom_client.call_tr_pages(token, 'ka10008', path, body,
                                        max_pages=-(-target_days // KA10008_PAGE_ROWS), stop=enough)
        except Exception as e:
            logger.warning('ka10008 연속조회 실패(%s, %d행 확보): %s', code, len(rows), type(e).__name__)
        if rows:
            return {'stk_frgnr': rows}
    return kiwoom_client.call_tr(token, 'ka10008', path, body)


def _daily_rows_from_kis(kis_appkey, kis_appsecret, code, end_dt, frgn_by_date_provider, target_days=FLOW_DEFAULT_DAYS, strict=False):
    """KIS 종목별투자자매매동향(일별)(FHPTJ04160001, FID_COND_MRKT_DIV_CODE=UN)로 종가/거래량/
    개인/기관/외국인을 채운다. 2026-07-19 실측(005930): UN(KRX+NXT 통합)으로 조회하니 종가·
    거래량·개인·기관이 Toss/키움HTS와 정확히 일치했고, 외국인은 frgn_reg_ntby_qty(등록
    외국인)가 정확히 일치(frgn_ntby_qty=등록+비등록 전체는 다름 - 기존에 알려져 있던
    "외국인 순수 vs 전체" 차이의 정체가 이거였음). 키움 ka10045/ka10059는 이 TR들에
    stex_tp(거래소구분) 파라미터 자체가 없어서(실측+3rd party 래퍼 스모크테스트로 확인,
    ka10063/ka10066처럼 stex_tp를 받는 TR은 종목별 일별 히스토리가 아니라 시장 전체
    랭킹형이라 대체 불가) NXT 체결분을 뺀 축소된 값만 나왔던 것 - 그래서 이 함수가 메인
    데이터소스가 되고 ka10045는 KIS 실패 시에만 쓰는 폴백으로 격하됨(_daily_rows_from_kiwoom).
    2026-07-19(2차): 수급 기간 선택 기능 추가 - KIS는 한 번에 date1 기준 최근 30영업일만
    주고 날짜범위 파라미터가 없어서, target_days(1개월=30/3개월=63/6개월=126/1년=252)를
    채울 때까지 이미 받은 행 중 가장 오래된 날짜의 하루 전을 다음 date1로 삼아 반복
    호출한다. 종목마다 상장일이 다르니 새 행이 하나도 안 늘면(상장일 도달 등) 즉시 멈추고,
    API 남용 방지로 FLOW_MAX_KIS_PAGES(10회=최대 약 300영업일)에서 강제 종료한다.
    2026-09-12: frgn_by_date를 dict가 아니라 무인자 provider로 받는다 - 이 값은 아래
    출력 루프에서만 읽히므로, 호출부가 ka10008을 이 페이징과 병렬로 받아둘 수 있다."""
    kis_token = kis_client.get_token(kis_appkey, kis_appsecret)

    rows_by_date = {}
    cursor_dt = end_dt
    for page in range(FLOW_MAX_KIS_PAGES):
        _, page_rows = kis_client.fetch_investor_trade_daily(kis_token, kis_appkey, kis_appsecret, code, cursor_dt, 'UN')
        if not page_rows:
            break
        new_dates = [r.get('stck_bsop_date') for r in page_rows if r.get('stck_bsop_date') and r.get('stck_bsop_date') not in rows_by_date]
        for r in page_rows:
            dt = r.get('stck_bsop_date')
            if dt:
                rows_by_date[dt] = r
        if len(rows_by_date) >= target_days or not new_dates:
            break
        oldest = min(rows_by_date.keys())
        cursor_dt = (datetime.strptime(oldest, '%Y%m%d') - timedelta(days=1)).strftime('%Y%m%d')
        time.sleep(KIS_PAGE_THROTTLE_SEC)

    if not rows_by_date:
        raise RuntimeError('KIS investor-trade-by-stock-daily returned no rows')

    # 여기서 처음 필요해진다. 위 페이징이 도는 동안 ka10008은 병렬로 끝나 있다.
    frgn_by_date = frgn_by_date_provider()
    out = []
    def quantity(row, key):
        value = row.get(key)
        if key in ('orgn_ntby_qty', 'frgn_reg_ntby_qty', 'prsn_ntby_qty'):
            try:
                number = float(str(value).replace(',', '').replace('+', '').strip())
                return number if math.isfinite(number) else None
            except (ValueError, TypeError):
                return None
        # A missing scanner quantity must not become a confirmed zero.
        if strict:
            try:
                number = float(str(value).replace(',', '').replace('+', ''))
                return number if math.isfinite(number) else None
            except (ValueError, TypeError):
                return None
        return to_num(value)
    for dt in sorted(rows_by_date.keys(), reverse=True)[:target_days]:
        r = rows_by_date[dt]
        frgn_row = frgn_by_date.get(dt)
        close = quantity(r, 'stck_clpr')
        volume = quantity(r, 'acml_vol')
        out.append({
            'date': '%s-%s-%s' % (dt[0:4], dt[4:6], dt[6:8]),
            'close': abs(close) if close is not None else None,
            'change_pct': quantity(r, 'prdy_ctrt'),
            'volume': abs(volume) if volume is not None else None,
            'inst_net': quantity(r, 'orgn_ntby_qty'),
            'foreign_net': quantity(r, 'frgn_reg_ntby_qty'),
            'ind_net': quantity(r, 'prsn_ntby_qty'),
            'foreign_shares': abs(to_num(frgn_row.get('poss_stkcnt'))) if frgn_row else None,
            'foreign_ratio': to_num(frgn_row.get('wght')) if frgn_row else None,
        })
    return out


def _remerge_foreign_holdings(rows, frgn_by_date):
    """KIS 성공 캐시(SQLite)는 저장 시점의 ka10008 스냅샷이 foreign_shares/foreign_ratio에
    그대로 박혀 있는데, ka10008은 fetch_foreign_inst_daily가 매 요청마다 새로 불러온다
    (frgn_by_date 인자) - 캐시를 쓰더라도 이 두 필드만은 항상 최신값으로 덮어써야 한다.
    2026-07-20 실측 발견: ka10008 자체는 매번 정상 응답하는데도 종목분석 위젯엔
    foreign_shares/ratio가 계속 null로 나왔음 - KIS가 TIME LIMIT(00:00~15:40)으로 막혀
    SQLite 캐시를 반환할 때, 캐시에 박제된 옛 ka10008 스냅샷(캐시 작성 시점에 마침 비어
    있었던 것으로 추정)을 그대로 돌려주고 있었던 게 원인. 이 재병합으로 캐시 히트여도
    보유주수/비중만큼은 항상 이번 요청의 ka10008 응답을 반영한다."""
    for r in rows:
        dt = r['date'].replace('-', '')
        frgn_row = frgn_by_date.get(dt)
        r['foreign_shares'] = abs(to_num(frgn_row.get('poss_stkcnt'))) if frgn_row else None
        r['foreign_ratio'] = to_num(frgn_row.get('wght')) if frgn_row else None
    return rows


def _daily_rows_from_kis_with_fallback_cache(kis_appkey, kis_appsecret, code, end_dt, frgn_by_date_provider, target_days, evidence=None):
    """_daily_rows_from_kis()를 호출하되, KIS가 실패하면(특히 00:00~15:40 TIME LIMIT) 키움
    폴백으로 곧장 넘어가는 대신 최근(_KIS_SUCCESS_TTL_SEC 이내) 성공했던 KIS 결과를 먼저
    재사용한다 - 과거 확정일 데이터는 안 바뀌므로 몇 시간 지난 캐시라도 키움 폴백(NXT
    미포함, 60%대 축소 거래량)보다 훨씬 정확하다. 캐시조차 없으면(재배포 직후 등) 예외를
    그대로 올려서 호출부가 키움 폴백을 쓰게 한다.
    db_schema.kis_flow_cache(SQLite)에 저장 - 인메모리였다면 kiwoom-deploy.timer의
    git push마다 재시작으로 매번 날아갔을 것(실측으로 발견됨)."""
    conn = db_schema.get_conn()
    try:
        try:
            if evidence is None:
                rows = _daily_rows_from_kis(kis_appkey, kis_appsecret, code, end_dt, frgn_by_date_provider, target_days)
            else:
                rows = _daily_rows_from_kis(kis_appkey, kis_appsecret, code, end_dt, frgn_by_date_provider, target_days, strict=True)
                if any(row.get(key) is None for row in rows
                       for key in ('close', 'change_pct', 'volume', 'ind_net', 'foreign_net', 'inst_net')):
                    raise RuntimeError('KIS confirmed flow incomplete')
            db_schema.upsert_kis_flow_cache(conn, code, target_days, rows, datetime.now(timezone.utc).isoformat())
            if evidence is not None:
                evidence.update(source='kis-un', cached=False)
            return rows
        except Exception as e:
            cached_rows, updated_at = db_schema.load_kis_flow_cache(conn, code, target_days)
            if cached_rows is None:
                raise
            age_sec = (datetime.now(timezone.utc) - datetime.fromisoformat(updated_at)).total_seconds()
            if age_sec >= _KIS_SUCCESS_TTL_SEC:
                raise
            logger.warning('KIS 실패(%s), %.0f분 전 성공 캐시로 재사용(키움 폴백 대신): %s', code, age_sec / 60, e)
            if evidence is not None:
                evidence.update(source='kis-un-cache', cached=True, collectedAt=updated_at)
            return _remerge_foreign_holdings(cached_rows, frgn_by_date_provider())
    finally:
        conn.close()


def _daily_rows_from_kiwoom(token, code, end_dt, ka10059_rows, frgn_by_date, target_days=FLOW_DEFAULT_DAYS):
    """KIS 키가 없거나 KIS 호출이 실패했을 때만 쓰는 폴백 - 예전 ka10045 기반 경로.
    거래량이 NXT 미포함으로 축소돼 나오는 알려진 한계가 있음(_daily_rows_from_kis 참고).
    ka10045는 날짜범위(strt_dt~end_dt)를 한 번에 받을 수 있어 KIS처럼 여러 번 나눠 부를
    필요 없이 target_days를 영업일의 1.5배 정도 여유를 둔 달력일로 환산해 strt_dt만 넓힌다."""
    lookback_days = max(FLOW_LOOKBACK_DAYS, int(target_days * 1.6) + 10)
    start = datetime.now() - timedelta(days=lookback_days)
    inst_res = kiwoom_client.call_tr(token, 'ka10045', '/api/dostk/mrkcond', {
        'stk_cd': code,
        'strt_dt': start.strftime('%Y%m%d'),
        'end_dt': end_dt,
        'orgn_prsm_unp_tp': '1',
        'for_prsm_unp_tp': '1',
    })
    ind_by_date = _by_date_from(ka10059_rows, 'ind_invsr')
    frgn_by_date_k59 = _by_date_from(ka10059_rows, 'frgnr_invsr')

    out = []
    seen = set()
    for r in (inst_res.get('stk_orgn_trde_trnsn') or []):
        dt = r.get('dt')
        if not dt or dt in seen:
            continue
        seen.add(dt)
        frgn_row = frgn_by_date.get(dt)
        out.append({
            'date': '%s-%s-%s' % (dt[0:4], dt[4:6], dt[6:8]),
            'close': abs(to_num(r.get('close_pric'))),
            'change_pct': to_num(r.get('flu_rt')),
            'volume': abs(to_num(r.get('trde_qty'))),
            'inst_net': to_num(r.get('orgn_daly_nettrde_qty')),
            'foreign_net': frgn_by_date_k59.get(dt, to_num(r.get('for_daly_nettrde_qty'))),
            'ind_net': ind_by_date.get(dt),
            'foreign_shares': abs(to_num(frgn_row.get('poss_stkcnt'))) if frgn_row else None,
            'foreign_ratio': to_num(frgn_row.get('wght')) if frgn_row else None,
        })
    # 2026-07-19: KIS 경로(_daily_rows_from_kis)는 target_days로 정확히 잘라 반환하는데
    # 이 폴백은 lookback_days 범위 전체를 그대로 돌려주고 있었음 - 기간 선택(예: 5일)에서
    # KIS가 실패해 이 폴백으로 넘어오면 5일 대신 최대 40여일치가 나오는 불일치가 실측
    # 확인됨(라이브 /foreign-flow?days=5 응답이 40행). 여기서도 최신 target_days개로 자른다.
    out.sort(key=lambda r: r['date'], reverse=True)
    return out[:target_days]


def _merge_live_row(out, live_row, today_str, now=None):
    """live_row(ka10059 장중 패치, _live_investor_row_from)를 out(KIS/키움 확정 일별
    목록, 최신일 우선)에 합친다. out에 이미 오늘 확정 행이 있으면(15:40 KST 이후 KIS
    TR이 열려 채워진 경우) 그 위에 live_row를 덮어써 갱신하고, 없으면 새 '당일' 행으로
    맨 앞에 끼워 넣는다.
    2026-08-03 실측 리포트: out[0]에 이미 오늘의 확정 개인 순매매(ind_net)가 들어와
    있는데도 무조건 live_row로 덮어써서, live_row['ind_net']가 항상 None(장중엔 개인을
    신뢰하지 않음, _live_investor_row_from 독스트링 참고)이라 확정치가 있는데도 "-"로
    보이는 문제가 있었다. live_row는 확정 데이터가 아직 없을 때만 채우는 보조 수단이므로,
    이미 확정된 개인 순매매를 갖고 있으면 None으로 지우지 않고 그대로 둔다."""
    if not live_row:
        return
    if out and out[0]['date'] == today_str:
        confirmed_ind_net = out[0].get('ind_net')
        # 2026-11-13 정책: 15:40 KST 전 같은 날 개인 수급은 잠정 미집계. now는 테스트용 KST 시각 주입.
        kst_now = now or datetime.now(timezone(timedelta(hours=9)))
        if kst_now.strftime('%H%M') < '1540':
            confirmed_ind_net = None
        out[0].update(live_row)
        if live_row.get('ind_net') is None:
            out[0]['ind_net'] = confirmed_ind_net
    else:
        out.insert(0, dict(live_row, date=today_str, foreign_shares=None, foreign_ratio=None))


def fetch_confirmed_scan_flow(token, code, basis_date, kis_appkey=None, kis_appsecret=None, target_days=SCAN_FLOW_DAYS):
    """Nightly scanner input: confirmed daily quantities, without holdings/live TRs.

    The interactive API keeps fetch_foreign_inst_daily(). KIS uses the same UN
    fields and pagination. A KIS failure uses its existing 20h cache, then the
    documented Kiwoom (KRX only) fallback. Never merge a provisional live row.
    Consumers must validate basis_date before saving or generating signals.
    """
    evidence = {'source': 'kiwoom-krx-fallback', 'cached': False}
    end_dt = basis_date.replace('-', '')
    if kis_appkey and kis_appsecret:
        try:
            rows = _daily_rows_from_kis_with_fallback_cache(
                kis_appkey, kis_appsecret, code, end_dt, lambda: {}, target_days,
                evidence=evidence)
            return rows, evidence
        except Exception:
            logger.warning('scan flow KIS/cache unavailable (%s); using Kiwoom KRX fallback', code)
    # ka10059 supplies confirmed individual quantities for the fallback only.
    # ka10008 holdings are not used by invest_signal/swing_model.
    k59 = _fetch_ka10059_rows(token, code, end_dt)
    rows = _daily_rows_from_kiwoom(token, code, end_dt, k59, {}, target_days)
    confirmed_individual = _individual_by_date_from(k59)
    for row in rows:
        row['ind_net'] = confirmed_individual.get(row['date'].replace('-', ''))
    return rows, evidence


def fetch_foreign_inst_daily(token, code, kis_appkey=None, kis_appsecret=None, target_days=FLOW_DEFAULT_DAYS):
    """종목분석 메인 수급 표(개인·외국인·기관 순매매 + 외국인 보유주수/비중)용.
    {date, close, change_pct, volume, inst_net, foreign_net, ind_net, foreign_shares,
    foreign_ratio} - 최신일 우선.
    target_days: 종목분석 페이지의 "기간 선택"(1개월=30/3개월=63/6개월=126/1년=252, 2026-07-19
    도입)에 대응 - rolling(5/10/20일 합산)·streak·signal은 daily[0..N]만 보고 항상 "가장
    최근" 기준으로 계산되므로(foreign_flow_compute.py) target_days는 순수하게 표/차트에
    보여줄 과거 일수만 늘리고 이 판정들에는 영향을 주지 않는다.
    2026-07-19: 데이터 소스를 키움 ka10045/ka10059에서 KIS(한국투자증권) 종목별투자자매매
    동향(일별)로 교체(_daily_rows_from_kis 독스트링에 원인 상세) - Toss/키움HTS와 완전히
    일치하는 걸 실측 확인함. kis_appkey/kis_appsecret이 없거나 KIS 호출이 실패하면 예전
    ka10045 경로로 자동 폴백(_daily_rows_from_kiwoom, 거래량이 낮게 나오는 한계 있는 채로).
    외국인 보유주수/비중(foreign_shares/foreign_ratio)은 KIS 이 TR에 없어서 키움 ka10008을
    소스 불문 항상 그대로 쓴다.
    '오늘' 실시간 처리(2026-07-15 도입, KIS 전환 후에도 유지): ka10059(_fetch_ka10059_rows)는
    장중 누적치를 실시간으로 주는 유일한 소스라서, KIS/ka10045 둘 다 확정 일별 데이터라 당일
    행이 아직 없을 때 이 값으로 당일 행을 채우거나 덮어쓴다(개인/외국인/기관 전부 - 외국인은
    ka10059 자체 기준이라 확정치의 등록외국인 기준과 정확히는 안 맞을 수 있지만, 장중
    잠정치라는 성격상 원래도 근사치라 허용)."""
    end_dt = datetime.now().strftime('%Y%m%d')

    # 2026-08-21 코드 감사: ka10059는 out(KIS/키움 일별 조회 - 여러 페이지를 순차
    # 호출할 수 있어 가장 오래 걸림)가 다 끝난 뒤에야 쓰이므로(ind_net 보완, 오늘
    # 실시간 병합), out 계산과 동시에 백그라운드에서 미리 받아둔다.
    #
    # 2026-09-12: 그때 ka10008은 "frgn_by_date가 out 계산에 바로 필요해" 직렬로
    # 남겼는데, 다시 보니 사실이 아니다. frgn_by_date는 KIS 페이징이 전부 끝난 뒤
    # 출력 행을 만드는 루프에서만 읽힌다(_daily_rows_from_kis 마지막 for). 즉 네트워크
    # 대기 구간에서는 쓰이지 않아 페이징과 겹칠 수 있다. 지연 provider로 넘겨서
    # 필요한 순간에만 resolve한다.
    #
    # 맞바꾼 것: ka10008이 실패할 경우 예전에는 KIS를 한 번도 부르지 않고 끝났는데,
    # 이제는 페이징을 돈 뒤에 실패한다(그만큼 KIS 쿼터를 헛씀). ka10008 실패는 드물고,
    # 매 요청 직렬 1회를 없애는 이득이 더 크다고 보고 받아들인다. 실패 시 요청 전체가
    # 실패하는 동작 자체는 예전과 같다.
    with ThreadPoolExecutor(max_workers=2) as pool:
        ka10059_future = pool.submit(_fetch_ka10059_rows, token, code, end_dt)
        frgn_future = pool.submit(_fetch_ka10008, token, code, target_days)

        frgn_cache = {}

        def frgn_by_date_provider():
            if 'v' not in frgn_cache:
                frgn_cache['v'] = _frgn_by_date_from_ka10008(frgn_future.result())
            return frgn_cache['v']

        out = None
        if kis_appkey and kis_appsecret:
            try:
                out = _daily_rows_from_kis_with_fallback_cache(kis_appkey, kis_appsecret, code, end_dt, frgn_by_date_provider, target_days)
            except Exception as e:
                # 2026-07-19: 이 예외를 조용히 삼키고 키움으로 폴백하기만 해서, 폴백이 실제로
                # 언제·왜 발동됐는지 확인할 방법이 없었음(KIS 고객센터 문의로 원인 규명) - 최소한
                # journalctl(kiwoom-api.service)에서 원인을 볼 수 있게 로그만 남긴다. 여기까지
                # 오는 건 최근 성공 캐시도 없다는 뜻이라(_daily_rows_from_kis_with_fallback_cache
                # 참고) 진짜 키움 폴백으로 갈 수밖에 없는 경우다.
                logger.warning('KIS 실패(%s, 최근 성공 캐시도 없음), 키움 폴백으로 전환: %s', code, e)
                out = None

        ka10059_rows = ka10059_future.result()

    if out is None:
        # 키움 폴백 경로만 dict를 그대로 받는다. KIS 경로가 성공했다면 이미 provider
        # 안에서 resolve됐으므로 여기서 또 부를 이유가 없다(Future.result()는 풀이
        # 닫힌 뒤에도 동작한다 - 이미 완료된 결과를 돌려줄 뿐이다).
        out = _daily_rows_from_kiwoom(token, code, end_dt, ka10059_rows, frgn_by_date_provider(), target_days)

    # KIS 일별 응답에서 개인 열이 간헐적으로 비어도, 같은 요청에서 이미 받은
    # 키움 확정 행에 해당 날짜의 개인 수급이 있으면 그 값으로 보완한다. 이 단계는
    # KIS 실패 시에만 동작하는 것이 아니라 KIS 응답의 부분 누락도 고친다.
    ind_by_date = _individual_by_date_from(ka10059_rows)
    for row in out:
        if row.get('ind_net') is None:
            fallback_ind = ind_by_date.get(row['date'].replace('-', ''))
            if fallback_ind is not None:
                row['ind_net'] = fallback_ind

    out.sort(key=lambda r: r['date'], reverse=True)  # 최신일 우선 - gas getForeignFlow와 동일

    today_str = '%s-%s-%s' % (end_dt[0:4], end_dt[4:6], end_dt[6:8])
    live_row = _live_investor_row_from(ka10059_rows, end_dt)
    _merge_live_row(out, live_row, today_str)

    # 오늘 행은 ka10008이 아직 당일 보유주수/비중을 안 내놨을 수 있어 None일 수 있는데,
    # 프론트 보유율 차트(js/foreign-flow.js buildRatioChart)가 null에 그대로 toFixed()를
    # 호출해 죽는다 - 직전 확정일 값을 이어붙여 방지(비중은 하루새 급변하지 않아 근사로 안전).
    last_shares = last_ratio = None
    for r in reversed(out):
        if r['foreign_shares'] is not None:
            last_shares = r['foreign_shares']
        elif last_shares is not None:
            r['foreign_shares'] = last_shares
        if r['foreign_ratio'] is not None:
            last_ratio = r['foreign_ratio']
        elif last_ratio is not None:
            r['foreign_ratio'] = last_ratio

    return out
