"""KIS-only world index snapshot, refreshed on demand in one serial worker."""
import copy
from datetime import datetime, timedelta, timezone
import json
import math
import os
from pathlib import Path
import threading
import time
import index_daily_history
import kis_client
from snapshot_io import atomic_json

KST = timezone(timedelta(hours=9))
TTL = 300
PATH = Path(__file__).with_name('world_indices_cache.json')
CATALOG = [
    ('kr','한국','asia',127.5,36,'KOSPI','KOSPI'), ('kr','한국','asia',127.5,36,'KOSDAQ','KOSDAQ'),
    ('us','미국','america',262,39,'SPX','S&P 500'), ('us','미국','america',262,39,'.DJI','다우'),
    ('us','미국','america',262,39,'COMP','나스닥 종합'), ('us','미국','america',262,39,'NDX','나스닥 100'),
    ('us','미국','america',262,39,'SOX','필라델피아 반도체'), ('us','미국','america',262,39,'VIX','VIX 변동성'),
    ('cn','중국','asia',104,35,'SHANG','상하이종합'), ('cn','중국','asia',104,35,'CH#000300','CSI 300'),
    ('hk','홍콩','asia',114,22,'HK#HS','항셍'), ('hk','홍콩','asia',114,22,'HSCE','홍콩 H'),
    ('jp','일본','asia',138,36,'JP#NI225','닛케이 225'),
    ('au','호주','asia',134,-25,'AUD#XAO','All Ordinaries'),
    ('ca','캐나다','america',255,56,'CAN#COM','S&P/TSX'), ('br','브라질','america',308,-12,'BR#BOVE','보베스파'),
    ('de','독일','europe',10,51,'GR#DAX','DAX'), ('fr','프랑스','europe',2,46,'FR#CAC','CAC 40'),
    ('gb','영국','europe',-2,54,'GB#FTSE','FTSE 100'),
    ('tw','대만','asia',121,23.5,'TW#WT','대만 가권'), ('in','인도','asia',79,22,'IN#BOMBAY','SENSEX'),
    ('vn','베트남','asia',107,16,'VN#VNI','VN 지수'), ('id','인도네시아','asia',118,-3,'ID#JK','자카르타 종합'),
    ('my','말레이시아','asia',102,4,'MY#KLSE','KLCI'), ('th','태국','asia',101,15,'TH#BANG','SET'),
    ('nz','뉴질랜드','asia',173,-41,'NZ#NZSE','NZ 50'),
    ('eu','유로존','europe',15,48,'SX5E','유로 STOXX 50'), ('ch','스위스','europe',8,47,'SW#SM','SMI'),
    ('nl','네덜란드','europe',5,52,'NL#AEX','AEX'), ('es','스페인','europe',-4,40,'SPN#IBEX','IBEX 35'),
    ('se','스웨덴','europe',15,62,'SXAXPI','OMX Stockholm'), ('dk','덴마크','europe',10,56,'DEN#KFX','코펜하겐 20'),
    ('be','벨기에','europe',4,51,'BEL#BEL','BEL 20'), ('at','오스트리아','europe',14,48,'ATX','ATX'),
    ('pl','폴란드','europe',19,52,'POL#WIG','WIG'), ('pt','포르투갈','europe',-9,39,'PT#PSI','PSI'),
]
_guard = threading.Lock()
_running = False
_attempt = 0
_loaded = False
_rows = {}
_completed = 0


def number(value):
    try:
        result = float(str(value).replace(',', ''))
        return result if math.isfinite(result) else None
    except (ValueError, TypeError):
        return None


def day(value):
    try:
        return datetime.strptime(str(value).replace('-', ''), '%Y%m%d').date()
    except (ValueError, TypeError):
        return None


def foreign_quote(data, now=None):
    now = now or datetime.now(KST)
    head = data.get('output1') or {}
    if isinstance(head, list): head = head[0] if head else {}
    bars = [b for b in data.get('output2') or [] if day(b.get('stck_bsop_date')) and day(b['stck_bsop_date']) <= now.date()]
    if not bars: raise ValueError('missing dated index candle')
    latest = max(bars, key=lambda b: b['stck_bsop_date'])
    price = number(head.get('ovrs_nmix_prpr'))
    rate = number(head.get('prdy_ctrt'))
    close = number(latest.get('ovrs_nmix_prpr'))
    if price is None or price <= 0 or rate is None or close is None or abs(price-close) > max(.02, price*.00001):
        raise ValueError('invalid index price/rate')
    if str(head.get('prdy_vrss_sign')) in ('4', '5'): rate = -abs(rate)
    elif str(head.get('prdy_vrss_sign')) in ('1', '2'): rate = abs(rate)
    date = day(latest['stck_bsop_date'])
    return {'price': price, 'changeRate': rate, 'asOfDate': date.isoformat(),
            'receivedAt': now.isoformat(), 'status': 'old' if (now.date()-date).days > 7 else 'available'}


