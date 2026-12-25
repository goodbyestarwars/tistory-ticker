"""Index membership breadth, fetched twice per shared cache refresh (no per-symbol calls)."""
import json
import math
import statistics
import threading
import time
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import urllib.error
import urllib.request

import market_clock

SOURCE = 'TradingView index components'
INDEXES = {'SP500': ('SP:SPX', 'S&P 500'), 'NASDAQ': ('NASDAQ:IXIC', '나스닥 종합'),
           'SOX': ('NASDAQ:SOX', '필라델피아 반도체')}
_lock = threading.Lock()
_cache = {'at': 0, 'data': None, 'attempt': 0}
MARKETS = {'us': ('america', 'America/New_York', 570, 960, INDEXES),
           'domestic': ('korea', 'Asia/Seoul', 540, 930, {'KOSPI': ('KRX:KOSPI', '코스피'), 'KOSDAQ': ('KRX:KOSDAQ', '코스닥')})}
_caches = {'us': _cache, 'domestic': {'at': 0, 'data': None, 'attempt': 0}}
_locks = {'us': _lock, 'domestic': threading.Lock()}


def parse_breadth(payload):
    expected = payload.get('totalCount')
    rows = payload.get('data')
    if not isinstance(expected, int) or expected <= 0 or not isinstance(rows, list) or len(rows) != expected:
        raise ValueError('incomplete index membership')
    seen = set()
    up = down = flat = missing = 0
    delay = 0
    relative_volumes = []
    volume_pairs = []
    day_pairs = []
    for row in rows:
        symbol = row.get('s')
        values = row.get('d') or []
        if not symbol or symbol in seen or len(values) < 2:
            raise ValueError('invalid index member')
        seen.add(symbol)
        change = values[0]
        if isinstance(change, bool) or not isinstance(change, (int, float)) or not math.isfinite(change):
            missing += 1
        elif change > 0:
            up += 1
        elif change < 0:
            down += 1
        else:
            flat += 1
        relative = values[2] if len(values) > 2 else None
        if not isinstance(relative, bool) and isinstance(relative, (int, float)) and math.isfinite(relative) and relative >= 0:
            relative_volumes.append(relative)
        current_volume = values[3] if len(values) > 3 else None
        if (not isinstance(relative, bool) and isinstance(relative, (int, float)) and math.isfinite(relative) and relative > 0
                and not isinstance(current_volume, bool) and isinstance(current_volume, (int, float)) and math.isfinite(current_volume) and current_volume >= 0):
            volume_pairs.append((current_volume, current_volume / relative))
        day_volume, day_average = (values[4], values[5]) if len(values) > 5 else (None, None)
        if all(not isinstance(v, bool) and isinstance(v, (int, float)) and math.isfinite(v) for v in (day_volume, day_average)):
            # 공급자의 10일 평균에는 그날도 들어 있다(2026-12-25 삼성전자·NAVER 일봉 대조). 그날을 빼고 앞선 9거래일 평균으로 비교한다.
            earlier = (day_average * 10 - day_volume) / 9
            if day_volume >= 0 and earlier > 0:
                day_pairs.append((day_volume, earlier))
        mode = str(values[1] or '')
        if mode.startswith('delayed_streaming_'):
            delay = max(delay, int(mode.rsplit('_', 1)[1]))
    if up + down + flat == 0:
        raise ValueError('no valid prices')
    current_volume = sum(pair[0] for pair in volume_pairs)
    baseline_volume = sum(pair[1] for pair in volume_pairs)
    volume_ok = math.isfinite(current_volume) and math.isfinite(baseline_volume) and baseline_volume > 0 and len(volume_pairs) / expected >= .95
    day_volume, day_baseline = sum(pair[0] for pair in day_pairs), sum(pair[1] for pair in day_pairs)
    day_ok = day_baseline > 0 and len(day_pairs) / expected >= .95
    return {'sessionVolume': {'current': day_volume, 'baseline': day_baseline,
                              'index100': day_volume / day_baseline * 100 if day_ok else None,
                              'eligible': len(day_pairs), 'total': expected, 'basis': 'session-total',
                              'lookbackDays': 9, 'status': 'ok' if day_ok else 'unavailable'},
            'up': up, 'down': down, 'flat': flat, 'missing': missing, 'total': expected,
            'volumeIndex': {'current': current_volume, 'baseline': baseline_volume,
                            'index100': current_volume / baseline_volume * 100 if volume_ok else None,
                            'eligible': len(volume_pairs), 'total': expected, 'basis': 'same-time-5m-volume-sum',
                            'lookbackDays': 10, 'status': 'ok' if volume_ok else 'unavailable'},
            'delaySeconds': delay, 'timeBasis': 'retrieval',
            'volumeParticipation': {'eligible': len(relative_volumes), 'total': expected,
                                    'increased': sum(value > 1 for value in relative_volumes),
                                    'ratio': sum(value > 1 for value in relative_volumes) / len(relative_volumes) if relative_volumes else None,
                                    'median': statistics.median(relative_volumes) if relative_volumes else None,
                                    'basis': 'same-time-5m', 'lookbackDays': 10,
                                    'status': 'ok' if relative_volumes else 'unavailable'}}


