# -*- coding: utf-8 -*-
"""미사용 최종 시험지: 일봉 캐시(2026-11-18까지)에 1분봉(09:00~15:30)을 일봉으로 묶어 붙인다. 겹치는 날로 가격·거래량 일치를 먼저 확인. 연구 전용.
원본 캐시는 건드리지 않고 <홈>/lab5y/cache 새 폴더에 쓴다. 사용: python edge_fresh_cache.py <새 홈>"""
import json, os, sys
import numpy as np
from edge_minute_build import load, DATA
new = sys.argv[1]; C = '/home/ubuntu/lab5y'; out = new + '/lab5y/cache'; os.makedirs(out, exist_ok=True)
for f in ('universe.json', 'earn.json', 'wics.json'):
    if not os.path.exists(new + '/lab5y/' + f): os.symlink(C + '/' + f, new + '/lab5y/' + f)
pr, vr, bad, n = [], [], 0, 0
for f in sorted(os.listdir(DATA)):
    code = f[:-7]; p = C + '/cache/' + code + '.json'
    if not f.endswith('.csv.gz') or not os.path.exists(p): continue
    ud, st, en, t, (o, h, l, c, v) = load(os.path.join(DATA, f)); k = np.where(ud >= 20261102)[0]
    day = {int(ud[i]): [float(o[st[i]]), float(h[st[i]:en[i]].max()), float(l[st[i]:en[i]].min()), float(c[en[i] - 1]), float(v[st[i]:en[i]].sum())] for i in k}
    d = json.load(open(p)); px = d['px']; last = int(px[-1][0]); old = {int(r[0]): r for r in px[-12:]}
    com = [x for x in old if x in day]
    if len(com) < 5: bad += 1; continue
    a = np.median([old[x][4] / day[x][3] for x in com]); b = np.median([old[x][5] / max(day[x][4], 1) for x in com]); pr.append(a); vr.append(b)
    if abs(a - 1) > .03: bad += 1; continue      # 캐시는 통합(NXT) 종가라 소폭 차이는 정상
    for x in sorted(day):
        if x > last: px.append([str(x)] + day[x][:4] + [day[x][4] * b, 0.0])
    # 액면·권리 조정으로 끊긴 종목 제외(전일 대비 31% 초과)
    cl = [r[4] for r in px[-40:]]
    if any(abs(cl[i] / cl[i - 1] - 1) > .31 for i in range(1, len(cl))): bad += 1; continue
    json.dump({'px': px[-900:], 'flow': d.get('flow')}, open(out + '/' + code + '.json', 'w')); n += 1
print('저장', n, '제외', bad, '종가비 중앙', np.median(pr), '거래량비(일봉/분봉) 분위', np.round(np.quantile(vr, [.1, .5, .9]), 3))
