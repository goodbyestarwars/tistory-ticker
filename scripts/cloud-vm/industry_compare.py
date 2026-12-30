# -*- coding: utf-8 -*-
"""종목분석 "같은 업종 비교" - 이미 모아 둔 재무 캐시와 일봉 종가만으로 업종 안의 위치를 계산한다 (2026-12-27).

외부 호출은 없다. PER은 최근 결산 지배주주 순이익, PBR은 최근 분기 지배주주 자본을
투자지표와 같은 주식 수(fundamentals.per_share)로 나눠 쓰고, 영업이익률·증가율은 올해 누적 실적을
쓴다. 누적 분기가 다른 회사(결산월이 다르거나 아직 보고서를 내지 않은 회사)는 그 항목 비교에서 뺀다. 적자 PER과
빠진 값은 0으로 채우지 않는다. 업종은 화면에 보이는 "세부 섹터"와 같은 분류다.
"""

from datetime import date, timedelta
from statistics import median

import fundamentals
import industry_classification

MIN_PEERS = 4            # 자기 자신 포함. 이보다 적으면 한 단계 넓은 업종으로 비교한다.
TABLE_ROWS = 10
STALE_PRICE_DAYS = 10    # 거래정지 종목의 오래된 종가는 쓰지 않는다.
# (키, 이름, 낮을수록 앞순위인가)
METRICS = (('per', 'PER', True), ('pbr', 'PBR', True), ('margin', '영업이익률', False),
           ('revenueGrowth', '매출 증가율', False), ('profitGrowth', '영업이익 증가율', False))


def _broad(info):
    return ((info or {}).get('tossIndustry') or {}).get('sector') or (info or {}).get('sector')


def peer_group(code, mapping):
    """(업종 이름, 종목코드 목록). 우선주(끝자리 0이 아닌 코드)는 보통주와 실적이 같아 뺀다."""
    info = mapping.get(code)
    if not info:
        return None, []
    for pick in (industry_classification.label, _broad):
        name = pick(info)
        codes = [c for c, row in mapping.items() if name and pick(row) == name and (c.endswith('0') or c == code)]
        if len(codes) >= MIN_PEERS:
            return name, codes
    return name, codes


def period_of(entry):
    """실적 증가율·이익률의 기준 기간: (연도, 마지막 분기). 올해 누적이 없으면 최근 결산(4분기까지)."""
    ytd = ((entry or {}).get('latest_quarter') or {}).get('ytd')
    if ytd and ytd.get('through_quarter'):
        return (ytd.get('year'), ytd['through_quarter']), ytd
    years = ((entry or {}).get('annual') or {}).get('years') or []
    return ((years[-1].get('year'), 4), years[-1]) if years else (None, None)


def company_metrics(entry, close, period, listed=None):
    """종목 하나의 지표. 계산할 수 없는 값은 None, 적자 PER은 loss=True로 구분한다.
    PER·PBR은 투자지표와 같은 주당 값(fundamentals.per_share)으로, 시가총액은 보통주 상장주식 수로 계산한다."""
    years = ((entry or {}).get('annual') or {}).get('years') or []
    detail = ((entry or {}).get('latest_quarter') or {}).get('bps_detail') or {}
    basis = fundamentals.per_share(entry, listed) or {}
    common = listed or detail.get('common_issued') or basis.get('shares')
    cap = close * common if close and common else None
    eps, bps = basis.get('eps'), basis.get('bps')
    net = years[-1].get('parent_net_income') if years else None
    out = {'marketCap': cap, 'per': None, 'pbr': None, 'margin': None, 'revenueGrowth': None, 'profitGrowth': None,
           'loss': net is not None and net <= 0}
    if close and eps and eps > 0:
        out['per'] = close / eps
    if close and bps and bps > 0:
        out['pbr'] = close / bps
    own, values = period_of(entry)
    if own and own == period:
        revenue, profit = values.get('revenue'), values.get('operating_income')
        if revenue and revenue > 0 and profit is not None:
            out['margin'] = profit / revenue * 100
        out['revenueGrowth'] = values.get('revenue_yoy_pct')
        growth = values.get('operating_income_yoy_pct')
        if profit is not None and profit <= 0:
            out['profitLoss'] = True  # 적자 폭의 증감률은 이익 증가율로 읽히지 않게 뺀다.
        elif growth is not None and growth > 100 and years and (years[-1].get('operating_income') or 0) < 0:
            out['turnaround'] = True  # 적자였던 해와 비교한 증가율은 크기에 뜻이 없다.
        else:
            out['profitGrowth'] = growth
    return out


