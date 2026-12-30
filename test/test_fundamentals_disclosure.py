import os
import sys
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'scripts', 'cloud-vm'))
import batch_scan  # noqa: E402
import dart_client  # noqa: E402
import fundamentals  # noqa: E402


def filing(no, year=2026, month=6, code='11012'):
    return {'year': year, 'month': month, 'reprt_code': code, 'rcept_no': no, 'rcept_dt': no[:8]}


def bs(fs='CFS', parent=300.0):
    rows = [{'sj_div': 'BS', 'account_id': 'ifrs-full_Equity', 'account_nm': '자본총계', 'thstrm_amount': '400', 'fs_div': fs}]
    if fs == 'CFS' and parent is not None:
        rows.append({'sj_div': 'BS', 'account_id': 'ifrs-full_EquityAttributableToOwnersOfParent',
                     'account_nm': '지배기업 소유주지분', 'thstrm_amount': str(parent), 'fs_div': fs})
    return rows


SHARES = [{'se': '보통주', 'istc_totqy': '1,000', 'tesstk_co': '100'},
          {'se': '우선주', 'istc_totqy': '200', 'tesstk_co': '0'}]


class BpsTest(unittest.TestCase):
    def test_share_count_sums_classes_and_excludes_treasury(self):
        self.assertEqual(fundamentals.adjusted_share_count(SHARES), 1100)

    def test_total_row_preferred(self):
        rows = SHARES + [{'se': '합계', 'istc_totqy': '1,200', 'tesstk_co': '100'}]
        self.assertEqual(fundamentals.adjusted_share_count(rows), 1100)

    def test_missing_or_nonpositive_shares(self):
        self.assertIsNone(fundamentals.adjusted_share_count([]))
        self.assertIsNone(fundamentals.adjusted_share_count([{'se': '보통주', 'istc_totqy': '-', 'tesstk_co': '0'}]))
        self.assertIsNone(fundamentals.adjusted_share_count([{'se': '보통주', 'istc_totqy': '10', 'tesstk_co': '10'}]))

    def _bps(self, rows, shares):
        with mock.patch.object(dart_client, 'call_stock_totqy', return_value=shares), \
                mock.patch.object(fundamentals.time, 'sleep'):
            return fundamentals.compute_bps('k', 'c', rows, 2026, '11012')

    def test_owner_basis_fill_keeps_existing_values(self):
        import backfill_fundamentals as backfill
        entry = {'annual': {'years': [{'year': 2025, 'net_income': 7}]}, 'dividend': {'x': 1},
                 'latest_quarter': {'year': 2026, 'reprt_code': '11014', 'revenue': 5,
                                    'bps_detail': {'bps': None, 'reason': 'SHARES_MISSING', 'parent_equity': 1100}}}
        self.assertTrue(backfill.owner_basis_missing(entry))
        with mock.patch.object(fundamentals, 'fetch_annual_series', return_value={'years': [
                {'year': 2025, 'net_income': 9, 'parent_net_income': 6, 'parent_equity': 50}]}), \
                mock.patch.object(fundamentals, 'report_shares', return_value=(SHARES, 1100, {'year': 2026, 'reprt_code': '11012'})):
            out = backfill.fill_owner_basis('k', 'c', entry)
        self.assertEqual(out['annual']['years'][0], {'year': 2025, 'net_income': 7, 'parent_net_income': 6, 'parent_equity': 50})
        self.assertEqual((out['latest_quarter']['bps'], out['latest_quarter']['revenue'], out['dividend']), (1.0, 5, {'x': 1}))
        self.assertFalse(backfill.owner_basis_missing(out))
        self.assertNotIn('parent_net_income', entry['annual']['years'][0])

    def test_owner_amount_by_id_name_or_missing(self):
        def row(account, name, value):
            return {'sj_div': 'CIS', 'account_id': account, 'account_nm': name, 'thstrm_amount': value, 'fs_div': 'CFS'}
        def owner(*rows):
            return fundamentals.owner_amount(list(rows), 'thstrm_amount', 100)
        self.assertEqual(owner(row('ifrs-full_ProfitLossAttributableToOwnersOfParent', 'x', '90')), 90)
        own, minor = row('-', '지배기업의 소유주지분', '90'), row('-', '비지배지분', '10')
        total = row('-', '지배기업의 소유주지분', '70')  # 총포괄손익의 귀속(이름이 같다)
        self.assertEqual(owner(total, own, minor, row('-', '비지배지분', '5')), 90)
        self.assertIsNone(owner(own))          # 비지배지분과 맞춰 볼 수 없으면 쓰지 않는다
        self.assertEqual(owner(row('-', '매출액', '1')), 100)   # 구분이 없는 재무제표
        self.assertEqual(owner(dict(own, fs_div='OFS')), 100)
        self.assertEqual(owner(row('ifrs-full_ProfitLossAttributableToNoncontrollingInterests', '비지배지분', '3')), 97)
        self.assertEqual(owner(row('-', '비지배지분부채', '63')), 100)
        self.assertIsNone(owner(dict(own, fs_div='OFS', currency='USD')))

    def test_bps_uses_parent_equity_over_adjusted_shares(self):
        r = self._bps(bs(), SHARES)
        self.assertAlmostEqual(r['bps'], 300 / 1100)
        self.assertEqual((r['year'], r['reprt_code']), (2026, '11012'))

    def test_ofs_uses_total_equity(self):
        self.assertAlmostEqual(self._bps(bs('OFS'), SHARES)['bps'], 400 / 1100)

    def test_no_value_when_evidence_missing(self):
        self.assertAlmostEqual(self._bps(bs(parent=None), SHARES)['bps'], 400 / 1100)  # 지배·비지배 구분이 없으면 전체가 주주 몫
        self.assertEqual(self._bps([], SHARES)['reason'], 'PARENT_EQUITY_MISSING')
        with mock.patch.object(dart_client, 'call_stock_totqy', side_effect=[[], SHARES]) as call, \
                mock.patch.object(fundamentals.time, 'sleep'):
            r = fundamentals.compute_bps('k', 'c', bs(), 2026, '11012')
            self.assertEqual((r['shares'], r['common_issued'], r['shares_report']), (1100, 1000, {'year': 2025, 'reprt_code': '11011'}))
            self.assertEqual(call.call_args.args[2:], (2025, '11011'))
        self.assertEqual(self._bps(bs(), []), {'bps': None, 'reason': 'SHARES_MISSING', 'parent_equity': 300})
        with mock.patch.object(dart_client, 'call_stock_totqy', side_effect=RuntimeError('x')), \
                mock.patch.object(fundamentals.time, 'sleep'):
            r = fundamentals.compute_bps('k', 'c', bs(), 2026, '11012')
        self.assertIsNone(r['bps'])
        self.assertEqual(r['reason'], 'SHARES_LOOKUP_FAILED')


