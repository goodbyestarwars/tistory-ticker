# -*- coding: utf-8 -*-
"""종목분석 추가 자료(2026-12-27): 잠재 물량·같은 업종 비교·배당·현금흐름."""
import json
import os
import subprocess
import sys
import unittest
from datetime import date
from unittest import mock

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
sys.path.insert(0, os.path.join(ROOT, 'scripts', 'cloud-vm'))

import access_policy  # noqa: E402
import fundamentals as fd  # noqa: E402
import industry_compare as ic  # noqa: E402
import stock_dilution as sd  # noqa: E402

HEAD = ('<TABLE><THEAD><TR><TH rowspan="2">종류＼구분</TH><TH rowspan="2">회차</TH><TH rowspan="2">발행일</TH>'
        '<TH rowspan="2">만기일</TH><TH rowspan="2">권면(전자등록)총액</TH><TH rowspan="2">%s대상<BR/>주식의 종류</TH>'
        '<TH rowspan="2">%s가능기간</TH><TH colspan="2">조건</TH>%s<TH rowspan="2">비고</TH></TR>'
        '<TR><TH>비율<BR/>(%%)</TH><TH>%s가액</TH><TH>권면(전자등록)총액</TH><TH>%s가능주식수</TH></TR></THEAD><TBODY>')
CB_HEAD = HEAD % ('전환', '전환청구', '<TH colspan="2">미상환사채</TH>', '전환', '전환')
BW_HEAD = HEAD % ('행사', '신주인수권 행사', '<TH>미상환<BR/>사채</TH><TH>미행사<BR/>신주<BR/>인수권</TH>', '행사', '행사')


def section(title, head, rows, unit='원', basis='2026년 09월 30일'):
    body = ''.join('<TR>' + ''.join('<TD>%s</TD>' % c for c in row) + '</TR>' for row in rows)
    return ('<P>%s</P><TABLE class="nb"><TR><TD>(기준일 : </TD><TD>%s</TD><TD>)</TD><TD>(단위 : %s, 주)</TD></TR></TABLE>%s%s'
            '<TR><TD>합 계</TD><TD>-</TD><TD>-</TD><TD>-</TD><TD>-</TD><TD>-</TD><TD>-</TD><TD>-</TD><TD>-</TD><TD>1</TD><TD>9</TD><TD>-</TD></TR>'
            '</TBODY></TABLE>') % (title, basis, unit, head, body)


HANWHA = ('사모 무기명식무보증 전환사채', '9', '2017년 06월 28일', '2047년 06월 28일', '1,284,775,000,000', '기명식보통주식',
          '2018.06.29~2047.05.28', '100', '40,350', '1,284,775,000,000', '31,840,768', '-')


