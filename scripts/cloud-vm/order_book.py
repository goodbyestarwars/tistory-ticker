# -*- coding: utf-8 -*-
"""실시간 호가창(매도/매수 각 10단계).

KIS REST를 1차 공급자로 사용하고, KIS 인증·응답·필드 매핑이 실패할 때만
키움 REST(ka10004/ka10003)로 폴백한다.

**필드명 미검증**: kiwoom_api.md의 "응답 주요 필드" 요약이 매도6~10차선까지만 나열하고
있어(생성기가 필드 목록을 자르는 문서 특성 - market_rank.py 사례와 동일), 매도1~5차선과
매수 전체는 같은 명명 규칙(sel_{N}th_pre_bid/req/req_pre, buy_{N}th_pre_bid/req/req_pre)을
그대로 확장한 추정치다. 배포 후 응답에서 asks/bids가 계속 비면 아래 경고 로그(raw keys)로
실제 필드명을 확인하고 바로잡을 것 - market_rank.py의 _first_list_field와 같은 검증 절차.

현재가/등락률은 이미 검증된 GAS 시세 프록시를 프론트에서 그대로 재사용하므로(js/order-book.js
참고) 여기서는 매도/매수 잔량 사다리만 반환한다."""

import logging
from concurrent.futures import ThreadPoolExecutor

import kis_client
import kiwoom_client

logger = logging.getLogger('order_book')

_LEVELS = range(1, 11)


def _num(v):
    try:
        return abs(float(v or 0))
    except (TypeError, ValueError):
        return 0.0


def _opt_qty(v):
    """시간외 잔량처럼 '없음'과 '0'을 구분해야 하는 수량. 빈 값·숫자가 아닌 값은 None."""
    if v is None or v == '':
        return None
    try:
        return abs(float(v))
    except (TypeError, ValueError):
        return None


def _field(row, *names):
    """KIS 응답의 대소문자·필드명 차이를 흡수한다."""
    if not isinstance(row, dict):
        return None
    lowered = {str(key).lower(): value for key, value in row.items()}
    for name in names:
        if name in row:
            return row[name]
        value = lowered.get(str(name).lower())
        if value is not None:
            return value
    return None


def _signed_num(value, sign=None):
    """KIS 숫자 필드의 부호 문자열/부호코드를 공통 숫자로 변환한다."""
    text = str(value or '').strip().replace(',', '')
    try:
        number = float(text)
    except (TypeError, ValueError):
        return 0.0
    if text.startswith('-'):
        return -abs(number)
    if text.startswith('+'):
        return abs(number)
    sign_text = str(sign or '').strip()
    if sign_text in ('2', '4', '5', 'D', 'DOWN', '하락'):
        return -abs(number)
    return abs(number)


def _parse_kis_order_book(row, code):
    asks = []
    bids = []
    for level in _LEVELS:
        ask_price = _field(row, 'askp%d' % level)
        ask_qty = _field(row, 'askp_rsqn%d' % level)
        bid_price = _field(row, 'bidp%d' % level)
        bid_qty = _field(row, 'bidp_rsqn%d' % level)
        if _num(ask_price) > 0 and _opt_qty(ask_qty) is not None:
            asks.append({'price': _num(ask_price), 'qty': _num(ask_qty)})
        if _num(bid_price) > 0 and _opt_qty(bid_qty) is not None:
            bids.append({'price': _num(bid_price), 'qty': _num(bid_qty)})
    if not asks and not bids:
        raise RuntimeError('KIS 호가 응답에 10단계 호가 필드가 없습니다.')
    asks.sort(key=lambda item: item['price'], reverse=True)
    bids.sort(key=lambda item: item['price'], reverse=True)
    return {
        'code': code,
        'asks': asks,
        'bids': bids,
        'totalAskQty': sum(item['qty'] for item in asks),
        'totalBidQty': sum(item['qty'] for item in bids),
        'stexTp': _field(row, 'stex_tp', 'stck_deal_cls_code'),
        # 2026-11-27: HTS 호가창 맨 아래 시간외 잔량(왼쪽=매도, 오른쪽=매수). 응답에 없으면 None(0으로 바꾸지 않는다).
        'overtimeAskQty': _opt_qty(_field(row, 'ovtm_total_askp_rsqn')),
        'overtimeBidQty': _opt_qty(_field(row, 'ovtm_total_bidp_rsqn')),
        'source': '한국투자증권 Open API',
    }


