# -*- coding: utf-8 -*-
"""DART 재무제표로 5년 실적 추세 + 최근 분기 YoY를 계산.
투자자수급 파이프라인(investor_flow.py)과 동일하게: 순수 계산 함수 + fetch_stock() 오케스트레이터.
검색기 검증은 공식 전체재무제표의 3개월 금액과 누적 금액을 구분하고 4분기는 연간-3분기누적으로 계산한다."""

import time
from datetime import datetime, timezone, date

import dart_client

THROTTLE_SEC = 0.25

# account_id는 회사마다 태그가 다를 수 있어(DART API의 알려진 특성) 화이트리스트를 우선
# 매칭하고, 못 찾으면 account_nm 정확 일치로 폴백한다.
REVENUE_IDS = ('ifrs-full_Revenue', 'ifrs-full_SalesRevenueNet')
OPERATING_INCOME_IDS = ('dart_OperatingIncomeLoss', 'ifrs-full_ProfitLossFromOperatingActivities')
NET_INCOME_IDS = ('ifrs-full_ProfitLoss',)
EQUITY_IDS = ('ifrs-full_Equity',)
LIABILITIES_IDS = ('ifrs-full_Liabilities',)
ASSETS_IDS = ('ifrs-full_Assets',)
PARENT_EQUITY_IDS = ('ifrs-full_EquityAttributableToOwnersOfParent',)
PARENT_NET_INCOME_IDS = ('ifrs-full_ProfitLossAttributableToOwnersOfParent',)
MINORITY_EQUITY_IDS = ('ifrs-full_NoncontrollingInterests',)
MINORITY_NET_INCOME_IDS = ('ifrs-full_ProfitLossAttributableToNoncontrollingInterests',)

QUARTER_LABEL = {'11013': '1분기', '11012': '반기', '11014': '3분기', '11011': '사업보고서(연간)'}


def to_num(v):
    if v is None or v == '':
        return None
    try:
        return float(str(v).replace(',', ''))
    except (TypeError, ValueError):
        return None


def pct_change(current, prior):
    if current is None or prior is None or prior == 0:
        return None
    return (current - prior) / abs(prior) * 100


def find_row(rows, account_ids, account_nm, sj_divs):
    for row in rows:
        if row.get('sj_div') in sj_divs and row.get('account_id') in account_ids:
            return row
    for row in rows:
        if row.get('sj_div') in sj_divs and row.get('account_nm') == account_nm:
            return row
    return None


def extract_amount(rows, account_ids, account_nm, sj_divs, amount_key):
    row = find_row(rows, account_ids, account_nm, sj_divs)
    if not row:
        return None
    return to_num(row.get(amount_key))


def owner_amount(rows, amount_key, total, equity=False):
    """지배기업 소유주 몫(순이익 또는 자본, 2026-12-31). 표준 항목이 없으면 이름으로 찾되 비지배지분과 더해
    전체(total)와 맞을 때만 쓴다. 비지배지분만 적혀 있으면 전체에서 뺀다. 비지배지분 구분이 아예 없는 재무제표는 전체가 곧 주주 몫이다. 확인할 수 없으면 None."""
    if rows and (rows[0].get('currency') or 'KRW') != 'KRW':
        return None  # 외화 재무제표는 원화 주가와 나눌 수 없다.
    if rows and rows[0].get('fs_div') == 'OFS':
        return total
    owner_ids, minority_ids, divs = ((PARENT_EQUITY_IDS, MINORITY_EQUITY_IDS, ('BS',)) if equity
                                     else (PARENT_NET_INCOME_IDS, MINORITY_NET_INCOME_IDS, ('IS', 'CIS')))
    for row in rows:
        if row.get('sj_div') in divs and row.get('account_id') in owner_ids and to_num(row.get(amount_key)) is not None:
            return to_num(row.get(amount_key))
    owners, minorities, exact, split = [], [], set(), False
    for row in rows:
        name, account = (row.get('account_nm') or '').replace(' ', ''), row.get('account_id') or ''
        if row.get('sj_div') not in divs:
            continue
        minority = account in minority_ids or '비지배' in name
        if (not minority and '지배' not in name) or '부채' in name:
            continue
        split = True
        if any(word in name for word in ('포괄', '주당', '계속영업', '중단영업')) or 'Comprehensive' in account:
            continue
        value = to_num(row.get(amount_key))
        if value is not None:
            (minorities if minority else owners).append(value)
            if account in minority_ids or (equity and name == '비지배지분'):
                exact.add(value)
    if not split:
        return total
    if total is None:
        return None
    for owner in owners:
        if any(abs(owner + minority - total) <= max(abs(total) * 0.001, 2) for minority in minorities):
            return owner
    return total - exact.pop() if not owners and len(exact) == 1 else None


