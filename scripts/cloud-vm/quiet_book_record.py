# -*- coding: utf-8 -*-
"""아직 오르지 않은 종목까지 포함한 호가·체결강도 1분 기록 (연구 전용, 주문 없음, 2026-12-27 사용자 승인 "기록해").

기존 호가 기록(scripts/research/live_orderbook_watch.py)은 코스닥 상승 상위 종목만 남겨 '오르기 직전' 호가를 볼 수 없었다.
키움 ka10095는 한 번에 100종목의 총 매도·매수 잔량, 1호가 잔량, 체결강도를 준다. 1분봉이 있는 연구 종목
(/var/lib/minute_lab/universe.json, 868종목)을 거래일 08:40~15:31에 1분마다 9번 조회로 받아
/var/lib/minute_lab/book/<날짜>.csv.gz에 이어 쓰고 끝난다. KRX 정규장 호가이며 NXT 호가는 섞지 않는다.

- 화면 시세와 같은 앱키를 쓰므로 초당 한 번만 부르고, 유량 초과 응답이면 재시도하지 않고 그 묶음을 건너뛴다.
- 못 받은 값은 빈칸으로 둔다. 0이나 직전 값으로 채우지 않는다. quoteT(호가 시각)로 멈춘 호가를 가려낸다.
- 조용한 종목만 고르는 일은 분석할 때 한다(여기서 거르면 나중에 기준을 바꿀 수 없다).
사용: python quiet_book_record.py [--out <폴더>] [--once]
"""
import csv
import gzip
import json
import os
import sys
import time
from datetime import datetime, timedelta, timezone

import broker_quotes
import kiwoom_client
from market_calendar import is_kr_trading_day
from snapshot_io import atomic_json

KST = timezone(timedelta(hours=9))
OUT = '/var/lib/minute_lab'
START, END = (8, 40), (15, 31)      # 장전 동시호가부터 종가 단일가까지
AT_SEC = 40                         # 매분 40초에 시작해 그 분이 끝나기 전에 마친다(다음 분 시가 매수를 가정하기 위해)
GAP_SEC = 1.0
COLUMNS = ['t', 'code', 'price', 'vol', 'value', 'sellTot', 'buyTot', 'sell1', 'buy1', 'ask1', 'bid1',
           'strength', 'expPrice', 'expQty', 'quoteT']


def _text(value, signed=False):
    """숫자면 짧은 문자열, 아니면 빈칸. 가격의 +/-는 방향 표시라 떼고(signed=False), 잔량 0은 0으로 남긴다."""
    number = broker_quotes._number(value)
    if number is None:
        return ''
    return '%g' % (number if signed else abs(number)) if abs(number) < 1e6 else '%d' % abs(number)


def row(raw, stamp):
    code = str(raw.get('stk_cd') or '').split('_')[0]
    price = _text(raw.get('cur_prc'))
    if len(code) != 6 or price in ('', '0'):
        return None
    quote_t = str(raw.get('bid_tm') or '').strip()
    return [stamp, code, price, _text(raw.get('trde_qty')), _text(raw.get('trde_prica')),
            _text(raw.get('tot_sel_req')), _text(raw.get('tot_buy_req')), _text(raw.get('pri_sel_req')), _text(raw.get('pri_buy_req')),
            _text(raw.get('sel_bid')), _text(raw.get('buy_bid')), _text(raw.get('cntr_str')),
            _text(raw.get('exp_cntr_pric')), _text(raw.get('exp_cntr_qty')), quote_t if quote_t.isdigit() else '']


def fetch(codes, clock=lambda: datetime.now(KST), sleep=time.sleep):
    """한 바퀴. (행, 못 받은 묶음 수, 유량 초과 수). 한 묶음이 실패해도 나머지는 계속한다."""
    rows, missed, limited = [], 0, 0
    for start in range(0, len(codes), broker_quotes.BATCH):
        if start:
            sleep(GAP_SEC)
        try:
            payload = kiwoom_client.call_tr(broker_quotes._token(), 'ka10095', broker_quotes.PATH,
                                            {'stk_cd': '|'.join(codes[start:start + broker_quotes.BATCH])})
            if str(payload.get('return_code')) != '0':
                missed += 1
                limited += bool(kiwoom_client.is_rate_limited(None, payload))
                continue
            stamp = clock().strftime('%H%M%S')
            rows += [r for r in (row(raw, stamp) for raw in payload.get('atn_stk_infr') or []) if r]
        except Exception as exc:  # noqa: BLE001 - 하루 기록이 한 번의 통신 실패로 끊기지 않게
            missed += 1
            limited += bool(kiwoom_client.is_rate_limited(None, None, str(exc)))
    return rows, missed, limited


def append(path, rows):
    """gzip 묶음을 이어 붙인다. 중간에 꺼져도 앞서 쓴 분은 읽을 수 있다."""
    new = not os.path.exists(path) or os.path.getsize(path) == 0
    with gzip.open(path, 'at', encoding='utf-8', newline='') as stream:
        writer = csv.writer(stream)
        if new:
            writer.writerow(COLUMNS)
        writer.writerows(rows)


def next_run(now):
    """다음 기록 시각. 오늘 기록이 끝났으면 None."""
    first = now.replace(hour=START[0], minute=START[1], second=AT_SEC, microsecond=0)
    last = now.replace(hour=END[0], minute=END[1], second=AT_SEC, microsecond=0)
    at = max(first, now.replace(second=AT_SEC, microsecond=0))
    if at < now:
        at += timedelta(minutes=1)
    return at if at <= last else None


def run(out=OUT, once=False, clock=lambda: datetime.now(KST), sleep=time.sleep):
    now = clock()
    if not once and not is_kr_trading_day(now):
        print(now.isoformat(timespec='seconds'), '휴장일: 건너뜀', flush=True)
        return 0
    with open(os.path.join(OUT if once else out, 'universe.json'), encoding='utf-8') as stream:
        codes = json.load(stream)['codes']
    folder = os.path.join(out, 'book')
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, now.strftime('%Y%m%d') + '.csv.gz')
    status = {'date': now.strftime('%Y%m%d'), 'startedAt': now.isoformat(timespec='seconds'), 'total': len(codes),
              'cycles': 0, 'rows': 0, 'missedBatches': 0, 'rateLimited': 0, 'finishedAt': None}

    def save():
        status['updatedAt'] = clock().isoformat(timespec='seconds')
        atomic_json(os.path.join(out, 'book_status.json'), status)

    while True:
        if not once:
            at = next_run(clock())
            if at is None:
                break
            sleep(max(0.0, (at - clock()).total_seconds()))
        rows, missed, limited = fetch(codes, clock, sleep)
        if rows:
            append(path, rows)
        status['cycles'] += 1
        status['rows'] += len(rows)
        status['missedBatches'] += missed
        status['rateLimited'] += limited
        if once or status['cycles'] % 10 == 1:
            save()
        if once:
            break
        sleep(1)      # 같은 분을 두 번 돌지 않게 한다
    status['finishedAt'] = clock().isoformat(timespec='seconds')
    save()
    print(json.dumps(status, ensure_ascii=False), flush=True)
    # 절반도 못 받은 날은 실패로 끝내 시스템 상태에 '오류'로 보이게 한다. 시간이 지나 할 일이 없던 실행은 정상이다.
    return 1 if status['cycles'] and status['rows'] < status['cycles'] * len(codes) * .5 else 0


if __name__ == '__main__':
    args = sys.argv[1:]
    sys.exit(run(args[args.index('--out') + 1] if '--out' in args else OUT, '--once' in args))