def _fetch(index, region='america'):
    payload = {
        'columns': ['change', 'update_mode', 'relative_volume_intraday|5', 'volume|5', 'volume', 'average_volume_10d_calc'],
        'symbols': {'groups': [{'type': 'index', 'values': [index]}]},
        'range': [0, 10000],
    }
    request = urllib.request.Request('https://scanner.tradingview.com/' + region + '/scan',
                                     data=json.dumps(payload).encode('utf-8'),
                                     headers={'Content-Type': 'application/json', 'User-Agent': 'Mozilla/5.0'},
                                     method='POST')
    with urllib.request.urlopen(request, timeout=7) as response:
        entry = parse_breadth(json.load(response))
    entry['retrievedAt'] = datetime.now(timezone.utc).isoformat()
    return entry


def closed_session(now, market):
    """정규장이 끝난 뒤(다음 개장 전까지)면 그 거래일(date), 정규장·마감 직후 확정 대기 중이면 None.

    공급자가 15분 늦으므로 마감 20분 뒤부터 하루 거래량을 쓴다.
    """
    moment = datetime.fromtimestamp(now, timezone.utc)
    if market == 'us':
        day = market_clock.last_us_session(moment, 20)
        local = moment.astimezone(ZoneInfo('America/New_York'))
        waiting = market_clock.is_us_trading_day(local.date()) and local.hour * 60 + local.minute >= 570
    else:
        local = moment.astimezone(market_clock.KST)
        day = market_clock.last_kr_session(local, 20)
        waiting = market_clock.is_kr_trading_day(local) and local.hour * 60 + local.minute >= market_clock.kr_session_minutes(local.date())[0]
    return None if waiting and day != local.date() else day


def _settle_volume(entry, old, day, market='us'):
    """장이 끝난 뒤에는 마지막 5분봉 비율 대신 그날 하루 거래량 비율을 쓴다(2026-12-25).

    마감 뒤 5분봉은 시간외 체결만 담아 같은 날에도 값이 계속 바뀌었다(S&P 500: 5분봉 66%, 하루 전체 32%).
    같은 거래일 값은 한 번 정하면 다음 장까지 그대로 둔다.
    """
    session = entry.pop('sessionVolume', None)
    if day is None or not session:
        return entry
    saved = (old or {}).get('volumeIndex') or {}
    if saved.get('tradeDate') == day.isoformat() and saved.get('status') == 'ok':
        entry['volumeIndex'] = saved
    elif session['status'] == 'ok':
        entry['volumeIndex'] = dict(session, tradeDate=day.isoformat(),
                                     shortSession=market == 'us' and day.isoformat() in market_clock.US_EARLY_CLOSE)
    return entry


def get_breadth(now=None, market='us'):
    now = time.time() if now is None else now
    region, zone, start, end, indexes = MARKETS[market]
    cache = _caches[market]
    clock = datetime.fromtimestamp(now, ZoneInfo(zone))
    active = clock.weekday() < 5 and start <= clock.hour * 60 + clock.minute < end + 25  # 마감 20분 뒤 하루 거래량이 확정될 때까지
    ttl = 120 if active else 3600
    with _locks[market]:
        if cache['data'] is not None and now - cache['at'] < ttl:
            return cache['data']
        # Failed refreshes also back off; visits never multiply provider requests.
        if now - cache['attempt'] < 60:
            return _stale(now, market)
        cache['attempt'] = now
        entries = {}
        for key, (index, label) in indexes.items():
            try:
                old = ((cache['data'] or {}).get('byIndex') or {}).get(key)
                day = closed_session(now, market)
                entries[key] = dict(_settle_volume(dict(_fetch(index, region)), old, day, market), label=label, status='ok')
            except (urllib.error.URLError, OSError, ValueError, TypeError, KeyError):
                old = ((cache['data'] or {}).get('byIndex') or {}).get(key)
                if old and now - old.get('cachedAt', 0) < 900:
                    entries[key] = dict(old, status='stale')
                else:
                    entries[key] = {'label': label, 'status': 'unavailable'}
            if entries[key]['status'] == 'ok':
                entries[key]['cachedAt'] = now
            if market == 'domestic':
                from domestic_turnover import fetch_turnover
                entries[key]['turnoverIndex'] = fetch_turnover(key, now)
        result = {'source': SOURCE, 'byIndex': entries, 'timeBasis': 'retrieval'}
        cache.update(at=now, data=result)
        # Retry failures after 60 seconds, rather than treating an error as an hour-long cache hit.
        if any(entry['status'] != 'ok' for entry in entries.values()):
            cache['at'] = now - ttl
        return result


def _stale(now, market='us'):
    cache = _caches[market]
    indexes = MARKETS[market][4]
    entries = {}
    for key, (_, label) in indexes.items():
        old = ((cache['data'] or {}).get('byIndex') or {}).get(key)
        entries[key] = dict(old, status='stale') if old and now - old.get('cachedAt', 0) < 900 else {'label': label, 'status': 'unavailable'}
        if entries[key].get('turnoverIndex'):
            entries[key]['turnoverIndex'] = dict(entries[key]['turnoverIndex'], status='stale')
    return {'source': SOURCE, 'byIndex': entries, 'timeBasis': 'retrieval'}