def call_fnltt_any(api_key, corp_code, year, reprt_code):
    """연결재무제표(CFS) 우선, 없으면 별도재무제표(OFS)로 재시도(자회사 없는 회사는 CFS 미제공)."""
    rows = dart_client.call_fnltt(api_key, corp_code, year, reprt_code, 'CFS')
    if rows:
        return [dict(r, fs_div='CFS') for r in rows]
    time.sleep(THROTTLE_SEC)
    return [dict(r, fs_div='OFS') for r in dart_client.call_fnltt(api_key, corp_code, year, reprt_code, 'OFS')]


def fetch_annual_series(api_key, corp_code, current_year=None):
    """최근 5개 회계연도 매출/영업이익/순이익/ROE/부채비율. bsns_year를 2번(latest_fy, latest_fy-2)
    호출하면 각 응답의 thstrm/frmtrm/bfefrmtrm(당기/전기/전전기)가 겹쳐서 5개 연도를 커버한다."""
    latest_fy = (current_year or datetime.now().year) - 1
    query_years = [latest_fy, latest_fy - 2]

    years = {}
    for i, y in enumerate(query_years):
        if i > 0:
            time.sleep(THROTTLE_SEC)
        rows = call_fnltt_any(api_key, corp_code, y, '11011')
        if not rows:
            continue
        for offset, amount_key in ((0, 'thstrm_amount'), (1, 'frmtrm_amount'), (2, 'bfefrmtrm_amount')):
            yr = y - offset
            if yr in years:
                continue  # 겹치는 연도는 먼저 얻은 값을 유지(두 호출 결과가 다를 이유는 없지만 방어적으로)
            revenue = extract_amount(rows, REVENUE_IDS, '매출액', ('IS', 'CIS'), amount_key)
            operating_income = extract_amount(rows, OPERATING_INCOME_IDS, '영업이익', ('IS', 'CIS'), amount_key)
            net_income = extract_amount(rows, NET_INCOME_IDS, '당기순이익', ('IS', 'CIS'), amount_key)
            equity = extract_amount(rows, EQUITY_IDS, '자본총계', ('BS',), amount_key)
            liabilities = extract_amount(rows, LIABILITIES_IDS, '부채총계', ('BS',), amount_key)
            assets = extract_amount(rows, ASSETS_IDS, '자산총계', ('BS',), amount_key)
            years[yr] = {
                'year': yr,
                # EPS·PER·PBR은 지배주주 몫으로 계산한다(per_share). 화면의 순이익·ROE는 기존대로 전체 기준이다.
                'parent_net_income': owner_amount(rows, amount_key, net_income),
                'parent_equity': owner_amount(rows, amount_key, equity, equity=True),
                'rcept_no': (find_row(rows, OPERATING_INCOME_IDS, '영업이익', ('IS', 'CIS')) or {}).get('rcept_no') if offset == 0 else None,
                'fs_div': (rows[0].get('fs_div') if rows else None),
                'revenue': revenue,
                'operating_income': operating_income,
                'net_income': net_income,
                'roe_pct': (net_income / equity * 100) if (net_income is not None and equity) else None,
                'roa_pct': (net_income / assets * 100) if (net_income is not None and assets) else None,
                'debt_ratio_pct': (liabilities / equity * 100) if (liabilities is not None and equity) else None,
            }

    if not years:
        return None

    ordered = [years[y] for y in sorted(years.keys())]
    for i in range(1, len(ordered)):
        ordered[i]['revenue_yoy_pct'] = pct_change(ordered[i]['revenue'], ordered[i - 1]['revenue'])
        ordered[i]['operating_income_yoy_pct'] = pct_change(ordered[i]['operating_income'], ordered[i - 1]['operating_income'])
        ordered[i]['net_income_yoy_pct'] = pct_change(ordered[i]['net_income'], ordered[i - 1]['net_income'])

    first, last = ordered[0], ordered[-1]
    span_years = last['year'] - first['year']

    def cagr(first_v, last_v):
        if first_v is None or last_v is None or span_years <= 0 or first_v <= 0 or last_v <= 0:
            return None
        return ((last_v / first_v) ** (1.0 / span_years) - 1) * 100

    return {
        'years': ordered,
        'revenue_cagr_pct': cagr(first['revenue'], last['revenue']),
        'operating_income_cagr_pct': cagr(first['operating_income'], last['operating_income']),
        'net_income_cagr_pct': cagr(first['net_income'], last['net_income']),
        'latest_roe_pct': last['roe_pct'],
        'latest_roa_pct': last['roa_pct'],
        'latest_debt_ratio_pct': last['debt_ratio_pct'],
    }


