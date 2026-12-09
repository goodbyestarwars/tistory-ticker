# -*- coding: utf-8 -*-
"""사전 스캔 후보의 장중 진입 타이밍 검증 (연구 전용, 주문 연결 없음 - 2026-12-09 사용자 "ㅇㅇ").

질문: 사전 스캔(일봉 20:10) 후보를 다음 날 시가에 사는 것(A)보다, 장중 가격선 돌파를 보고 사는 것이 나은가.
신호: ~/menu_sig_*.tsv(primary)·~/edge_sig.tsv·~/qlp_sig.tsv 중 6개 검색기, 신호일 2025-12-01 이후(키움 분봉 보관 한계).
  같은 검색기·종목은 gap(단타·스윙 5, 중장기 20거래일) 안 신호를 하나로, 20일 평균 거래대금 10억 이상, 검색기당 최대 250건(고정 시드).
진입(신호 다음 거래일 D+1부터 3거래일 창, 5분봉):
  A 시가: D+1 시가.
  B 돌파: 신호일 고가를 처음 넘는 5분봉에서 max(신호일 고가, 그 봉 시가) + 0.2% 체결 불리.
  C 돌파+거래량: B와 같되 그 5분봉 거래량 ≥ 직전 20개 5분봉 평균의 2배.
  D 눌림 지정가: 신호일 종가 -3%에 닿으면 min(지정가, 그 봉 시가).
청산(모든 방식 같은 날): 신호일부터 H거래일 뒤 종가(단타 3, 스윙 10, 중장기 20). 비용 0.7%.
실행: phase select(ubuntu) → phase fetch(키 보유 계정) → phase eval(ubuntu).
"""
import glob, json, os, random, sys, time

HOME = os.path.expanduser('~')
OUT = '/tmp/entry_study'
SCAN = {'revSideBreakout': 3, 'trendBreakout': 10, 'quietLeaderPullback': 10, 'bottomFormation': 10,
        'longTermQuality': 20, 'pullbackRebreak': 20}
START, CAP, COST = '20251201', 250, 0.007


def px(code, cache={}):
    if code not in cache:
        p = os.path.join('/home/ubuntu/lab5y/cache', code + '.json')
        cache[code] = json.load(open(p))['px'] if os.path.exists(p) else []
    return cache[code]


def select():
    raw = {}
    for f in glob.glob(HOME + '/menu_sig_*.tsv'):
        for l in open(f):
            c, d, g, k = l.split('\t')[:4]
            if k == 'primary' and g in SCAN and d >= START:
                raw.setdefault(g, set()).add((c.zfill(6), d))
    for f in ('edge_sig.tsv', 'qlp_sig.tsv'):
        for l in open(HOME + '/' + f):
            c, d, s = l.rstrip('\n').split('\t')[:3]
            if s in SCAN and d >= START:
                raw.setdefault(s, set()).add((c.zfill(6), d))
    rnd = random.Random(20261209)
    out = []
    for g, rows in raw.items():
        gap = 20 if SCAN[g] >= 20 else 5
        keep, last = [], {}
        for c, d in sorted(rows, key=lambda x: (x[0], x[1])):
            p = px(c)
            idx = {r[0]: i for i, r in enumerate(p)}
            i = idx.get(d)
            if i is None or i + SCAN[g] >= len(p) or i < 20:
                continue
            amt = sum(r[4] * r[5] for r in p[i - 19:i + 1]) / 20
            if amt < 1e9 or (c in last and i - last[c] < gap):
                continue
            last[c] = i
            keep.append({'scanner': g, 'code': c, 'd': d})
        rnd.shuffle(keep)
        out += keep[:CAP]
        print(g, len(rows), '->', len(keep), 'use', min(CAP, len(keep)))
    os.makedirs(OUT, exist_ok=True)
    json.dump(out, open(OUT + '/signals.json', 'w'))


def fetch():
    sys.path.insert(0, '/home/goodbyestarwars/kiwoom-api'); os.chdir('/home/goodbyestarwars/kiwoom-api')
    import batch_scan, kiwoom_client, datetime as dt
    batch_scan.load_dotenv()
    tok = kiwoom_client.get_token(os.environ['KIWOOM_APPKEY'], os.environ['KIWOOM_SECRETKEY'])
    sig = json.load(open(OUT + '/signals.json'))
    os.makedirs(OUT + '/min', exist_ok=True)
    n = 0
    for s in sig:
        fn = '%s/min/%s_%s.json' % (OUT, s['code'], s['d'])
        if os.path.exists(fn):
            continue
        base = (dt.datetime.strptime(s['d'], '%Y%m%d') + dt.timedelta(days=6)).strftime('%Y%m%d')
        try:
            r = kiwoom_client.call_tr(tok, 'ka10080', '/api/dostk/chart',
                                      {'stk_cd': s['code'], 'tic_scope': '5', 'upd_stkpc_tp': '1', 'base_dt': base})
            rows = r.get('stk_min_pole_chart_qry') or []
        except Exception as e:
            rows = {'error': str(e)[:200]}
        json.dump(rows, open(fn, 'w'))
        n += 1
        if n % 100 == 0:
            print('fetched', n, flush=True)
        time.sleep(0.4)
    print('done', n)


