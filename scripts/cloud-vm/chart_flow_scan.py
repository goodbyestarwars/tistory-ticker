"""Chart-flow exploration only. DB input, existing chart engine, atomic cache.

Legacy swing assessments, candidates, snapshots and order feeds are never changed.
The separate worker is necessary because the old MA-based swing model cannot
express a confirmed low/high/retest sequence; auto-wave owns that calculation.
"""
import json
from pathlib import Path
import sqlite3
import subprocess
import tempfile
from datetime import datetime, timezone, timedelta

import daily_scan_cache
import db_schema
import scan_inputs
from market_calendar import is_kr_trading_day

VERSION = 'chart-flow-v1'
KEYS = ('upturn', 'uptrend_resume', 'uptrend', 'compression', 'downturn', 'downtrend')


def refresh():
    original = json.loads(Path(daily_scan_cache.OUTPUT_FILE).read_text(encoding='utf-8'))
    basis = original.get('dataDate')
    if not basis:
        raise ValueError('Missing scan basis; preserve snapshot')
    now = datetime.now(timezone(timedelta(hours=9)))
    completed = now if now.hour >= 20 else now - timedelta(days=1)
    while not is_kr_trading_day(completed):
        completed -= timedelta(days=1)
    if basis != completed.date().isoformat():
        raise ValueError('Daily basis is not the latest completed trading day')
    # Reuse the other web scanners' public static stock dictionary loader.
    import rescan_patterns
    names = rescan_patterns.load_code_name_map()
    old = original.get('swingScan') or {}
    existing = {r['code']: r for rows in (old.get('flowGroups') or {}).values() for r in rows}
    coverage = dict(universe=0, current=0, stale=0, invalid=0, unresolved=0, classified=0)
    groups = {k: [] for k in KEYS}
    # Read-only connection: this observation scan cannot migrate/write the DB.
    conn = sqlite3.connect('file:' + str(Path(db_schema.DB_FILE).resolve()) + '?mode=ro', uri=True)
    quotes = {}
    try:
        with tempfile.TemporaryDirectory(prefix='ninepay-chart-flow-') as tmp:
            incoming = Path(tmp) / 'daily.jsonl'
            with incoming.open('w', encoding='utf-8') as stream:
                for code, in conn.execute('SELECT DISTINCT code FROM daily_prices ORDER BY code'):
                    coverage['universe'] += 1
                    daily = db_schema.load_daily_prices(conn, code)[-160:]
                    if not daily or daily[-1]['date'] != basis:
                        coverage['stale'] += 1
                        continue
                    if not scan_inputs.valid_rows(daily, basis, ('open', 'high', 'low', 'close', 'volume')):
                        coverage['invalid'] += 1
                        continue
                    coverage['current'] += 1
                    last = daily[-1]
                    previous = daily[-2]['close'] if len(daily) > 1 else None
                    quotes[code] = dict(existing.get(code) or {}, code=code, name=names.get(code, code),
                                        price=last['close'], volume=last['volume'], asOf=last['date'],
                                        tradingValue=last['close'] * last['volume'],
                                        changeRate=(last['close'] / previous - 1) * 100 if previous else None,
                                        volumeAvg20=round(sum(r['volume'] for r in daily[-20:]) / len(daily[-20:])))
                    stream.write(json.dumps(dict(code=code, daily=daily)) + '\n')
            if not coverage['current']:
                raise ValueError('No current daily input; preserve snapshot')
            here = Path(__file__).resolve().parent
            repo = here if (here / 'scripts' / 'cloud-vm').is_dir() else here.parent.parent
            runner = repo / 'scripts' / 'cloud-vm' / 'chart_flow_scan.js'
            result = subprocess.run(['node', str(runner), str(incoming)], capture_output=True,
                                    text=True, encoding='utf-8', timeout=300, check=True)
            results = json.loads(result.stdout)
            if len(results) != coverage['current'] or len({r['code'] for r in results}) != len(results):
                raise ValueError('Incomplete chart-flow worker output')
    finally:
        conn.close()
    for result in results:
        flow, code = result['flow'], result['code']
        if flow.get('version') != VERSION or flow.get('key') not in (*KEYS, None):
            raise ValueError('Invalid chart-flow contract')
        if flow['key'] is None:
            coverage['unresolved'] += 1
            continue
        row = quotes[code]
        # Legacy wave context may remain, but the visible signal/location MUST
        # describe the morphology that actually selected the menu.
        row.update(chartFlow=flow, signal={'label': flow['reasons'][0]}, currentLocation=flow['label'])
        groups[flow['key']].append(row)
        coverage['classified'] += 1
    meta = dict(version=VERSION, dataDate=basis, source='Kiwoom ka10081 adjusted / daily_prices',
                marketScope='KRX', scannedAt=datetime.now(timezone.utc).isoformat(),
                observationOnly=True, coverage=coverage)

    def apply(cache):
        if cache.get('dataDate') != basis or cache.get('generatedAt') != original.get('generatedAt'):
            raise ValueError('Daily snapshot changed; preserve newer result')
        scan = cache.setdefault('swingScan', {})
        scan['flowGroups'] = groups
        scan['flowAnalysis'] = meta
    daily_scan_cache.update(apply)
    return dict(meta, counts={k: len(v) for k, v in groups.items()})


if __name__ == '__main__':
    print(json.dumps(refresh(), ensure_ascii=False))
