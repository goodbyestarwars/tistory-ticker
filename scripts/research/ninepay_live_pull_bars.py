import sqlite3,json,sys
codes=open('/tmp/np_codes.txt').read().strip().split(',')
out={}
for db,t in (('ohlc_chart_un.db','chart_daily_prices'),('ohlc_snapshot.db','daily_prices')):
  try:
    c=sqlite3.connect('file:/home/goodbyestarwars/kiwoom-api/%s?mode=ro'%db,uri=True)
    for k in codes:
      r=c.execute('select date,open,high,low,close from %s where code=? and date>=? order by date'%t,(k,'2026-11-10')).fetchall()
      if r and len(r)>len(out.get(k,[])): out[k]=r
  except Exception as e: print(db,e,file=sys.stderr)
print(json.dumps(out))