def _parse_kis_trade(row):
    price = _num(_field(row, 'stck_prpr', 'cur_prc', 'last'))
    change = _signed_num(
        _field(row, 'prdy_vrss', 'pred_pre', 'change'),
        _field(row, 'prdy_vrss_sign', 'change_sign'),
    )
    return {
        'time': _field(row, 'stck_cntg_hour', 'cntg_hour', 'time'),
        'price': price,
        'qty': _num(_field(row, 'cntg_vol', 'stck_cntg_qty', 'cntr_trde_qty', 'trade_qty')),
        'up': change > 0,
        'down': change < 0,
        'source': '한국투자증권 Open API',
    }


def fetch_kis_order_book(appkey, appsecret, code):
    token = kis_client.get_token(appkey, appsecret)
    output1, output2 = kis_client.fetch_domestic_order_book(
        token, appkey, appsecret, code, market='UN',
    )
    result = _parse_kis_order_book(output1, code)
    result['expected'] = output2
    return result


def fetch_kis_trade(appkey, appsecret, code):
    token = kis_client.get_token(appkey, appsecret)
    rows = kis_client.fetch_domestic_trade(token, appkey, appsecret, code, market='UN')
    if not rows:
        raise RuntimeError('KIS 체결 응답이 비어 있습니다.')
    return _parse_kis_trade(rows[0])


def _al_code(code):
    """KRX+NXT 통합 조회용 종목코드 접미사(2026-08-05, 사용자 제공 안내 - 문서상 100%
    확정은 아님). 이 접미사가 해당 TR에서 안 먹히면(빈 응답) 호출부가 원래 code로
    재시도하므로, 여기서 실패해도 기존 동작(KRX 단독)이 깨지지 않는다."""
    return code + '_AL'


def _parse_levels(res):
    asks = []
    bids = []
    for n in _LEVELS:
        ask_price = res.get('sel_%dth_pre_bid' % n)
        ask_qty = res.get('sel_%dth_pre_req' % n)
        if _num(ask_price) > 0 and _opt_qty(ask_qty) is not None:
            asks.append({'price': _num(ask_price), 'qty': _num(ask_qty)})
        bid_price = res.get('buy_%dth_pre_bid' % n)
        bid_qty = res.get('buy_%dth_pre_req' % n)
        if _num(bid_price) > 0 and _opt_qty(bid_qty) is not None:
            bids.append({'price': _num(bid_price), 'qty': _num(bid_qty)})
    return asks, bids


def fetch_order_book(token, code):
    """2026-08-05: KRX+NXT 통합 호가를 시도하려고 stk_cd에 '_AL' 접미사를 먼저 붙여
    호출하고, 응답이 비어있으면(TR이 이 접미사를 모르거나 오류) 원래 code로 한 번 더
    조회해 기존 동작으로 폴백한다 - 통합 시도가 실패해도 라이브 기능은 안 깨짐."""
    res = kiwoom_client.call_tr(token, 'ka10004', '/api/dostk/mrkcond', {'stk_cd': _al_code(code)})
    asks, bids = _parse_levels(res)
    if not asks and not bids:
        logger.warning('ka10004(%s_AL) 빈 응답 - 일반 코드로 재시도', code)
        res = kiwoom_client.call_tr(token, 'ka10004', '/api/dostk/mrkcond', {'stk_cd': code})
        if res.get('return_code') not in (0, '0', None):
            logger.warning('ka10004(%s) 응답 오류 - return_code=%s return_msg=%s',
                            code, res.get('return_code'), res.get('return_msg'))
        asks, bids = _parse_levels(res)
        if not asks and not bids:
            logger.warning('ka10004(%s) 응답에서 호가 필드를 하나도 못 찾음 - raw keys=%s', code, list(res.keys()))

    # 매도는 화면에 높은 가격이 위로(현재가에 가까운 1차선이 아래) 가야 하는 HTS 관례 -
    # 응답 파싱 순서와 무관하게 항상 가격 내림차순으로 재정렬한다.
    asks.sort(key=lambda x: x['price'], reverse=True)
    # 매수는 현재가에 가까운 1차선(최고 매수호가)이 위로 오도록 동일하게 내림차순.
    bids.sort(key=lambda x: x['price'], reverse=True)

    return {
        'code': code,
        'asks': asks,
        'bids': bids,
        'totalAskQty': sum(a['qty'] for a in asks),
        'totalBidQty': sum(b['qty'] for b in bids),
        'stexTp': res.get('stex_tp'),  # 거래소구분 - _AL 접미사가 실제로 통합됐는지 확인용
        # 2026-11-27: ka10004 시간외 매도/매수 잔량(HTS 호가창 맨 아래 줄 왼쪽/오른쪽). 없으면 None.
        'overtimeAskQty': _opt_qty(res.get('ovt_sel_req')),
        'overtimeBidQty': _opt_qty(res.get('ovt_buy_req')),
        'source': '키움증권 REST API',
    }