class DilutionParseTests(unittest.TestCase):
    def test_reads_remaining_bonds_and_skips_total_row(self):
        out = sd.parse_section(section('미상환 전환사채 발행현황', CB_HEAD, [HANWHA]), '한화오션', {'한화오션'})
        self.assertEqual((out['status'], out['basisDate'], len(out['items'])), ('ok', '2026-09-30', 1))
        item = out['items'][0]
        self.assertEqual((item['type'], item['round'], item['price'], item['shares'], item['amount']),
                         ('CB', 9, 40350.0, 31840768.0, 1284775000000.0))
        self.assertEqual((item['startDate'], item['endDate'], item['maturityDate']), ('2018-06-29', '2047-05-28', '2047-06-28'))

    def test_warrant_table_and_million_won_unit(self):
        row = ('신주인수권부사채', '42', '2025.11.13', '2030.11.13', '199,836', '보통주', '2026.11.13~2030.10.30', '100', '48,917',
               '199,836', '4,085,205', '-')
        item = sd.parse_section(section('미상환 신주인수권부사채 등 발행현황', BW_HEAD, [row], '백만원'))['items'][0]
        self.assertEqual((item['type'], item['price'], item['shares'], item['amount']), ('BW', 48917.0, 4085205.0, 199836000000.0))

    def test_wrong_unit_hides_amount_but_keeps_shares(self):
        item = sd.parse_section(section('미상환 전환사채 발행현황', CB_HEAD, [HANWHA], '백만원'))['items'][0]
        self.assertIsNone(item['amount'])
        self.assertEqual(item['shares'], 31840768.0)

    def test_subsidiary_bond_is_not_counted_for_parent(self):
        row = ('에코프로비엠 무기명식 전환사채', '5') + HANWHA[2:]
        names = {'에코프로', '에코프로비엠'}
        html = section('미상환 전환사채 발행현황(연결)', CB_HEAD, [row])
        self.assertEqual((sd.parse_section(html, '에코프로', names)['excluded'], sd.parse_section(html, '에코프로', names)['items']), (1, []))
        self.assertEqual(len(sd.parse_section(html, '에코프로비엠', names)['items']), 1)

    def test_none_and_unreadable_are_different(self):
        self.assertEqual(sd.parse_section('<P>나. 미상환 전환사채 발행현황 - 해당사항 없음</P>')['status'], 'none')
        self.assertEqual(sd.parse_section('<P>증자 현황</P>')['status'], 'none')
        self.assertEqual(sd.parse_section('<P>나. 미상환 전환사채 발행현황</P><TABLE><TR><TD>3회차 10억원</TD></TR></TABLE>')['status'], 'unparsed')

    def test_new_decision_only_when_not_paid_before_basis_and_not_known(self):
        base = {'cvisstk_cnt': '1,000', 'cv_prc': '5,000', 'bd_fta': '5,000,000', 'rcept_no': '1'}
        rows = [dict(base, bd_tm='7', pymd='2026년 11월 02일'), dict(base, bd_tm='8', pymd='2026년 09월 01일'),
                dict(base, bd_tm='9', pymd='-')]
        out = sd.pending_items(rows, 'CB', '2026-09-30', {('CB', 9)})
        self.assertEqual([(i['round'], i['status'], i['shares']) for i in out], [(7, 'decided', 1000.0)])

    def test_later_events_only_after_basis(self):
        items = [{'date': '2026-11-01', 'reportName': '전환청구권행사', 'url': 'u'},
                 {'date': '2026-09-01', 'reportName': '전환청구권행사', 'url': 'u'},
                 {'date': '2026-11-02', 'reportName': '분기보고서 (2026.09)', 'url': 'u'}]
        self.assertEqual([e['date'] for e in sd.later_events(items, '2026-09-30')], ['2026-11-01'])

    def _fetch(self, html, filing=True):
        nodes = "node1['text'] = \"7. 증권의 발행을 통한 자금조달에 관한 사항\";" + ''.join(
            "node1['%s'] = \"1\";" % k for k in sd.NODE_KEYS)
        with mock.patch.object(sd.dart_client, 'get_corp_code_map', return_value={'042660': '1'}), \
                mock.patch.object(sd.dart_client, 'call_periodic_reports', return_value=[]), \
                mock.patch.object(sd.fundamentals, 'latest_periodic_filing', return_value={
                    'year': 2026, 'month': 9, 'reprt_code': '11014', 'rcept_no': '2'} if filing else None), \
                mock.patch.object(sd, '_page', side_effect=[nodes, html]), \
                mock.patch.object(sd, '_decisions', return_value=[]), \
                mock.patch.object(sd.stock_disclosures, 'fetch_disclosures', return_value={'items': []}), \
                mock.patch.object(sd.dart_client, 'call_stock_totqy', return_value=[{'se': '보통주', 'istc_totqy': '318,407,680'}]):
            return sd.fetch_dilution('key', '042660', date(2026, 12, 27))

    def test_fetch_totals(self):
        out = self._fetch(section('미상환 전환사채 발행현황', CB_HEAD, [HANWHA]))
        self.assertTrue(out['available'])
        self.assertAlmostEqual(out['totalRatio'], 10.0)
        self.assertEqual(out['convertibleShares'], 31840768.0)
        self.assertNotIn('key', json.dumps(out, ensure_ascii=False).replace('"key"', ''))

    def test_issued_shares_fall_back_when_quarter_report_omits_them(self):
        filing = {'year': 2026, 'month': 9, 'reprt_code': '11014'}
        half = [{'se': '보통주', 'istc_totqy': '306,413,394'}]
        with mock.patch.object(sd.dart_client, 'call_stock_totqy', side_effect=[[], half]):
            self.assertEqual(sd.issued_shares('k', 'c', filing), (306413394.0, '2026.06'))
        omitted = [{'se': '보통주', 'istc_totqy': '-'}]
        with mock.patch.object(sd.dart_client, 'call_stock_totqy', side_effect=[omitted, [], half]) as call:
            self.assertEqual(sd.issued_shares('k', 'c', filing)[1], '2025.12')
            self.assertEqual(call.call_args.args[2:], (2025, '11011'))
        with mock.patch.object(sd.dart_client, 'call_stock_totqy', return_value=[]) as call:
            self.assertEqual(sd.issued_shares('k', 'c', dict(filing, month=12, reprt_code='11011')), (None, None))
            self.assertEqual(call.call_count, 1)

    def test_expired_bond_is_dropped(self):
        row = HANWHA[:6] + ('2018.06.29~2026.11.28',) + HANWHA[7:]
        self.assertEqual(self._fetch(section('미상환 전환사채 발행현황', CB_HEAD, [row]))['items'], [])

    def test_unreadable_or_missing_report_is_not_reported_as_none(self):
        self.assertFalse(self._fetch('<P>미상환 전환사채 발행현황</P><P>별첨 참조</P>')['available'])
        self.assertFalse(self._fetch('', filing=False)['available'])