def rcept_dt_from_no(rcept_no):
    """DART 접수번호 앞 8자리는 접수일(YYYYMMDD)."""
    r = str(rcept_no or '')
    return r[:8] if len(r) >= 8 and r[:8].isdigit() else None


def adjusted_share_count(share_rows):
    """stockTotqySttus 행에서 (발행주식총수 - 자기주식수)를 구한다. '합계' 행이 있으면 그것을,
    없으면 보통주+우선주 행을 더한다. 필요한 값이 하나라도 없거나 결과가 0 이하면 None."""
    def pick(rows):
        issued = treasury = 0
        for r in rows:
            i, t = to_num(r.get('istc_totqy')), to_num(r.get('tesstk_co'))
            if i is None:
                return None
            issued += i
            treasury += t or 0
        return issued - treasury if rows and issued - treasury > 0 else None
    total = [r for r in share_rows if (r.get('se') or '').strip() in ('합계', '합 계')]
    if total:
        return pick(total[:1])
    kinds = [r for r in share_rows if any(k in (r.get('se') or '') for k in ('보통주', '우선주'))]
    return pick(kinds)


def common_issued(share_rows):
    row = next((r for r in share_rows if any(k in (r.get('se') or '') for k in ('보통주', '의결권 있는'))), None)
    return to_num(row.get('istc_totqy')) if row else None


def report_shares(api_key, corp_code, year, reprt_code):
    """(주식 수 현황 행, 유통 기준 주식 수, 기준 보고서). 1·3분기 보고서는 이 표를 생략할 수 있어 직전 반기·사업보고서로 보완한다."""
    tries = [(year, reprt_code)]
    if reprt_code == '11014':
        tries.append((year, '11012'))
    if reprt_code != '11011':
        tries.append((year - 1, '11011'))
    for bsns_year, code in tries:
        time.sleep(THROTTLE_SEC)
        rows = dart_client.call_stock_totqy(api_key, corp_code, bsns_year, code)
        shares = adjusted_share_count(rows)
        if shares:
            return rows, shares, {'year': bsns_year, 'reprt_code': code}
    return [], None, None


