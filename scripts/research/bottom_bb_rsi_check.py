# -*- coding: utf-8 -*-
"""bottom_bb_rsi.py 후보 재확인: 같은 날 아무 종목 대비, 신호일 단위 평균, 조건 흔들기, 10칸 계좌(무작위 순서 20회). 연구 전용."""
import os, sys
src = open('bottom_bb_rsi.py', encoding='utf-8').read().split("print('\\n[기준]")[0].replace('cache=True', '')
if not os.path.exists('bottom_cache.npz'): exec(src); np.savez('bottom_cache.npz', X=X, R=R, E=E, L=L, D=D, I=I, Q=Q)
else:
    exec(src.split('G = np.array(EX, float)')[0]); z = np.load('bottom_cache.npz'); X, R, E, L, D, I, Q = (z[k] for k in 'XRELDIQ'); v = {a: X[:, i] for i, a in enumerate(FN)}; tr = D < 20250101
if len(sys.argv) < 2: sys.exit()
part = sys.argv[1]
@njit
def indep(z, q, i, e):
    out = np.zeros(len(z), np.bool_); lq = -1; le = -1
    for a in range(len(z)):
        b = z[a]
        if q[b] != lq: lq = q[b]; le = -1
        if i[b] >= le: out[a] = True; le = e[b]
    return z[out]
days = kd; pos = {int(x): i for i, x in enumerate(days)}; S20, S60, NN = np.zeros(len(days)), np.zeros(len(days)), np.zeros(len(days))
PX = {}
for f in glob.glob(B + 'cache/*.json'):
    q = os.path.basename(f)[:6]
    if not (earn.get(q) and q.endswith('0')) or re.search('스팩|리츠', nm.get(q, '')): continue
    p = json.load(open(f))['px']
    if len(p) < 160: continue
    d = [int(r[0]) for r in p]; o_, k_, v_ = (np.array([r[i] for r in p], float) for i in (1, 4, 5)); n = len(d); t = cs(k_ * v_, 20) / 1e8; PX[int(q)] = (dict(zip(d, range(n))), k_)
    i = np.arange(130, n - 60); i = i[(t[i] >= 10) & (o_[i + 1] > 0)]; a = k_[i + 20] / o_[i + 1] - 1; b = k_[i + 60] / o_[i + 1] - 1; ok = (np.abs(a) < 3) & (np.abs(b) < 5); w = np.array([pos.get(d[x], -1) for x in i], int); ok &= w >= 0
    np.add.at(S20, w[ok], a[ok]); np.add.at(S60, w[ok], b[ok]); np.add.at(NN, w[ok], 1)
b20, b60 = S20 / np.maximum(NN, 1) - C, S60 / np.maximum(NN, 1) - C; P = np.array([pos.get(int(x), -1) for x in D]); g20, g60, g8, g15 = EX.index((0, 0, 20)), EX.index((0, 0, 60)), EX.index((.08, .2, 20)), EX.index((.15, 0, 60))
def acct(z, g, seed):   # 10칸, 칸당 자산 1/10, 날마다 무작위 순서, 보유 중 종목은 건너뜀. 평가손 포함 낙폭
    rng = np.random.default_rng(seed); z = z[np.lexsort((rng.random(len(z)), D[z]))]; cash = 1.; hold = []; eq = []; tr_ = []; by = {}
    for x in z: by.setdefault(P[x], []).append(x)
    for t in range(min(by), len(days)):
        dd = int(days[t]); keep = []
        for (x, inv, ed) in hold:
            if dd >= ed: cash += inv * (1 + R[x, g]); tr_.append(R[x, g])
            else: keep.append((x, inv, ed))
        hold = keep; val = cash
        for x, inv, ed in hold:
            m, k_ = PX[Q[x]]; i = I[x]; j = m.get(dd); val += inv * (k_[j] / k_[i] if j is not None and j > i else 1)
        eq.append(val); used = {Q[x] for x, _, _ in hold}
        for x in by.get(t, []):
            if len(hold) >= 10: break
            if Q[x] in used or cash < val / 10 * .5: continue
            inv = min(val / 10, cash); cash -= inv; m, k_ = PX[Q[x]]; ds = DL[Q[x]]; hold.append((x, inv, ds[min(E[x, g], len(ds) - 1)])); used.add(Q[x])
    eq = np.array(eq); return eq[-1], (eq / np.maximum.accumulate(eq) - 1).min(), len(tr_), np.mean(tr_) if tr_ else 0
