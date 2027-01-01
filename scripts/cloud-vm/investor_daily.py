# -*- coding: utf-8 -*-
"""종목별 투자자 일별 매매(키움 [0796] 종목별투자자 화면과 같은 구성) 1년치.

KIS 종목별 투자자매매동향(일별)(FHPTJ04160001, 통합)의 실제 순매수 금액·수량을 쓴다.
2027-01-01 DB(012030) 20일치를 키움 화면과 대조해 개인·외국인·기관·세부 투자자 금액이 모두 일치했다.
외국인은 '등록 외국인'이고 '비등록 외국인'이 키움의 내외국인이다.

KIS는 00:00~15:40에 이 조회를 막는다. 그래서 확정 행을 SQLite에 종목별로 남기고, 막힌 시간에는
저장분에 없는 최근 날짜만 키움 ka10059로 채운다(순매수만, KRX 기준). 결측은 0이 아니라 None이다.
"""
import json
import logging
import math
import threading
import time
from datetime import datetime, timedelta, timezone

import db_schema
import kis_client
import kiwoom_client

logger = logging.getLogger('investor_daily')

YEAR_DAYS = 252
PAGE_ROWS = 30          # KIS 1회 응답 행수
MAX_PAGES = 10
PAGE_THROTTLE_SEC = 0.15
KST = timezone(timedelta(hours=9))

# 키, KIS 순매수 수량·금액, 매수 수량·금액, 매도 수량·금액, 키움 ka10059 필드
INVESTORS = (
    ('ind', 'prsn_ntby_qty', 'prsn_ntby_tr_pbmn', 'prsn_shnu_vol', 'prsn_shnu_tr_pbmn', 'prsn_seln_vol', 'prsn_seln_tr_pbmn', 'ind_invsr'),
    ('foreign', 'frgn_reg_ntby_qty', 'frgn_reg_ntby_pbmn', 'frgn_reg_bidp_qty', 'frgn_reg_bidp_pbmn', 'frgn_reg_askp_qty', 'frgn_reg_askp_pbmn', 'frgnr_invsr'),
    ('inst', 'orgn_ntby_qty', 'orgn_ntby_tr_pbmn', 'orgn_shnu_vol', 'orgn_shnu_tr_pbmn', 'orgn_seln_vol', 'orgn_seln_tr_pbmn', 'orgn'),
    ('finance', 'scrt_ntby_qty', 'scrt_ntby_tr_pbmn', 'scrt_shnu_vol', 'scrt_shnu_tr_pbmn', 'scrt_seln_vol', 'scrt_seln_tr_pbmn', 'fnnc_invt'),
    ('insurance', 'insu_ntby_qty', 'insu_ntby_tr_pbmn', 'insu_shnu_vol', 'insu_shnu_tr_pbmn', 'insu_seln_vol', 'insu_seln_tr_pbmn', 'insrnc'),
    ('trust', 'ivtr_ntby_qty', 'ivtr_ntby_tr_pbmn', 'ivtr_shnu_vol', 'ivtr_shnu_tr_pbmn', 'ivtr_seln_vol', 'ivtr_seln_tr_pbmn', 'invtrt'),
    ('etc_finance', 'mrbn_ntby_qty', 'mrbn_ntby_tr_pbmn', 'mrbn_shnu_vol', 'mrbn_shnu_tr_pbmn', 'mrbn_seln_vol', 'mrbn_seln_tr_pbmn', 'etc_fnnc'),
    ('bank', 'bank_ntby_qty', 'bank_ntby_tr_pbmn', 'bank_shnu_vol', 'bank_shnu_tr_pbmn', 'bank_seln_vol', 'bank_seln_tr_pbmn', 'bank'),
    ('pension', 'fund_ntby_qty', 'fund_ntby_tr_pbmn', 'fund_shnu_vol', 'fund_shnu_tr_pbmn', 'fund_seln_vol', 'fund_seln_tr_pbmn', 'penfnd_etc'),
    ('private', 'pe_fund_ntby_vol', 'pe_fund_ntby_tr_pbmn', 'pe_fund_shnu_vol', 'pe_fund_shnu_tr_pbmn', 'pe_fund_seln_vol', 'pe_fund_seln_tr_pbmn', 'samo_fund'),
    ('nation', 'etc_orgt_ntby_vol', 'etc_orgt_ntby_tr_pbmn', 'etc_orgt_shnu_vol', 'etc_orgt_shnu_tr_pbmn', 'etc_orgt_seln_vol', 'etc_orgt_seln_tr_pbmn', 'natn'),
    ('etc_corp', 'etc_corp_ntby_vol', 'etc_corp_ntby_tr_pbmn', 'etc_corp_shnu_vol', 'etc_corp_shnu_tr_pbmn', 'etc_corp_seln_vol', 'etc_corp_seln_tr_pbmn', 'etc_corp'),
    ('etc_foreign', 'frgn_nreg_ntby_qty', 'frgn_nreg_ntby_pbmn', 'frgn_nreg_bidp_qty', 'frgn_nreg_bidp_pbmn', 'frgn_nreg_askp_qty', 'frgn_nreg_askp_pbmn', 'natfor'),
)
COLUMNS = [row[0] for row in INVESTORS]
# 투자자 한 칸의 값 순서(수량=주, 금액=백만원)
FIELDS = ['net_qty', 'net_amt', 'buy_qty', 'buy_amt', 'sell_qty', 'sell_amt']