def fetch_trade(token, code):
    """체결정보요청(ka10003) - 조회 시점 마지막 체결 1건(시간/체결가/체결량/체결강도) 스냅샷.
    문서상 리스트를 감싸는 배열 키가 없어(ka10004와 동일하게 최상위 필드로 바로 옴) 매
    호출마다 "그 순간의 마지막 체결" 하나만 돌려주는 TR로 보인다 - 그래서 프론트가 2초
    폴링마다 이 스냅샷을 누적해 '최근 체결' 리스트를 client-side로 구성한다. 실제 체결
    스트림(0B 웹소켓)만큼 촘촘하진 않아서 폴링 간격보다 빨리 일어난 체결은 놓칠 수 있는
    근사치다 - js/order-book.js의 dedupe 로직 참고. 필드명은 kiwoom_api.md 문서 기준으로
    미검증(order_book.py 파일 상단 ka10004 사례와 동일 주의).
    2026-08-05: fetch_order_book과 동일하게 '_AL' 통합 코드를 먼저 시도하고, 시각(tm)이
    없으면(빈 응답) 원래 code로 재시도한다."""
    res = kiwoom_client.call_tr(token, 'ka10003', '/api/dostk/stkinfo', {'stk_cd': _al_code(code)})
    if not res.get('tm'):
        res = kiwoom_client.call_tr(token, 'ka10003', '/api/dostk/stkinfo', {'stk_cd': code})
    if res.get('return_code') not in (0, '0', None):
        logger.warning('ka10003(%s) 응답 오류 - return_code=%s return_msg=%s',
                        code, res.get('return_code'), res.get('return_msg'))
    try:
        pred_pre = float(res.get('pred_pre') or 0)
    except (TypeError, ValueError):
        pred_pre = 0.0
    return {
        'time': res.get('tm'),
        'price': _num(res.get('cur_prc')),
        'qty': _num(res.get('cntr_trde_qty')),
        'up': pred_pre > 0,
        'down': pred_pre < 0,
        'source': '키움증권 REST API',
    }


def fetch_execution_strength(token, code):
    """체결강도추이시간별요청(ka10046) - 진짜 체결강도(틱 기준, 키움이 직접 계산해서 줌).
    2026-08-05 공식 문서로 요청/응답 확정: body는 stk_cd 하나뿐이고, 응답
    cntr_str_tm(리스트, 최신이 맨 앞으로 추정 - 예시 응답의 시각이 163713 -> 163500 ->
    163016 순으로 내림차순)의 각 원소에 cntr_str(현재)/cntr_str_5min/cntr_str_20min/
    cntr_str_60min(전부 %, 문자열)이 들어있다. 장 시간 외에는 최근 틱이 없어 빈 리스트가
    정상 응답으로 옴(에러 아님) - 그럴 땐 None을 반환해 호출부가 기존 근사치로 폴백하게 한다.
    '_AL' 통합 코드가 빈 리스트를 주면 원래 code로 한 번 더 시도(장 시간 외 빈 응답과
    _AL 접미사 미지원을 구분 못 하지만, 둘 다 결국 None 처리라 결과는 동일하게 안전)."""
    res = kiwoom_client.call_tr(token, 'ka10046', '/api/dostk/mrkcond', {'stk_cd': _al_code(code)})
    rows = res.get('cntr_str_tm') or []
    if not rows:
        res = kiwoom_client.call_tr(token, 'ka10046', '/api/dostk/mrkcond', {'stk_cd': code})
        rows = res.get('cntr_str_tm') or []
    if res.get('return_code') not in (0, '0', None):
        logger.warning('ka10046(%s) 응답 오류 - return_code=%s return_msg=%s',
                        code, res.get('return_code'), res.get('return_msg'))
        return None
    if not rows:
        return None
    latest = rows[0]
    return {
        'value': _num(latest.get('cntr_str')),
        'value5min': _num(latest.get('cntr_str_5min')),
        'value20min': _num(latest.get('cntr_str_20min')),
        'value60min': _num(latest.get('cntr_str_60min')),
        'stexTp': latest.get('stex_tp'),  # 거래소구분 - _AL 접미사 통합 여부 확인용
    }


