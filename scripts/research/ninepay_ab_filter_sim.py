# 9Pay 신호 거르기 기준 모의 (연구 전용, 2026-12-11). ab_exit_sim의 sim 재사용.
import os, sys, datetime as dt, collections
# 실행: python ninepay_ab_filter_sim.py <신호.jsonl> [신호.jsonl ...]
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'ninepay_ab_exit_sim.py'), encoding='utf-8').read().split('grid = ')[0])
feat = {}
for sid, s in sig.items():
    t = dt.datetime.fromtimestamp(s['signalAt'], KST)
    feat[sid] = {
        '시각': '09시' if t.hour == 9 and t.minute < 30 else ('09:30~10시' if t.hour == 9 else ('10시대' if t.hour == 10 else '11시 이후')),
        '갭': '갭 <1%' if s.get('gapPct', 0) < 1 else ('갭 1~5%' if s['gapPct'] < 5 else '갭 5%+'),
        '80%도달': '80% 도달' if s.get('priority80') else '70%만',
        '저점상승': '저점상승' if s.get('risingLows') else '저점상승 아님',
        '등락률': '신호시 <5%' if s.get('changeRate', 0) < 5 else ('5~15%' if s['changeRate'] < 15 else '15%+'),
        '분기': '+'.join(s.get('branches') or ['?']),
        '월': t.strftime('%m월'),
    }
EX = {'신호가·손절3': (3, None, None, 0), '-2%진입·손절3': (3, None, None, 2)}
for key in ('시각', '갭', '80%도달', '저점상승', '등락률', '분기'):
    print('==', key)
    groups = collections.defaultdict(list)
    for sid, name, weak, seq in rows:
        groups[feat[sid][key]].append((sid, seq))
    for g in sorted(groups):
        line = [g.ljust(12)]
        for en, (st, tk, tr, dp) in EX.items():
            for m in ('11월', '12월'):
                r = [x for x in (sim(seq, st, tk, tr, dp) for sid, seq in groups[g] if feat[sid]['월'] == m) if x is not None]
                line.append('%s %s n%d %s' % (en, m, len(r), ('%+.2f' % (sum(r) / len(r))) if r else '-'))
        print(' | '.join(line))