def domestic_quote(market):
    data = index_daily_history.peek(market)
    rows = sorted([r for r in data.get('rows') or [] if day(r.get('date')) and number(r.get('close')) is not None], key=lambda r: r['date'])
    if len(rows) < 2 or rows[-2]['date'] == rows[-1]['date']: raise ValueError('missing domestic daily pair')
    current, previous = number(rows[-1]['close']), number(rows[-2]['close'])
    date = day(rows[-1]['date'])
    if current <= 0 or previous <= 0 or date > datetime.now(KST).date(): raise ValueError('invalid domestic daily pair')
    return {'price': current, 'changeRate': round((current/previous-1)*100, 2), 'asOfDate': date.isoformat(),
            'receivedAt': data.get('lastSuccessAt'), 'status': 'old' if (datetime.now(KST).date()-date).days > 7 else 'available'}


def _refresh():
    global _running, _completed
    key = os.environ.get('KIS_APPKEY', '')
    secret = os.environ.get('KIS_APPSECRET', '')
    try:
        try: token = kis_client.get_token(key, secret) if key and secret else None
        except Exception: token = None
        now = datetime.now(KST)
        start, end = (now-timedelta(days=14)).strftime('%Y%m%d'), now.strftime('%Y%m%d')
        for entry in CATALOG:
            code = entry[5]
            try:
                if entry[0] == 'kr': value = domestic_quote(code)
                else:
                    if not token: raise ValueError('KIS not configured')
                    data = kis_client._get_domestic_quote(token, key, secret,
                        '/uapi/overseas-price/v1/quotations/inquire-daily-chartprice', 'FHKST03030100',
                        {'FID_COND_MRKT_DIV_CODE':'N', 'FID_INPUT_ISCD':code, 'FID_INPUT_DATE_1':start,
                         'FID_INPUT_DATE_2':end, 'FID_PERIOD_DIV_CODE':'D'}, timeout=5)
                    value = foreign_quote(data)
                with _guard: _rows[code] = value
            except Exception:
                with _guard:
                    old = _rows.get(code)
                    _rows[code] = dict(old, status='stale') if old and old.get('price') else {'status':'unavailable', 'price':None, 'changeRate':None, 'asOfDate':None, 'receivedAt':None}
            with _guard: _completed += 1
            if entry[0] != 'kr': time.sleep(.25)
    except Exception:
        with _guard:
            for code, old in _rows.items(): old['status'] = 'stale'
    finally:
        with _guard:
            try: atomic_json(PATH, {'version':1, 'rows':_rows})
            except OSError: pass
            _running = False


def snapshot():
    global _running, _attempt, _loaded, _completed
    with _guard:
        if not _loaded:
            try:
                saved = json.loads(PATH.read_text(encoding='utf-8'))
                if saved.get('version') == 1:
                    _rows.update({k:dict(v, status='stale') for k,v in saved.get('rows',{}).items() if k in {r[5] for r in CATALOG}})
            except (OSError, ValueError, TypeError): pass
            _loaded = True
        if not _running and time.time()-_attempt >= TTL:
            _attempt = time.time(); _completed = 0; _running = True
            threading.Thread(target=_refresh, name='world-indices-refresh', daemon=True).start()
        items = []
        for iso, country, region, lon, lat, code, name in CATALOG:
            value = copy.deepcopy(_rows.get(code) or {'status':'pending' if _running else 'unavailable', 'price':None, 'changeRate':None, 'asOfDate':None, 'receivedAt':None})
            items.append(dict(value, iso=iso, country=country, region=region, lon=lon, lat=lat, code=code, name=name, source='KIS', timePrecision='date', delayStatus='not_provided'))
        return {'items':items, 'refreshing':_running, 'completed':_completed, 'total':len(CATALOG),
                'cacheSeconds':TTL, 'source':'KIS', 'liveVerified':False,
                'notice':'KIS 최신 조회 일봉 · 체결 시각과 지연 여부 미제공. 실시간 시세로 보장하지 않습니다.'}