def summarize(code, metrics):
    rows = []
    for key, label, low_first in METRICS:
        values = [(c, m[key]) for c, m in metrics.items() if m.get(key) is not None]
        own = metrics.get(code, {}).get(key)
        ordered = sorted((v for _, v in values), reverse=not low_first)
        rows.append({'key': key, 'label': label, 'lowFirst': low_first, 'value': own, 'count': len(values),
                     'median': median(ordered) if len(ordered) >= 3 else None,
                     'rank': ordered.index(own) + 1 if own is not None and len(ordered) >= 3 else None})
    return rows


def latest_closes(conn, codes):
    """일봉 저장소의 종목별 마지막 종가. 업종에서 가장 최근 날짜보다 오래 멈춘 종목은 뺀다."""
    out = {}
    for start in range(0, len(codes), 400):
        chunk = codes[start:start + 400]
        marks = ','.join('?' * len(chunk))
        for code, day, close in conn.execute(
                'SELECT p.code, p.date, p.close FROM daily_prices p JOIN (SELECT code, MAX(date) AS d FROM daily_prices '
                'WHERE code IN (%s) AND close IS NOT NULL GROUP BY code) m ON p.code = m.code AND p.date = m.d' % marks, chunk):
            digits = str(day).replace('-', '')
            if close and close > 0 and len(digits) == 8:
                out[code] = (date(int(digits[:4]), int(digits[4:6]), int(digits[6:])), float(close))
    if not out:
        return {}, None
    last = max(day for day, _ in out.values())
    return {c: v for c, (day, v) in out.items() if day >= last - timedelta(days=STALE_PRICE_DAYS)}, last.isoformat()


def build(code, fundamentals_data, closes_loader, mapping=None, listed=None):
    mapping = mapping if mapping is not None else industry_classification.load_map()
    name, codes = peer_group(code, mapping)
    result = {'code': code, 'industry': name, 'available': False}
    if not name:
        return dict(result, reason='업종 분류가 없는 종목입니다.')
    entry = fundamentals_data.get(code)
    if not entry:
        return dict(result, reason='재무 자료가 없어 비교할 수 없습니다.')
    codes = [c for c in codes if fundamentals_data.get(c)]
    if len(codes) < 3:
        return dict(result, reason='비교할 수 있는 같은 업종 종목이 부족합니다.')
    closes, price_date = closes_loader(codes)
    period, _ = period_of(entry)
    metrics = {c: company_metrics(fundamentals_data[c], closes.get(c), period, (listed or {}).get(c)) for c in codes}
    ranked = sorted(codes, key=lambda c: -(metrics[c]['marketCap'] or 0))
    shown = ranked[:TABLE_ROWS]
    if code not in shown:
        shown = shown[:TABLE_ROWS - 1] + [code]
    years = ((entry.get('annual') or {}).get('years') or [{}])
    return dict(result, available=True, count=len(codes), priceDate=price_date, metrics=summarize(code, metrics),
                period={'year': period[0], 'throughQuarter': period[1]} if period else None, perYear=years[-1].get('year'),
                peers=[dict(metrics[c], code=c, name=mapping[c].get('name') or c, capRank=ranked.index(c) + 1) for c in shown])
