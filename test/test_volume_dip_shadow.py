# -*- coding: utf-8 -*-
"""거래량 폭발 뒤 눌림 매수 모의 기록: 신호 시각·눌림 매수·청산·기록 고정 계약."""
import csv
import gzip
import json
import os
import sys
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'scripts', 'cloud-vm'))
import access_policy  # noqa: E402
import volume_dip_shadow as vds  # noqa: E402

BASE = [('202611%02d' % d) for d in range(1, 31)]


def flat_day(date, price=10000, volume=1000):
    return [(date, m, price, price, price, price, volume) for m in range(0, 391)]


def spike_day(date, at=10, dip=20, before=1000, surge=600000):
    """at분에 거래량이 터지며 10,500원, dip분에 당일 평균가 아래로 내려온다."""
    out = []
    for m in range(0, 391):
        p = 10000 if m < at else 10500
        v = surge if m == at else before
        o = h = low = c = p
        if m == at:
            o, low = 10000, 10000
        if m > at:
            low = 10480
        if m == dip:
            low = 10100
        out.append((date, m, o, h, low, c, v))
    return out


def series(*tail):
    bars = []
    for d in BASE[:22]:
        bars += flat_day(d)
    for day in tail:
        bars += day
    return bars


class SignalTest(unittest.TestCase):
    def rows(self, bars):
        return {r['group']: r for r in vds.signals('005930', bars, '20261123')}

    def test_dip_entry_is_the_minute_after_touching_average(self):
        r = self.rows(series(spike_day('20261123')))
        self.assertEqual((r['now']['signalTime'], r['now']['entryTime']), ('09:10', '09:11'))
        self.assertEqual(r['dip']['entryTime'], '09:21')
        self.assertEqual(r['dip']['status'], 'open')

    def test_signal_ignores_later_bars(self):
        day = spike_day('20261123')
        full = self.rows(series(day))
        short = self.rows(series(day[:210]))
        for key in ('signalTime', 'entryTime', 'entryPrice', 'avgVolumeRatio'):
            self.assertEqual(full['dip'][key], short['dip'][key])

    def test_dip_uses_average_known_before_that_minute(self):
        day = spike_day('20261123', dip=200)
        # 12분: 직전까지 평균가 약 10,328원보다 높은 10,340원까지만 내려오고 큰 거래로 평균가가 그 위로 올라간다.
        day[12] = ('20261123', 12, 10500, 10500, 10340, 10500, 9000000)
        self.assertNotEqual(self.rows(series(day)).get('dip', {}).get('entryTime'), '09:13')

    def test_time_window_and_missing_dip(self):
        self.assertEqual(self.rows(series(spike_day('20261123', at=4))), {})
        self.assertEqual(self.rows(series(spike_day('20261123', at=30, dip=40))), {})
        self.assertEqual(set(self.rows(series(spike_day('20261123', dip=200)))), {'now'})

    def test_quiet_yesterday_alone_is_not_a_signal(self):
        # 전일만 한산해 전일 거래량은 넘었지만 20일 평균에는 못 미친다.
        bars = series(flat_day('20261123', volume=100), spike_day('20261124', before=100, surge=60000))
        self.assertEqual(vds.signals('005930', bars, '20261124'), [])


class SettleTest(unittest.TestCase):
    def outcome(self, *later):
        bars = series(spike_day('20261123'), *later)
        return {r['group']: r for r in vds.signals('005930', bars, '20261123')}['dip']

    def test_stop_first_target_gap_and_time_exit(self):
        both = flat_day('20261124', 10500)
        both[5] = ('20261124', 5, 10500, 13000, 9000, 10500, 1000)
        r = self.outcome(both)
        self.assertEqual((r['exitReason'], r['grossPct']), ('stop', -8.0))
        r = self.outcome(flat_day('20261124', 13000))
        self.assertEqual((r['exitReason'], r['exitPrice']), ('target', 13000))
        r = self.outcome(flat_day('20261124', 9000))
        self.assertEqual((r['exitReason'], r['exitPrice']), ('stop', 9000))
        r = self.outcome(flat_day('20261124', 10600), flat_day('20261125', 10710))
        self.assertEqual((r['exitReason'], r['exitDate'], r['grossPct']), ('time', '20261125', 2.0))

    def test_price_unit_change_is_excluded(self):
        self.assertEqual(self.outcome(flat_day('20261124', 2100))['status'], 'excluded')