class DisclosureTest(unittest.TestCase):
    entry = {'latest_quarter': {'rcept_no': '20260814000001'},
             'disclosure': {'filing': filing('20260814000001')}}

    def test_same_filing_keeps(self):
        self.assertEqual(fundamentals.disclosure_check(self.entry, filing('20260814000001')), 'keep')

    def test_new_filing_refetches(self):
        self.assertEqual(fundamentals.disclosure_check(self.entry, filing('20261114000009', month=9, code='11014')), 'refetch')

    def test_correction_filing_refetches(self):
        self.assertEqual(fundamentals.disclosure_check(self.entry, filing('20260820000005')), 'refetch')

    def test_legacy_entry_compares_with_quarter_rcept_no(self):
        legacy = {'latest_quarter': {'rcept_no': '20260814000001'}}
        self.assertEqual(fundamentals.disclosure_check(legacy, filing('20260814000001')), 'keep')

    def test_no_filing_list_keeps(self):
        self.assertEqual(fundamentals.disclosure_check(self.entry, None), 'keep')

    def test_discovered_filing_is_retried_until_applied(self):
        pending = {'latest_quarter': {'rcept_no': '20260814000001'},
                   'disclosure': {'filing': filing('20261114000009', month=9, code='11014'),
                                  'status': 'pending'}}
        self.assertEqual(fundamentals.disclosure_check(
            pending, filing('20261114000009', month=9, code='11014')), 'refetch')

    def test_status_values(self):
        q = {'rcept_no': 'A'}
        self.assertEqual(fundamentals.make_disclosure({'rcept_no': 'A'}, q)['status'], 'ok')
        self.assertEqual(fundamentals.make_disclosure({'rcept_no': 'B'}, q)['status'], 'pending')
        self.assertEqual(fundamentals.make_disclosure(None, q)['status'], 'unverified')


