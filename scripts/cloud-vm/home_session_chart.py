"""Home price charts: existing US quote observations and actual night minute bars."""
import math
import threading
import time
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
import db_schema

US_SPOT = {'NASDAQ_INDEX', 'SP500_INDEX', 'SOX'}
US_FUTURES = {'NASDAQ100', 'SP500', 'DOW'}
KR_SPOT = {'KOSPI', 'KOSDAQ'}
SYMBOLS = US_SPOT | US_FUTURES | KR_SPOT
NY = ZoneInfo('America/New_York')
KST = timezone(timedelta(hours=9))


def session(symbol, moment):
    zone = KST if symbol in {'KOSPI200_DAY', 'KOSPI200_NIGHT'} or symbol in KR_SPOT else NY
    local = moment.astimezone(zone)
    minute = local.hour * 60 + local.minute
    if symbol in US_SPOT | KR_SPOT | {'KOSPI200_DAY'}:
        opening, closing = (525, 945) if symbol == 'KOSPI200_DAY' else (540, 930) if symbol in KR_SPOT else (570, 960)
        if local.weekday() >= 5 or not opening <= minute <= closing:
            return None
        if symbol in KR_SPOT | {'KOSPI200_DAY'}:
            import market_clock
            if not market_clock.is_kr_trading_day(local):
                return None
        start = local.replace(hour=opening // 60, minute=opening % 60, second=0, microsecond=0)
        duration = closing - opening
    else:
        if symbol == 'KOSPI200_NIGHT':
            if 360 <= minute < 1080:
                return None
            duration = 720
        else:
            if symbol not in US_FUTURES or 1020 < minute < 1080:
                return None
            duration = 1380
        start = local.replace(hour=18, minute=0, second=0, microsecond=0)
        if minute < 1080:
            start -= timedelta(days=1)
        if symbol in US_FUTURES and start.weekday() in (4, 5):
            return None
    elapsed = int((local.timestamp() - start.timestamp()) // 60)
    if not 0 <= elapsed <= duration:
        return None
    return {'date': start.strftime('%Y-%m-%d'), 'start': start.isoformat(),
            'end': (start + timedelta(minutes=duration)).isoformat(),
            'slotCount': duration // 30 + 1, 'slot': elapsed // 30,
            'timeZone': 'Asia/Seoul' if zone == KST else 'America/New_York'}


def record(conn, symbol, quote, now=None):
    if symbol not in SYMBOLS or quote.get('market_status') != 'OPEN':
        return False
    try:
        moment = datetime.fromisoformat(str(quote.get('traded_at') or '').replace('Z', '+00:00'))
        price = float(quote['price'])
        if moment.tzinfo is None or not math.isfinite(price) or price <= 0:
            return False
        now = now or datetime.now(timezone.utc)
        if not -60 <= (now - moment).total_seconds() <= 1200:
            return False
    except (KeyError, ValueError, TypeError):
        return False
    meta = session(symbol, moment)
    if not meta:
        return False
    ts = int(moment.timestamp())
    conn.execute('''INSERT INTO home_session_prices
        (symbol,session,slot,open,high,low,close,ts) VALUES (?,?,?,?,?,?,?,?)
        ON CONFLICT(symbol,session,slot) DO UPDATE SET
        high=MAX(high,excluded.high),low=MIN(low,excluded.low),
        close=CASE WHEN excluded.ts>=ts THEN excluded.close ELSE close END,
        ts=MAX(ts,excluded.ts)''',
        (symbol, meta['date'], meta['slot'], price, price, price, price, ts))
    conn.execute('DELETE FROM home_session_prices WHERE session < ?',
                 ((now - timedelta(days=14)).strftime('%Y-%m-%d'),))
    # Keep the actual quote's previous-close basis with its own session.
    # Missing change is not zero; never borrow a reference from another day.
    try:
        change = float(quote['change'])
        reference = price - change
        if math.isfinite(change) and math.isfinite(reference) and reference > 0:
            conn.execute("""INSERT INTO home_session_reference(symbol,session,reference,ts)
                VALUES(?,?,?,?) ON CONFLICT(symbol,session) DO UPDATE SET
                reference=excluded.reference,ts=excluded.ts WHERE excluded.ts>=ts""",
                (symbol, meta['date'], reference, ts))
    except (KeyError, TypeError, ValueError):
        pass
    conn.execute('DELETE FROM home_session_reference WHERE session < ?',
                 ((now - timedelta(days=14)).strftime('%Y-%m-%d'),))
    conn.commit()
    return True


# ---- 야간선물 시세 관측(2026-10-22) ----
# 야간선물 분봉(KIS 분봉 조회)이 자정 이후 멈춰 홈 차트가 23:58에서 끊긴 일이 있었다(시세 틱은 06:00까지 계속 들어왔다).
# 그래서 이미 잘 들어오는 실시간 시세 틱을 30분 구간 관측값으로도 남기고, 분봉이 없는 구간만 차트에서 이 관측값으로 채운다.
# 틱마다 DB 에 쓰지 않도록 구간별로 모아 두었다가 구간이 바뀌거나 _NIGHT_FLUSH_SEC 가 지나면 한 번에 쓴다.
_NIGHT = 'KOSPI200_NIGHT'
_NIGHT_FLUSH_SEC = 10.0
_night_pending = None
_night_flushed_at = 0.0


def _flush_night(conn):
    global _night_pending, _night_flushed_at
    p = _night_pending
    if not p:
        return False
    conn.execute('''INSERT INTO home_session_prices
        (symbol,session,slot,open,high,low,close,ts) VALUES (?,?,?,?,?,?,?,?)
        ON CONFLICT(symbol,session,slot) DO UPDATE SET
        high=MAX(high,excluded.high),low=MIN(low,excluded.low),
        close=CASE WHEN excluded.ts>=ts THEN excluded.close ELSE close END,
        ts=MAX(ts,excluded.ts)''',
        (_NIGHT, p['session'], p['slot'], p['open'], p['high'], p['low'], p['close'], p['ts']))
    conn.commit()
    _night_flushed_at = time.monotonic()
    p['dirty'] = False
    return True


def record_night_tick(conn, price, moment=None, flush_sec=None):
    """야간선물 실시간 틱 가격을 30분 구간 관측값으로 쌓는다. 야간 세션 시간 밖·비정상 값은 버린다."""
    global _night_pending
    try:
        price = float(price)
    except (TypeError, ValueError):
        return False
    if not math.isfinite(price) or price <= 0:
        return False
    moment = moment or datetime.now(timezone.utc)
    meta = session(_NIGHT, moment)
    if not meta:
        return False
    ts = int(moment.timestamp())
    p = _night_pending
    if p and (p['session'], p['slot']) == (meta['date'], meta['slot']):
        p['high'] = max(p['high'], price)
        p['low'] = min(p['low'], price)
        p['close'] = price
        p['ts'] = max(p['ts'], ts)
        p['dirty'] = True
    else:
        if p and p.get('dirty'):
            _flush_night(conn)           # 이전 구간을 먼저 저장
        _night_pending = dict(session=meta['date'], slot=meta['slot'], open=price, high=price, low=price,
                              close=price, ts=ts, dirty=True)
        _flush_night(conn)               # 새 구간의 첫 관측은 바로 저장
        return True
    limit = _NIGHT_FLUSH_SEC if flush_sec is None else flush_sec
    if time.monotonic() - _night_flushed_at >= limit:
        _flush_night(conn)
    return True


_RESULTS_TTL_SECONDS = 5
_results_lock = threading.Lock()
_results_cache = None


def futures_data_stale(last_ts, now=None, max_age_sec=6 * 3600):
    """CME 선물이 열려 있어야 하는 시간인데 마지막 관측이 max_age_sec보다 오래됐으면 True(주말 휴장은 False)."""
    import market_clock
    now = now or datetime.now(timezone.utc)
    if market_clock.us_futures_weekend_closed(now.astimezone(KST)):
        return False
    return (now.timestamp() - float(last_ts)) > max_age_sec


def get_results():
    global _results_cache
    with _results_lock:
        if _results_cache is not None:
            expires_at, results = _results_cache
            if time.monotonic() < expires_at:
                return results
        results = _read_results()
        _results_cache = (time.monotonic() + _RESULTS_TTL_SECONDS, results)
        return results


def _read_results():
    conn = db_schema.get_conn()
    try:
        output = []
        for symbol in sorted(SYMBOLS):
            rows = conn.execute('''SELECT slot,open,high,low,close,ts FROM home_session_prices
                WHERE symbol=? AND session=(SELECT MAX(session) FROM home_session_prices WHERE symbol=?)
                ORDER BY slot''', (symbol, symbol)).fetchall()
            points = [dict(zip(('slot', 'open', 'high', 'low', 'close', 'ts'), r)) for r in rows]
            # 2026-12-22: 공급자 선물 시세가 멈추면(12-17 이후 네이버 선물 응답 없음) 6일 전 차트를 오늘 것처럼 보여 줬다.
            # CME 선물이 열려 있어야 할 시간에 마지막 관측이 6시간 넘게 지났으면 비운다(주말 휴장은 제외).
            if symbol in US_FUTURES and points and futures_data_stale(points[-1]['ts']):
                points = []
            meta = session(symbol, datetime.fromtimestamp(points[-1]['ts'], timezone.utc)) if points else None
            ref = conn.execute('SELECT reference FROM home_session_reference WHERE symbol=? AND session=?',
                               (symbol, meta['date'])).fetchone() if meta else None
            output.append(dict(symbol=symbol, rows=points, session=meta,
                               reference=ref[0] if ref else None,
                               basis='시세 수집 관측값 · 공급자 지연 가능', intervalMinutes=30))
        for symbol in ('KOSPI200_DAY', 'KOSPI200_NIGHT'):
            night = db_schema.load_future_chart_minute(conn, symbol)
            # Preserve the previous home chart's live-price tail between minute
            # collections. Only a newer quote from the very same session is valid.
            quote = next((p for p in db_schema.load_all_future_prices(conn)
                          if p['symbol'] == symbol), None)
            if night and quote:
                try:
                    moment = datetime.fromisoformat(quote['updated_at'].replace('Z', '+00:00'))
                    ts, price = int(moment.timestamp()), float(quote['price'])
                    old_session = session(symbol, datetime.fromtimestamp(night[-1]['ts'], timezone.utc))
                    quote_session = session(symbol, moment)
                    if (moment.tzinfo and old_session and quote_session
                            and old_session['date'] == quote_session['date']
                            and ts > night[-1]['ts'] and math.isfinite(price) and price > 0
                            and -60 <= (datetime.now(timezone.utc) - moment).total_seconds() <= 1200):
                        night.append(dict(ts=ts, open=price, high=price, low=price, close=price))
                except (KeyError, TypeError, ValueError, OverflowError):
                    pass
            valid = []
            for row in night:
                try:
                    meta = session(symbol, datetime.fromtimestamp(float(row['ts']), timezone.utc))
                    values = [float(row[k]) for k in ('open', 'high', 'low', 'close')]
                    if meta and all(math.isfinite(v) and v > 0 for v in values):
                        valid.append((meta, row))
                except (KeyError, ValueError, TypeError, OverflowError):
                    continue
            latest = valid[-1][0] if valid else None
            buckets = {}
            for meta, row in valid:
                if meta['date'] != latest['date']:
                    continue
                slot = meta['slot']
                if slot not in buckets:
                    buckets[slot] = dict(row, slot=slot)
                else:
                    point = buckets[slot]
                    point.update(high=max(point['high'], row['high']), low=min(point['low'], row['low']),
                                 close=row['close'], ts=row['ts'])
            # 분봉이 없는 구간은 실시간 시세 관측값으로 채운다. 분봉이 있는 구간은 분봉을 우선한다.
            if not latest:
                last_tick = conn.execute('SELECT MAX(ts) FROM home_session_prices WHERE symbol=?', (symbol,)).fetchone()
                if last_tick and last_tick[0]:
                    latest = session(_NIGHT, datetime.fromtimestamp(float(last_tick[0]), timezone.utc))
            if latest:
                for slot, o, h, l, c, ts in conn.execute('''SELECT slot,open,high,low,close,ts FROM home_session_prices
                        WHERE symbol=? AND session=? ORDER BY slot''', (symbol, latest['date'])).fetchall():
                    if slot not in buckets:
                        buckets[slot] = dict(ts=ts, open=o, high=h, low=l, close=c, slot=slot)
            # 야간 차트 기준선: 같은 세션의 시세가 담고 있는 전일 종가(price - change). 다른 세션의 값은 빌리지 않는다.
            # 이 값이 없으면 홈 차트가 모든 막대를 중립(회색)으로 칠했다(2026-10-23 확인).
            night_reference = None
            try:
                if quote and latest and quote.get('change') is not None:
                    moment = datetime.fromisoformat(str(quote['updated_at']).replace('Z', '+00:00'))
                    ref = float(quote['price']) - float(quote['change'])
                    # 마지막 틱이 06:00:00.x에 찍혀 세션 창 밖으로 떨어질 수 있어 종료 10분 뒤까지는 같은 세션으로 본다.
                    in_session = (datetime.fromisoformat(latest['start']) <= moment
                                  <= datetime.fromisoformat(latest['end']) + timedelta(minutes=10))
                    if in_session and math.isfinite(ref) and ref > 0:
                        night_reference = ref
            except (KeyError, TypeError, ValueError):
                night_reference = None
            reference_basis = 'same-session-quote' if night_reference is not None else None
            if symbol == 'KOSPI200_DAY' and night_reference is None and latest:
                # Use the saved close preceding this chart's own session, never today's quote for yesterday's chart.
                daily = db_schema.load_future_chart(conn, symbol, limit_days=30)
                previous = [r for r in daily if str(r.get('date', '')).replace('-', '') < latest['date'].replace('-', '')]
                if previous:
                    try:
                        value = float(previous[-1]['close'])
                        if math.isfinite(value) and value > 0:
                            night_reference = value
                            reference_basis = 'previous-stored-close'
                    except (KeyError, TypeError, ValueError):
                        pass
            output.append(dict(symbol=symbol, rows=sorted(buckets.values(), key=lambda r: r['slot']), session=latest,
                               reference=night_reference, referenceBasis=reference_basis,
                               basis='실제 분봉 + 분봉이 없는 구간은 시세 수집 관측값 + 같은 세션 최신 시세', intervalMinutes=30))
        return output
    finally:
        conn.close()


# ETF/Asia observations share this module's storage and the existing foreign poller.
# These are observed quotes, not exchange OHLCV bars. Null volume stays null.
EQUITY_ETFS = {'QQQ', 'SPY', 'SOXX'}
_equity_pruned_at = 0


def record_equity_observation(conn, symbol, quote, now=None):
    import market_clock
    if symbol not in EQUITY_ETFS:
        return False
    now = now or datetime.now(timezone.utc)
    try:
        moment = datetime.fromisoformat(str(quote.get('traded_at') or '').replace('Z', '+00:00'))
        price = float(quote['price'])
        meta = market_clock.us_equity_session(moment)
        current = market_clock.us_equity_session(now)
        if (moment.tzinfo is None or not math.isfinite(price) or price <= 0
                or not 0 <= (now - moment).total_seconds() <= 1200
                or meta['phase'] not in ('night', 'pre', 'after')
                or (meta['phase'], meta['tradeDate']) != (current['phase'], current['tradeDate'])
                or quote.get('market_status') != 'OPEN'):
            return False
    except (ValueError, KeyError, TypeError):
        return False
    _save_equity_observation(conn, symbol, meta['tradeDate'], meta['phase'], moment, now, price,
                             quote.get('source') or 'Naver 미국 ETF 시간외 시세')
    return True


def _save_equity_observation(conn, symbol, trade_date, phase, moment, now, price, source):
    global _equity_pruned_at
    ts, observed = int(moment.timestamp()), int(now.timestamp())
    conn.execute('''INSERT INTO us_equity_observations
        (symbol,trade_date,phase,slot,ts,observed_ts,price,source)
        VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(symbol,trade_date,phase,slot) DO UPDATE SET
        ts=excluded.ts,observed_ts=excluded.observed_ts,price=excluded.price,source=excluded.source
        WHERE excluded.ts > us_equity_observations.ts''',
        (symbol, trade_date, phase, ts // 60, ts, observed, price, source))
    if observed - _equity_pruned_at > 3600:
        conn.execute('DELETE FROM us_equity_observations WHERE observed_ts < ?', (observed - 400 * 86400,))
        _equity_pruned_at = observed
    conn.commit()


def record_korean_equity_observations(conn, now=None):
    """Reuse timestamped KR observations, never the server's fetch timestamp."""
    import market_clock
    now = now or datetime.now(timezone.utc)
    if market_clock.kr_market_phase(now.astimezone(KST))['phase'] != 'open':
        return
    for symbol in ('KOSPI', 'KOSDAQ'):
        row = conn.execute('SELECT close,ts FROM home_session_prices WHERE symbol=? ORDER BY ts DESC LIMIT 1',
                           (symbol,)).fetchone()
        if not row or not 0 <= now.timestamp() - row[1] <= 120:
            continue
        moment = datetime.fromtimestamp(row[1], KST)
        if moment.date() != now.astimezone(KST).date():
            continue
        _save_equity_observation(conn, symbol, moment.date().isoformat(), 'kr_regular', moment,
                                 now, row[0], '기존 국내 지수 시세 관측')


def equity_monitor_view(conn, symbol, now=None):
    """Stored-only ETF session chart + simultaneous KR return differences.

    A matched pair shares the same UTC minute and is at most 60s apart. No
    interpolation, prior-day closes or lagging regular quotes fill missing pairs.
    """
    import market_clock
    now = now or datetime.now(timezone.utc)
    current = market_clock.us_equity_session(now)
    latest = conn.execute('''SELECT trade_date,phase,ts FROM us_equity_observations
        WHERE symbol=? ORDER BY ts DESC LIMIT 1''', (symbol,)).fetchone()
    empty = {'available': False, 'volume': None, 'trade_value': None, 'spread': None,
             'basis': '시세 관측 · 거래량·거래대금·호가 미제공', 'comparisons': []}
    if not latest:
        return empty
    trade_date, phase, last_ts = latest
    rows = conn.execute('''SELECT slot,ts,price FROM us_equity_observations
        WHERE symbol=? AND trade_date=? AND phase=? ORDER BY ts''', (symbol, trade_date, phase)).fetchall()
    meta = market_clock.us_equity_session(datetime.fromtimestamp(last_ts, timezone.utc))
    start = datetime.fromisoformat(meta['start'])
    durations = {'night': 415, 'pre': 330, 'after': 240}
    duration = durations[phase]
    if phase == 'after' and start.hour == 13:
        duration = 240  # early-close post-market 13:00--17:00
    buckets = {}
    for _, ts, price in rows:
        slot = int((ts - start.timestamp()) // 1800)
        b = buckets.setdefault(slot, dict(slot=slot, open=price, high=price, low=price, close=price, ts=ts))
        b.update(high=max(b['high'], price), low=min(b['low'], price), close=price, ts=ts)
    meta.update(date=trade_date, end=(start + timedelta(minutes=duration)).isoformat(),
                slotCount=duration // 30 + 1)
    out = dict(empty, available=True, tradeDate=trade_date, phase=phase, sourceAt=last_ts,
               ageSeconds=max(0, int(now.timestamp()) - last_ts), observationCount=len(rows),
               currentSession=(trade_date, phase) == (current['tradeDate'], current['phase']),
               session_chart=dict(symbol=symbol, session=meta, rows=list(buckets.values()),
                                  reference=None, intervalMinutes=30, basis=empty['basis']))
    if phase != 'night':
        return out
    kr_date = now.astimezone(KST).date().isoformat()
    for kr in ('KOSPI', 'KOSDAQ'):
        pairs = conn.execute('''SELECT u.ts,u.price,k.ts,k.price FROM us_equity_observations u
            JOIN us_equity_observations k ON u.slot=k.slot
            WHERE u.symbol=? AND u.trade_date=? AND u.phase='night'
            AND k.symbol=? AND k.trade_date=? AND k.phase='kr_regular'
            AND ABS(u.ts-k.ts)<=60 ORDER BY u.ts''', (symbol, trade_date, kr, kr_date)).fetchall()
        result = {'symbol': kr, 'pairCount': len(pairs), 'gapPp': None,
                  'usReturn': None, 'krReturn': None, 'firstAt': None, 'lastAt': None}
        if len(pairs) >= 2 and pairs[-1][0] - pairs[0][0] >= 60:
            first, last = pairs[0], pairs[-1]
            us_return = (last[1] / first[1] - 1) * 100
            kr_return = (last[3] / first[3] - 1) * 100
            result.update(usReturn=us_return, krReturn=kr_return, gapPp=kr_return-us_return,
                          firstAt=max(first[0], first[2]), lastAt=max(last[0], last[2]))
        out['comparisons'].append(result)
    return out
