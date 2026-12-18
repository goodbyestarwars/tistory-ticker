"""1분봉 과거 보충(연구용 1회성): 전날 장 마감 기준으로 이미 알 수 있던 종목만 고른다.

선정(사후 선택 아님): 전 거래일 거래량이 직전 20일 평균의 3배 이상, 전일 등락 +5% 이상,
종가 1,000원 이상, 거래대금 30억원 이상. 거래량 배수 순 상위 PER_DAY.
운영 minute_bar_archive.fetch_day를 재사용하고 같은 DB(minute_bars.db)에 source='prevday'로 저장한다.
이미 있는 (종목, 날짜)는 건너뛴다. 주문·설정 변경 없음.

실행(서버, .env 로드 후): python3 minute_prevday_backfill.py <APP_DIR> 2026-08-14 2026-12-11
"""
import os, sqlite3, sys, time
from datetime import datetime

APP = sys.argv[1]
START, END = sys.argv[2], sys.argv[3]
PER_DAY = 40
sys.path.insert(0, APP)
import minute_bar_archive as m  # noqa: E402

ddb = sqlite3.connect('file:%s?mode=ro' % os.path.join(APP, 'ohlc_snapshot.db'), uri=True)
days = [d for (d,) in ddb.execute('SELECT DISTINCT date FROM daily_prices WHERE date>=? AND date<=? ORDER BY date', (START, END))]
all_days = [d for (d,) in ddb.execute('SELECT DISTINCT date FROM daily_prices WHERE date<=? ORDER BY date', (END,))]


def picks(day):
    i = all_days.index(day)
    if i < 22:
        return []
    prev, win = all_days[i - 1], all_days[i - 21:i - 1]
    rows = ddb.execute('''SELECT p.code, p.volume*1.0/a.av AS ratio FROM daily_prices p
        JOIN (SELECT code, AVG(volume) av FROM daily_prices WHERE date>=? AND date<=? GROUP BY code HAVING COUNT(*)>=15) a ON a.code=p.code
        JOIN daily_prices q ON q.code=p.code AND q.date=?
        WHERE p.date=? AND a.av>0 AND p.close>=1000 AND p.close*p.volume>=3e9 AND p.close>=q.close*1.05
        ORDER BY ratio DESC''', (win[0], win[-1], all_days[i - 2], prev)).fetchall()
    return [c for c, r in rows if r >= 3 and len(c) == 6 and c.isdigit()][:PER_DAY]


def main():
    db = sqlite3.connect(os.path.join(APP, 'minute_bars.db'))
    token = m.kiwoom_client.get_token(os.environ['KIWOOM_APPKEY'], os.environ['KIWOOM_SECRETKEY'])
    for day in days:
        codes = picks(day)
        done = {c for (c,) in db.execute('SELECT code FROM minute_days WHERE date=?', (day,))}
        saved = failed = 0
        for code in codes:
            if code in done:
                continue
            try:
                bars = m.fetch_day(token, code, day)
            except Exception as exc:  # noqa: BLE001
                failed += 1
                print('fail', day, code, str(exc)[:100], flush=True)
                continue
            if not bars:
                failed += 1
                continue
            db.executemany('INSERT OR REPLACE INTO minute_bars VALUES (?,?,?,?,?,?,?,?)', [(code, day, t) + v for t, v in sorted(bars.items())])
            db.execute('INSERT OR REPLACE INTO minute_days VALUES (?,?,?,?,?)', (code, day, 'prevday', len(bars), datetime.now(m.KST).isoformat(timespec='seconds')))
            db.commit()
            saved += 1
            time.sleep(m.GAP_SEC)
        print(day, 'picks', len(codes), 'saved', saved, 'failed', failed, flush=True)


if __name__ == '__main__':
    main()