class BatchRefetchTest(unittest.TestCase):
    def entry(self, days_ago):
        stamp = (datetime.now(timezone.utc) - timedelta(days=days_ago)).isoformat()
        return {'latest_quarter': {'rcept_no': '20260814000001'},
                'disclosure': {'filing': filing('20260814000001'), 'checked_at': stamp}}

    def test_due_only_after_interval(self):
        self.assertFalse(batch_scan.disclosure_due(self.entry(0)))
        self.assertTrue(batch_scan.disclosure_due(self.entry(batch_scan.DISCLOSURE_CHECK_DAYS + 1)))
        self.assertTrue(batch_scan.disclosure_due({'latest_quarter': {}}))

    def test_legacy_current_year_quarter_requires_ytd_backfill(self):
        now = datetime(2026, 10, 26, tzinfo=timezone.utc)
        q = {'year': 2026, 'reprt_code': '11012'}
        self.assertTrue(batch_scan.needs_ytd_backfill({'latest_quarter': q}, now=now))
        # 주식 수가 없는 항목은 자본을 저장할 때까지 한 번만 다시 받는다.
        old = dict(q, ytd=None, bps_detail={'bps': None, 'reason': 'SHARES_MISSING'})
        self.assertTrue(batch_scan.needs_ytd_backfill({'latest_quarter': old}, now=now))
        old['bps_detail'] = dict(old['bps_detail'], parent_equity=300)
        self.assertFalse(batch_scan.needs_ytd_backfill({'latest_quarter': old}, now=now))
        self.assertFalse(batch_scan.needs_ytd_backfill(
            {'latest_quarter': dict(q, ytd=None)}, now=now))
        self.assertFalse(batch_scan.needs_ytd_backfill(
            {'latest_quarter': dict(q, year=2025)}, now=now))
        self.assertFalse(batch_scan.needs_ytd_backfill(
            {'latest_quarter': dict(q, reprt_code='11011')}, now=now))

    def test_unchanged_stock_is_not_refetched_but_stamped(self):
        e = self.entry(5)
        with mock.patch.object(dart_client, 'call_periodic_reports',
                               return_value=[{'report_nm': '반기보고서 (2026.06)', 'rcept_no': '20260814000001', 'rcept_dt': '20260814'}]):
            self.assertFalse(batch_scan.disclosure_needs_refetch('k', 'c', e))
        self.assertFalse(batch_scan.disclosure_due(e))

    def test_new_filing_triggers_refetch(self):
        with mock.patch.object(dart_client, 'call_periodic_reports',
                               return_value=[{'report_nm': '분기보고서 (2026.09)', 'rcept_no': '20261114000002', 'rcept_dt': '20261114'}]):
            self.assertTrue(batch_scan.disclosure_needs_refetch('k', 'c', self.entry(5)))

    def test_dart_outage_keeps_existing_data(self):
        with mock.patch.object(dart_client, 'call_periodic_reports', side_effect=RuntimeError('down')):
            self.assertFalse(batch_scan.disclosure_needs_refetch('k', 'c', self.entry(5)))

    def test_rate_limit_propagates(self):
        with mock.patch.object(dart_client, 'call_periodic_reports', side_effect=dart_client.DartRateLimitError('x')):
            with self.assertRaises(dart_client.DartRateLimitError):
                batch_scan.disclosure_needs_refetch('k', 'c', self.entry(5))


