# -*- coding: utf-8 -*-
"""연구 태그 매도 기준(exit plan)의 공통 계산 - 관찰 전용, 주문·계좌 연결 없음 (2026-11-20).

exit-v1  손절 -10% · +10% 고가 도달 뒤 종가 < 20일선이면 다음 거래일 시가 · 최대 60거래일 (기존)
exit-v2  손절 -10% · +10% 고가 도달 뒤 종가 < 60일선이면 다음 거래일 시가 · 최대 250거래일
         (docs/RALLY_ANATOMY_STUDY_2026-11-19.md 7단계, 학습 기간 선정 규칙이 검증·시험 통과)
exit-v3  exit-v2와 같되 손절만 종가 판정: 종가가 -10% 이하면 다음 거래일 시가가 손절선 아래일 때 그 시가에 매도,
         손절선 이상으로 시작하면 계속 보유 (2026-12-09 사용자 승인, 같은 문서 8단계 · scripts/research/stop_close_study.py CLOSE_R)

신호일 종가까지 본 뒤 다음 거래일 시가에 산다. 손절은 저가가 닿으면 min(그날 시가, 손절가)에 판다(갭 하락 반영).
같은 날 손절 > 보호 순. 비용 0.7%(왕복 1회). 계산식은 scripts/research/exit_rule_study.simulate와 같고,
test/test_exit_plan.py가 두 구현의 결과가 같은지 대조한다(연구 코드는 발표 결과 재현을 위해 그대로 둔다).

track_summary는 기존 pattern_tracks에 이미 쌓인 연구 태그 포착 기록을 읽기만 하고, 두 규칙의 결과를
따로 집계한다. 기존 추적 통계(+5% 돌파 성공·20일 만료)와 섞지 않으며 DB에 쓰지 않는다.
"""

COST = 0.007
ARM_PCT = 0.10
RULES = {
    'exit-v1': dict(version='exit-v1', stopLossPct=-10, protectMa=20, maxHoldDays=60),
    'exit-v2': dict(version='exit-v2', stopLossPct=-10, protectMa=60, maxHoldDays=250),
    'exit-v3': dict(version='exit-v3', stopLossPct=-10, stopBasis='close', protectMa=60, maxHoldDays=250),
}
CURRENT = 'exit-v3'
# 2026-12-02 사용자 지시("익절·손절 규칙을 이 검색기에 적용"): 역배열 끝 옆배열 돌파 전용 exit-sb1.
# scripts/research/odori_exit_study.py 비교 92개 규칙 중 앞뒤 두 기간 최저 평균이 가장 높은 규칙(다음 날 시가 매수·비용 0.7%):
# 전체 1,068건 평균 +0.99%·승률 46%·PF 1.18, 2024-12~2025-11 +2.25%(PF 1.47), 2025-12~ +0.10%(PF 1.02).
BREAKOUT_RULES = {
    'exit-sb1': dict(version='exit-sb1', stopLossPct=-10, takeProfitPct=15, protectMa=None, maxHoldDays=40),
    # 2026-12-09 사용자 승인: 손절 -3% 종가 확인 · 익절 +15% · 최대 20거래일(docs/SCANNER_ALGO_STUDY_2026-12-09.md 부록).
    'exit-sb2': dict(version='exit-sb2', stopLossPct=-3, stopBasis='close', takeProfitPct=15, protectMa=None, maxHoldDays=20),
}

# 2026-12-12 사용자 승인("띄워"): 낙폭과대 반등(단타) 전용 exit-or1 - 다음 날 시가 매수 · 저가 -10% 손절 · 고가 +20% 익절 · 최대 3거래일.
# 근거 scripts/research/daytrade_one_indicator_search.py(연구는 비용 0.25%, 이 추적은 공통 COST 0.7%로 집계).
OVERSOLD_RULES = {
    'exit-or1': dict(version='exit-or1', stopLossPct=-10, takeProfitPct=20, protectMa=None, maxHoldDays=3),
}

