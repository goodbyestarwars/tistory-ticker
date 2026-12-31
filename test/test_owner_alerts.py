"""운영자 본인용 텔레그램 알림 문구: 시각·중복·결측·비공개(네트워크 호출 없음)."""
import json
import os
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts/cloud-vm'))
import access_policy
import owner_alerts as O

KST = timezone(timedelta(hours=9))
A = {'code': '000001', 'name': '가나<전자>', 'qty': 10, 'avg': 1000, 'price': 1000}
B = {'code': '000002', 'name': '다라', 'qty': 5, 'avg': None, 'price': 500}


def at(text):
    return datetime.strptime(text, '%Y-%m-%d %H:%M').replace(tzinfo=KST)


def row(code, name='후보', chg=1.0):
    return {'code': code, 'name': name, 'changeRate': chg}


class Src:
    def __init__(self):
        self.day, self.groups, self.evening_doc = '2026-12-29', {}, {'dataDate': '2026-12-29', 'items': [], 'dip': {'items': []}}
        self.chg, self.flow, self.items, self.filings, self.weak, self.fail = {'000001': 0.0}, {}, [], [], None, set()
        self.received, self.turnover = '2026-12-30T20:09:00+09:00', 200000
        self.stamp, self.live = 0, {}

    def control(self):
        return {'snapshot': {'receivedAt': self.received, 'flags': {'manualStop': True}, 'account': {'holdings': [A], 'realized': -5000},
                             'accounts': [{'label': '비밀계좌', 'holdings': [dict(A, qty=30, avg=2000), B, dict(B, code='000003', qty=0)]}]},
                'activity': {'orders': [{'ts': '2026-12-30T09:01:00', 'side': 'BUY', 'code': '000009', 'name': '산것', 'qty': 3},
                                        {'ts': '2026-12-29T09:01:00', 'side': 'BUY', 'code': '000008', 'name': '어제것', 'qty': 3}]}}

    def scan_stamp(self):
        self.stamp += 1
        return self.stamp

    def scan_cache(self):
        groups = {k: [] for k, _ in O.SCANNERS if k not in O.EVENING}
        return {'shapeSelection': {'dataDate': self.day, 'groups': dict(groups, **self.groups)}}

    def evening(self):
        return self.evening_doc

    def quotes(self, codes, today):
        if 'quotes' in self.fail:
            raise OSError('x')
        return {c: {'price': 1100, 'chg': v} for c, v in self.chg.items()}

    def channel_quotes(self, codes, now):
        return {c: v for c, v in self.live.items() if c in codes}

    def flows(self, codes, today):
        return self.flow

    def news(self, code, name):
        return [dict(i) for i in self.items if i['stockCode'] == code]

    def disclosures(self, codes, names_by_code):
        return self.filings

    def history(self, market):
        rows = [{'date': '2026-12-%02d' % d, 'indexClose': 100, 'turnover': 100000, 'foreign': 1, 'institution': 1, 'individual': 1} for d in range(1, 30)]
        return {'rows': rows + [{'date': '2026-12-30', 'indexClose': 98, 'turnover': self.turnover, 'foreign': -2446.4, 'institution': 5, 'individual': 7}]}

    def events(self, now):
        return [{'kstDate': '2026-12-30', 'symbol': '000001', 'title': '$가나 실적 발표'}, {'kstDate': '2026-12-30', 'symbol': '000777', 'title': '남의 일정'}]

    def world_prices(self):
        return [{'symbol': 'SP500_INDEX', 'price': 7241.98, 'change_rate': -1.22, 'source_at': '2026-12-31T16:00:00-05:00'},
                {'symbol': 'SOX', 'price': 9316.97, 'change_rate': -1.84, 'source_at': '2026-12-30T16:00:00-05:00'},
                {'symbol': 'USDKRW', 'price': 1330.2, 'change_rate': -0.47, 'updated_at': '2026-12-31T22:00:00+00:00'}]

    def market_news(self):
        return [{'title': '뉴욕증시 <하락> 마감', 'link': 'https://n.example/1'}, {'title': '택배 휴무 안내', 'link': 'https://n.example/2'}]

    def market_day(self):
        return self.weak


