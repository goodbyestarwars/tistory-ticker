import json, sys, glob
import numpy as np
A = [r for f in glob.glob(sys.argv[1] + '/single_*.json') for r in json.load(open(f))]
print('지표×구간', len(A) // 3)
for ex in ('D_S5_T20', 'W_S5_T20', 'L_S8_TR20'):
    B = [(min(x[0] for x in v), n, q, v) for e, n, q, v in A if e == ex and all(x[2] > 0 for x in v)]
    B.sort(key=lambda r: -r[0])
    print('==', ex, '세 기간 모두 초과가 가장 큰 지표(초과%/절대%)')
    for m, n, q, v in B[:26]:
        print('  %-18s %s ' % (n, {0: '최하10%', 1: '하위20%', 8: '상위20%', 9: '최상10%'}[q]) + ' | '.join('%.2f/%.2f' % (x[0], x[1]) for x in v))
