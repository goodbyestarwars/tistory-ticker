import sqlite3
import sys
from datetime import date, datetime, timedelta
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts' / 'cloud-vm'))
import market_temp_extras as extras


def test_close_basis_respects_calendar_and_nightly_scan():
    assert extras.close_basis(datetime(2026, 11, 27, 19, 59)) == date(2026, 11, 26)
    assert extras.close_basis(datetime(2026, 11, 27, 20, 0)) == date(2026, 11, 27)
    assert extras.close_basis(datetime(2026, 11, 29, 21, 0)) == date(2026, 11, 27)
    assert extras.close_basis(datetime(2026, 10, 9, 21, 0)) == date(2026, 10, 8)


def test_exact_basis_returns_and_independent_ma_samples(monkeypatch):
    sessions = [date(2026, 11, 26) - timedelta(days=offset) for offset in range(450)]
    days = [day.isoformat() for day in sessions if day.weekday() < 5][:224]
    basis, previous = days[:2]
    monkeypatch.setattr(extras.index_daily_history, 'peek', lambda market: {
        'rows': [{'date': day, 'confirmed': True, 'close': 100} for day in days[1:]]
    })
    monkeypatch.setattr(extras.db_schema, 'load_future_chart', lambda conn, symbol, limit_days: [
        {'date': previous.replace('-', ''), 'close': 100},
        {'date': basis.replace('-', ''), 'close': 102} if symbol == 'KOSPI'
        else {'date': basis.replace('-', ''), 'close': None},
    ])
    conn = sqlite3.connect(':memory:')
    conn.execute('CREATE TABLE daily_prices(code, date, close, volume, PRIMARY KEY(code, date))')
    conn.executemany('INSERT INTO daily_prices VALUES (?, ?, ?, ?)', [
        (code, day, close if day == basis else 100, volume if day == basis else 1)
        for code, close, volume, history in [
            ('000001', 106, 1, days),
            ('000002', 96, 1, days[:5]),
            ('000003', 105, 0, days),
            ('000004', 104, 1, [basis] + days[2:]),
            ('000005', 100, 1, days[:20]),
        ] for day in history
    ])
    members = {f'{n:06}': 'KOSPI' if n < 5 else 'KOSDAQ' for n in range(1, 6)}
    markets = extras.market_summary(conn, members, basis, previous)['markets']
    kospi, kosdaq = markets['KOSPI'], markets['KOSDAQ']
    assert (kospi['sample'], kospi['up'], kospi['down'], kospi['medianChangePct']) == (2, 1, 1, 1.0)
    assert (kospi['indexChangePct'], kospi['gapPp']) == (2.0, 1.0)
    assert kospi['aboveMA']['5'] == {'above': 1, 'sample': 2, 'pct': 50.0}
    assert kospi['aboveMA']['224'] == {'above': 1, 'sample': 1, 'pct': 100.0}
    assert kosdaq['indexChangePct'] is None and kosdaq['gapPp'] is None
    assert kosdaq['medianChangePct'] == 0 and kosdaq['flat'] == 1
    assert kosdaq['aboveMA']['20']['pct'] == 0
    assert kosdaq['aboveMA']['224']['pct'] is None
    assert markets['all']['aboveMA']['5'] == {'above': 1, 'sample': 3, 'pct': 33.3}
    # 지수 60일선: 확정 일봉(100)과 차트(기준일 102)를 합쳐 60거래일이 모두 있으면 위/아래, 하나라도 없으면 None.
    assert kospi['indexMA60'] == {'close': 102, 'ma': 100.03, 'above': True}
    assert kosdaq['indexMA60'] is None


def test_track_comparison_reuses_only_comparable_rows():
    pytest.importorskip('fcntl')
    from shape_scan import GROUPS, VERSION

    conn = sqlite3.connect(':memory:')
    conn.execute('CREATE TABLE pattern_tracks(scanner, detected_date, code)')
    basis, previous = '2026-11-26', '2026-11-25'
    conn.executemany('INSERT INTO pattern_tracks VALUES (?, ?, ?)', [
        ('pattern:shape-v2:trendBreakout', basis, '111111'),
        ('pattern:shape-v2:trendBreakout', basis, '111111'),
        ('pattern:shape-v2:trendBreakout', basis, '222222'),
        ('pattern:shape-v2:trendBreakout', previous, '333333'),
        ('pattern:shape-v2:bottomFormation', basis, '444444'),
        ('pattern:shape:bottomFormation', previous, '555555'),
    ])
    now = datetime.fromisoformat('2026-11-27T02:00:00+09:00')
    shape = dict(version=VERSION, strategyVersion='chart-first-v2', dataDate=basis, mode='observation',
                 orderAuthorized=False, status='ok', scannedAt='2026-11-26T21:30:00+09:00',
                 groups={key: [] for key in GROUPS})
    shape['groups']['trendBreakout'] = [{'code': '111111', 'price': 100}]
    payload = {'shapeSelection': shape, 'dataDate': basis}
    assert extras.scanner_summary(conn, payload, previous, now) is None
    summary = extras.scanner_summary(conn, payload, basis, now)
    assert summary['previousTrackDate'] == previous
    assert summary['groups']['trendBreakout'] == {'candidates': 1, 'tracked': 2, 'trackDelta': 1}
    assert summary['groups']['bottomFormation'] == {'candidates': 0, 'tracked': 1, 'trackDelta': None}
    assert '111111' not in repr(summary) and 'price' not in repr(summary)
    assert extras.scanner_summary(conn, payload, basis, now + timedelta(days=2)) is None


