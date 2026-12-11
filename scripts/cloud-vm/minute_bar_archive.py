# -*- coding: utf-8 -*-
"""단타 연구용 1분봉 보관 (연구 전용, 주문·화면 연결 없음 - 2026-12-11 사용자 승인).

대상(하루 최대 MAX_CODES 종목): 그날 9Pay ab70 신호 종목 + 체결강도 순위 관측(volume_power_observations)에서
09:30 전에 처음 들어온 상승 종목(장중에 알 수 있던 목록, 사후 선택 아님). 키움 ka10080 1분봉을 그날 날짜 행만 골라 minute_bars.db에 저장한다.
보관 KEEP_DAYS일, 지난 행은 실행할 때마다 지운다(최대 약 125MB 예상).
같은 (종목, 날짜)가 이미 있으면 다시 받지 않는다. 실패는 0이나 오늘값으로 채우지 않고 건너뛰며 상태에 센다.

실행: python minute_bar_archive.py [YYYY-MM-DD ...]   (날짜 없으면 오늘 KST, 휴장일은 건너뜀)
      python minute_bar_archive.py --backfill-signals   (9Pay 신호 기록에 있는 모든 날짜 - 1회성 보충)
"""
import glob
import json
import os
import sqlite3
import sys
import time
from datetime import datetime, timedelta, timezone

import kiwoom_client
import market_calendar

APP_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(APP_DIR, 'minute_bars.db')
OHLC_DB = os.path.join(APP_DIR, 'ohlc_snapshot.db')
STATUS_FILE = os.path.join(APP_DIR, 'minute_bar_archive_status.json')
KST = timezone(timedelta(hours=9))
MAX_CODES = 50
KEEP_DAYS = 183
GAP_SEC = 0.4


def connect():
    db = sqlite3.connect(DB_PATH)
    db.execute('CREATE TABLE IF NOT EXISTS minute_bars (code TEXT, date TEXT, time TEXT, open REAL, high REAL, '
               'low REAL, close REAL, volume REAL, PRIMARY KEY (code, date, time))')
    db.execute('CREATE TABLE IF NOT EXISTS minute_days (code TEXT, date TEXT, source TEXT, bars INTEGER, '
               'fetched_at TEXT, PRIMARY KEY (code, date))')
    return db


def signal_codes(day):
    """그날 9Pay ab70 신호 종목(신호 순서)."""
    path = os.path.join(APP_DIR, 'kiwoom_9pay_signals_%s.jsonl' % day.replace('-', '')[:6])
    out = []
    if not os.path.exists(path):
        return out
    for line in open(path, encoding='utf-8'):
        if '"type":"signal"' not in line:
            continue
        r = json.loads(line)
        if datetime.fromtimestamp(r.get('signalAt') or r.get('at') or 0, KST).strftime('%Y-%m-%d') == day:
            if r.get('code') and r['code'] not in out:
                out.append(r['code'])
    return out


def signal_days():
    days = set()
    for path in glob.glob(os.path.join(APP_DIR, 'kiwoom_9pay_signals_*.jsonl')):
        for line in open(path, encoding='utf-8'):
            if '"type":"signal"' in line:
                r = json.loads(line)
                days.add(datetime.fromtimestamp(r.get('signalAt') or r.get('at') or 0, KST).strftime('%Y-%m-%d'))
    return sorted(days)


def surge_codes(day, limit):
    """09:30 전 체결강도 순위 관측에 처음 들어온 상승 종목(먼저 들어온 순).

    그날 최고 등락률로 고르면 장 마감 뒤에야 아는 정보가 섞인다(사후 선택).
    장중 그 시각에 보였던 목록만 써서 모의 검증의 표본이 실제 매매와 같아지게 한다.
    """
    if not os.path.exists(OHLC_DB):
        return []
    start = datetime.strptime(day, '%Y-%m-%d').replace(tzinfo=KST)
    a = start.timestamp()
    cutoff = (start + timedelta(hours=9, minutes=30)).timestamp()
    db = sqlite3.connect('file:%s?mode=ro' % OHLC_DB, uri=True)
    try:
        rows = db.execute('SELECT code, MIN(observed_ts) t, MIN(rank) r FROM volume_power_observations '
                          'WHERE observed_ts >= ? AND observed_ts <= ? AND change_rate > 0 '
                          'GROUP BY code ORDER BY t, r LIMIT ?',
                          (a, cutoff, limit)).fetchall()
    except sqlite3.Error:
        rows = []
    finally:
        db.close()
    return [str(c) for c, _, _ in rows if c and len(str(c)) == 6]