# 2026-12-13 사용자 승인("응", 단순형 비교): 눌림·재돌파(단순형 maRebreak) 전용 exit-mr1 - 기존 눌림·재돌파 연구 매도와 같은 값.
# 다음 날 시가 매수 · 손절 -20% 종가 확인 · 익절 없음 · 최대 250거래일. 근거 scripts/research/simple_vs_current.py(연구 비용 0.25%, 추적은 공통 0.7%).
MAREBREAK_RULES = {
    'exit-mr1': dict(version='exit-mr1', stopLossPct=-20, stopBasis='close', protectMa=None, maxHoldDays=250),
}

# 2026-12-23 사용자 지시(단타/스윙/중장기 검색기 발굴): docs/SCANNER_THREE_STUDY_2026-12-23.md. 모두 다음 날 시가 매수·저가 손절 -8%.
# exit-sr1 업종 급락 반등(단타): 고가 +20% 익절·최대 3거래일 / exit-st1 급락 전환(스윙): 같은 손절·익절, 최대 10거래일 /
# exit-fl1 부챗살 주도주(중장기): 익절 없이 매수 뒤 최고가 대비 -20%에 닿으면 매도, 최대 60거래일(연구 비용 0.25%, 추적은 공통 0.7%).
THREE_RULES = {
    'exit-sr1': dict(version='exit-sr1', stopLossPct=-8, takeProfitPct=20, protectMa=None, maxHoldDays=3),
    'exit-st1': dict(version='exit-st1', stopLossPct=-8, takeProfitPct=20, protectMa=None, maxHoldDays=10),
    'exit-fl1': dict(version='exit-fl1', stopLossPct=-8, trailPct=-20, protectMa=None, maxHoldDays=60),
}

# 2026-12-26 사용자 승인("ㅇㅇ"): 바닥 반전(스윙, 자동매매 탭) 전용 exit-bt1. 다음 날 시가 매수 · 저가 -20% 손절 · 고가 +20% 익절 · 최대 10거래일.
# 바닥에서는 손절을 좁게 두면 나빠진다. 근거 docs/BOTTOM_INDICATOR_STUDY_2026-12-26.md '운영 기준 재계산'(연구 비용 0.35%, 추적은 공통 0.7%).
BOTTOM_RULES = {
    'exit-bt1': dict(version='exit-bt1', stopLossPct=-20, takeProfitPct=20, protectMa=None, maxHoldDays=10),
}

# 2026-12-31 사용자 지시: 정상 앞 숨고르기(중장기, 일반검색기) 전용 exit-sm1. 다음 날 시가 매수 · 종가가 신호일까지의 20일 저점 아래면 다음 날 시가 매도 ·
# +20%를 넘은 뒤에는 고점 대비 -20%에 닿으면 매도 · 최대 120거래일. 근거 docs/stock-search/studies/AZ_COMBO_STUDY_2026-12-31.md(연구 비용 0.35%, 추적은 공통 0.7%).
SUMMIT_RULES = {
    'exit-sm1': dict(version='exit-sm1', floorLowDays=20, trailArmPct=20, trailPct=-20, protectMa=None, maxHoldDays=120),
}

# 2027-01-01 사용자 지시: 하락 채널 돌파(스윙, 일반검색기) 전용 exit-cb1. 다음 날 시가 매수 · 종가가 신호일까지의 11거래일 저점(다진 구간) 아래면 다음 날 시가 매도 ·
# +15%를 넘은 뒤에는 고점 대비 -12%에 닿으면 매도 · 최대 20거래일. 근거 docs/stock-search/studies/CHANNEL_BREAKOUT_STUDY_2027-01-01.md(연구 비용 0.35%, 추적은 공통 0.7%).
CHANNEL_RULES = {
    'exit-cb1': dict(version='exit-cb1', floorLowDays=11, trailArmPct=15, trailPct=-12, protectMa=None, maxHoldDays=20),
}


def _ma(closes, k, period):
    if k < period - 1:
        return None
    return sum(closes[k - period + 1:k + 1]) / period


