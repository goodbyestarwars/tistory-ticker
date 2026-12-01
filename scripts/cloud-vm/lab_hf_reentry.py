# -*- coding: utf-8 -*-
"""관리자 '시험 데이터' - 헤지펀드 재진입 판정(시험, 2026-12-02 사용자 지시).

가설: 고점 대비 -10%(MDD) 한도로 운용하는 외국인 단기 자금은 한도에 닿으면 하락일에 몰아서 팔고,
청산이 끝난 뒤 변동성이 줄면 다시 들어온다. KOSPI 외국인 일별 순매수로 그 단계를 날마다 판정한다.

- 원천: 기존 investor_trend_daily(KIS FHPTJ04040000 KOSPI, 억원)와 같은 행의 index_close. SQLite 읽기 전용.
- 날짜마다 그날까지의 행만 써서 다시 계산한다(뒤 데이터로 과거 판정을 바꾸지 않음). 기존 수급 폴러가
  행을 쌓으면 다음 조회부터 내역이 한 줄 늘어난다. 새 외부 호출·폴러·DB 저장 없음.
- 금감원 국가별 순매수는 월간 보도자료(결제일 기준)를 손으로 옮긴 표다(매일 수급과 기준이 다름).
- 연구용 관찰 지표이며 검색기·자동매매·주문과 연결하지 않는다.
"""
import math
from datetime import datetime, timedelta, timezone

import db_schema

KST = timezone(timedelta(hours=9))
MARKET = 'KOSPI'
WINDOW = 10          # 수급 판정 창(거래일)
VOL_WINDOW = 20      # 실현 변동성 창
LOW_LOOKBACK = 60    # 최근 저점을 찾는 범위
STOP_PCT = 0.10      # 고점 대비 청산선
HISTORY_DAYS = 260   # 화면에 돌려줄 최대 일수
VERDICTS = ('재진입 확정', '재진입 초기', '청산 진행', '중립')

# 금감원 「월간 외국인 증권투자 동향」 국가별 상장주식 순매수(십억원 -> 조원, 결제일 기준).
# 케이맨제도는 월별 표에 매달 나오지 않아 본문 상위국 문구·국가별 표·누계 차이로 구했다(estimated=True).
FSS_SOURCE = 'https://www.fss.or.kr/fss/bbs/B0000188/list.do?menuNo=200218'
FSS_COUNTRY_MONTHLY = [
    {'month': '2026-01', 'total': -0.1, 'us': -7.8, 'uk': 1.8, 'cayman': None},
    {'month': '2026-02', 'total': -19.6, 'us': -8.7, 'uk': -4.7, 'cayman': None},
    {'month': '2026-03', 'total': -43.5, 'us': -9.5, 'uk': -16.3, 'cayman': 0.3},
    {'month': '2026-04', 'total': -4.0, 'us': -0.0, 'uk': -2.5, 'cayman': -0.1, 'estimated': True},
    {'month': '2026-05', 'total': -47.0, 'us': -28.9, 'uk': 0.5, 'cayman': -1.3, 'estimated': True},
    {'month': '2026-06', 'total': -49.3, 'us': -23.2, 'uk': -32.2, 'cayman': 7.3},
    {'month': '2026-07', 'total': -31.7, 'us': 3.5, 'uk': -20.2, 'cayman': 0.8, 'estimated': True},
    {'month': '2026-08', 'total': 0.3, 'us': 13.4, 'uk': -16.9, 'cayman': -2.7},
    {'month': '2026-09', 'total': -19.1, 'us': -3.9, 'uk': -6.9, 'cayman': -2.2, 'estimated': True},
    {'month': '2026-10', 'total': -26.0, 'us': -13.9, 'uk': -0.9, 'cayman': None},
]
FSS_NOTE = ('1~3월 케이맨제도 합계 -0.3조. 10월 케이맨제도는 보유액 변화가 외국인 전체와 같아 보합으로 추정. '
            '11월분은 12월 중순 발표 후 수동 반영.')


def _corr(xs, ys):
    n = len(xs)
    if n < 3:
        return None
    mx, my = sum(xs) / n, sum(ys) / n
    sx = math.sqrt(sum((x - mx) ** 2 for x in xs))
    sy = math.sqrt(sum((y - my) ** 2 for y in ys))
    if not sx or not sy:
        return None
    return sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / (sx * sy)


def _vol(rets):
    if len(rets) < VOL_WINDOW:
        return None
    return math.sqrt(sum(r * r for r in rets[-VOL_WINDOW:]) / VOL_WINDOW) * math.sqrt(250)


def _iso(d):
    return '%s-%s-%s' % (d[:4], d[4:6], d[6:8]) if len(d) == 8 else d