def company(net, op, revenue, equity=1000, shares=10, yoy=10, quarter=3, prior_op=5):
    return {'annual': {'years': [{'year': 2025, 'net_income': net, 'parent_net_income': net, 'operating_income': prior_op}]},
            'latest_quarter': {'bps_detail': {'shares': shares, 'parent_equity': equity},
                               'ytd': {'year': 2026, 'through_quarter': quarter, 'revenue': revenue, 'operating_income': op,
                                       'revenue_yoy_pct': yoy, 'operating_income_yoy_pct': yoy}}}


class IndustryCompareTests(unittest.TestCase):
    MAP = {c: {'name': c, 'sector': '산업', 'tossIndustry': {'industry': '조선', 'sector': '산업'}}
           for c in ('000010', '000020', '000030', '000040', '000015')}

    def build(self, data, closes=None):
        closes = closes or {c: 100.0 for c in data}
        return ic.build('000010', data, lambda codes: ({c: closes[c] for c in codes if c in closes}, '2026-12-24'), self.MAP)

    def test_rank_median_and_loss(self):
        out = self.build({'000010': company(100, 10, 100), '000020': company(50, 20, 100), '000030': company(200, 30, 100),
                          '000040': company(-10, -5, 100)})
        per = out['metrics'][0]
        self.assertEqual((per['value'], per['median'], per['rank'], per['count']), (10.0, 10.0, 2, 3))
        loss = next(p for p in out['peers'] if p['code'] == '000040')
        self.assertTrue(loss['loss'] and loss['profitLoss'])
        self.assertIsNone(loss['per'])
        margin = out['metrics'][2]
        self.assertEqual((margin['rank'], margin['count']), (3, 4))

    def test_different_quarter_is_excluded_from_growth(self):
        out = self.build({'000010': company(100, 10, 100), '000020': company(50, 20, 100, quarter=2),
                          '000030': company(200, 30, 100), '000040': company(1, 5, 100)})
        self.assertEqual(out['metrics'][2]['count'], 3)

    def test_listed_shares_only_fill_missing_report_shares(self):
        omitted = company(100, 10, 100)
        omitted['latest_quarter']['bps_detail'] = {'bps': None, 'reason': 'SHARES_MISSING', 'parent_equity': 1000}
        m = ic.company_metrics(omitted, 100.0, (2026, 3), 20)
        self.assertEqual((m['marketCap'], m['per'], m['pbr']), (2000.0, 20.0, 2.0))
        self.assertEqual(ic.company_metrics(company(100, 10, 100), 100.0, (2026, 3), 20)['marketCap'], 2000.0)
        self.assertIsNone(ic.company_metrics(omitted, 100.0, (2026, 3))['marketCap'])

    def test_per_and_pbr_use_owner_profit_and_same_shares_as_valuation(self):
        c = company(100, 10, 100)
        c['annual']['years'][0]['parent_net_income'] = 80
        c['latest_quarter']['bps_detail'].update(common_issued=8)  # 보통주 8 + 우선주 2
        basis, m = fd.per_share(c, 8), ic.company_metrics(c, 100.0, (2026, 3), 8)
        self.assertEqual((basis['shares'], basis['eps'], basis['bps'], basis['eps_year']), (10, 8.0, 100.0, 2025))
        self.assertEqual((m['per'], m['pbr'], m['marketCap']), (12.5, 1.0, 800.0))
        self.assertEqual(fd.per_share(c, 40)['eps'], 1.6)  # 보고서 뒤 5대 1 액면분할
        self.assertEqual(fd.per_share(c, 8.1)['shares'], 10)  # 상장주식 수 반올림 차이는 무시
        self.assertEqual((fd.per_share(c, 9)['shares'], fd.per_share(c, 7)['shares']), (11, 10))  # 증자는 더하고, 소각은 이미 빠져 있다
        del c['annual']['years'][0]['parent_net_income']
        self.assertIsNone(fd.per_share(c, 8)['eps'])  # 전체 순이익으로 대신하지 않는다
        self.assertIsNone(fd.per_share({'annual': None}, None))

    def test_listed_shares_from_saved_quotes(self):
        import tempfile
        import market_atlas_quotes as maq
        with tempfile.TemporaryDirectory() as folder:
            path = os.path.join(folder, 'q.json')
            with open(path, 'w', encoding='utf-8') as f:
                json.dump({'rows': [['042660', 50000, 1.0, 50000 * 306413394, 1, 'KOSPI', ''], ['000001', 100, 0, None, 1, '', '']]}, f)
            with mock.patch.object(maq, 'PATH', path):
                self.assertEqual(maq.listed_shares(), {'042660': 306413394})
            with mock.patch.object(maq, 'PATH', path + 'x'), mock.patch.object(maq, 'snapshot', side_effect=RuntimeError('x')):
                self.assertEqual(maq.listed_shares(), {})
            with mock.patch.object(maq, 'PATH', path + 'x'), \
                    mock.patch.object(maq, 'snapshot', return_value={'complete': False, 'rows': [['1', 1, 1, 1, 1, '', '']]}):
                self.assertEqual(maq.listed_shares(), {})

    def test_turnaround_growth_and_missing_price(self):
        m = ic.company_metrics(company(10, 10, 100, yoy=900, prior_op=-5), None, (2026, 3))
        self.assertTrue(m['turnaround'])
        self.assertIsNone(m['profitGrowth'])
        self.assertIsNone(m['per'])
        self.assertIsNone(m['marketCap'])

    def test_preferred_share_excluded_and_small_industry_widened(self):
        self.assertNotIn('000015', ic.peer_group('000010', self.MAP)[1])
        small = dict(self.MAP, **{'000010': {'name': 'a', 'tossIndustry': {'industry': '희귀', 'sector': '산업'}}})
        self.assertEqual(ic.peer_group('000010', small)[0], '산업')

    def test_unavailable_cases(self):
        self.assertFalse(ic.build('999990', {}, None, self.MAP)['available'])
        self.assertFalse(self.build({'000010': company(1, 1, 1)})['available'])

    def test_stale_close_dropped(self):
        import sqlite3
        conn = sqlite3.connect(':memory:')
        conn.execute('CREATE TABLE daily_prices (code TEXT, date TEXT, close REAL)')
        conn.executemany('INSERT INTO daily_prices VALUES (?,?,?)', [
            ('000010', '20261223', 9), ('000010', '20261224', 10), ('000020', '20260801', 5)])
        self.assertEqual(ic.latest_closes(conn, ['000010', '000020']), ({'000010': 10.0}, '2026-12-24'))

    def test_price_derived_route_is_protected(self):
        self.assertTrue(access_policy.is_restricted_path('/industry-compare/042660'))
        self.assertFalse(access_policy.is_member_data_path('/industry-compare/042660'))


