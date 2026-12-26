# -*- coding: utf-8 -*-
"""바닥 지표 전수 비교 3단계: 상위 조합의 조건 흔들기, 평상시/급락 나누기, 상위 5% 빼기, 10칸 계좌(무작위 순서 12회). 연구 전용."""
import json, sys
from multiprocessing import Pool
import numpy as np
from bottom_all_build import EX, en, B, kd
z = np.load('bottom_all.npz'); X, R, E, L, D, I, Q, FN = (z[k] for k in ('X', 'R', 'E', 'L', 'D', 'I', 'Q', 'FN')); FN = list(FN); Bs = z['Bm'][np.searchsorted(z['days'], D)]
x = lambda n: X[:, FN.index(n)]; P = np.searchsorted(kd, D); calm = x('시장|평상시'); so = np.lexsort((I, Q)); PX = {}
def px(q):
    if q not in PX: p = json.load(open(B + 'cache/%06d.json' % q))['px']; PX[q] = (np.array([int(r[0]) for r in p]), np.array([r[4] for r in p], float))
    return PX[q]
def indep(m, g):
    out = []; lq = le = -1
    for b in so[m[so] & ~np.isnan(R[so, g])]:
        if Q[b] != lq: lq = Q[b]; le = -1
        if I[b] >= le: out.append(b); le = E[b, g]
    return np.array(out, int)
def acct(m, g, seed):
    rng = np.random.default_rng(seed); c = np.where(m & ~np.isnan(R[:, g]))[0]; c = c[np.lexsort((rng.random(len(c)), D[c]))]; by = {}
    for b in c: by.setdefault(P[b], []).append(b)
    cash = 1.; hold = []; eq = []; tr = []
    for t in range(min(by), len(kd)):
        dd = kd[t]; keep = []
        for b, inv, ed in hold:
            if dd >= ed: cash += inv * (1 + R[b, g]); tr.append(R[b, g])
            else: keep.append((b, inv, ed))
        hold = keep; val = cash
        for b, inv, ed in hold: d, k = px(Q[b]); j = np.searchsorted(d, dd, 'right') - 1; val += inv * k[max(j, I[b])] / k[I[b]]
        eq.append(val); used = {Q[b] for b, _, _ in hold}
        for b in by.get(t, []):
            if len(hold) >= 10: break
            if Q[b] in used or cash < val / 20: continue
            inv = min(val / 10, cash); cash -= inv; hold.append((b, inv, px(Q[b])[0][E[b, g]])); used.add(Q[b])
    eq = np.array(eq); return eq[-1], (eq / np.maximum.accumulate(eq) - 1).min(), len(tr), np.mean(tr) * 100
def show(a):
    n, m, g, ac = a; i = indep(m, g)
    if len(i) < 15: return '%-44s %-20s %d건' % (n, en[g], len(i))
    r = R[i, g]; t = D[i] < 20250101; y = D[i] // 10000; f = lambda q: r[q].mean() * 100 if q.any() else 0; ex = (r - Bs[i, g]) * 100; cut = np.sort(r)[:int(len(r) * .95)].mean() * 100
    s = '%-44s %-20s %4d건 %3d일 급락일 %2.0f%% | 고르기 %+.1f 확인 %+.1f 승%.0f%% 중앙 %+.1f 상위5%%빼면 %+.1f | 같은날대비 %+.1f/%+.1f | 바닥3%% %.0f%% +10먼저 %.0f%% | %s' % (n, en[g], len(i), len(np.unique(D[i])), (~calm[i]).mean() * 100, f(t), f(~t), (r > 0).mean() * 100, np.median(r) * 100, cut, ex[t].mean(), ex[~t].mean() if (~t).any() else 0, (L[i, 0] > -.03).mean() * 100, L[i, 2].mean() * 100, ' '.join('%+.0f(%d)' % (f(y == q), (y == q).sum()) for q in range(2021, 2027)))
    if ac: A = np.array([acct(m, g, k) for k in range(12)]); s += '\n      10칸 계좌 %.2f배(%.2f~%.2f) 낙폭 %.0f%% %d건 1회 %+.1f%%' % (np.median(A[:, 0]), A[:, 0].min(), A[:, 0].max(), np.median(A[:, 1]) * 100, np.median(A[:, 2]), np.median(A[:, 3]))
    return s
