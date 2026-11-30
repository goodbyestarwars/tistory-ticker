# -*- coding: utf-8 -*-
"""코스피200 야간선물 종목코드 마스터파일(fo_cme_code.mst) 다운로드+파싱.
KIS 공식 파서(examples_user/stocks_info/domestic_cme_future_code.py)와 동일한 고정폭 필드 규격.
근월물(가장 가까운 미도래 만기)을 자동 선택 - 분기별 만기 롤오버를 하드코딩하지 않기 위함."""

import io
import re
import urllib.request
import zipfile
from datetime import date, datetime, timedelta, timezone

KST = timezone(timedelta(hours=9))
# 최종거래일 주간장은 15:20에 끝나고 그날 18:00 야간장부터는 다음 월물이 거래된다. 그 사이 시각이면 어느 값이든 같다.
ROLL_MINUTE = 15 * 60 + 45

MST_URL = 'https://new.real.download.dws.co.kr/common/master/fo_cme_code.mst.zip'


def _download_mst_text():
    req = urllib.request.Request(MST_URL, headers={'User-Agent': 'Mozilla/5.0'})
    with urllib.request.urlopen(req, timeout=20) as res:
        zip_bytes = res.read()
    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
        name = zf.namelist()[0]
        return zf.read(name).decode('cp949')


def parse_outright_contracts(mst_text):
    """상품종류='1'(단순 선물, 스프레드 제외)만 {code, expiry_yyyymm} 리스트로 반환.
    고정폭 필드: 상품종류 row[0:1], 단축코드 row[1:10], 한글종목명 row[22:63]에 'F YYYYMM' 형태로
    만기월이 들어있다(실측 확인)."""
    contracts = []
    for line in mst_text.splitlines():
        if not line or line[0] != '1':
            continue
        code = line[1:10].strip()
        label = line[22:63].strip()
        m = re.search(r'(20\d{4})', label)
        if not code or not m:
            continue
        contracts.append({'code': code, 'expiry_yyyymm': int(m.group(1))})
    return contracts


def expiry_date(yyyymm):
    """코스피200 선물 최종거래일: 만기월 둘째 목요일, 휴장이면 그 앞 거래일."""
    year, month = divmod(int(yyyymm), 100)
    first = date(year, month, 1)
    day = first + timedelta(days=(3 - first.weekday()) % 7 + 7)
    try:
        import market_calendar
        for _ in range(7):
            if market_calendar.is_kr_trading_day(day):
                break
            day -= timedelta(days=1)
    except ImportError:
        pass
    return day


def is_rolled(yyyymm, now=None):
    """그 월물의 최종거래일 주간장이 끝났으면 True - 그날 저녁 야간장부터는 다음 월물이다.

    2026-12-01: 예전에는 '이번 달 이상'만 봐서 만기일(예: 2026-12-10) 저녁 야간장과 그 달 말까지
    이미 끝난 월물을 구독할 수 있었다(마스터 파일이 만기 당일에도 그 월물을 싣고 있으면)."""
    now = (now or datetime.now(KST)).astimezone(KST)
    last = expiry_date(yyyymm)
    today = now.date()
    return today > last or (today == last and now.hour * 60 + now.minute >= ROLL_MINUTE)


def front_month(now=None, contracts=None):
    """아직 롤오버되지 않은 가장 가까운 월물 {code, expiry_yyyymm}."""
    if contracts is None:
        contracts = parse_outright_contracts(_download_mst_text())
    if not contracts:
        raise RuntimeError('fo_cme_code.mst에서 야간선물 종목을 찾지 못함')
    upcoming = [c for c in contracts if not is_rolled(c['expiry_yyyymm'], now)]
    pool = sorted(upcoming or contracts, key=lambda c: c['expiry_yyyymm'])  # 전부 지났으면(마스터 갱신 지연) 가장 가까운 것
    return dict(pool[0])


def get_front_month_code():
    """기존 호출부 호환: 근월물 단축코드."""
    return front_month()['code']


if __name__ == '__main__':
    print(get_front_month_code())