class StoreTest(unittest.TestCase):
    def test_closed_record_is_frozen_and_old_open_is_unresolved(self):
        old = [{'date': '20261224', 'code': 'A', 'group': 'dip', 'status': 'closed', 'grossPct': 1.0},
               {'date': '20261201', 'code': 'B', 'group': 'dip', 'status': 'open'}]
        new = [{'date': '20261224', 'code': 'A', 'group': 'dip', 'status': 'closed', 'grossPct': 9.0}]
        rows = vds.merge(old, new, '20261215')
        self.assertEqual([r['status'] for r in rows], ['unresolved', 'closed'])
        self.assertEqual(rows[1]['grossPct'], 1.0)
        s = vds.summarize(rows)['dip']
        self.assertEqual((s['closed'], s['unresolved'], s['avgPct'], s['avgStrictPct'], s['enough']), (1, 1, 0.65, 0.3, False))
        s = vds.summarize(rows, '20261223')['dip']  # 보유 기간이 덜 지난 12/24 매수는 성적에 넣지 않는다
        self.assertEqual((s['closed'], s['open']), (0, 1))

    def write_lab(self, lab, bars, status):
        os.makedirs(os.path.join(lab, 'data'), exist_ok=True)
        with gzip.open(os.path.join(lab, 'data', '005930.csv.gz'), 'wt', encoding='utf-8', newline='') as f:
            w = csv.writer(f)
            w.writerow(['date', 'time', 'open', 'high', 'low', 'close', 'volume'])
            rows = [[d, '%02d%02d' % divmod(540 + m, 60), *x] for d, m, *x in bars]
            rows.append([bars[-1][0], '0830', 1, 1, 1, 1, 999999999])  # 장전은 세지 않는다
            w.writerows(sorted(rows, key=lambda r: (r[0], r[1])))
        with open(os.path.join(lab, 'daily_status.json'), 'w', encoding='utf-8') as f:
            json.dump(status, f)

    def test_run_writes_payload_and_keeps_file_when_source_is_stale(self):
        with tempfile.TemporaryDirectory() as lab:
            out = os.path.join(lab, 'out.json')
            self.assertEqual(vds.get_payload(out)['status'], 'missing')
            self.write_lab(lab, series(spike_day('20261123')), {'date': '20261123', 'finished': 'x', 'failed': {}})
            vds.run(lab, out, '20261123')
            p = vds.get_payload(out)
            self.assertEqual((p['status'], p['orderAuthorized'], p['summary']['dip']['open'], len(p['records'])), ('ok', False, 1, 2))
            self.write_lab(lab, series(spike_day('20261123')), {'date': '20261124', 'finished': 'x'})
            with self.assertRaises(RuntimeError):
                vds.run(lab, out, '20261123')
            self.assertEqual(vds.get_payload(out)['dataDate'], '20261123')
            path = os.path.join(lab, 'data', '005930.csv.gz')
            self.assertEqual([x for x in vds.read_bars(path) if x[0] >= '20261115'], vds.read_bars(path, '20261115'))

    def test_forward_records_never_start_before_the_fixed_date(self):
        with self.assertRaises(SystemExit):
            vds.main(['--since', '20261201'])
        with self.assertRaises(SystemExit):
            vds.main(['--all'])


class WiringTest(unittest.TestCase):
    def test_admin_only_endpoint_and_background_run(self):
        self.assertIn('/volume-dip-shadow', access_policy.RESTRICTED_PREFIXES)
        with open(os.path.join(ROOT, 'scripts/cloud-vm/main.py'), encoding='utf-8') as f:
            self.assertIn("@app.get('/volume-dip-shadow')", f.read())
        with open(os.path.join(ROOT, 'scripts/cloud-vm/deploy_check.sh'), encoding='utf-8') as f:
            script = f.read()
        body = script[script.index('run_volume_dip_shadow_if_due() {'):script.index('deploy_pending_revision() {')]
        for part in ('api_deploy_window_protected', 'nice -n 15', '200>&-', 'disown'):
            self.assertIn(part, body)
        self.assertGreater(script.index('run_volume_dip_shadow_if_due || true'), script.index('\ndeploy_pending_revision\n'))


if __name__ == '__main__':
    unittest.main()