class CashflowTests(unittest.TestCase):
    def rows(self, op, capex):
        return [{'sj_div': 'CF', 'account_id': fd.OPERATING_CASH_IDS[0], 'account_nm': 'x', 'thstrm_amount': op,
                 'frmtrm_amount': '5', 'bfefrmtrm_amount': '-3'},
                {'sj_div': 'CF', 'account_id': '-표준계정코드 미사용-', 'account_nm': '유형자산의 취득', 'thstrm_amount': capex,
                 'frmtrm_amount': '1', 'bfefrmtrm_amount': ''}]

    def test_sign_of_capex_and_missing(self):
        self.assertEqual(fd.cash_values(self.rows('100', '-30'), 'thstrm_amount'), {'operating': 100.0, 'capex': 30.0, 'free': 70.0})
        self.assertEqual(fd.cash_values(self.rows('100', '30'), 'bfefrmtrm_amount'), {'operating': -3.0, 'capex': None, 'free': None})
        self.assertEqual(fd.cash_values([], 'thstrm_amount')['operating'], None)

    def test_five_years_and_ytd(self):
        with mock.patch.object(fd, 'call_fnltt_any', return_value=self.rows('100', '30')), mock.patch.object(fd.time, 'sleep'), \
                mock.patch.object(fd.dart_client, 'call_periodic_reports', return_value=[
                    {'report_nm': '분기보고서 (2026.09)', 'rcept_no': '1', 'rcept_dt': '20261111'}]):
            out = fd.fetch_cashflow('k', 'c', date(2026, 12, 27))
        self.assertEqual([y['year'] for y in out['years']], [2021, 2022, 2023, 2024, 2025])
        self.assertEqual((out['ytd']['year'], out['ytd']['through_quarter']), (2026, 3))


