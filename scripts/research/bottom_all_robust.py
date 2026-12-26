# -*- coding: utf-8 -*-
"""바닥 지표 전수 비교 4단계: 최종 후보(CCI -200 + 60일선 -30% + MACD 다이버전스)의 우연 여부. 연구 전용.
a 매도 28가지 계좌, b 조건 바꾸기, c 고르기 기간만 보고 뽑은 상위 조합들의 계좌, d 같은 날 '60일선 -30%' 종목 무작위 대조, 몰림·상장폐지 가정."""
import itertools
from multiprocessing import Pool
import numpy as np
from bottom_all_check import *
A = c2 & d70 & dv['MACD']
def job(a):
    k, n, m, g = a
    if k == 'd':
        rng = np.random.default_rng(int(n)); pool = {}; out = np.zeros(len(D), bool); want = np.bincount(P[A], minlength=len(kd)); w = np.where(d70)[0]; w = w[rng.permutation(len(w))]; seen = np.zeros(len(kd), int)
        for b in w:
            if seen[P[b]] < want[P[b]]: out[b] = True; seen[P[b]] += 1
        m = out
    i = indep(m, g); r = R[i, g]; t = D[i] < 20250101; q = np.array([acct(m, g, s) for s in range(4)]); y = D[i] // 10000
    return k, n, g, len(i), r[t].mean() * 100, r[~t].mean() * 100 if (~t).any() else 0, (r > 0).mean() * 100, np.median(q[:, 0]), np.median(q[:, 1]) * 100, np.median(q[:, 3]), sum(r[y == v].mean() > 0 for v in range(2021, 2027) if (y == v).any())
if __name__ == '__main__':
    J = [('a', '', A, g) for g in range(len(EX))]
    for lo, dd, dvn in itertools.product(('CCI|-150 아래', 'CCI|-200 아래', '볼린저|하단 2.5배 이탈', '볼린저|하단 아래 마감', 'RSI|14일 25↓', 'RSI|14일 30↓'), ('이격도|60일선 70% 아래', '이격도|60일선 80% 아래', '이격도|20일선 80% 아래', '낙폭|60일 고점 -40%↓', '이격도|224일선 50% 아래'), ('RSI', 'MACD', 'MFI', 'OBV')): J.append(('b', '%s + %s + %s' % (lo, dd, dvn), x(lo) & x(dd) & dv[dvn], g20))
    for nm, m, g in (('224일선50+OBV다이버+공급계약', f50 & dv['OBV'] & x('공시|60일내 공급계약'), g20), ('224일선50+CMF-0.2+기관전환', f50 & x('CMF|-0.2 아래') & x('수급|기관 매도→매수 전환'), g60), ('RSI30돌파+224일선50+장대양봉', x('RSI|30 상향돌파') & f50 & x('봉|장대양봉 5%↑'), g20), ('CCI200+60일선70+MACD다이버', A, g20), ('하단아래+224일선50+개인투매', b2 & f50 & x('수급|개인 투매(5일 -5%↓)'), g20), ('하단찍고안+224일선50+외국인', x('볼린저|하단 찍고 안에서 마감') & f50 & x('수급|외국인 5일 순매수 5%↑'), g20), ('볼린저2.5+60일선70+MFI다이버', b25 & d70 & dv['MFI'], g20), ('스토10+60일선70+기관전환', x('스토캐스틱|10 아래') & d70 & x('수급|기관 매도→매수 전환'), g20), ('얼티밋+224일선50+저점높임', x('얼티밋|30 아래') & f50 & x('저점|저점 높임'), g60), ('ROC20+장대음봉+공급계약', x('ROC|20일 -30%↓') & x('봉|장대음봉 -7%↓') & x('공시|60일내 공급계약'), g20), ('ROC10+250일신저가+공급계약', x('ROC|10일 -20%↓') & x('저점|250일 신저가') & x('공시|60일내 공급계약'), g60), ('볼린저2.5+60일선80+OBV', b25 & d80 & x('OBV|20일선 위'), g60)): J.append(('c', nm, m, g))
    J += [('e', '평상시만', A & calm, g20), ('e', '급락한 날만', A & ~calm, g20), ('e', '최근 흑자만', A & x('실적|최근 분기 흑자'), g20), ('e', 'KOSPI 60일선 위', A & x('시장|KOSPI 60일선 위'), g20), ('e', 'KOSPI 60일선 아래', A & ~x('시장|KOSPI 60일선 위'), g20)] + [('d', str(s), None, g20) for s in range(24)]
    with Pool(4) as p: O = p.map(job, J, 2)
    F = lambda o: '%-52s %-20s %4d건 %+.1f/%+.1f 승%.0f%% 계좌 %.2f배 낙폭 %.0f%% 1회 %+.1f%% 플러스 %d년' % ((o[1], en[o[2]]) + o[3:])
    for k in 'ace': print('\n[%s]' % k); [print(F(o)) for o in O if o[0] == k]
    b = sorted((o for o in O if o[0] == 'b'), key=lambda o: -o[7]); v = np.array([o[7] for o in b]); print('\n[b] 조건 바꾸기 %d가지: 계좌 중앙 %.2f배, 1배↑ %.0f%%, 2배↑ %.0f%%' % (len(b), np.median(v), (v > 1).mean() * 100, (v > 2).mean() * 100)); [print(F(o)) for o in b[:12]]
    for s in ('CCI|-200', 'CCI|-150', '볼린저|하단 2.5', '볼린저|하단 아래', 'RSI|14일 25', 'RSI|14일 30', '60일선 70%', '60일선 80%', '20일선 80%', '60일 고점', '224일선 50%', '+ RSI', '+ MACD', '+ MFI', '+ OBV'): print('  ', s, '중앙 %.2f배' % np.median([o[7] for o in b if s in o[1]]))
    d = np.array([o[7] for o in O if o[0] == 'd']); print('\n[d] 같은 날 같은 수의 60일선-30%% 종목 무작위 24번: 계좌 중앙 %.2f배 최고 %.2f배, 신호평균 %+.1f/%+.1f' % (np.median(d), d.max(), np.mean([o[4] for o in O if o[0] == 'd']), np.mean([o[5] for o in O if o[0] == 'd'])))
    i = indep(A, g20); r = R[i, g20]; u, c = np.unique(D[i], return_counts=True); top = np.argsort(-c)[:5]; print('몰린 날', [(int(u[t]), int(c[t]), round(float(r[D[i] == u[t]].mean() * 100), 1)) for t in top]); mn = np.unique(D[i] // 100); ms = np.array([r[D[i] // 100 == q].mean() for q in mn]); print('달 단위: %d달 중 플러스 %d달, 평균 %+.1f%%, 최고 3달 빼면 %+.1f%%' % (len(mn), (ms > 0).sum(), ms.mean() * 100, np.sort(ms)[:-3].mean() * 100)); print('최근 신호', [(int(D[j]), '%06d' % Q[j], round(float(R[j, g20] * 100), 1)) for j in i[np.argsort(D[i])][-8:]])