def evaluate(rows):
    """rows: [{'date','frgn','index'}] 오름차순. 날짜마다 그날까지의 행만으로 판정한 목록을 돌려준다."""
    days = [r for r in rows if r.get('frgn') is not None and r.get('index')]
    out = []
    rets = []
    for i in range(1, len(days)):
        prev, cur = days[i - 1], days[i]
        ret = cur['index'] / prev['index'] - 1
        rets.append(ret)
        if i < WINDOW:
            continue
        win = [(days[k]['frgn'], days[k]['index'] / days[k - 1]['index'] - 1) for k in range(i - WINDOW + 1, i + 1)]
        up = [f for f, r in win if r > 0]
        dn = [f for f, r in win if r <= 0]
        net = sum(f for f, _ in win)
        vol = _vol(rets)
        vol_prev = _vol(rets[:-WINDOW]) if len(rets) > WINDOW else None
        lo_from = max(0, i - LOW_LOOKBACK + 1)
        lo_idx = min(range(lo_from, i + 1), key=lambda k: days[k]['index'])
        peak_idx = max(range(lo_idx, i + 1), key=lambda k: days[k]['index'])
        peak = days[peak_idx]['index']
        stop = peak * (1 - STOP_PCT)
        conds = {
            'netPositive': net > 0,
            'buyOnUp': bool(up) and sum(up) > 0 and sum(1 for f in up if f > 0) * 2 >= len(up),
            'absorbOnDown': (sum(1 for f in dn if f > 0) * 3 >= len(dn)) if dn else None,
            'volFalling': (vol is not None and vol_prev is not None and vol < vol_prev),
        }
        corr = _corr([f for f, _ in win], [r for _, r in win])
        if conds['netPositive'] and conds['buyOnUp'] and conds['absorbOnDown'] and conds['volFalling']:
            verdict = '재진입 확정'
        elif conds['netPositive'] and conds['buyOnUp']:
            verdict = '재진입 초기'
        elif net < 0 and sum(dn) < 0 and (corr or 0) >= 0.5:
            verdict = '청산 진행'
        else:
            verdict = '중립'
        out.append({
            'date': _iso(cur['date']), 'close': round(cur['index'], 2), 'ret': round(ret, 5),
            'foreignNet': round(cur['frgn']), 'net10': round(net), 'upSum': round(sum(up)), 'downSum': round(sum(dn)),
            'upBuy': sum(1 for f in up if f > 0), 'upDays': len(up),
            'downBuy': sum(1 for f in dn if f > 0), 'downDays': len(dn),
            'corr': round(corr, 3) if corr is not None else None,
            'vol20': round(vol, 4) if vol is not None else None,
            'vol20Prev': round(vol_prev, 4) if vol_prev is not None else None,
            'low': {'date': _iso(days[lo_idx]['date']), 'close': round(days[lo_idx]['index'], 2)},
            'peak': {'date': _iso(days[peak_idx]['date']), 'close': round(peak, 2)},
            'stop': round(stop, 2), 'toStop': round(cur['index'] / stop - 1, 4),
            'conditions': conds, 'verdict': verdict,
        })
    return out


def changes(history):
    """판정이 바뀐 날만 뽑는다(업데이트 내역)."""
    events, last = [], None
    for h in history:
        if h['verdict'] != last:
            events.append({'date': h['date'], 'from': last, 'to': h['verdict'], 'close': h['close'], 'net10': h['net10']})
            last = h['verdict']
    return events


def _futures(conn):
    """기존 선물 수급 관측의 세션별 마지막 외국인 값. 단위가 바뀐 구간(KIS 계약 -> 네이버 억원)은 섞지 않는다."""
    try:
        rows = conn.execute(
            'SELECT session, unit, foreign_net, MAX(observed_ts) FROM futures_flow_observations '
            'GROUP BY session, unit ORDER BY session DESC LIMIT 15').fetchall()
    except Exception:
        return []
    return [{'session': s, 'unit': 'eok' if u == 'eok' else 'contracts', 'foreignNet': f} for s, u, f, _ in rows]


def snapshot(db_file=None, now=None):
    now = now or datetime.now(KST)
    conn = db_schema.get_conn(db_file, read_only=True)
    try:
        rows = db_schema.load_investor_trend_daily(conn, MARKET, limit_days=HISTORY_DAYS + LOW_LOOKBACK + VOL_WINDOW + 5)
        futures = _futures(conn)
    finally:
        conn.close()
    history = evaluate(rows)[-HISTORY_DAYS:]
    latest = history[-1] if history else None
    today = now.strftime('%Y-%m-%d')
    provisional = bool(latest and latest['date'] == today and now.hour < 16)
    collected = max((r.get('updated_at') or '' for r in rows), default='') or None
    return {
        'asOf': now.isoformat(), 'market': MARKET, 'unit': '억원',
        'source': 'KIS 시장별 투자자매매동향(일별) FHPTJ04040000 · investor_trend_daily',
        'collectedAt': collected, 'provisional': provisional,
        'params': {'window': WINDOW, 'volWindow': VOL_WINDOW, 'lowLookback': LOW_LOOKBACK, 'stopPct': STOP_PCT},
        'latest': latest, 'history': history, 'changes': changes(history), 'futures': futures,
        'fss': {'source': FSS_SOURCE, 'unit': '조원', 'basis': '결제일 기준 월간', 'note': FSS_NOTE,
                'months': FSS_COUNTRY_MONTHLY},
    }