def bars(code, d):
    fn = '%s/min/%s_%s.json' % (OUT, code, d)
    rows = json.load(open(fn)) if os.path.exists(fn) else []
    if not isinstance(rows, list):
        return []
    out = []
    for r in rows:
        try:
            t = r['cntr_tm']; o, h, l, c = (abs(float(r[k])) for k in ('open_pric', 'high_pric', 'low_pric', 'cur_prc'))
            out.append((t[:8], t[8:12], o, h, l, c, float(r['trde_qty'] or 0)))
        except (KeyError, ValueError, TypeError):
            continue
    return sorted(out)


def evaluate():
    import statistics as st
    sig = json.load(open(OUT + '/signals.json'))
    res = {}
    for s in sig:
        g, H = s['scanner'] + ('|up' if s['d'] < '20260601' else '|down'), SCAN[s['scanner']]
        p = px(s['code']); idx = {r[0]: i for i, r in enumerate(p)}; i = idx[s['d']]
        hi0, c0 = p[i][2], p[i][4]
        days = [p[i + k][0] for k in (1, 2, 3)]
        exitp = p[i + H][4]
        allb = bars(s['code'], s['d'])
        m = [b for b in allb if b[0] in days]
        prev = [b for b in allb if b[0] <= s['d']]
        if not m or m[0][0] != days[0]:
            res.setdefault(g, {}).setdefault('nominute', []).append(1); continue
        # 일봉 캐시와 분봉의 수정주가 기준이 다를 수 있다(분할·병합): D+1 마지막 5분봉 종가를 D+1 일봉 종가에 맞춰 비율 보정.
        last1 = [x for x in m if x[0] == days[0]][-1]
        k = p[i + 1][4] / last1[5] if last1[5] else 1.0
        m = [(x[0], x[1], x[2] * k, x[3] * k, x[4] * k, x[5] * k, x[6]) for x in m]
        # 기존 연구와 같은 규칙: 신호일~청산일 사이 하루 ±30.5% 넘는 일봉(수정주가 오류)이 끼면 뺀다.
        if any(abs(p[j][4] / p[j - 1][4] - 1) > 0.305 for j in range(i + 1, i + H + 1)) or abs(k - 1) > 0.02 and abs(p[i + 1][1] / (m[0][2]) - 1) > 0.02:
            res.setdefault(g, {}).setdefault('adjskip', []).append(1); continue
        R = res.setdefault(g, {})
        a = (exitp / p[i + 1][1] - 1) - COST
        R.setdefault('A', []).append(a)
        hist = [b[6] for b in prev][-20:]
        b_e = c_e = d_e = None
        for j, b in enumerate(m):
            vols = (hist + [x[6] for x in m[:j]])[-20:]
            if b_e is None and b[3] >= hi0:
                b_e = max(hi0, b[2]) * 1.002
            if c_e is None and b[3] >= hi0 and vols and b[6] >= 2 * (sum(vols) / len(vols)):
                c_e = max(hi0, b[2]) * 1.002
            if d_e is None and b[4] <= c0 * 0.97:
                d_e = min(c0 * 0.97, b[2])
        # E: 시가 매수 후 3거래일 안에 신호일 고가 돌파가 없으면 D+3 종가 정리(시간 손절), 있으면 A와 같이 보유.
        R.setdefault('E', []).append(a if b_e is not None else (p[i + 3][4] / p[i + 1][1] - 1) - COST)
        for k, e in (('B', b_e), ('C', c_e), ('D', d_e)):
            if e is None:
                R.setdefault(k + '_miss_A', []).append(a)
            else:
                R.setdefault(k, []).append((exitp / e - 1) - COST)
                R.setdefault(k + '_hit_A', []).append(a)
    def fmt(v):
        if not v: return 'n0'
        return 'n%d avg %+.2f%% med %+.2f%% win %d%%' % (len(v), 100 * st.mean(v), 100 * st.median(v), 100 * sum(x > 0 for x in v) / len(v))
    out = {}
    for g, R in res.items():
        print('==', g, 'H', SCAN[g.split('|')[0]], 'no-minute', len(R.get('nominute', [])), 'adj-skip', len(R.get('adjskip', [])))
        for k in ('A', 'E', 'B', 'B_hit_A', 'B_miss_A', 'C', 'C_hit_A', 'C_miss_A', 'D', 'D_hit_A', 'D_miss_A'):
            print('  %-9s %s' % (k, fmt(R.get(k))))
        out[g] = {k: v for k, v in R.items()}
    json.dump(out, open(OUT + '/result.json', 'w'))


if __name__ == '__main__':
    {'select': select, 'fetch': fetch, 'eval': evaluate}[sys.argv[1]]()
