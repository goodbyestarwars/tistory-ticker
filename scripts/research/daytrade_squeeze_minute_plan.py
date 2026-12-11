# -*- coding: utf-8 -*-
"""수렴 돌파 단타 분봉 검증용 수집 대상 선정 (연구용, 2026-11-22 사용자 승인 "새로 받아").

일봉 캐시(lab5y/cache)에서 2026-05-04~2026-11-13 사이의 (신호일 t, 거래일 t+1)를 골라 items JSON 으로 낸다.
처리군 P3: t일까지 3일 연속 저점 상승·고점 하락 & t+1 고가가 t 고가 이상(돌파 발생) → 최대 600건 무작위(시드 고정).
대조군 CTL: 같은 t+1 날짜에서 P3가 아니면서 돌파한 유동 종목, 처리군 1건당 3건 무작위.
유동성·상한가 제외는 daytrade_squeeze_study 와 같다. items 에는 분석에 필요한 t일 값(고가·종가)을 함께 담는다.
실행(서버): python daytrade_squeeze_minute_plan.py <lab5y> <out_items.json>
"""
import json
import os
import random
import sys

START, END = '20260504', '20261113'
MIN_AMT = 3e9
MAX_P3 = 600


def main(lab, out):
    p3, pool = [], {}
    for f in sorted(x for x in os.listdir(os.path.join(lab, 'cache')) if x.endswith('.json')):
        px = [r for r in json.load(open(os.path.join(lab, 'cache', f), encoding='utf-8'))['px'] if r[1] > 0 and r[2] > 0 and r[3] > 0 and r[4] > 0]
        code = f[:-5][:6]
        for i in range(24, len(px) - 1):
            nd = px[i + 1][0]
            if not (START <= nd <= END):
                continue
            t, nx = px[i], px[i + 1]
            amt = sum(px[j][4] * px[j][5] for j in range(i - 20, i)) / 20
            if amt < MIN_AMT or t[4] < 1000 or nx[5] <= 0 or nx[1] / t[4] - 1 >= 0.29 or nx[2] < t[2]:
                continue
            sq = lambda k: px[k][3] > px[k - 1][3] and px[k][2] < px[k - 1][2]
            item = {'code': code, 'day': '%s-%s-%s' % (nd[:4], nd[4:6], nd[6:]), 'prevHigh': t[2], 'prevClose': t[4]}
            if sq(i) and sq(i - 1):
                p3.append(dict(item, kind='P3'))
            else:
                pool.setdefault(nd, []).append(dict(item, kind='CTL'))
    rng = random.Random(20261122)
    if len(p3) > MAX_P3:
        p3 = rng.sample(p3, MAX_P3)
    ctl = []
    for it in p3:
        nd = it['day'].replace('-', '')
        cand = [c for c in pool.get(nd, []) if c['code'] != it['code']]
        ctl.extend(rng.sample(cand, min(3, len(cand))))
    seen, items = set(), []
    for it in p3 + ctl:
        k = (it['code'], it['day'])
        if k not in seen:
            seen.add(k)
            items.append(it)
    rng.shuffle(items)
    json.dump({'items': items}, open(out, 'w', encoding='utf-8'), ensure_ascii=False)
    print('P3', len(p3), 'CTL', len(ctl), 'items', len(items))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