def _simulate_floor(bars, i, rule):
    """손절이 비율이 아니라 신호일까지의 N일 저점(종가 판정)인 규칙. 반환 형식은 simulate와 같다. i 이후 봉은 청산 판정에만 쓴다."""
    n = len(bars)
    if i + 1 >= n:
        return dict(status='no_entry')
    entry = float(bars[i + 1]['open'])
    if not entry > 0:
        return dict(status='no_entry')
    hold, first = int(rule['maxHoldDays']), max(0, i + 1 - int(rule['floorLowDays']))
    floor = min(float(b['low']) for b in bars[first:i + 1])
    arm, peak = entry * (1 + rule['trailArmPct'] / 100.0), entry
    for k in range(i + 1, min(i + 1 + hold, n)):
        b, days = bars[k], k - i
        # 고점 추적선은 전날까지의 최고가로 긋는다(같은 봉 안의 순서는 알 수 없다).
        line = peak * (1 + rule['trailPct'] / 100.0)
        if peak >= arm and float(b['low']) <= line:
            return dict(status='closed', ret=min(float(b['open']), line) / entry - 1 - COST, days=days, reason='trailStop', exitDate=b['date'])
        if float(b['close']) < floor:
            if k + 1 < n:
                return dict(status='closed', ret=float(bars[k + 1]['open']) / entry - 1 - COST, days=days + 1, reason='stopLoss', exitDate=bars[k + 1]['date'])
            return dict(status='open', ret=float(b['close']) / entry - 1 - COST, days=days, reason='pendingStop')
        peak = max(peak, float(b['high']))
    if i + hold <= n - 1:
        return dict(status='closed', ret=float(bars[i + hold]['close']) / entry - 1 - COST, days=hold, reason='maxHold', exitDate=bars[i + hold]['date'])
    return dict(status='open', ret=float(bars[-1]['close']) / entry - 1 - COST, days=n - 1 - i, reason='holding')


def simulate(bars, i, rule):
    """bars: 날짜 오름차순 일봉 dict(open/high/low/close), i: 신호일 위치. i 이후 봉만 판정에 쓴다.

    반환 dict(status, ret, days, reason, exitDate):
      closed   손절·보호·최대 보유로 끝난 매매(ret은 비용 차감 확정 수익률)
      open     아직 보유 중(ret은 마지막 종가 기준 평가, 비용 차감). 보호 신호 뒤 다음 시가가 아직 없으면 reason=pendingExit
      no_entry 다음 거래일 봉이 아직 없음
    """
    if rule.get('floorLowDays'):
        return _simulate_floor(bars, i, rule)
    n = len(bars)
    if i + 1 >= n:
        return dict(status='no_entry')
    closes = [float(b['close']) for b in bars]
    entry = float(bars[i + 1]['open'])
    if not entry > 0:
        return dict(status='no_entry')
    stop = entry * (1 + rule['stopLossPct'] / 100.0)
    hold = int(rule['maxHoldDays'])
    period = int(rule['protectMa']) if rule.get('protectMa') else None
    take = entry * (1 + rule['takeProfitPct'] / 100.0) if rule.get('takeProfitPct') else None
    trail, peak = rule.get('trailPct'), entry
    arm = ARM_PCT
    armed = arm <= 0
    close_stop, pending = rule.get('stopBasis') == 'close', False
    for k in range(i + 1, min(i + 1 + hold, n)):
        b = bars[k]
        days = k - i
        if pending:
            # 전날 종가가 손절선 이하: 오늘 시가가 손절선 아래면 시가 매도, 회복해 시작하면 계속 보유.
            pending = False
            if float(b['open']) < stop:
                return dict(status='closed', ret=float(b['open']) / entry - 1 - COST, days=days, reason='stopLoss', exitDate=b['date'])
        if not close_stop and float(b['low']) <= stop:
            px = min(float(b['open']), stop)
            return dict(status='closed', ret=px / entry - 1 - COST, days=days, reason='trailStop' if trail and stop > entry * (1 + rule['stopLossPct'] / 100.0) else 'stopLoss',
                        exitDate=b['date'])
        if take is not None and float(b['high']) >= take:
            # 익절: 고가가 닿으면 max(그날 시가, 익절가)에 판다(갭 상승 반영). 같은 날 손절이 먼저다(보수적).
            px = max(float(b['open']), take)
            return dict(status='closed', ret=px / entry - 1 - COST, days=days, reason='takeProfit', exitDate=b['date'])
        if trail:
            # 고가 추적: 그날까지의 최고가 대비 -N% 선을 다음 봉부터 손절선으로 쓴다(같은 봉 안의 순서는 알 수 없다).
            peak = max(peak, float(b['high']))
            stop = max(stop, peak * (1 + trail / 100.0))
        # 2026-12-09: 보호 이평이 없는 규칙(exit-sb2)도 아래 종가 손절 판정까지 가도록 continue 대신 블록으로 감쌌다(exit-v1~v3 순서 불변).
        if period is not None:
            if float(b['high']) >= entry * (1 + arm):
                armed = True
            if armed:
                ma = _ma(closes, k, period)
                if ma is not None and closes[k] < ma:
                    if k + 1 < n:
                        return dict(status='closed', ret=float(bars[k + 1]['open']) / entry - 1 - COST, days=days + 1,
                                    reason='protect', exitDate=bars[k + 1]['date'])
                    return dict(status='open', ret=closes[k] / entry - 1 - COST, days=days, reason='pendingExit')
        if close_stop and closes[k] <= stop:
            if k + 1 >= n:
                return dict(status='open', ret=closes[k] / entry - 1 - COST, days=days, reason='pendingStop')
            pending = True
    if i + hold <= n - 1:
        return dict(status='closed', ret=closes[i + hold] / entry - 1 - COST, days=hold, reason='maxHold',
                    exitDate=bars[i + hold]['date'])
    return dict(status='open', ret=closes[-1] / entry - 1 - COST, days=n - 1 - i, reason='holding')