def per_share(entry, listed=None):
    """화면 전체가 함께 쓰는 주당 지표 기준(2026-12-31): 지배주주 순이익·자본 ÷ (보통주+우선주 - 자기주식).

    listed(지금 보통주 상장주식 수)가 보고서의 보통주 수와 2% 넘게 다르면 맞춘다. 크게 다르면 액면분할·병합으로 보고 같은 비율로,
    조금 늘었으면 새로 발행한 수만큼 더한다. 조금 준 것은 이미 빠져 있는 자기주식의 소각이라 그대로 둔다.
    보고서에 주식 수가 없으면 상장주식 수를 쓴다. 근거가 없는 값은 None으로 둔다."""
    quarter = (entry or {}).get('latest_quarter') or {}
    years = ((entry or {}).get('annual') or {}).get('years') or []
    detail = quarter.get('bps_detail') or {}
    shares, common = detail.get('shares'), detail.get('common_issued')
    if not shares:
        shares = listed
    elif listed and common:
        ratio = listed / common
        if ratio > 1.5 or ratio < 0.6:
            shares = shares * ratio
        elif ratio > 1.02:
            shares += listed - common
    if not shares:
        return None
    net = years[-1].get('parent_net_income') if years else None
    equity = detail.get('parent_equity')
    return {'shares': shares, 'eps': net / shares if net is not None else None, 'eps_year': years[-1].get('year') if years else None,
            'bps': equity / shares if equity is not None else None, 'bps_year': quarter.get('year'),
            'bps_label': quarter.get('label'), 'bps_reprt_code': quarter.get('reprt_code')}


def compute_bps(api_key, corp_code, bs_rows, year, reprt_code):
    """BPS = 지배기업 소유주지분 / (발행주식총수 - 자기주식수). 같은 보고서(year·reprt_code)의
    재무상태표와 주식총수 현황(없으면 직전 반기·사업보고서)을 쓴다. 근거가 부족하면 값을 만들지 않고 reason을 남긴다."""
    if bs_rows and bs_rows[0].get('fs_div') == 'OFS':
        # 별도재무제표엔 지배/비지배 구분이 없어 자본총계가 곧 주주지분이다.
        equity = extract_amount(bs_rows, EQUITY_IDS, '자본총계', ('BS',), 'thstrm_amount')
    else:
        equity = extract_amount(bs_rows, PARENT_EQUITY_IDS, '지배기업 소유주지분', ('BS',), 'thstrm_amount')
    if equity is None and not (bs_rows and bs_rows[0].get('fs_div') == 'OFS'):
        equity = extract_amount(bs_rows, PARENT_EQUITY_IDS, '지배기업의 소유주에게 귀속되는 자본', ('BS',), 'thstrm_amount')
    if equity is None:
        equity = owner_amount(bs_rows, 'thstrm_amount', extract_amount(bs_rows, EQUITY_IDS, '자본총계', ('BS',), 'thstrm_amount'), equity=True)
    if equity is None:
        return {'bps': None, 'reason': 'PARENT_EQUITY_MISSING'}
    try:
        share_rows, shares, basis = report_shares(api_key, corp_code, year, reprt_code)
    except dart_client.DartRateLimitError:
        raise
    except Exception:
        return {'bps': None, 'reason': 'SHARES_LOOKUP_FAILED'}
    if not shares:
        # 1·3분기 보고서는 주식의 총수를 생략할 수 있다. 자본은 남겨 상장주식 수로 PBR을 계산할 수 있게 한다.
        return {'bps': None, 'reason': 'SHARES_MISSING', 'parent_equity': equity}
    return {'bps': equity / shares, 'parent_equity': equity, 'shares': shares, 'common_issued': common_issued(share_rows), 'shares_report': basis,
            'basis': 'parent_equity/(issued-treasury)', 'year': year, 'reprt_code': reprt_code}