g20, g8, gm, g60 = (EX.index(e) for e in ((0, 0, 20), (.08, .2, 20), (0, -1, 20), (0, 0, 60))); dv = {k: x('다이버전스|' + k) for k in ('RSI', 'MACD', 'MFI', 'OBV')}; anyd = sum(v.astype(int) for v in dv.values()); b2, b25, c2, c15 = x('볼린저|하단 아래 마감'), x('볼린저|하단 2.5배 이탈'), x('CCI|-200 아래'), x('CCI|-150 아래'); d70, d80 = x('이격도|60일선 70% 아래'), x('이격도|60일선 80% 아래'); on = np.ones(len(D), bool); J = []
core = b2 & d70 & (anyd >= 1)
for g in (g20, g8, gm, g60): J.append(('핵심: 하단 아래+60일선-30%+다이버전스 하나↑', core, g, 1))
J += [('핵심 · 평상시만', core & calm, g20, 1), ('핵심 · 평상시만', core & calm, gm, 1), ('핵심 · 급락한 날만', core & ~calm, g20, 1)]
for n, m in (('다이버전스 빼면', b2 & d70), ('다이버전스 없는 것만', b2 & d70 & (anyd == 0)), ('60일선 조건 빼면', b2 & (anyd >= 1)), ('60일선 -20%로', b2 & d80 & (anyd >= 1)), ('볼린저 빼면', d70 & (anyd >= 1)), ('볼린저 2.5배로', b25 & d70 & (anyd >= 1)), ('CCI -200으로', c2 & d70 & (anyd >= 1)), ('CCI -150으로', c15 & d70 & (anyd >= 1)), ('다이버전스 2개↑', b2 & d70 & (anyd >= 2)), ('다이버전스 3개↑', b2 & d70 & (anyd >= 3)), ('RSI 다이버전스만', b2 & d70 & dv['RSI']), ('MACD 다이버전스만', b2 & d70 & dv['MACD']), ('MFI 다이버전스만', b2 & d70 & dv['MFI']), ('OBV 다이버전스만', b2 & d70 & dv['OBV']), ('CCI-200+MACD 다이버전스', c2 & d70 & dv['MACD']), ('CCI-200+MACD 다이버전스·평상시', c2 & d70 & dv['MACD'] & calm), ('볼린저2.5+MFI 다이버전스', b25 & d70 & dv['MFI']), ('핵심+최근 흑자', core & x('실적|최근 분기 흑자')), ('핵심+긴 아래꼬리/양봉', core & (x('봉|긴 아래꼬리') | x('봉|양봉'))), ('핵심+KOSPI 60일선 아래', core & ~x('시장|KOSPI 60일선 위')), ('핵심+KOSPI 60일선 위', core & x('시장|KOSPI 60일선 위'))): J.append((n, m, g20, n.startswith(('CCI-200', '볼린저2.5', '다이버전스 2'))))
f50 = x('이격도|224일선 50% 아래')
for n, m, g in (('평상시: 스토10+224일선-50%+공급계약', x('스토캐스틱|10 아래') & f50 & x('공시|60일내 공급계약') & calm, gm), ('평상시: RSI30돌파+224일선-50%+KOSPI5일선위', x('RSI|30 상향돌파') & f50 & x('시장|KOSPI 5일선 위') & calm, g20), ('평상시: 60일선-20%+20일선회복+이익증가', d80 & x('돌파|20일선 회복') & x('실적|영업이익 20%↑ 증가') & calm, g20), ('평상시: 224일선-30%+이익증가+자사주', x('이격도|224일선 70% 아래') & x('실적|영업이익 20%↑ 증가') & x('공시|60일내 자사주') & calm, g60), ('평상시: 120일선±3%+흑자전환+공급계약', x('이평선|120일선 ±3%') & x('실적|흑자 전환') & x('공시|60일내 공급계약') & calm, g60), ('시장: KOSPI RSI35↓', x('시장|KOSPI RSI 35↓'), g20), ('시장: KOSPI RSI35↓+핵심', x('시장|KOSPI RSI 35↓') & core, g20)): J.append((n, m, g, 1))
if __name__ == '__main__':
    with Pool(4) as p:
        for s in p.imap(show, J, 1): print(s, flush=True)