_locks = [threading.Lock() for _ in range(16)]


def _num(value):
    try:
        number = float(str(value).replace(',', '').replace('+', '').strip())
    except (TypeError, ValueError):
        return None
    if not math.isfinite(number):
        return None
    return int(number) if number == int(number) else number


def _abs(value):
    number = _num(value)
    return abs(number) if number is not None else None


def _iso(dt):
    return '%s-%s-%s' % (dt[:4], dt[4:6], dt[6:8])


def kis_row(raw):
    dt = str(raw.get('stck_bsop_date') or '')
    if len(dt) != 8:
        return None
    return {
        'date': _iso(dt), 'close': _abs(raw.get('stck_clpr')), 'change': _num(raw.get('prdy_vrss')),
        'change_pct': _num(raw.get('prdy_ctrt')), 'volume': _abs(raw.get('acml_vol')),
        'v': [[_num(raw.get(field)) for field in spec[1:7]] for spec in INVESTORS],
    }


def kiwoom_rows(qty_rows, amt_rows, today, now_hhmm):
    """ka10059 수량·금액 응답을 날짜로 합친다. 순매수만 있고 매수·매도는 None.
    15:40 전의 오늘 개인 값은 집계 전이라 비운다(kiwoom_market._live_investor_row_from과 같은 기준)."""
    amounts = {r.get('dt'): r for r in amt_rows or []}
    out = []
    for raw in qty_rows or []:
        dt = str(raw.get('dt') or '')
        amt = amounts.get(dt)
        if len(dt) != 8 or not amt or not _num(raw.get('acc_trde_qty')):
            continue
        live = dt == today and now_hhmm < '1540'
        rate = _num(raw.get('flu_rt'))
        values = []
        for spec in INVESTORS:
            hide = live and spec[0] == 'ind'
            values.append([None if hide else _num(raw.get(spec[7])), None if hide else _num(amt.get(spec[7])), None, None, None, None])
        out.append({'date': _iso(dt), 'close': _abs(raw.get('cur_prc')), 'change': _num(raw.get('pred_pre')),
                    'change_pct': rate / 100 if rate is not None else None, 'volume': _abs(raw.get('acc_trde_qty')),
                    'v': values, 'provisional': True})
    return out


def _fetch_pages(appkey, appsecret, code, end_dt, want, rows):
    """end_dt부터 과거로 want행 이상이 될 때까지 rows(날짜→행)에 채운다. 더 받을 것이 없으면 True(상장일 도달)."""
    token = kis_client.get_token(appkey, appsecret)
    cursor = end_dt
    for page in range(MAX_PAGES):
        if page:
            time.sleep(PAGE_THROTTLE_SEC)
        _, raw_rows = kis_client.fetch_investor_trade_daily(token, appkey, appsecret, code, cursor, 'UN')
        parsed = [r for r in (kis_row(raw) for raw in raw_rows) if r]
        fresh = [r for r in parsed if r['date'] not in rows]
        rows.update((r['date'], r) for r in parsed)
        if not fresh:
            return True
        if len(rows) >= want:
            return False
        cursor = (datetime.strptime(min(r['date'] for r in parsed), '%Y-%m-%d') - timedelta(days=1)).strftime('%Y%m%d')
    return False