def _has_valid_depth(book):
    return any(_num(row.get('price')) > 0 for side in ('asks', 'bids')
               for row in (book.get(side) or []) if isinstance(row, dict))


def _market_phase(now=None):
    import market_clock
    now = now or market_clock.kst_now()
    if not market_clock.is_kr_trading_day(now) or now.hour >= 20:
        return 'closed'
    return 'preopen' if now.hour < 8 else 'open'


def _annotate_availability(book, phase):
    import market_clock
    available = _has_valid_depth(book)
    book['available'] = available
    book['session'] = phase
    book['checkedAt'] = market_clock.kst_now().isoformat(timespec='seconds')
    book['status'] = 'available' if available else phase if phase != 'open' else 'unavailable'
    if available:
        book['note'] = ''
    elif phase == 'preopen':
        book['note'] = '장전 · 호가 접수 전입니다. NXT 대상 종목 08:00 / KRX 08:30부터 접수합니다.'
    elif phase == 'closed':
        book['note'] = '호가 운영시간 외 · 공급자가 유효 호가를 제공하지 않습니다.'
    else:
        book['note'] = '운영시간 중 호가 미수신 · 공급자 재조회 중입니다.'
    return book


def fetch_order_book_full(code, kis_appkey=None, kis_appsecret=None, kiwoom_token=None):
    """KIS 호가/체결을 1차로 조회하고, 항목별로 키움에 폴백한다.

    호가와 체결은 독립 조회다. 예를 들어 KIS 호가만 성공하면 호가는 KIS를
    유지하고, 체결만 실패한 경우에만 해당 항목을 키움으로 재시도한다.
    체결강도(ka10046)는 KIS의 동일한 종목별 추이 API를 아직 연결하지 않았으므로,
    키움 자격증명이 있을 때만 보조지표로 조회한다.

    호가/체결/체결강도 세 조회는 서로 결과를 참조하지 않는 독립 호출이라
    ThreadPoolExecutor로 동시에 실행한다(2026-08-21 코드 감사 - 순차 실행 시
    캐시 미스마다(_ORDER_BOOK_TTL 만료) 지연이 그대로 누적됐음. 2초 간격으로
    폴링하는 위젯이라 체감 지연이 특히 컸다).
    """
    phase = _market_phase()

    def _fetch_book():
        primary = None
        if kis_appkey and kis_appsecret:
            try:
                primary = fetch_kis_order_book(kis_appkey, kis_appsecret, code)
                # 0원 필드가 존재한다는 이유만으로 정상 수신으로 보지 않는다.
                if _has_valid_depth(primary) or phase != 'open':
                    return primary
            except Exception:
                logger.warning('KIS 호가(%s) 조회 실패, 대체 공급자 재조회', code)
        if kiwoom_token:
            try:
                secondary = fetch_order_book(kiwoom_token, code)
                if _has_valid_depth(secondary) or primary is None:
                    return secondary
            except Exception:
                if primary is None:
                    raise
                logger.warning('대체 호가(%s) 조회 실패, 미수신 상태 유지', code)
        if primary is not None:
            return primary
        raise RuntimeError('사용 가능한 호가 공급자가 없습니다.')

    def _fetch_trade():
        if kis_appkey and kis_appsecret:
            try:
                return fetch_kis_trade(kis_appkey, kis_appsecret, code)
            except Exception as exc:
                logger.warning('KIS 체결(%s) 실패, 키움 폴백: %s', code, exc)
        if kiwoom_token:
            try:
                return fetch_trade(kiwoom_token, code)
            except Exception as exc:
                logger.warning('키움 체결(%s) 폴백 실패: %s', code, exc)
        return None

    def _fetch_strength():
        if not kiwoom_token:
            return None
        try:
            return fetch_execution_strength(kiwoom_token, code)
        except Exception as exc:
            logger.warning('키움 체결강도(%s) 보조 조회 실패: %s', code, exc)
            return None

    with ThreadPoolExecutor(max_workers=3) as pool:
        book_future = pool.submit(_fetch_book)
        trade_future = pool.submit(_fetch_trade)
        strength_future = pool.submit(_fetch_strength)
        data = book_future.result()  # 호가 실패는 원본과 동일하게 예외를 그대로 전파
        data['trade'] = trade_future.result()
        data['strength'] = strength_future.result()
    return _annotate_availability(data, phase)