def test_history_upsert_preserves_last_verified_section(monkeypatch, tmp_path):
    db = tmp_path / 'overview.db'
    conn = sqlite3.connect(db)
    extras.ensure_history_schema(conn)
    market = {'asOf': '2026-11-26', 'markets': {}}
    scanner = {'asOf': '2026-11-26', 'groups': {}}
    extras.save_history(conn, '2026-11-26', {'market': market, 'scanners': None})
    extras.save_history(conn, '2026-11-26', {'market': None, 'scanners': scanner})
    conn.close()
    monkeypatch.setattr(extras.db_schema, 'get_conn', lambda read_only: sqlite3.connect(db))
    assert extras.historical_overview(date(2026, 11, 26)) == {'market': market, 'scanners': scanner}
    assert extras.historical_overview(date(2026, 11, 28)) == {'market': None, 'scanners': None}


def test_close_overview_shows_previous_session_until_tonight_batch(monkeypatch):
    # 2026-12-02: 20:00에 기준일이 오늘로 바뀌어도 오늘 종목 일봉·검색기 결과가 들어오기 전에는
    # 직전 거래일 집계를 보이고, 오늘 이력에는 오늘 것만 남긴다.
    now = datetime(2026, 12, 2, 20, 5)
    today, prev = date(2026, 12, 2), date(2026, 12, 1)
    full = lambda day: {'asOf': day.isoformat(), 'markets': {m: {'sample': 3, 'aboveMA': {'5': {'sample': 3}}} for m in extras.MARKETS}}
    index_only = {'asOf': today.isoformat(), 'markets': {m: {'indexChangePct': 1.0, 'sample': 0, 'aboveMA': {'5': {'sample': 0}}} for m in extras.MARKETS}}
    monkeypatch.setattr(extras, 'cached_market_summary', lambda conn, day: index_only if day == today else full(day))
    monkeypatch.setattr(extras, 'scanner_summary', lambda conn, cache, basis, now: {'asOf': basis} if basis == prev.isoformat() else None)
    basis, current, shown = extras.close_overview(None, {'x': 1}, now)
    assert basis == today
    assert current == {'market': index_only, 'scanners': None}
    assert shown['market']['asOf'] == prev.isoformat() and shown['scanners'] == {'asOf': prev.isoformat()}
    # 오늘 자료가 들어오면 오늘 것을 그대로 쓴다.
    monkeypatch.setattr(extras, 'cached_market_summary', lambda conn, day: full(day))
    monkeypatch.setattr(extras, 'scanner_summary', lambda conn, cache, basis, now: {'asOf': basis})
    _, current, shown = extras.close_overview(None, {'x': 1}, now)
    assert shown == current and shown['market']['asOf'] == today.isoformat()


def test_investor_uses_exact_basis_row_and_full_prior_week():
    conn = sqlite3.connect(':memory:')
    conn.execute('CREATE TABLE investor_trend_daily(market, date, ind_amt, frgn_amt, orgn_amt, updated_at, index_close)')
    days = ['20261127', '20261128', '20261201', '20261202', '20261203', '20261204']
    conn.executemany('INSERT INTO investor_trend_daily VALUES (?, ?, ?, ?, ?, NULL, NULL)', [
        ('KOSPI', day, 100.0, -50.0 if day == days[-1] else 10.0, 20.0, ) for day in days])
    got = extras._investor(conn, 'KOSPI', '2026-12-04')
    assert got == {'date': '2026-12-04', 'foreign': -50.0, 'institution': 20.0, 'individual': 100.0,
                   'foreignPrior5': 50.0, 'institutionPrior5': 100.0}
    # 기준일 행이 없으면 직전 날로 대체하지 않는다.
    assert extras._investor(conn, 'KOSPI', '2026-12-05') is None
    assert extras._investor(conn, 'KOSDAQ', '2026-12-04') is None
    # 직전 5거래일이 모자라면 합계는 None.
    assert extras._investor(conn, 'KOSPI', '2026-12-01')['foreignPrior5'] is None
    assert extras._investor(sqlite3.connect(':memory:'), 'KOSPI', '2026-12-04') is None
