# -*- coding: utf-8 -*-
"""market-day-v1: 당일 KOSPI 하락폭 >= 최근 20거래일 평균 절대 등락폭이면 하락일(2026-12-10)."""
import os, sys, time
from datetime import datetime, timedelta, timezone
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))
import market_day as M


def closes(step):
    out, c = [], 1000.0
    for i in range(70):
        c *= 1 + (step if i % 2 == 0 else -step)
        out.append(c)
    return out


def test_threshold_scales_with_volatility():
    calm, wild = closes(0.008), closes(0.022)
    a, b = M.evaluate(calm, -1.0), M.evaluate(wild, -1.0)
    assert 0.7 < a['avgAbsPct'] < 0.9 and a['weakDay'] is True, a
    assert 2.0 < b['avgAbsPct'] < 2.4 and b['weakDay'] is False, b
    assert M.evaluate(wild, -2.5)['weakDay'] is True
    assert b['thresholdPct'] < 0


def test_missing_inputs_are_unknown_not_safe():
    assert M.evaluate(closes(0.01)[:10], -5)['weakDay'] is None
    assert M.evaluate(closes(0.01), None)['weakDay'] is None


def test_entry_ok_dates_use_next_day():
    rows = [('2026-01-%02d' % (i + 1), c) for i, c in enumerate(closes(0.01)[:30])]
    rows.append(('2026-02-01', rows[-1][1] * 0.95))  # 큰 하락일
    rows.append(('2026-02-02', rows[-1][1] * 1.001))
    weak = M.weak_dates(rows)
    assert '2026-02-01' in weak
    ok = M.entry_ok_signal_dates(rows)
    assert rows[-3][0] not in ok, '다음날이 하락일이면 제외'
    assert '2026-02-01' in ok
    assert '2026-02-02' not in ok, '매수일 미도래'


class FakeConn:
    pass


def test_current_stale_quote_is_unknown(monkeypatch):
    import db_schema
    now = time.time()
    old = datetime.fromtimestamp(now - 600, timezone.utc).isoformat()
    monkeypatch.setattr(db_schema, 'load_all_future_prices', lambda c: [{'symbol': 'KOSPI', 'change_rate': -4.0, 'source_at': old}])
    monkeypatch.setattr(M, '_kospi_daily', lambda c: [('2026%04d' % i, v) for i, v in enumerate(closes(0.01))])
    r = M.current(FakeConn(), now)
    assert r['status'] == 'stale' and r['weakDay'] is None and r['orderAuthorized'] is False
    fresh = datetime.fromtimestamp(now - 30, timezone.utc).isoformat()
    monkeypatch.setattr(db_schema, 'load_all_future_prices', lambda c: [{'symbol': 'KOSPI', 'change_rate': -4.0, 'source_at': fresh}])
    r = M.current(FakeConn(), now)
    assert r['status'] == 'ok' and r['weakDay'] is True