DL = {q: np.array(sorted(m[0])) for q, m in PX.items()}
bb, r3, dry, dp, dn = v['bbp'] <= -2, v['rsi'] <= 30, v['vr'] <= .6, v['dm224'] <= -.3, v['mup'] == 0; crash = v['calm'] == 0; so = np.lexsort((I, Q))
def show(n, m, g, ac=False):
    z = so[m[so] & ~np.isnan(R[so, g])]
    if not len(z): return
    z = indep(z, Q, I, E[:, g]); r = R[z, g]; base = (b60 if g in (g60, g15) else b20)[P[z]]; ds = np.unique(D[z]); dm_ = np.array([r[D[z] == x].mean() for x in ds]); mo = len(np.unique(D[z] // 100)); y = D[z] // 10000
    print('%-46s %-18s %5d건 %3d일 %2d달 | 고르기 %+.1f 확인 %+.1f 승%.0f%% 중앙%+.1f | 같은날 아무종목 %+.1f → 차이 %+.1f (고르기 %+.1f 확인 %+.1f) | 날짜평균 %+.1f | %s' % (n, en[g], len(z), len(ds), mo, r[tr[z]].mean() * 100, r[~tr[z]].mean() * 100 if (~tr[z]).any() else 0, (r > 0).mean() * 100, np.median(r) * 100, base.mean() * 100, (r - base).mean() * 100, (r - base)[tr[z]].mean() * 100, (r - base)[~tr[z]].mean() * 100 if (~tr[z]).any() else 0, dm_.mean() * 100, ' '.join('%+.0f(%d)' % (r[y == q].mean() * 100, (y == q).sum()) if (y == q).any() else '·' for q in range(2021, 2027))), flush=True)
    if ac:
        zz = so[m[so] & ~np.isnan(R[so, g])]; a = np.array([acct(zz, g, s) for s in range(12)]); print('      10칸 계좌: %.2f배 (%.2f~%.2f) 낙폭 %.0f%% %d건 1회 %+.2f%%' % (np.median(a[:, 0]), a[:, 0].min(), a[:, 0].max(), np.median(a[:, 1]) * 100, np.median(a[:, 2]), np.median(a[:, 3]) * 100), flush=True)
M = bb & r3 & dry & dp & dn
if part == 'a':
    for g in (g60, g15, g20): show('하단+RSI30+거래량마름+224일-30%+지수60일선아래', M, g, True)
    for n, m in (('거래량 조건 빼기', bb & r3 & dp & dn), ('224일 조건 빼기', bb & r3 & dry & dn), ('RSI 빼기', bb & dry & dp & dn), ('볼린저 빼기(하단 근처만)', r3 & dry & dp & dn), ('지수 조건 빼기', bb & r3 & dry & dp), ('지수 60일선 위에서', bb & r3 & dry & dp & ~dn), ('지수 아래+급락한 날 제외', M & ~crash), ('지수 아래+급락한 날만', M & crash), ('거래량 0.5', bb & r3 & (v['vr'] <= .5) & dp & dn), ('거래량 0.8', bb & r3 & (v['vr'] <= .8) & dp & dn), ('224일 -20%', bb & r3 & dry & (v['dm224'] <= -.2) & dn), ('224일 -40%', bb & r3 & dry & (v['dm224'] <= -.4) & dn), ('RSI 35', bb & (v['rsi'] <= 35) & dry & dp & dn), ('RSI 25', bb & (v['rsi'] <= 25) & dry & dp & dn)): show(n, m, g60)
else:
    for n, m in (('하단+RSI30', bb & r3), ('하단+RSI30+지수60일선아래', bb & r3 & dn), ('하단+RSI30+지수아래+급락일제외', bb & r3 & dn & ~crash), ('하단+RSI30+급락한 날', bb & r3 & crash), ('하단+RSI30+평상시', bb & r3 & ~crash)):
        for g in (g8, g20, g60): show(n, m, g, g != g20)
print(int(time.time() - t0), '초')
