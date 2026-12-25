"""Persist first actual observation per 15-minute interval; no backfill."""
import json
import sqlite3
from datetime import timedelta

DDL='''CREATE TABLE IF NOT EXISTS market_day_flow (
 date TEXT NOT NULL, slot INTEGER NOT NULL, observed_at TEXT NOT NULL,
 payload TEXT NOT NULL, PRIMARY KEY(date,slot))'''

def update(conn, result, now, trading_day):
    conn.execute(DDL)
    date=now.strftime('%Y-%m-%d');minute=now.hour*60+now.minute
    if trading_day and 540<=minute<=930:
        slot=(minute-540)//15
        payload={'breadth':result.get('marketBreadth') if result.get('marketBreadthLive') else None,'investors':{}}
        for market in ('KOSPI','KOSDAQ'):
            try:
                row=conn.execute('SELECT frgn_amt,orgn_amt,updated_at,ind_amt FROM investor_trend_intraday WHERE market=? AND date=? ORDER BY updated_at DESC LIMIT 1',
                                 (market,now.strftime('%Y%m%d'))).fetchone()
            except sqlite3.OperationalError:row=None
            if row:
                try:
                    from datetime import datetime
                    stamp=datetime.fromisoformat(row[2])
                    age=(now-stamp).total_seconds()
                except (ValueError,TypeError):age=999999
                if 0<=age<=15*60:payload['investors'][market]={'foreign':row[0],'institution':row[1],'individual':row[3],'observedAt':row[2]}
        conn.execute('INSERT OR IGNORE INTO market_day_flow VALUES (?,?,?,?)',(date,slot,now.isoformat(),json.dumps(payload,ensure_ascii=False)))
        conn.execute('DELETE FROM market_day_flow WHERE date<?',((now-timedelta(days=90)).strftime('%Y-%m-%d'),))
        conn.commit()
    if not trading_day:
        # 휴장일에는 빈 상자 대신 저장된 마지막 거래일 흐름을 그 날짜와 함께 준다(2026-12-25).
        last=conn.execute('SELECT MAX(date) FROM market_day_flow WHERE date<?',(date,)).fetchone()[0]
        date=last or date
    return read(conn,date)

def read(conn,date):
    conn.execute(DDL)
    rows=[dict(slot=r[0],time='%02d:%02d'%divmod(540+r[0]*15,60),observedAt=r[1],**json.loads(r[2]))
          for r in conn.execute('SELECT slot,observed_at,payload FROM market_day_flow WHERE date=? ORDER BY slot',(date,))]
    return dict(date=date,intervalMinutes=15,rows=rows,note='구간별 첫 실제 관측. 미관측 구간은 복원하지 않습니다. 수급은 원본 관측시각 기준이며 지연 시 미확인.')