def summarize(results):
    """results: [(code, i, simulate결과)] 포착일 순. 같은 종목 보유 중 재포착은 건너뛴다(연구와 같은 규칙)."""
    until, closed, opened = {}, [], []
    for code, i, r in results:
        if r.get('status') == 'no_entry':
            continue
        if code in until and (until[code] is None or i <= until[code]):
            continue
        if r['status'] == 'open':
            until[code] = None
            opened.append(r['ret'])
        else:
            until[code] = i + r['days']
            closed.append(r['ret'])
    out = dict(closed=len(closed), open=len(opened))
    if closed:
        wins = [x for x in closed if x > 0]
        loss = -sum(x for x in closed if x <= 0)
        out.update(winPct=round(100.0 * len(wins) / len(closed), 1), avgPct=round(100.0 * sum(closed) / len(closed), 2),
                   pf=round(sum(wins) / loss, 2) if loss > 0 else None)
    if opened:
        out['openAvgPct'] = round(100.0 * sum(opened) / len(opened), 2)
    return out


def track_summary(conn, scanner, load_bars=None, date_ok=None, rules=None, current=None):
    """기존 연구 태그 추적 기록(pattern_tracks)을 읽어 exit-v1/exit-v2 결과를 따로 집계한다(읽기 전용).
    date_ok: 포착일(YYYY-MM-DD)을 받아 포함 여부를 돌려주는 함수(예: KOSPI 60일선 위인 날만)."""
    if load_bars is None:
        from pattern_tracker import load_bars
    try:
        rows = conn.execute('SELECT code, detected_date FROM pattern_tracks WHERE scanner=? ORDER BY detected_date, code',
                            (scanner,)).fetchall()
    except Exception:
        rows = []
    if date_ok is not None:
        rows = [r for r in rows if date_ok(str(r[1]))]
    rules = rules or RULES
    per_rule = {key: [] for key in rules}
    cache, missing = {}, 0
    for code, date in rows:
        code, date = str(code), str(date)
        bars = cache.get(code)
        if bars is None:
            bars = cache[code] = load_bars(conn, code)
        i = next((k for k, b in enumerate(bars) if str(b.get('date')) == date), None)
        if i is None:
            missing += 1
            continue
        for key, rule in rules.items():
            per_rule[key].append((code, i, simulate(bars, i, rule)))
    return dict(version='exit-tracking-v1', scanner=scanner, current=current or CURRENT, observationOnly=True, orderAuthorized=False,
                signals=len(rows), missingBars=missing, since=(str(rows[0][1]) if rows else None),
                costPct=COST * 100, rules={key: dict(rules[key], **summarize(per_rule[key])) for key in rules})