def build_current_year_ytd(rows, year, reprt_code):
    """현재 연도 1분기부터 공시된 마지막 분기까지의 확정 누적 손익.

    DART 분기 손익계산서의 thstrm_amount는 단독 3개월,
    thstrm_add_amount는 연초부터 누적액이다. Q1은 둘이 같으므로
    thstrm_amount를 사용한다. Q2/Q3 누적 누락 시 단독분기를
    연간 금액처럼 오표시하거나 추정하지 않는다.
    """
    periods = {'11013': 1, '11012': 2, '11014': 3}
    if reprt_code not in periods:
        return None
    current_key = 'thstrm_amount' if reprt_code == '11013' else 'thstrm_add_amount'
    prior_key = 'frmtrm_q_amount' if reprt_code == '11013' else 'frmtrm_add_amount'
    values = {}
    for key, ids, name in (
        ('revenue', REVENUE_IDS, '매출액'),
        ('operating_income', OPERATING_INCOME_IDS, '영업이익'),
        ('net_income', NET_INCOME_IDS, '당기순이익'),
    ):
        row = find_row(rows, ids, name, ('IS', 'CIS'))
        current = to_num(row.get(current_key)) if row else None
        prior = to_num(row.get(prior_key)) if row else None
        values[key] = current
        values[key + '_yoy_pct'] = pct_change(current, prior)
    if all(values[key] is None for key in ('revenue', 'operating_income', 'net_income')):
        return None
    return dict(
        year=year,
        through_quarter=periods[reprt_code],
        amount_basis='dart_ytd_reported',
        revenue=values['revenue'],
        operating_income=values['operating_income'],
        net_income=values['net_income'],
        revenue_yoy_pct=values['revenue_yoy_pct'],
        operating_income_yoy_pct=values['operating_income_yoy_pct'],
        net_income_yoy_pct=values['net_income_yoy_pct'],
    )


def fetch_latest_quarter(api_key, corp_code, current_year=None):
    """가장 최근에 공시됐을 보고서를 최신 것부터 순서대로 시도해 매출/영업이익/순이익 + YoY를 뽑는다.
    분기 보고서는 frmtrm_q_amount(전년 동기 3개월)를, 사업보고서는 frmtrm_amount(전기)를 비교값으로 쓴다."""
    y = current_year or datetime.now().year
    candidates = [
        (y, '11014'), (y, '11012'), (y, '11013'),
        (y - 1, '11011'), (y - 1, '11014'), (y - 1, '11012'), (y - 1, '11013'),
    ]
    for i, (yr, reprt_code) in enumerate(candidates):
        if i > 0:
            time.sleep(THROTTLE_SEC)
        rows = call_fnltt_any(api_key, corp_code, yr, reprt_code)
        if not rows:
            continue
        # Financial firms may report operating/net income without a standard sales row.
        # The absence of sales must not discard the entire filed quarter.
        evidence = [find_row(rows, ids, name, ('IS', 'CIS')) for ids, name in (
            (REVENUE_IDS, '매출액'), (OPERATING_INCOME_IDS, '영업이익'), (NET_INCOME_IDS, '당기순이익'))]
        row = next((r for r in evidence if r and any(
            to_num(r.get(k)) is not None for k in ('thstrm_amount', 'thstrm_add_amount'))), None)
        if row is None:
            continue
        prior_key = 'frmtrm_q_amount' if reprt_code != '11011' else 'frmtrm_amount'

        def metric(ids, nm):
            r = find_row(rows, ids, nm, ('IS', 'CIS'))
            if not r:
                return None, None
            return to_num(r.get('thstrm_amount')), to_num(r.get(prior_key))

        revenue, revenue_prior = metric(REVENUE_IDS, '매출액')
        op, op_prior = metric(OPERATING_INCOME_IDS, '영업이익')
        net, net_prior = metric(NET_INCOME_IDS, '당기순이익')

        bps_info = compute_bps(api_key, corp_code, rows, yr, reprt_code)
        rcept_no = row.get('rcept_no')
        return {
            'year': yr,
            'reprt_code': reprt_code,
            'rcept_no': rcept_no,
            'rcept_dt': rcept_dt_from_no(rcept_no),
            'bps': bps_info.get('bps'),
            'bps_detail': bps_info,
            'fs_div': row.get('fs_div'),
            'amount_basis': 'annual' if reprt_code == '11011' else 'standalone_3m',
            'label': QUARTER_LABEL.get(reprt_code, reprt_code),
            'period_label': row.get('thstrm_nm'),
            'revenue': revenue,
            'operating_income': op,
            'net_income': net,
            'revenue_yoy_pct': pct_change(revenue, revenue_prior),
            'operating_income_yoy_pct': pct_change(op, op_prior),
            'net_income_yoy_pct': pct_change(net, net_prior),
            # 2026-11-20: 실적 개선 판정(earn_signal)이 적자 기간에도 대칭 변화를 정확히 계산하도록 전년 같은 기간 원값을 보존한다.
            'operating_income_prior': op_prior,
            # 기존 최근 분기(단독 3개월)와 별개로 올해 누적 실적을 함께 보존한다.
            # 전년 사업보고서 등 다른 연도/연간 자료를 올해로 오인하지 않는다.
            'ytd': build_current_year_ytd(rows, yr, reprt_code) if yr == y else None,
        }
    return None