def merge_latest(cached, latest):
    """저장분에 최근 30일을 덮는다. 사이가 비었거나 겹치는 날의 종가가 달라졌으면(액면분할 등) 저장분을 버린다."""
    if not cached or not latest:
        return dict(latest)
    overlap = sorted(set(cached) & set(latest))
    if not overlap or any(cached[d]['close'] != latest[d]['close'] for d in overlap[:-1]):
        return dict(latest)
    merged = dict(cached)
    merged.update(latest)
    return merged


def _load(conn, code):
    row = conn.execute('SELECT rows_json, complete, updated_at FROM kis_investor_daily WHERE code=?', (code,)).fetchone()
    if not row:
        return {}, False, None
    return {r['date']: r for r in json.loads(row[0])}, bool(row[1]), row[2]


def _save(conn, code, rows, complete, updated_at):
    ordered = [rows[d] for d in sorted(rows, reverse=True)[:YEAR_DAYS]]
    conn.execute(
        'INSERT INTO kis_investor_daily (code, updated_at, complete, rows_json) VALUES (?, ?, ?, ?) '
        'ON CONFLICT(code) DO UPDATE SET updated_at=excluded.updated_at, complete=excluded.complete, rows_json=excluded.rows_json',
        (code, updated_at, int(complete), json.dumps(ordered, ensure_ascii=False, separators=(',', ':'))))
    conn.commit()


def fetch(code, days, appkey, appsecret, kiwoom_token, now=None):
    """최신일 우선 {rows, source, complete, ...}. kiwoom_token은 필요할 때만 부르는 무인자 함수."""
    now = now or datetime.now(KST)
    today = now.strftime('%Y%m%d')
    want = min(max(int(days), 1), YEAR_DAYS)
    with _locks[hash(code) % len(_locks)]:
        conn = db_schema.get_conn()
        try:
            cached, complete, updated_at = _load(conn, code)
            rows, source, error = dict(cached), 'kis-un', None
            if appkey and appsecret:
                latest = {}
                try:
                    ended = _fetch_pages(appkey, appsecret, code, today, 1, latest)
                    rows = merge_latest(cached, latest)
                    complete = (complete and len(rows) >= len(cached)) or ended
                    if len(rows) < want and not complete and latest:
                        before = (datetime.strptime(min(rows), '%Y-%m-%d') - timedelta(days=1)).strftime('%Y%m%d')
                        time.sleep(PAGE_THROTTLE_SEC)
                        complete = _fetch_pages(appkey, appsecret, code, before, want, rows)
                except Exception as e:  # 막힌 시간대·일시 오류. 받은 만큼은 쓴다
                    error = type(e).__name__
                    logger.warning('KIS 투자자 일별 실패(%s, %d행 보유): %s', code, len(rows), error)
                if latest:
                    updated_at = datetime.now(timezone.utc).isoformat()
                    _save(conn, code, rows, complete, updated_at)
                else:
                    source = 'kis-un-cache'
            else:
                error, source = 'NoKey', 'kis-un-cache'
        finally:
            conn.close()
    if error:
        extra = _kiwoom_recent(code, today, now.strftime('%H%M'), kiwoom_token)
        newest = max(rows) if rows else ''
        added = [r for r in extra if r['date'] > newest]
        if added:
            rows.update((r['date'], r) for r in added)
            source = 'kiwoom-krx' if not newest else source + '+kiwoom-krx'
    if not rows:
        raise RuntimeError('투자자 일별 자료 없음')
    ordered = [rows[d] for d in sorted(rows, reverse=True)[:want]]
    return {'code': code.upper(), 'columns': COLUMNS, 'fields': FIELDS, 'rows': ordered, 'source': source,
            'complete': complete or len(rows) >= want, 'collected_at': updated_at}


def _kiwoom_recent(code, today, now_hhmm, token_provider):
    try:
        token = token_provider()
        got = []
        for kind in ('2', '1'):   # 2=수량(주), 1=금액(백만원)
            res = kiwoom_client.call_tr(token, 'ka10059', '/api/dostk/stkinfo', {
                'stk_cd': code, 'dt': today, 'amt_qty_tp': kind, 'trde_tp': '0', 'unit_tp': '1'})
            got.append(res.get('stk_invsr_orgn') or [])
        return kiwoom_rows(got[0], got[1], today, now_hhmm)
    except Exception as e:
        logger.warning('키움 투자자 일별 보충 실패(%s): %s', code, type(e).__name__)
        return []