class EndpointNameTests(unittest.TestCase):
    """main.py는 윈도우에서 불러올 수 없어(fcntl) 컴파일만으로는 빠진 import를 못 잡는다."""

    def test_every_global_name_used_by_endpoints_is_defined(self):
        import builtins
        import symtable
        path = os.path.join(ROOT, 'scripts', 'cloud-vm', 'main.py')
        with open(path, encoding='utf-8') as f:
            top = symtable.symtable(f.read(), path, 'exec')
        defined = {s.get_name() for s in top.get_symbols() if s.is_assigned() or s.is_imported() or s.is_namespace()}
        wanted = {'_dart_detail', 'stock_dilution_endpoint', 'stock_cashflow_endpoint', 'industry_compare_endpoint'}
        tables = [t for t in top.get_children() if t.get_name() in wanted]
        self.assertEqual({t.get_name() for t in tables}, wanted)
        missing = set()
        while tables:
            table = tables.pop()
            tables.extend(table.get_children())
            missing |= {s.get_name() for s in table.get_symbols()
                        if s.is_global() and s.get_name() not in defined and not hasattr(builtins, s.get_name())}
        self.assertEqual(missing, set())


JS = r"""
const fs=require('fs');let src=fs.readFileSync('js/foreign-flow.js','utf8');
const names=['buildPeerPerChart_','buildDilutionHtml','buildDividendBlock_','buildCashflowHtml_','buildIndustryCompareHtml_'];
const at=src.lastIndexOf('global.ForeignFlow =');
src=src.slice(0,at)+'global.__t={'+names.join(',')+'};'+src.slice(at);
global.window=global;global.location={search:'',pathname:'/',hash:'',href:''};global.addEventListener=()=>{};global.localStorage={getItem:()=>null,setItem(){}};
global.document={addEventListener(){},getElementById:()=>null,querySelector:()=>null,querySelectorAll:()=>[],createElement:()=>({style:{},setAttribute(){},appendChild(){}}),head:{appendChild(){}},body:{appendChild(){}},documentElement:{classList:{contains:()=>false}},readyState:'loading'};
global.NineUI={escapeHtml:v=>String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'),number:(v,o)=>Math.round(v).toLocaleString('ko-KR')};
eval(src);const t=global.__t,ok=(c,m)=>{if(!c)throw new Error(m)};
const item={type:'CB',round:9,price:40350,shares:31840768,ratio:10.4,amount:1284775000000,startDate:'2018-06-29',endDate:'2047-05-28',status:'outstanding'};
let h=t.buildDilutionHtml({available:true,basisDate:'2026-09-30',items:[item],totalShares:31840768,totalRatio:10.4,convertibleShares:31840768,totalAmount:1284775000000,events:[]},52200);
ok(h.includes('전환사채 9회')&&h.includes('현재가가 29.4% 높음')&&h.includes('31,840,768주'),'dilution');
ok(t.buildDilutionHtml({available:false,reason:'<b>x'},1).includes('&lt;b&gt;x'),'escape');
ok(t.buildDilutionHtml({available:true,basisDate:'2026-09-30',items:[]},1).includes('없습니다'),'none');
ok(!t.buildDilutionHtml({available:true,basisDate:'2026-09-30',items:[item],events:[]},null).includes('높음'),'no price');
h=t.buildDividendBlock_({years:[{year:2025,cashDividendPerShare:1000,dividendYieldPct:2,payoutRatioPct:30}]},{listed_shares_thousand:1000,market_cap_eok:200});
ok(h.includes('5.00%')&&h.includes('1,000원'),'dividend');ok(t.buildDividendBlock_(null,null).includes('없습니다'),'no dividend');
h=t.buildCashflowHtml_({years:[{year:2025,operating:-1e8,capex:null,free:null}],ytd:{year:2026,through_quarter:3,operating:1e8,capex:0,free:1e8}},{years:[{year:2025,net_income:5e8}]},{year:2026,through_quarter:3,net_income:7e8});
ok(h.includes('7억원')&&h.includes('순이익이 흑자인데')&&h.includes('2026년 1~3분기 누적'),'cash');
h=t.buildIndustryCompareHtml_({code:'000010',industry:'조선',count:4,perYear:2025,priceDate:'2026-12-24',period:{year:2026,throughQuarter:3},metrics:[{key:'per',label:'PER',lowFirst:true,value:null,count:3,median:10,rank:null}],peers:[{code:'000010',name:'가',loss:true,per:null,profitLoss:true},{code:'000020',name:'나<',per:10}]});
ok(h.includes('적자')&&h.includes('10.0배')&&h.includes('나&lt;')&&h.includes('is-own'),'peers');
const per=(rows,median)=>t.buildPeerPerChart_({code:'a',metrics:[{key:'per',median}],peers:rows});
h=per([{code:'b',name:'높음',per:20},{code:'c',name:'손실',per:null,loss:true},{code:'d',name:'모름',per:null},{code:'a',name:'본인<',per:10}],10);
ok(h.indexOf('본인&lt;')<h.indexOf('높음')&&h.indexOf('높음')<h.lastIndexOf('손실'),'PER 순서');
ok(h.includes('width:50.0%')&&h.includes('left:50.0%')&&!h.includes('모름')&&!h.includes('is-cut'),'PER 길이');
h=per([{code:'a',name:'가',per:10},{code:'b',name:'나',per:500}],10);ok(h.includes('is-cut')&&h.includes('500.0배')&&h.includes('width:25.0%'),'PER 끊은 막대');
ok(per([{code:'a',name:'가',per:10}],null)===''&&per([],null)==='','PER 자료 부족');
const cash=(years,net,ytd)=>t.buildCashflowHtml_({years,ytd},{years:net});
h=cash([{year:2024,operating:-2e12,capex:1e11,free:-2.1e12},{year:2025,operating:1e12,capex:null,free:null}],[{year:2024,net_income:1e11},{year:2025,net_income:2e11}],{year:2026,through_quarter:3,operating:9e11});
ok((h.match(/ff-bar-chart/g)||[]).length===2&&h.includes('표에만'),'결측이 많은 항목은 그래프에서 제외');
ok(new Set(h.match(/<line x1="0" y1="[^"]+/g)).size===1,'같은 눈금');
ok(!cash([{year:2025,operating:1,capex:1,free:0}],[],null).includes('ff-bar-chart'),'한 해만 있으면 그래프 없음');
process.exit(0);
"""


class ScreenTests(unittest.TestCase):
    def test_builders(self):
        out = subprocess.run(['node', '-e', JS], cwd=ROOT, capture_output=True, text=True, encoding='utf-8')
        self.assertEqual(out.returncode, 0, out.stderr[-1500:])


if __name__ == '__main__':
    unittest.main()