DIVIDEND_REPRT_CODE = '11011'


def find_dividend_row(rows, label):
    """Find a major dividend row while tolerating DART's label variants."""
    candidates = [row for row in rows if label in (row.get('se') or '')]
    if not candidates:
        return None
    common = [row for row in candidates if '보통주' in (row.get('stock_knd') or '')]
    return common[0] if common else candidates[0]


def dividend_series(row):
    if not row:
        return [None, None, None]
    return [to_num(row.get(key)) for key in ('thstrm', 'frmtrm', 'lwfr')]


def fetch_dividend_history(api_key, corp_code, current_year=None):
    """Fetch the latest DART annual report's three-year dividend indicators.

    DART's alotMatter response exposes the current, prior and two-years-prior
    values in one report, so one successful annual request is enough for the
    three-year continuity test.
    """
    latest_fy = (current_year or datetime.now().year) - 1
    for offset in range(3):
        year = latest_fy - offset
        rows = dart_client.call_alot_matter(api_key, corp_code, year, DIVIDEND_REPRT_CODE)
        if not rows:
            if offset < 2:
                time.sleep(THROTTLE_SEC)
            continue

        yield_row = find_dividend_row(rows, '현금배당수익률')
        payout_row = find_dividend_row(rows, '현금배당성향')
        dps_row = find_dividend_row(rows, '주당 현금배당금')
        if not (yield_row or payout_row or dps_row):
            if offset < 2:
                time.sleep(THROTTLE_SEC)
            continue

        years = [year, year - 1, year - 2]
        yield_values = dividend_series(yield_row)
        payout_values = dividend_series(payout_row)
        dps_values = dividend_series(dps_row)
        return {
            'source': 'DART alotMatter',
            'reportYear': year,
            'years': [
                {
                    'year': item_year,
                    'dividendYieldPct': yield_values[index],
                    'payoutRatioPct': payout_values[index],
                    'cashDividendPerShare': dps_values[index],
                }
                for index, item_year in enumerate(years)
            ],
        }
    return None


OPERATING_CASH_IDS = ('ifrs-full_CashFlowsFromUsedInOperatingActivities',)
OPERATING_CASH_NAMES = ('영업활동현금흐름', '영업활동 현금흐름', '영업활동으로 인한 현금흐름', '영업활동으로인한현금흐름', '영업활동순현금흐름')
CAPEX_IDS = ('ifrs-full_PurchaseOfPropertyPlantAndEquipmentClassifiedAsInvestingActivities',)
CAPEX_NAMES = ('유형자산의 취득', '유형자산의취득', '유형자산 취득', '유형자산의 증가')


def cash_values(rows, amount_key):
    """현금흐름표 한 기간의 영업현금흐름·설비투자. 설비투자는 회사마다 부호가 달라 절댓값(쓴 돈)으로 맞춘다."""
    def pick(ids, names):
        for name in names:
            value = extract_amount(rows, ids, name, ('CF',), amount_key)
            if value is not None:
                return value
        return None
    operating, capex = pick(OPERATING_CASH_IDS, OPERATING_CASH_NAMES), pick(CAPEX_IDS, CAPEX_NAMES)
    capex = abs(capex) if capex is not None else None
    return {'operating': operating, 'capex': capex,
            'free': operating - capex if operating is not None and capex is not None else None}