def fetch_day(token, code, day):
    """ka10080 1분봉 중 day 날짜 행만. 정규장 밖(NXT 등) 행도 그대로 둔다 - 시각으로 구분 가능."""
    ymd = day.replace('-', '')
    pages = kiwoom_client.call_tr_pages(token, 'ka10080', '/api/dostk/chart',
                                        {'stk_cd': code, 'tic_scope': '1', 'upd_stkpc_tp': '1', 'base_dt': ymd},
                                        max_pages=2, gap_sec=GAP_SEC)
    out = {}
    for p in pages:
        for r in p.get('stk_min_pole_chart_qry') or []:
            tm = str(r.get('cntr_tm') or '')
            if tm[:8] != ymd or len(tm) < 12:
                continue
            num = lambda k: abs(float(str(r.get(k) or 0).replace('+', '').replace(',', '') or 0))
            out[tm[8:12]] = (num('open_pric'), num('high_pric'), num('low_pric'), num('cur_prc'), num('trde_qty'))
        if out and min(out) <= '0900':
            break
    return out


def archive(db, token, day):
    sig = signal_codes(day)
    codes = sig + [c for c in surge_codes(day, MAX_CODES) if c not in sig]
    codes = codes[:MAX_CODES]
    done = {c for (c,) in db.execute('SELECT code FROM minute_days WHERE date=?', (day,))}
    saved = failed = 0
    for code in codes:
        if code in done:
            continue
        try:
            bars = fetch_day(token, code, day)
        except Exception as exc:  # noqa: BLE001 - 종목 하나 실패는 기록하고 다음 종목
            failed += 1
            print('fail', day, code, str(exc)[:120], flush=True)
            continue
        if not bars:
            failed += 1
            continue
        db.executemany('INSERT OR REPLACE INTO minute_bars VALUES (?,?,?,?,?,?,?,?)',
                       [(code, day, t) + v for t, v in sorted(bars.items())])
        db.execute('INSERT OR REPLACE INTO minute_days VALUES (?,?,?,?,?)',
                   (code, day, 'signal' if code in sig else 'surge', len(bars), datetime.now(KST).isoformat(timespec='seconds')))
        db.commit()
        saved += 1
        time.sleep(GAP_SEC)
    return {'date': day, 'signals': len(sig), 'targets': len(codes), 'saved': saved, 'failed': failed}


def prune(db, today):
    cut = (datetime.strptime(today, '%Y-%m-%d') - timedelta(days=KEEP_DAYS)).strftime('%Y-%m-%d')
    n = db.execute('DELETE FROM minute_bars WHERE date < ?', (cut,)).rowcount
    db.execute('DELETE FROM minute_days WHERE date < ?', (cut,))
    db.commit()
    return n


def main(argv):
    now = datetime.now(KST)
    today = now.strftime('%Y-%m-%d')
    if argv == ['--backfill-signals']:
        days = signal_days()
    else:
        days = argv or [today]
        if not argv and not market_calendar.is_kr_trading_day(now):
            print('holiday skip', today)
            return 0
    token = kiwoom_client.get_token(os.environ['KIWOOM_APPKEY'], os.environ['KIWOOM_SECRETKEY'])
    db = connect()
    results = [archive(db, token, d) for d in days]
    pruned = prune(db, today)
    db.close()
    status = {'finishedAt': datetime.now(KST).isoformat(timespec='seconds'), 'runs': results, 'pruned': pruned,
              'dbBytes': os.path.getsize(DB_PATH)}
    tmp = STATUS_FILE + '.tmp'
    json.dump(status, open(tmp, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    os.replace(tmp, STATUS_FILE)
    print(json.dumps(status, ensure_ascii=False))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
