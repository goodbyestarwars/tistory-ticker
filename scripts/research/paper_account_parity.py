# -*- coding: utf-8 -*-
"""운영 모의 계좌(paper_account)를 5년 자료로 돌려 연구 계산(fan_leader_account)과 대조한다. 운영 파일·DB는 쓰지 않는다.
사용: python paper_account_parity.py <패널 폴더> <d1 폴더> <cloud-vm 폴더>"""
import bisect, json, sys
import numpy as np
from edge_concepts_lib import Lab
sys.path.insert(0, sys.argv[3])
import paper_account as pa
L = Lab(sys.argv[1], sys.argv[2], tvmin=3e9); g = L.g
q = np.where((g('ma224_ang20') >= 2.5) & (g('ma_tangle') >= .4) & (g('bb_hug_up') >= 3) & (g('bb_pctb') >= .8) & L.base)[0]
rank = np.nan_to_num(np.asarray(g('rs60') if 'rs60' in L.na + L.x2 else g('ret20'), float)); by = {}
for k in q: by.setdefault(str(L.date[k]), []).append((-rank[k], L.codes[L.sid[k]]))
cache = {}
def load(c):
    if c not in cache: b = [dict(date=str(int(x[0])), open=x[1], high=x[2], low=x[3], close=x[4], volume=1) for x in json.load(open('/home/ubuntu/lab5y/cache/%s.json' % c))['px'] if x[1] and x[2] and x[3]]; cache[c] = (b, [x['date'] for x in b])
    return cache[c]
def bars_of(c, d): b, k = load(c); return b[:bisect.bisect_right(k, d)]
cal = [str(int(d)) for d in np.unique(L.date)]
for key, cap in [(k, c) for k in ('fanLeader', 'fanLeaderMa20') for c in (10_000_000, 10_000_000_000)]:
    cfg = dict(pa.ACCOUNTS[key], startDate=cal[0], capital=cap); st = pa.new_state(cfg)
    pa.advance(st, cfg, cal, lambda d: [dict(code=c, name=L.names.get(c, c), date=d) for _, c in sorted(by.get(d, []))], bars_of); s = pa.summarize(st)
    why = {}
    for x in st['skipped']: why[x['reason']] = why.get(x['reason'], 0) + 1
    print('%s 시작금 %d만원: %.2f배' % (key, cap / 1e4, s['value'] / cap), s, why, '제외', sum(t['reason'] == 'excluded' for t in st['trades']))