def fetch_cashflow(api_key, corp_code, today=None):
    """최근 5개 결산과 올해 누적 현금흐름(종목분석 기업정보 탭, 열 때만 조회).

    분기보고서의 현금흐름표는 손익계산서와 달리 thstrm_amount가 연초부터의 누적액이다(중간재무보고 기준).
    """
    today = today or date.today()
    latest_fy = today.year - 1
    years = {}
    for base in (latest_fy, latest_fy - 2):
        rows = call_fnltt_any(api_key, corp_code, base, '11011')
        time.sleep(THROTTLE_SEC)
        for offset, key in enumerate(('thstrm_amount', 'frmtrm_amount', 'bfefrmtrm_amount')):
            values = cash_values(rows, key)
            if base - offset not in years and values['operating'] is not None:
                years[base - offset] = dict(values, year=base - offset)
    ytd = None
    filing = latest_periodic_filing(dart_client.call_periodic_reports(api_key, corp_code, today))
    quarter = {'11013': 1, '11012': 2, '11014': 3}.get((filing or {}).get('reprt_code'))
    if quarter and filing['year'] > max(years or [0]):
        values = cash_values(call_fnltt_any(api_key, corp_code, filing['year'], filing['reprt_code']), 'thstrm_amount')
        if values['operating'] is not None:
            ytd = dict(values, year=filing['year'], through_quarter=quarter)
    return {'years': [years[y] for y in sorted(years)], 'ytd': ytd}


def fetch_stock(api_key, corp_code, include_screening=True):
    annual = fetch_annual_series(api_key, corp_code)
    time.sleep(THROTTLE_SEC)
    latest_quarter = fetch_latest_quarter(api_key, corp_code)
    time.sleep(THROTTLE_SEC)
    dividend = fetch_dividend_history(api_key, corp_code)
    if annual is None and latest_quarter is None:
        return None
    result = {'annual': annual, 'latest_quarter': latest_quarter, 'dividend': dividend,
              'quarter_schema_version': 2}
    filing = None
    try:
        time.sleep(THROTTLE_SEC)
        filing = latest_periodic_filing(dart_client.call_periodic_reports(api_key, corp_code, datetime.now(timezone.utc).date()))
        result['disclosure'] = make_disclosure(filing, latest_quarter)
    except dart_client.DartRateLimitError:
        raise
    except Exception:
        # 공시 목록 조회 실패는 재무 수집을 막지 않는다. disclosure가 없으면 다음 점검 때 다시 확인한다.
        pass
    if not include_screening:
        return result
    try:
        result['screening'] = fetch_screening(api_key, corp_code, annual, latest_quarter)
    except Exception:
        # 기존 재무 표시/배치는 보존하되 검증 실패를 통과로 만들지 않는다.
        result['screening'] = {'version': 1, 'error': 'LATEST_DISCLOSURE_UNVERIFIED', 'checked_at': datetime.now(timezone.utc).isoformat()}
    return result


def make_disclosure(filing, quarter, now=None):
    """수집 시점에 확인한 최신 정기공시와 재무 데이터의 일치 여부. status:
    ok(같은 접수번호) / pending(공시가 더 새로움: 재수집 필요) / unverified(공시목록 없음)."""
    now = (now or datetime.now(timezone.utc)).isoformat()
    status = 'unverified'
    if filing and quarter:
        status = 'ok' if quarter.get('rcept_no') == filing.get('rcept_no') else 'pending'
    return {'filing': filing, 'status': status, 'checked_at': now, 'collected_at': now}


def disclosure_check(entry, filing, now=None):
    """기존 캐시 항목이 최신 공시를 반영하는지: 'refetch'(접수번호가 달라짐) / 'keep'(그대로).
    실제 재무제표에 반영한 latest_quarter.rcept_no와 비교한다.
    disclosure.filing은 발견만 된 공시일 수 있으므로 그 값과 비교하면
    DART 재무 원문이 늦게 제공되는 동안 영구히 갱신이 빠질 수 있다."""
    if not filing or not filing.get('rcept_no'):
        return 'keep'
    seen = ((entry or {}).get('latest_quarter') or {}).get('rcept_no')
    return 'keep' if seen == filing['rcept_no'] else 'refetch'


SCREENING_VERSION = 1