class QuarterFetchTest(unittest.TestCase):
    def test_bank_quarter_and_ytd_survive_missing_sales(self):
        rows = [{'sj_div':'IS','account_id':'dart_OperatingIncomeLoss','account_nm':'영업이익',
                 'thstrm_amount':'270','thstrm_add_amount':'540','frmtrm_q_amount':'250',
                 'frmtrm_add_amount':'500','rcept_no':'20260814000001','fs_div':'CFS'},
                {'sj_div':'IS','account_id':'ifrs-full_ProfitLoss','account_nm':'당기순이익',
                 'thstrm_amount':'180','thstrm_add_amount':'350','frmtrm_q_amount':'160',
                 'frmtrm_add_amount':'320','rcept_no':'20260814000001','fs_div':'CFS'}]
        with mock.patch.object(fundamentals,'call_fnltt_any',side_effect=[[],rows]), \
             mock.patch.object(fundamentals,'compute_bps',return_value={}), \
             mock.patch.object(fundamentals.time,'sleep'):
            q=fundamentals.fetch_latest_quarter('k','c',current_year=2026)
        self.assertEqual(q['reprt_code'],'11012');self.assertIsNone(q['revenue'])
        self.assertEqual(q['operating_income'],270);self.assertEqual(q['ytd']['operating_income'],540)
        self.assertEqual(q['ytd']['net_income'],350);self.assertIsNone(q['ytd']['revenue'])
        self.assertEqual(q['rcept_no'],'20260814000001')

    def test_net_income_only_report_is_valid_but_empty_statement_is_not(self):
        row={'sj_div':'IS','account_id':'ifrs-full_ProfitLoss','account_nm':'당기순이익',
             'thstrm_amount':'0','thstrm_add_amount':'12','rcept_no':'20261113000001','fs_div':'CFS'}
        with mock.patch.object(fundamentals,'call_fnltt_any',return_value=[row]), \
             mock.patch.object(fundamentals,'compute_bps',return_value={}):
            q=fundamentals.fetch_latest_quarter('k','c',current_year=2026)
        self.assertEqual(q['net_income'],0);self.assertEqual(q['ytd']['net_income'],12)
        with mock.patch.object(fundamentals,'call_fnltt_any',return_value=[dict(row,thstrm_amount='',thstrm_add_amount='')]), \
             mock.patch.object(fundamentals.time,'sleep'):
            self.assertIsNone(fundamentals.fetch_latest_quarter('k','c',current_year=2026))

    def test_empty_legacy_quarter_is_backfilled_once(self):
        entry={'annual':{'years':[{'year':2025}]},'latest_quarter':None}
        self.assertTrue(batch_scan.needs_ytd_backfill(entry))
        self.assertFalse(batch_scan.needs_ytd_backfill(dict(entry,quarter_schema_version=2)))

    def test_latest_quarter_carries_same_report_bps_and_filed_date(self):
        rows = [{'sj_div': 'IS', 'account_id': 'ifrs-full_Revenue', 'account_nm': '매출액', 'thstrm_amount': '100',
                 'frmtrm_q_amount': '50', 'rcept_no': '20260814000001', 'thstrm_nm': '제58기 반기', 'fs_div': 'CFS'}] + bs()
        with mock.patch.object(fundamentals, 'call_fnltt_any', return_value=rows) as c, \
                mock.patch.object(dart_client, 'call_stock_totqy', return_value=SHARES), \
                mock.patch.object(fundamentals.time, 'sleep'):
            q = fundamentals.fetch_latest_quarter('k', 'c', current_year=2026)
        # 가장 최신 후보((2026, 3분기))가 비면 다음 후보로 넘어가므로 첫 호출만 데이터가 있어도 같은 보고서 기준이어야 한다.
        self.assertEqual((q['year'], q['reprt_code']), (c.call_args_list[0][0][2], c.call_args_list[0][0][3]))
        self.assertEqual(q['rcept_dt'], '20260814')
        self.assertAlmostEqual(q['bps'], 300 / 1100)
        self.assertEqual(q['fs_div'], 'CFS')
        self.assertIn('ytd', q)


class YearToDateTest(unittest.TestCase):
    def rows(self, code='11012'):
        data = [
            ('ifrs-full_Revenue', '매출액', 120, 210, 100, 150),
            ('dart_OperatingIncomeLoss', '영업이익', 30, 45, 20, 33),
            ('ifrs-full_ProfitLoss', '당기순이익', 22, 35, 19, 30),
        ]
        return [
            {'sj_div': 'IS', 'account_id': account_id, 'account_nm': account_nm,
             'thstrm_amount': str(three_months),
             'thstrm_add_amount': str(ytd),
             'frmtrm_q_amount': str(prior_quarter),
             'frmtrm_add_amount': str(prior_ytd)}
            for account_id, account_nm, three_months, ytd, prior_quarter, prior_ytd in data
        ]

    def test_q1_uses_three_months_not_ytd_field(self):
        ytd = fundamentals.build_current_year_ytd(self.rows(), 2026, '11013')
        self.assertEqual((ytd['year'], ytd['through_quarter']), (2026, 1))
        self.assertEqual(ytd['revenue'], 120)
        self.assertAlmostEqual(ytd['revenue_yoy_pct'], 20)

    def test_q2_uses_cumulative_reported_not_quarter_only(self):
        ytd = fundamentals.build_current_year_ytd(self.rows(), 2026, '11012')
        self.assertEqual((ytd['year'], ytd['through_quarter']), (2026, 2))
        self.assertEqual(ytd['revenue'], 210)
        self.assertEqual(ytd['operating_income'], 45)
        self.assertEqual(ytd['net_income'], 35)
        self.assertAlmostEqual(ytd['revenue_yoy_pct'], 40)

    def test_q3_uses_cumulative_reported(self):
        ytd = fundamentals.build_current_year_ytd(self.rows(), 2026, '11014')
        self.assertEqual(ytd['through_quarter'], 3)
        self.assertEqual(ytd['revenue'], 210)

    def test_missing_cumulative_does_not_mislabel_quarter_as_annual(self):
        rows = self.rows()
        for row in rows:
            row['thstrm_add_amount'] = ''
        self.assertIsNone(fundamentals.build_current_year_ytd(rows, 2026, '11012'))

    def test_annual_not_reported_as_current_year_ytd(self):
        self.assertIsNone(fundamentals.build_current_year_ytd(self.rows(), 2026, '11011'))


if __name__ == '__main__':
    unittest.main()