class OwnerAlertTests(unittest.TestCase):
    def setUp(self):
        self.src, self.state = Src(), O.load('없는 파일')
        O._scan_memo.update(stamp=None, cache=None)

    def run_at(self, text):
        before = {a['key'] for a in self.state['alerts']}
        self.state = O.step(self.state, at(text), self.src)
        return [a for a in self.state['alerts'] if a['key'] not in before]

    def test_morning_once_and_only_visible_scanners(self):
        self.src.groups = {'fanLeader': [row('000001', '가나<전자>', 3.2)], 'liveFlow': [row('000555', '숨긴것')]}
        self.assertEqual(self.run_at('2026-12-30 07:59'), [])
        sent = self.run_at('2026-12-30 08:00')
        self.assertEqual([a['key'] for a in sent], ['owner:morning:2026-12-30'])
        text = sent[0]['text']
        for want in ('부챗살 주도주</b> 1종목', '가나&lt;전자&gt;', '내 종목이 든 검색기', '가나 실적 발표', '없음: 업종 급락 반등'):
            self.assertIn(want, text)
        for bad in ('숨긴것', '남의 일정', '비밀계좌'):
            self.assertNotIn(bad, text)
        self.assertEqual(self.run_at('2026-12-30 08:01'), [])

    def test_channel_breakout_waiting_rows_are_not_alerts(self):
        self.src.groups = {'channelBreakout': [dict(row('000100', '돌파함'), patternDetail={'channelBreakout': {'state': 'signal', 'prime': True}}),
                                               dict(row('000200', '기다림'), patternDetail={'channelBreakout': {'state': 'wait'}})]}
        rows = O._scan(self.src)['shapeSelection']['groups']['channelBreakout']
        self.assertEqual(['돌파함'], [r['name'] for r in rows])
        self.assertTrue(O.names(rows).startswith('일품 '))

    def channel_run(self, prices, start='10:00', day='2026-12-30'):
        """대기 두 종목(돌파 가격 1,050원, 천장 1,200원)을 1분 간격으로 돌린다. 값은 (현재가, 시가, 고가, 저가)."""
        wait = {'state': 'wait', 'triggerPrice': 1050, 'ceilingPrice': 1200, 'topPrice': 1040}
        self.src.groups = {'channelBreakout': [dict(row(c, n), patternDetail={'channelBreakout': dict(wait)}) for c, n in (('000100', '가<대기>'), ('000200', '나대기'))]}
        out, first = [], at(day + ' ' + start)
        for i, p in enumerate(prices):
            self.src.live = {c: {'price': v[0], 'chg': 5.5, 'day': dict(zip(('close', 'open', 'high', 'low'), v))} for c, v in p.items()}
            out += [a['text'] for a in self.run_at((first + timedelta(minutes=i)).strftime('%Y-%m-%d %H:%M')) if ':channel:' in a['key']]
        return out

    def test_channel_breakout_during_session(self):
        hit, below, wick, over = (1060, 1000, 1065, 990), (1040, 1000, 1045, 990), (1052, 1000, 1190, 990), (1210, 1000, 1210, 990)
        self.assertEqual([], self.channel_run([{'000100': v} for v in (hit, below, hit, wick, wick, over, over)]))   # 스침·되밀림·너무 오름
        sent = self.channel_run([{'000100': hit, '000200': hit}] * 4, '10:30')
        self.assertEqual(1, len(sent))                                                                                  # 묶어서 하루 한 번
        for want in ('가&lt;대기&gt;', '나대기', '1,060원 (+5.50%)', '돌파 가격 1,050원', '확정이 아닙니다'):
            self.assertIn(want, sent[0])
        self.assertNotIn('일품', sent[0])
        self.assertEqual([], self.channel_run([{}, {'000100': hit}, {'000100': hit}], '13:00'))

    def test_channel_breakout_prime_comes_first(self):
        text = self.channel_run([{'000100': (1060, 1000, 1065, 990), '000200': (1060, 1030, 1065, 1025)}] * 2)[0]
        self.assertLess(text.index('일품</b> '), text.index('가&lt;대기&gt;'))
        self.assertLess(text.index('나대기'), text.index('가&lt;대기&gt;'))
        self.assertEqual(1, text.count('일품'))

    def test_channel_breakout_needs_session_and_fresh_scan(self):
        hit = [{'000100': (1060, 1000, 1065, 990)}] * 3
        self.assertEqual([], self.channel_run(hit, '08:50') + self.channel_run(hit, '15:30') + self.channel_run(hit, '10:00', '2027-01-01'))
        self.src.day = '2026-12-28'
        self.assertEqual([], self.channel_run(hit, '11:00'))
        self.src.day = '2026-12-29'
        self.assertEqual(1, len(self.channel_run(hit, '12:00')))

    def test_channel_quotes_skip_yesterday_and_missing(self):
        base = {'cur_prc': '-1060', 'flu_rt': '+5.5', 'open_pric': '-1000', 'high_pric': '+1065', 'low_pric': '-990', 'dt': '20261230'}
        raws = [dict(base, stk_cd='1'), dict(base, stk_cd='2', dt='20261229'), dict(base, stk_cd='3', low_pric='')]
        self.assertEqual({'1': {'price': 1060, 'chg': 5.5, 'day': {'close': 1060, 'open': 1000, 'high': 1065, 'low': 990}}},
                         O.channel_quotes(['1', '2', '3'], at('2026-12-30 10:00'), lambda codes: raws))

    def test_morning_says_unfinished_scan_instead_of_empty(self):
        self.src.day = '2026-12-28'
        text = self.run_at('2026-12-30 08:00')[0]['text']
        self.assertIn('끝나지 않았습니다', text)
        self.assertIn('자료 없음: 업종 급락 반등', text)

    def test_holiday_has_no_market_alerts(self):
        self.src.chg = {'000001': 12.0}
        keys = [a['key'] for hour in ('07:59', '08:00', '08:05', '10:00', '20:10') for a in self.run_at('2027-01-01 ' + hour)]
        self.assertEqual(keys, ['owner:holiday:2027-01-01'])

    def test_holiday_digest_uses_fresh_values_only(self):
        text = self.run_at('2027-01-01 08:00')[0]['text']
        for want in ('다음 거래일 1/4(월)', 'S&amp;P500 7,241.98 (−1.22%)', '원/달러 1,330.2원', '뉴욕증시 &lt;하락&gt; 마감</a>'):
            self.assertIn(want, text)
        for bad in ('반도체지수', '택배', '가나 실적', '비트코인'):
            self.assertNotIn(bad, text)

    def test_coming_events_cross_month(self):
        rows = [{'kstDate': '2027-01-05', 'symbol': '000001', 'title': '$가나 실적'}, {'kstDate': '2027-01-20', 'symbol': '000001', 'title': '먼 일정'}]
        self.assertEqual(O.coming_events(rows, {'000001': {}}, at('2027-01-01 08:00')), ['1/5(화) 가나 실적'])

    def test_holding_news_arrives_on_holiday_every_30_minutes(self):
        self.run_at('2027-01-01 13:00')
        self.src.items = [self.article('가나, 휴일에 나온 새 공급 계약 소식', '2027-01-01T13:10:00+0900')]
        self.assertEqual(self.run_at('2027-01-01 13:20'), [])
        self.assertIn('휴일에 나온', self.run_at('2027-01-01 13:30')[0]['text'])

    def test_move_steps_once_per_level_and_both_ways(self):
        out = []
        for minute, chg in ((1, 4.99), (2, 5.0), (3, 5.4), (4, 4.0), (5, 5.1), (6, 15.2), (7, 11.0), (9, -5.3), (11, -10.0)):
            self.src.chg = {'000001': chg}
            out += [a['key'].split(':')[-1] for a in self.run_at('2026-12-30 10:%02d' % minute) if ':move:' in a['key']]
        self.assertEqual(out, ['up5', 'up15', 'down5', 'down10'])

    def test_average_uses_all_accounts_and_unknown_cost_is_hidden(self):
        held = O.holdings(self.src.control())
        self.assertEqual((held['000001']['qty'], held['000001']['avg'], held['000002']['avg']), (40, 1750, None))
        self.assertNotIn('000003', held)

    def test_yesterdays_quote_is_ignored(self):
        raws = [{'stk_cd': '000001', 'cur_prc': '-1000', 'flu_rt': '-9.0', 'dt': '20261229'}, {'stk_cd': '000002', 'cur_prc': '-900', 'flu_rt': '-6.0', 'dt': '20261230'}]
        self.assertEqual(O.quotes(['000001', '000002'], '2026-12-30', lambda codes: raws), {'000002': {'price': 900, 'chg': -6.0}})

    def test_newly_caught_only_new_names_and_not_on_first_sight(self):
        self.src.groups = {'summitRest': [row('000010', '원래')]}
        self.assertEqual(self.run_at('2026-12-30 07:00'), [])
        self.assertTrue(self.run_at('2026-12-30 20:10'))
        self.src.day, self.src.groups = '2026-12-30', {'summitRest': [row('000010', '원래'), row('000011', '새것')]}
        sent = self.run_at('2026-12-30 21:45')
        self.assertEqual([a['key'] for a in sent], ['owner:yes:night:2026-12-30'])
        self.assertIn('새것', sent[0]['text'])
        self.assertNotIn('원래', sent[0]['text'])
        self.src.evening_doc = {'dataDate': '2026-12-30', 'items': [], 'dip': {'items': [row('000012', '저녁것')]}}
        self.assertIn('저녁것', self.run_at('2026-12-30 21:50')[0]['text'])

    def test_report(self):
        self.src.evening_doc = {'dataDate': '2026-12-30', 'items': [row('000012', '저녁것')], 'dip': {'items': []}}
        self.src.chg = {'000001': 2.0}
        text = next(a['text'] for a in self.run_at('2026-12-30 20:10') if ':report:' in a['key'])
        for want in ('거래대금 20.0조(기준 15조 이상)', '20일 평균의 200%', '외국인 −2,446억', '−2.00%', '저녁것' , '산것', '실현손익 −5,000원', '직접 중지', '다라</b> 오늘 시세 없음'):
            self.assertIn(want, text)
        self.assertNotIn('어제것', text)
        self.assertEqual([a for a in self.run_at('2026-12-30 20:11') if ':report:' in a['key']], [])

    def test_report_retries_after_failure_and_marks_missing_data(self):
        self.src.fail.add('quotes')
        self.assertEqual(self.run_at('2026-12-30 20:10'), [])
        self.src.fail.clear()
        self.src.received = '2026-12-30T15:00:00+09:00'
        text = self.run_at('2026-12-30 20:12')[0]['text']
        self.assertIn('확인 불가', text)
        self.assertNotIn('주문 없음', text)

    def flow_run(self, values, start=570):
        out = []
        for i, v in enumerate(values):
            self.src.flow = {'000001': {'foreignNet': v, 'instNet': 0}}
            minute = start + i * 6
            out += [a for a in self.run_at('2026-12-30 %02d:%02d' % divmod(minute, 60)) if ':flow:' in a['key']]
        return out

    def test_flow_turn_needs_plus_first_and_two_minus(self):
        self.assertEqual(self.flow_run([-5e6, -6e6, -7e6]), [])
        sent = self.flow_run([5e6, -1e6, 2e6, -1e7, -2e7, -3e7], 600)
        self.assertEqual(len(sent), 1)
        self.assertIn('−220억', sent[0]['text'])       # 2천만 주 × 1,100원

    def test_flow_limit_per_day(self):
        self.assertEqual(len(self.flow_run([1, -1, -1] * 5)), O.FLOW_MAX_PER_DAY)

    def article(self, title, when, code='000001', **extra):
        return dict({'kind': 'news', 'relevance': 'direct', 'stockCode': code, 'title': title, 'link': 'https://n.example/a?x=1&y=2', 'pubDate': when}, **extra)

    def test_news_after_start_links_title_and_dedupes_story(self):
        self.src.items = [self.article('가나 예전 기사 제목이 길게 있다', '2026-12-30T08:00:00+0900')]
        self.assertEqual([a for a in self.run_at('2026-12-30 09:00') if ':news:' in a['key']], [])
        self.src.items += [self.article('가나, 대형 공급 계약 <체결> 소식 전해져', '2026-12-30T09:05:00+0900'),
                           self.article('본문에만 나온 기사 제목입니다 길게', '2026-12-30T09:05:00+0900', relevance='body')]
        sent = [a for a in self.run_at('2026-12-30 09:16') if ':news:' in a['key']]
        self.assertEqual(len(sent), 1)
        self.assertIn('<a href="https://n.example/a?x=1&amp;y=2">가나, 대형 공급 계약 &lt;체결&gt; 소식 전해져</a>', sent[0]['text'])
        self.assertNotIn('본문에만', sent[0]['text'])
        self.src.items.append(self.article('가나, 대형 공급 계약 <체결> 소식 전해져', '2026-12-30T09:20:00+0900', link='https://other.example/b'))
        self.assertEqual([a for a in self.run_at('2026-12-30 09:32') if ':news:' in a['key']], [])

    def test_filing_only_new_ones(self):
        old = {'kind': 'disclosure', 'stockCode': '000001', 'title': '분기보서', 'link': 'https://d.example/1', 'pubDate': '20261230'}
        self.src.filings = [old]
        self.assertEqual([a for a in self.run_at('2026-12-30 09:00') if ':news:' in a['key']], [])
        self.src.filings = [old, dict(old, title='단일판매 공급계약 체결', link='https://d.example/2')]
        sent = [a for a in self.run_at('2026-12-30 09:16') if ':news:' in a['key']]
        self.assertEqual(len(sent), 1)
        self.assertIn('공시 <a href="https://d.example/2">', sent[0]['text'])
        self.assertNotIn('분기보서', sent[0]['text'])

    def test_weak_day_once(self):
        self.src.weak = {'status': 'ok', 'weakDay': True, 'changePct': -2.4, 'thresholdPct': -1.9}
        self.assertEqual(len([a for m in ('10:00', '10:05') for a in self.run_at('2026-12-30 ' + m) if ':weak:' in a['key']]), 1)

    def test_one_source_failing_does_not_stop_others(self):
        self.src.fail.add('quotes')
        self.src.weak = {'status': 'ok', 'weakDay': True, 'changePct': -2.4, 'thresholdPct': -1.9}
        self.assertTrue(any(':weak:' in a['key'] for a in self.run_at('2026-12-30 10:00')))

    def test_state_survives_restart(self):
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, 's.json')
            self.src.chg = {'000001': 6.0}
            O.run_once(at('2026-12-30 10:00'), self.src, path)
            O.run_once(at('2026-12-30 10:05'), self.src, path)
            alerts = json.load(open(path, encoding='utf-8'))['alerts']
        self.assertEqual(len([a for a in alerts if ':move:' in a['key']]), 1)

    def test_private_route_and_state_file(self):
        self.assertTrue(access_policy.is_restricted_path('/owner-alerts'))
        self.assertFalse(access_policy.is_member_data_path('/owner-alerts'))
        self.assertIn('owner_alerts_state.json', (ROOT / '.gitignore').read_text(encoding='utf-8'))

    def test_turnover_line_matches_screen(self):
        source = (ROOT / 'js/investor-flow.js').read_text(encoding='utf-8')
        self.assertIn('TURNOVER_REF = { kospi: %d, kosdaq: %d }' % (O.TURNOVER_REF['KOSPI'], O.TURNOVER_REF['KOSDAQ']), source)


if __name__ == '__main__':
    unittest.main()