def expected_period(as_of):
    """12월 결산 정기보고서의 보수적 제출기한 기준. 비12월 결산은 검증 제외."""
    y = as_of.year
    if as_of >= date(y, 11, 15): return (y, '11014')
    if as_of >= date(y, 8, 15): return (y, '11012')
    if as_of >= date(y, 5, 16): return (y, '11013')
    if as_of >= date(y, 4, 1): return (y-1, '11011')
    return (y-1, '11014')


def latest_periodic_filing(reports):
    import re
    found = []
    for r in reports:
        name = r.get('report_nm') or ''
        match = re.search(r'\((20\d{2})\.(\d{2})\)', name)
        if not match or not any(k in name for k in ('사업보고서', '반기보고서', '분기보고서')):
            continue
        year, month = map(int, match.groups())
        code = {12: '11011', 3: '11013', 6: '11012', 9: '11014'}.get(month)
        found.append({'year': year, 'month': month, 'reprt_code': code,
                      'rcept_no': r.get('rcept_no'), 'rcept_dt': r.get('rcept_dt')})
    return max(found, key=lambda r: (r['year'], r['month'], r.get('rcept_dt') or '', r.get('rcept_no') or '')) if found else None


def fetch_screening(api_key, corp_code, annual, quarter, as_of=None):
    as_of = as_of or datetime.now(timezone.utc).date()
    filing = latest_periodic_filing(dart_client.call_periodic_reports(api_key, corp_code, as_of))
    result = {'version': SCREENING_VERSION, 'checked_at': datetime.now(timezone.utc).isoformat(), 'filing': filing}
    if not filing or not filing['reprt_code']:
        return dict(result, error='LATEST_DISCLOSURE_UNVERIFIED')
    if not quarter or (quarter['year'], quarter['reprt_code']) != (filing['year'], filing['reprt_code']) or quarter.get('rcept_no') != filing.get('rcept_no'):
        return dict(result, error='LATEST_DISCLOSURE_PENDING')
    if filing['reprt_code'] != '11011':
        # fnlttSinglAcntAll IS/CIS thstrm_amount is explicitly 3 months; add_amount is cumulative.
        standalone = {'operating_income': quarter.get('operating_income'), 'net_income': quarter.get('net_income'),
                      'basis': 'dart_thstrm_amount_3m', 'year': quarter['year'], 'reprt_code': quarter['reprt_code']}
    else:
        fs = quarter.get('fs_div')
        if fs not in ('CFS', 'OFS'):
            return dict(result, error='STATEMENT_BASIS_MISSING')
        rows = dart_client.call_fnltt(api_key, corp_code, filing['year'], '11014', fs)
        standalone = {'basis': 'annual_minus_q3_ytd_same_fs', 'year': filing['year'], 'reprt_code': '11011', 'fs_div': fs}
        for key, ids, name in [('operating_income', OPERATING_INCOME_IDS, '영업이익'), ('net_income', NET_INCOME_IDS, '당기순이익')]:
            ytd = extract_amount(rows, ids, name, ('IS', 'CIS'), 'thstrm_add_amount')
            value = quarter.get(key)
            standalone[key] = value-ytd if value is not None and ytd is not None else None
    result['standalone'] = standalone
    return result


def screening_cache_fresh(entry, checked_at=None, now=None, max_days=7):
    now = now or datetime.now(timezone.utc)
    proof = (entry or {}).get('screening') or {}
    try:
        stamp = datetime.fromisoformat(proof.get('checked_at') or checked_at or '')
        if stamp.tzinfo is None: return False
        age = (now-stamp).total_seconds()/86400
        filing = proof.get('filing') or {}
        order = {'11013': 1, '11012': 2, '11014': 3, '11011': 4}
        expected = expected_period(now.date())
        return (proof.get('version') == SCREENING_VERSION and not proof.get('error') and 0 <= age <= max_days
                and (int(filing.get('year',0)), order.get(filing.get('reprt_code'),0)) >= (expected[0], order[expected[1]]))
    except (TypeError, ValueError):
        return False

