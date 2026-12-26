"""자동매매 제어 중계(scripts/cloud-vm/autotrader_control.py) 회귀 - 실행: python test/test_autotrader_control.py"""
import os
import sys
import tempfile
import time
import unittest
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'scripts', 'cloud-vm'))
import autotrader_control as ac

KST = timezone(timedelta(hours=9))
MON = datetime(2026, 11, 2, 21, 0, tzinfo=KST)      # 평일(장외)
SUN = datetime(2026, 11, 1, 21, 0, tzinfo=KST)
KEY = 'k' * 40


def good(now, **over):
    snap = {'receivedAt': now.isoformat(), 'timerState': 'disabled', 'serviceState': 'inactive', 'runnerProcs': 0,
            'tgConflict': False, 'ledger': {'unknownOrders': 0, 'openPositions': 0}, 'flags': {'manualStop': False}}
    snap.update(over)
    return snap


class ControlTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.mkdtemp()
        ac.STATE_PATH = os.path.join(tmp, 'state.json')
        ac.AUDIT_PATH = os.path.join(tmp, 'audit.jsonl')
        os.environ['AUTOTRADER_CONTROL_SECRET'] = KEY

    def seed(self, snap):
        ac._save({'snapshot': snap})

    def test_sell_and_drop_need_capability_open_position_and_market_hours(self):
        now = MON.replace(hour=10)
        pos = [{'code': '068270', 'name': 'a', 'qty': 4, 'state': 'OPEN', 'buyDay': '2026-11-06', 'avg': 1},
               {'code': '002350', 'name': 'b', 'qty': 2, 'state': 'PENDING', 'buyDay': '2026-11-18', 'avg': 1}]
        def seed(caps):
            ac._save({'snapshot': good(now, capabilities=caps), 'activity': {'positions': pos}})
        seed([])
        with self.assertRaises(ac.ControlError):
            ac.queue_command('sell', 'admin', now, params={'code': '068270', 'qty': 1})
        seed(['manual-sell-v1', 'position-drop-v1'])
        for bad in ({'code': '068270', 'qty': 5}, {'code': '068270', 'qty': 3}, {'code': '068270', 'qty': True}, {'code': '002350', 'qty': 1}, {'code': '111111', 'qty': 1}):
            with self.assertRaises(ac.ControlError):
                ac.queue_command('sell', 'admin', now, params=bad)
        with self.assertRaises(ac.ControlError):
            ac.queue_command('sell', 'admin', now.replace(hour=21), params={'code': '068270', 'qty': 4})
        with self.assertRaises(ac.ControlError):
            ac.queue_command('position-drop', 'admin', now, params={'code': '068270'})
        with self.assertRaises(ac.ControlError):
            ac.queue_command('sell', 'admin', now.replace(hour=14), params={'code': '068270', 'qty': 4})
        queued = ac.queue_command('sell', 'admin', now, params={'code': '068270', 'qty': 4})
        self.assertEqual(ac._load()['pending']['qty'], 4)
        self.assertEqual(queued['action'], 'sell')

    def test_drop_pending_position_only(self):
        now = MON.replace(hour=10)
        ac._save({'snapshot': good(now, capabilities=['position-drop-v1']),
                  'activity': {'positions': [{'code': '002350', 'qty': 2, 'state': 'PENDING'}]}})
        self.assertEqual(ac.queue_command('position-drop', 'admin', now, params={'code': '002350'})['action'], 'position-drop')

    def test_target_commands_require_fresh_capability_and_keep_exact_order_fields(self):
        now = MON.replace(hour=9)
        params = {'code': '005930', 'price': 70000, 'qty': 3, 'unexpected': True}
        self.seed(good(now))
        with self.assertRaises(ac.ControlError):
            ac.queue_command('target-add', 'admin', now, params=params)
        snapshot = good(now, capabilities=['target-buy-v1'])
        self.seed(snapshot)
        with self.assertRaises(ac.ControlError):
            ac.queue_command('target-add', 'admin', now, params=dict(params, qty=True))
        with self.assertRaises(ac.ControlError):
            ac.queue_command('target-add', 'admin', now.replace(hour=14), params=params)
        queued = ac.queue_command('target-add', 'admin', now, params=params)
        command = ac.agent_sync({'snapshot': snapshot}, now)['command']
        self.assertEqual(command, {'id': queued['id'], 'action': 'target-add',
                                   'day': now.date().isoformat(), 'code': '005930',
                                   'price': 70000, 'qty': 3})
        ac.agent_sync({'snapshot': snapshot, 'ack': {'id': queued['id'], 'ok': True}}, now)
        ac.queue_command('target-cancel', 'admin', now, params=params)
        command = ac.agent_sync({'snapshot': snapshot}, now)['command']
        self.assertNotIn('price', command)
        self.assertNotIn('qty', command)

    def test_leader_config_needs_capability_and_valid_values(self):
        now = MON
        params = {'on': True, 'perStock': 500000, 'maxStocks': 1}
        self.seed(good(now))
        with self.assertRaises(ac.ControlError):
            ac.queue_command('leader-config', 'admin', now, params=params)
        snapshot = good(now, capabilities=['leader-pullback-v1'])
        self.seed(snapshot)
        for bad in ({'on': 1, 'perStock': 500000, 'maxStocks': 1}, {'on': True, 'perStock': 50000, 'maxStocks': 1},
                    {'on': True, 'perStock': 505000, 'maxStocks': 1}, {'on': True, 'perStock': 500000, 'maxStocks': 4}):
            with self.assertRaises(ac.ControlError):
                ac.queue_command('leader-config', 'admin', now, params=bad)
        queued = ac.queue_command('leader-config', 'admin', now, params=dict(params, extra='x'))
        command = ac.agent_sync({'snapshot': snapshot}, now)['command']
        self.assertEqual(command, {'id': queued['id'], 'action': 'leader-config', 'on': True, 'perStock': 500000, 'maxStocks': 1})

    def test_start_allowed_only_when_everything_is_known_and_clear(self):
        self.assertEqual(ac.start_blockers(good(MON), MON), [])

    def test_start_blockers(self):
        cases = [
            (MON, good(MON, ledger={'unknownOrders': 2}), 'UNKNOWN 주문 2건'),
            (MON, good(MON, ledger={}), 'UNKNOWN 주문 수 미수신'),
            (MON, good(MON, runnerProcs=1), '이중 실행'),
            (MON, good(MON, serviceState='active'), '이중 실행'),
            (MON, good(MON, runnerProcs=None), 'runner 수 미수신'),
            (MON, good(MON, tgConflict=True), 'PC 실행 흔적'),
            (MON, good(MON, timerState='enabled'), '이미 켜져'),
            (MON, {}, '미수신'),
            (MON, good(MON - timedelta(seconds=200)), '미수신'),
            (MON, good(MON, flags={}), '수동 중지 상태 미수신'),
            (MON, good(MON, timerState='unknown'), '타이머 상태 확인 불가'),
        ]
        for now, snap, text in cases:
            joined = ' '.join(ac.start_blockers(snap, now))
            self.assertIn(text, joined, (text, joined))

    def test_manual_stop_may_be_rearmed_on_closed_day(self):
        stopped = good(SUN, timerState='enabled', flags={'manualStop': True})
        self.assertEqual(ac.start_blockers(stopped, SUN), [])
        self.seed(stopped)
        self.assertEqual(ac.queue_command('start', 'a@b.c', SUN)['action'], 'start')

    def test_start_refused_is_audited_and_not_queued(self):
        self.seed(good(MON, runnerProcs=1))
        with self.assertRaises(ac.ControlError) as cm:
            ac.queue_command('start', 'a@b.c', MON)
        self.assertEqual(cm.exception.status, 409)
        self.assertIsNone(ac._load().get('pending'))
        self.assertIn('REFUSED', open(ac.AUDIT_PATH, encoding='utf-8').read())

    def test_stop_is_always_accepted_even_without_vm_state_or_on_holiday(self):
        ac._save({})
        self.assertEqual(ac.queue_command('stop', 'a@b.c', SUN)['action'], 'stop')

    def test_unknown_action_and_missing_secret(self):
        with self.assertRaises(ac.ControlError):
            ac.queue_command('restart', 'a@b.c', MON)
        os.environ['AUTOTRADER_CONTROL_SECRET'] = ''
        with self.assertRaises(ac.ControlError) as cm:
            ac.queue_command('stop', 'a@b.c', MON)
        self.assertEqual(cm.exception.status, 503)

    def test_second_command_while_pending_is_refused(self):
        ac.queue_command('stop', 'a@b.c', MON)
        with self.assertRaises(ac.ControlError) as cm:
            ac.queue_command('stop', 'a@b.c', MON)
        self.assertEqual(cm.exception.status, 409)

    def test_drop_done_removes_row_and_reports_code(self):
        now = MON.replace(hour=10)
        pos = [{'code': '002350', 'qty': 2, 'state': 'PENDING'}, {'code': '068270', 'qty': 4, 'state': 'OPEN'}]
        ac._save({'snapshot': good(now, capabilities=['position-drop-v1']), 'activity': {'positions': pos}})
        cmd = ac.queue_command('position-drop', 'admin', now, params={'code': '002350'})
        self.assertEqual(ac.public_status(now)['pending']['code'], '002350')
        ac.agent_sync({'snapshot': good(now, capabilities=['position-drop-v1']), 'ack': {'id': cmd['id'], 'ok': True}}, now)
        st = ac.public_status(now)
        # 에이전트 ack는 접수일 뿐: 봇 결과 전에는 행을 지우지 않는다.
        self.assertEqual(len(st['activity']['positions']), 2)
        self.assertEqual((st['lastCommand']['result'], st['lastCommand']['code']), ('ACCEPTED', '002350'))
        self.assertNotIn('id', st['lastCommand'])
        ac.agent_sync({'snapshot': good(now, capabilities=['position-drop-v1'], manualResult={
            'id': cmd['id'], 'action': 'position-drop', 'code': '002350', 'ok': True, 'reason': 'PENDING 장부 기록 삭제(주문 없음)'})}, now)
        st = ac.public_status(now)
        self.assertEqual([p['code'] for p in st['activity']['positions']], ['068270'])
        self.assertEqual((st['lastCommand']['result'], st['lastCommand']['code']), ('DONE', '002350'))

    def test_drop_bot_refusal_is_reported_with_reason(self):
        now = MON.replace(hour=10)
        ac._save({'snapshot': good(now, capabilities=['position-drop-v1']),
                  'activity': {'positions': [{'code': '002350', 'qty': 2, 'state': 'PENDING'}]}})
        cmd = ac.queue_command('position-drop', 'admin', now, params={'code': '002350'})
        old = {'id': 'older-id', 'action': 'position-drop', 'code': '002350', 'ok': True, 'reason': 'x'}
        ac.agent_sync({'snapshot': good(now, capabilities=['position-drop-v1'], manualResult=old), 'ack': {'id': cmd['id'], 'ok': True}}, now)
        self.assertEqual(ac.public_status(now)['lastCommand']['result'], 'ACCEPTED')   # 다른 id의 옛 결과는 무시
        bad = {'id': cmd['id'], 'action': 'position-drop', 'code': '002350', 'ok': False, 'reason': '잔고·미체결 조회 실패: AttributeError'}
        ac.agent_sync({'snapshot': good(now, capabilities=['position-drop-v1'], manualResult=bad)}, now)
        st = ac.public_status(now)
        self.assertEqual(len(st['activity']['positions']), 1)
        self.assertEqual((st['lastCommand']['result'], st['lastCommand']['reason']), ('FAILED', '잔고·미체결 조회 실패: AttributeError'))

    def test_accepted_without_bot_result_expires(self):
        now = MON.replace(hour=10)
        ac._save({'snapshot': good(now, capabilities=['position-drop-v1']),
                  'activity': {'positions': [{'code': '002350', 'qty': 2, 'state': 'PENDING'}]}})
        cmd = ac.queue_command('position-drop', 'admin', now, params={'code': '002350'})
        ac.agent_sync({'snapshot': good(now, capabilities=['position-drop-v1']), 'ack': {'id': cmd['id'], 'ok': True}}, now)
        state = ac._load(); state['last']['acceptedAt'] = time.time() - 1000; ac._save(state)
        ac.agent_sync({'snapshot': good(now, capabilities=['position-drop-v1'])}, now)
        self.assertEqual((ac._load()['last']['result'], ac._load()['last']['reason']), ('EXPIRED', '봇 처리 결과 미수신'))

    def test_drop_failed_keeps_row_and_reason(self):
        now = MON.replace(hour=10)
        ac._save({'snapshot': good(now, capabilities=['position-drop-v1']),
                  'activity': {'positions': [{'code': '002350', 'qty': 2, 'state': 'PENDING'}]}})
        cmd = ac.queue_command('position-drop', 'admin', now, params={'code': '002350'})
        ac.agent_sync({'snapshot': good(now, capabilities=['position-drop-v1']), 'ack': {'id': cmd['id'], 'ok': False, 'reason': 'broker holds'}}, now)
        st = ac.public_status(now)
        self.assertEqual(len(st['activity']['positions']), 1)
        self.assertEqual((st['lastCommand']['result'], st['lastCommand']['code'], st['lastCommand']['reason']), ('FAILED', '002350', 'broker holds'))

    def test_agent_roundtrip_ack_clears_pending(self):
        cmd = ac.queue_command('stop', 'a@b.c', MON)
        out = ac.agent_sync({'snapshot': good(MON)}, MON)
        self.assertEqual(out['command'], cmd)
        out = ac.agent_sync({'snapshot': good(MON), 'ack': {'id': cmd['id'], 'ok': True}}, MON)
        self.assertIsNone(out['command'])
        self.assertEqual(ac.public_status(MON)['lastCommand']['result'], 'DONE')

    def test_expired_command_is_not_delivered(self):
        ac.queue_command('stop', 'a@b.c', MON)
        state = ac._load(); state['pending']['queuedAt'] = time.time() - 1000; ac._save(state)
        self.assertIsNone(ac.agent_sync({'snapshot': good(MON)}, MON)['command'])
        self.assertEqual(ac._load()['last']['result'], 'EXPIRED')

    def test_status_reports_missing_values_as_unreceived_not_zero(self):
        ac._save({'snapshot': good(MON - timedelta(seconds=500), ledger={'unknownOrders': 0})})
        view = ac.public_status(MON)
        self.assertFalse(view['received'])
        self.assertIsNone(view['vm']['ledger'])
        self.assertFalse(view['canStart'])

    def test_signature(self):
        body = b'{"snapshot":{}}'
        ts = str(int(time.time()))
        ac.verify_agent(ts, ac.sign(ts, body), body)
        for bad_ts, sig in ((ts, 'x' * 64), (str(int(time.time()) - 500), ac.sign(str(int(time.time()) - 500), body)), (None, 'x')):
            with self.assertRaises(ac.ControlError) as cm:
                ac.verify_agent(bad_ts, sig, body)
            self.assertEqual(cm.exception.status, 401)
        with self.assertRaises(ac.ControlError):
            ac.verify_agent(ts, ac.sign(ts, body), body + b' ')

    def test_activity_keeps_only_whitelisted_fields(self):
        raw = {'orders': [{'ts': '2026-11-02T11:44:59+09:00', 'code': '068270', 'name': '셀트리온', 'side': 'buy', 'qty': '4',
                           'price': 193200, 'state': 'ACK', 'reason': 'ENTRY', 'order_no': '0001234', 'detail': 'acct 1234', 'note': 'x'},
                          {'code': 'BAD', 'side': 'BUY'}, {'code': '005930', 'side': 'HOLD'}],
               'positions': [{'code': '068270', 'qty': 4, 'state': 'OPEN', 'buyDay': '2026-11-02', 'avg_price': 1}],
               'candidates': {'scanDate': '2026-11-03', 'rows': [{'scanner': 'pullback', 'code': '005830', 'name': 'DB손해보험',
                                                                   'score': 7.5, 'basePrice': 'x', 'reason': 'private'}]}}
        out = ac.sanitize_activity(raw)
        self.assertEqual(len(out['orders']), 1)
        self.assertEqual(set(out['orders'][0]), {'no', 'ts', 'code', 'name', 'side', 'qty', 'price', 'state', 'reason', 'decision'})
        self.assertEqual(out['orders'][0]['side'], 'BUY')
        self.assertEqual(out['orders'][0]['qty'], 4)
        self.assertEqual(set(out['positions'][0]), {'code', 'name', 'qty', 'state', 'buyDay', 'avg'})
        self.assertIsNone(out['candidates']['rows'][0]['basePrice'])
        self.assertNotIn('reason', out['candidates']['rows'][0])
        self.assertEqual(out['candidates']['rows'][0]['reasons'], [])
        self.assertEqual(ac.sanitize_activity('junk')['orders'], [])

    def test_activity_decision_logs_are_safe_and_finite(self):
        raw = {'orders': [{'code': '026890', 'side': 'BUY', 'qty': 1, 'state': 'ACK',
                           'decision': {'scanner': 'invHeadShoulders', 'scan_date': '2026-11-11',
                                        'rank': 18, 'ranked_total': 22, 'base': 8530,
                                        'entry_vs_base_pct': 1.06,
                                        'score': {'traded_value_eok': 2.95, 'trend_vs_20d': .0937,
                                                  'unlisted': 'secret'},
                                        'secret': 'no', 'signal_id': 'hidden',
                                        'gain_pct': float('nan')},
                           'order_no': 'do-not-expose', 'note': 'never'}],
               'skips': [{'day': '2026-11-13', 'code': '026890', 'reason': 'SLOTS_FULL',
                          'count': 4, 'detail': 'cash=123456'},
                         {'day': 'oops', 'code': 'UNKNOWN', 'reason': 'BAD'}],
               'botOrders': [{'ts': '2026-11-13 10:00:00', 'code': '079160', 'qty': 3,
                              'reason': 'STOP', 'status': 'SENT', 'ord_no': 'private', 'detail': 'account'}]}
        out = ac.sanitize_activity(raw)
        order = out['orders'][0]
        self.assertNotIn('note', order)
        self.assertNotIn('order_no', order)
        self.assertEqual(order['decision']['scanner'], 'invHeadShoulders')
        self.assertEqual(order['decision']['rank'], 18)
        self.assertEqual(order['decision']['score']['traded_value_eok'], 2.95)
        self.assertNotIn('gain_pct', order['decision'])
        self.assertNotIn('secret', order['decision'])
        self.assertNotIn('unlisted', order['decision']['score'])
        self.assertEqual(len(out['skips']), 1)
        self.assertEqual(set(out['skips'][0]), {'day', 'code', 'reason', 'count'})
        self.assertEqual(set(out['botOrders'][0]), {'ts', 'code', 'name', 'qty', 'reason', 'status'})
        self.assertEqual(ac._safe_decision({'scanner': [], 'rank': 1}), {'rank': 1})

    def test_activity_is_stored_and_only_exposed_when_received(self):
        now = MON
        ac.agent_sync({'snapshot': {'timerState': 'enabled'}, 'activity': {'orders': [{'code': '068270', 'side': 'BUY', 'qty': 1}]}}, now)
        self.assertEqual(ac.public_status(now)['activity']['orders'][0]['code'], '068270')
        self.assertIsNone(ac.public_status(now + timedelta(minutes=5))['activity'])
        # activity 키가 없는 동기화는 기존 목록을 지우지 않는다
        ac.agent_sync({'snapshot': {'timerState': 'enabled'}}, now + timedelta(seconds=20))
        self.assertEqual(len(ac.public_status(now + timedelta(seconds=30))['activity']['orders']), 1)

    def test_candidate_history_is_kept_until_replaced(self):
        now = MON
        hist = [{'scanDate': '2026-11-02', 'rows': [{'code': '005830', 'scanner': 'pullback', 'reasons': ['a', 'b']}]}]
        ac.agent_sync({'snapshot': {}, 'activity': {'candidates': {'scanDate': '2026-11-03', 'rows': [], 'history': hist}}}, now)
        ac.agent_sync({'snapshot': {}, 'activity': {'candidates': {'scanDate': '2026-11-03', 'rows': []}}}, now + timedelta(seconds=20))
        kept = ac.public_status(now + timedelta(seconds=30))['activity']['candidates']['history']
        self.assertEqual(kept[0]['rows'][0]['reasons'], ['a', 'b'])

    def test_hold_is_refused_until_agent_reports_capability(self):
        self.seed(good(MON))
        with self.assertRaises(ac.ControlError) as ctx:
            ac.queue_command('hold', 'a@b.c', MON)
        self.assertEqual(ctx.exception.status, 409)
        self.assertFalse(ac.public_status(MON)['hold']['supported'])
        self.assertIsNone(ac.public_status(MON)['pending'])

    def test_hold_is_accepted_on_any_day_and_carries_today_and_buy_scope(self):
        self.seed(good(SUN, capabilities=['hold']))
        ac.queue_command('hold', 'a@b.c', SUN)
        out = ac.agent_sync({'snapshot': good(SUN, capabilities=['hold'])}, SUN)
        self.assertEqual(out['command']['action'], 'hold')
        self.assertEqual(out['command']['day'], '2026-11-01')
        self.assertEqual(out['command']['scope'], 'buy')

    def test_hold_status_comes_from_agent_and_expires_at_midnight(self):
        today = '2026-11-02'
        snap = good(MON, capabilities=['hold'], flags={'hold': {'day': today, 'scope': 'buy'}})
        self.seed(snap)
        self.assertTrue(ac.public_status(MON)['hold']['active'])
        next_day = MON + timedelta(days=1)
        self.seed(good(next_day, capabilities=['hold'], flags={'hold': {'day': today, 'scope': 'buy'}}))
        view = ac.public_status(next_day)['hold']
        self.assertFalse(view['active'])
        self.assertEqual(view['staleDay'], today)

    def test_hold_unreceived_is_not_reported_as_active_or_supported(self):
        old = MON - timedelta(minutes=10)
        self.seed(good(old, capabilities=['hold'], flags={'hold': {'day': '2026-11-02'}}))
        view = ac.public_status(MON)['hold']
        self.assertFalse(view['active'])
        self.assertFalse(view['supported'])

    def test_resume_follows_same_gate_and_start_does_not_carry_day(self):
        self.seed(good(MON, capabilities=['hold']))
        cmd = ac.queue_command('resume', 'a@b.c', MON)
        self.assertEqual(cmd['action'], 'resume')
        out = ac.agent_sync({'snapshot': good(MON, capabilities=['hold'])}, MON)
        self.assertNotIn('day', out['command'])

    def test_status_includes_recent_log_newest_first_without_full_email(self):
        self.seed(good(MON))
        ac.queue_command('stop', 'owner@example.com', MON)
        ac.audit('owner@example.com', 'start', 'REFUSED', '타이머가 이미 켜져 있음')
        log = ac.public_status(MON)['log']
        self.assertEqual([row['action'] for row in log], ['start', 'stop'])
        self.assertEqual(log[0]['account'], 'owner')
        self.assertNotIn('@', str(log))

    def test_hold_file_reported_invalid_is_shown_as_active_like_the_engine(self):
        self.seed(good(MON, capabilities=['hold'], flags={'hold': {'invalid': True}}))
        view = ac.public_status(MON)['hold']
        self.assertTrue(view['active'])
        self.assertTrue(view['invalid'])


if __name__ == '__main__':
    unittest.main()


class WebOrderQueueTests(ControlTest):
    """웹 주문(2026-11-27): 증권사 기준 계좌 조회가 최근일 때만, 주문가능금액·수동 15:00 이내로 접수한다."""

    def acct(self, now, **kw):
        base = {'asOf': now.strftime('%Y-%m-%d %H:%M:%S'), 'orderable': 500000,
                'holdings': [{'code': '005930', 'name': 'x', 'qty': 10, 'sellable': 8, 'avg': 1, 'price': 1}],
                'pending': [{'code': '000660', 'qty': 3, 'remain': 3, 'price': 100}]}
        base.update(kw)
        return base

    def seed_(self, now, caps=('manual-buy-v1', 'manual-cancel-v1', 'manual-sell-v1'), **kw):
        ac._save({'snapshot': good(now, capabilities=list(caps), account=self.acct(now, **kw)), 'activity': {'positions': []}})

    def test_buy_limited_by_orderable_cash_and_manual_window(self):
        now = MON.replace(hour=14, minute=30)
        self.seed_(now)
        for bad in ({'code': '005930', 'price': 100000, 'qty': 6}, {'code': '005930', 'price': 0, 'qty': 1},
                    {'code': '005930', 'price': 1000, 'qty': True}, {'code': 'abc', 'price': 1, 'qty': 1}):
            with self.assertRaises(ac.ControlError):
                ac.queue_command('buy', 'admin', now, params=bad)
        with self.assertRaises(ac.ControlError):
            ac.queue_command('buy', 'admin', now.replace(hour=15, minute=0), params={'code': '005930', 'price': 1000, 'qty': 1})
        ac.queue_command('buy', 'admin', now, params={'code': '005930', 'price': 100000, 'qty': 5})
        self.assertEqual(ac._load()['pending']['price'], 100000)

    def test_buy_needs_capability_and_fresh_account_and_known_cash(self):
        now = MON.replace(hour=10)
        self.seed_(now, caps=())
        with self.assertRaises(ac.ControlError):
            ac.queue_command('buy', 'admin', now, params={'code': '005930', 'price': 1000, 'qty': 1})
        self.seed_(now, asOf='2020-01-01 00:00:00')
        with self.assertRaises(ac.ControlError):
            ac.queue_command('buy', 'admin', now, params={'code': '005930', 'price': 1000, 'qty': 1})
        self.seed_(now, orderable=None)
        with self.assertRaises(ac.ControlError):
            ac.queue_command('buy', 'admin', now, params={'code': '005930', 'price': 1000, 'qty': 1})

    def test_cancel_only_for_code_with_pending_order(self):
        now = MON.replace(hour=10)
        self.seed_(now)
        with self.assertRaises(ac.ControlError):
            ac.queue_command('cancel', 'admin', now, params={'code': '005930'})
        ac.queue_command('cancel', 'admin', now, params={'code': '000660'})
        self.assertEqual(ac._load()['pending']['code'], '000660')

    def test_sell_of_broker_holding_outside_ledger_within_sellable(self):
        now = MON.replace(hour=10)
        self.seed_(now)
        for qty in (9, 0, True):
            with self.assertRaises(ac.ControlError):
                ac.queue_command('sell', 'admin', now, params={'code': '005930', 'qty': qty})
        with self.assertRaises(ac.ControlError):
            ac.queue_command('sell', 'admin', now, params={'code': '111111', 'qty': 1})
        ac.queue_command('sell', 'admin', now, params={'code': '005930', 'qty': 8})
        self.assertEqual(ac._load()['pending']['qty'], 8)


class ManualOrderYearTests(WebOrderQueueTests):
    """2026-12-26: 수동 주문은 휴장일 표가 있는 해면 접수한다. 자동 주문(목표가 매수)의 2027년 차단은 그대로다."""

    ORDERS = (('buy', {'code': '005930', 'price': 1000, 'qty': 1}), ('sell', {'code': '005930', 'qty': 1}), ('cancel', {'code': '000660'}))

    def seed_day(self, now):
        caps = ['manual-buy-v1', 'manual-cancel-v1', 'manual-sell-v1', 'extra-account-orders-v1', 'target-buy-v1']
        ac._save({'snapshot': good(now, capabilities=caps, account=self.acct(now), accounts=[dict(self.acct(now), label='ISA', granted=True)]),
                  'activity': {'positions': [{'code': '068270', 'qty': 4, 'state': 'OPEN'}]}})

    def every_order(self):
        for action, params in self.ORDERS + (('sell', {'code': '068270', 'qty': 4}),):
            yield action, params
        for action, params in self.ORDERS:
            yield action, dict(params, acct='ISA')

    def test_2027_trading_days_accept_every_manual_order(self):
        for day in ((2027, 1, 4), (2027, 2, 10), (2027, 12, 30)):
            now = datetime(*day, 10, 0, tzinfo=KST)
            for action, params in self.every_order():
                with self.subTest(day=day, action=action, params=params):
                    self.seed_day(now)
                    ac.queue_command(action, 'admin', now, params=params)
                    self.assertEqual(ac._load()['pending']['code'], params['code'])

    def test_2027_closed_days_and_years_without_table_are_refused(self):
        # 신정·설 대체공휴일·노동절 대체·토요일·연말 휴장·표가 없는 2028년 평일
        for day in ((2027, 1, 1), (2027, 2, 9), (2027, 5, 3), (2027, 1, 9), (2027, 12, 31), (2028, 1, 4)):
            now = datetime(*day, 10, 0, tzinfo=KST)
            for action, params in self.every_order():
                with self.subTest(day=day, action=action, params=params):
                    self.seed_day(now)
                    with self.assertRaisesRegex(ac.ControlError, '수동 주문은 평일'):
                        ac.queue_command(action, 'admin', now, params=params)
                    self.assertIsNone(ac._load().get('pending'))

    def test_2027_keeps_manual_hours(self):
        for hour in (8, 15):
            now = datetime(2027, 1, 4, hour, 0, tzinfo=KST)
            self.seed_day(now)
            with self.assertRaisesRegex(ac.ControlError, '수동 주문은 평일'):
                ac.queue_command('buy', 'admin', now, params=self.ORDERS[0][1])

    def test_2027_automatic_target_buy_stays_blocked(self):
        now = datetime(2027, 1, 4, 10, 0, tzinfo=KST)
        self.seed_day(now)
        with self.assertRaisesRegex(ac.ControlError, '휴장'):
            ac.queue_command('target-add', 'admin', now, params={'code': '005930', 'price': 1000, 'qty': 1})


class PermitAllTests(ManualOrderYearTests):
    """2026-12-26: [주문 허용(오늘만)] 하나가 세 계좌의 수동 주문을 함께 켜고 끈다."""

    NOW = datetime(2026, 12, 28, 10, 0, tzinfo=KST)

    def seed_permit(self, on, day='2026-12-28', now=None, granted=False, **flags):
        now = now or self.NOW
        self.seed_day(now)
        state = ac._load()
        state['snapshot']['capabilities'].append(ac.PERMIT_CAPABILITY)
        state['snapshot']['flags'].update({'orderPermit': {'on': on, 'day': day}}, **flags)
        state['snapshot']['accounts'][0]['granted'] = granted
        ac._save(state)

    def test_off_refuses_every_order_in_every_account_and_on_accepts(self):
        for action, params in self.every_order():
            with self.subTest(action=action, params=params):
                # 꺼짐·어제 날짜·형식 오류는 모두 꺼진 것으로 본다. 예전 계좌별 허용이 남아 있어도 열리지 않는다.
                for on, day in ((False, '2026-12-28'), (True, '2026-12-27'), (True, None), ('true', '2026-12-28')):
                    self.seed_permit(on, day, granted=True)
                    with self.assertRaisesRegex(ac.ControlError, '오늘 주문 허용이 꺼져'):
                        ac.queue_command(action, 'admin', self.NOW, params=params)
                    self.assertIsNone(ac._load().get('pending'))
                self.seed_permit(True)
                ac.queue_command(action, 'admin', self.NOW, params=params)
                self.assertEqual(ac._load()['pending']['code'], params['code'])

    def test_missing_permit_report_is_refused(self):
        self.seed_permit(True)
        state = ac._load(); del state['snapshot']['flags']['orderPermit']; ac._save(state)
        with self.assertRaises(ac.ControlError):
            ac.queue_command('buy', 'admin', self.NOW, params=self.ORDERS[0][1])

    def test_grant_and_revoke_are_for_all_accounts_only(self):
        for action in ac.ACCOUNT_ACTIONS:
            self.seed_permit(False)
            for bad in (None, {}, {'acct': 'ISA'}):
                with self.assertRaises(ac.ControlError):
                    ac.queue_command(action, 'admin', self.NOW, params=bad)
            ac.queue_command(action, 'admin', self.NOW, params={'acct': ac.PERMIT_ALL})
            self.assertEqual(ac._load()['pending']['acct'], ac.PERMIT_ALL)
        night = self.NOW.replace(hour=20)           # 시간과 무관하게 켜고 끌 수 있다
        self.seed_permit(True, now=night)
        ac.queue_command('account-revoke', 'admin', night, params={'acct': ac.PERMIT_ALL})

    def test_stop_command_is_not_tied_to_permit(self):
        self.seed_permit(False)
        ac.queue_command('stop', 'admin', self.NOW)


class ExtraAccountOrderTests(WebOrderQueueTests):
    """추가 계좌(2026-11-29): 기본 읽기 전용. 그 계좌의 오늘 주문 허용(granted)이 켜졌을 때만, 그 계좌의 조회값으로 검증해 접수한다."""

    CAPS = ('manual-buy-v1', 'manual-cancel-v1', 'manual-sell-v1', 'extra-account-orders-v1')

    def seed_extra(self, now, granted=True, caps=CAPS, **kw):
        row = self.acct(now, **kw)
        row.update(label='ISA', granted=granted)
        ac._save({'snapshot': good(now, capabilities=list(caps), account=self.acct(now, orderable=1), accounts=[row]),
                  'activity': {'positions': []}})

    def test_read_only_until_granted(self):
        now = MON.replace(hour=10)
        self.seed_extra(now, granted=False)
        for action, params in (('buy', {'price': 1000, 'qty': 1}), ('sell', {'qty': 1}), ('cancel', {})):
            with self.assertRaises(ac.ControlError):
                ac.queue_command(action, 'admin', now, params=dict({'acct': 'ISA', 'code': '005930'}, **params))
        self.assertIsNone(ac._load().get('pending'))

    def test_buy_uses_that_accounts_cash_not_the_primary(self):
        now = MON.replace(hour=10)
        self.seed_extra(now)                      # 주 계좌 주문가능금액은 1원, ISA는 500,000원
        with self.assertRaises(ac.ControlError):
            ac.queue_command('buy', 'admin', now, params={'acct': 'ISA', 'code': '005930', 'price': 100000, 'qty': 6})
        ac.queue_command('buy', 'admin', now, params={'acct': 'ISA', 'code': '005930', 'price': 100000, 'qty': 5})
        pending = ac._load()['pending']
        self.assertEqual((pending['acct'], pending['qty']), ('ISA', 5))
        out = ac.agent_sync({'snapshot': good(now, capabilities=list(self.CAPS))}, now)
        self.assertEqual(out['command']['acct'], 'ISA')

    def test_unknown_account_sell_and_cancel_rules(self):
        now = MON.replace(hour=10)
        self.seed_extra(now)
        with self.assertRaises(ac.ControlError):
            ac.queue_command('buy', 'admin', now, params={'acct': '없음', 'code': '005930', 'price': 1, 'qty': 1})
        with self.assertRaises(ac.ControlError):
            ac.queue_command('sell', 'admin', now, params={'acct': 'ISA', 'code': '005930', 'qty': 9})
        with self.assertRaises(ac.ControlError):
            ac.queue_command('position-drop', 'admin', now, params={'acct': 'ISA', 'code': '005930'})
        ac.queue_command('cancel', 'admin', now, params={'acct': 'ISA', 'code': '000660'})
        self.assertEqual(ac._load()['pending']['acct'], 'ISA')

    def test_needs_extra_capability_and_manual_window(self):
        now = MON.replace(hour=10)
        self.seed_extra(now, caps=('manual-buy-v1',))
        with self.assertRaises(ac.ControlError):
            ac.queue_command('buy', 'admin', now, params={'acct': 'ISA', 'code': '005930', 'price': 1000, 'qty': 1})
        self.seed_extra(now)
        with self.assertRaises(ac.ControlError):
            ac.queue_command('buy', 'admin', now.replace(hour=15), params={'acct': 'ISA', 'code': '005930', 'price': 1000, 'qty': 1})

    def test_grant_and_revoke_commands(self):
        now = MON.replace(hour=20)                # 시간과 무관하게 접수(끄는 쪽은 더 안전한 방향)
        self.seed_extra(now, granted=False)
        with self.assertRaises(ac.ControlError):
            ac.queue_command('account-grant', 'admin', now, params={'acct': '없음'})
        ac.queue_command('account-grant', 'admin', now, params={'acct': 'ISA'})
        out = ac.agent_sync({'snapshot': good(now, capabilities=list(self.CAPS), accounts=[dict(self.acct(now), label='ISA', granted=True)])}, now)
        self.assertEqual((out['command']['action'], out['command']['acct']), ('account-grant', 'ISA'))
        ac.agent_sync({'snapshot': good(now, capabilities=list(self.CAPS), accounts=[dict(self.acct(now), label='ISA', granted=True)]), 'ack': {'id': out['command']['id'], 'ok': True, 'reason': ''}}, now)
        ac.queue_command('account-revoke', 'admin', now, params={'acct': 'ISA'})

    def test_public_status_exposes_granted_flag_only(self):
        now = MON.replace(hour=10)
        self.seed_extra(now)
        rows = ac.public_status(now)['accounts']
        self.assertEqual([(r['label'], r['granted']) for r in rows], [('ISA', True)])


class BracketTests(WebOrderQueueTests):
    """손절·익절 예약(2026-12-26): 지원하지 않는 에이전트로는 매수까지 통째로 거부한다."""
    CAPS = ('manual-buy-v1', 'manual-cancel-v1', 'manual-sell-v1', 'extra-account-orders-v1', 'bracket-v1')
    BUY = {'code': '005930', 'price': 1000, 'qty': 1, 'stopPrice': 950, 'takePrice': 1100}

    def test_buy_carries_prices_to_the_agent(self):
        now = MON.replace(hour=10)
        self.seed_(now, caps=self.CAPS)
        ac.queue_command('buy', 'admin', now, params=self.BUY)
        out = ac.agent_sync({'snapshot': good(now)}, now)['command']
        self.assertEqual((out['stopPrice'], out['takePrice'], out['qty']), (950, 1100, 1))

    def test_refused_when_agent_lacks_capability_or_prices_are_wrong(self):
        now = MON.replace(hour=10)
        self.seed_(now)
        with self.assertRaises(ac.ControlError):
            ac.queue_command('buy', 'admin', now, params=self.BUY)
        self.seed_(now, caps=self.CAPS)
        for bad in ({'stopPrice': 1000}, {'takePrice': 1000}, {'stopPrice': '950'}, {'stopPrice': True}, {'takePrice': -1}):
            with self.assertRaises(ac.ControlError):
                ac.queue_command('buy', 'admin', now, params=dict(self.BUY, **bad))
        self.assertIsNone(ac._load().get('pending'))

    def test_edit_needs_open_order_or_existing_bracket_and_works_after_hours(self):
        now = MON
        self.seed_(now, caps=self.CAPS)
        with self.assertRaises(ac.ControlError):
            ac.queue_command('bracket', 'admin', now, params={'code': '005930', 'stopPrice': 1})
        ac.queue_command('bracket', 'admin', now, params={'code': '000660', 'stopPrice': 90})      # 미체결 주문
        self.seed_(now, caps=self.CAPS)
        state = ac._load()
        state['snapshot']['brackets'] = [{'acct': '', 'code': '005930', 'state': 'ACTIVE', 'stop': 1, 'ord_no': '77'}, {'code': 'x'}]
        ac._save(state)
        shown = ac.public_status(now)['brackets']
        self.assertEqual((len(shown), 'ord_no' in shown[0]), (1, False))
        with self.assertRaises(ac.ControlError):        # 다른 계좌의 예약은 건드리지 못한다
            ac.queue_command('bracket', 'admin', now, params={'acct': 'ISA', 'code': '005930'})
        ac.queue_command('bracket', 'admin', now, params={'code': '005930'})                       # 해제

    def test_extra_account_buy_with_bracket(self):
        now = MON.replace(hour=10)
        row = dict(self.acct(now), label='ISA', granted=True)
        ac._save({'snapshot': good(now, capabilities=list(self.CAPS), accounts=[row]), 'activity': {}})
        ac.queue_command('buy', 'admin', now, params=dict(self.BUY, acct='ISA'))
        self.assertEqual((ac._load()['pending']['acct'], ac._load()['pending']['stopPrice']), ('ISA', 950))


class AgentSyncBodyLimitTests(unittest.TestCase):
    """2026-11-29: 30분마다 과거 후보(20일)를 싣는 에이전트 요청이 약 290KB라 256KiB 상한에 걸려 11-25부터 매번 413이었다."""

    def test_limit_leaves_room_for_the_largest_sync(self):
        import re
        src = open(os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm', 'main.py'), encoding='utf-8').read()
        match = re.search(r'^AGENT_SYNC_MAX_BYTES = (\d+) \* (\d+)$', src, re.M)
        self.assertIsNotNone(match)
        self.assertGreaterEqual(int(match.group(1)) * int(match.group(2)), 1024 * 1024)
        self.assertIn('len(raw) > AGENT_SYNC_MAX_BYTES', src)


class AccountSanitizeTests(unittest.TestCase):
    def test_keeps_only_allowed_fields_and_marks_stale(self):
        now = ac._now()
        raw = {'asOf': now.strftime('%Y-%m-%d %H:%M:%S'), 'orderable': '1500000', 'acntNo': '123',
               'holdings': [{'code': '005930', 'name': '삼성전자', 'qty': 3, 'avg': 70000, 'price': 71000, 'acnt_no': 'X'}],
               'pending': [{'code': '000660', 'qty': 10, 'remain': 4, 'ord_no': '0001'}]}
        out = ac.sanitize_account(raw, now)
        self.assertEqual(out['orderable'], 1500000)
        self.assertFalse(out['stale'])
        self.assertNotIn('acnt_no', out['holdings'][0])
        self.assertNotIn('ord_no', out['pending'][0])
        self.assertNotIn('123', str(out))
        old = dict(raw, asOf='2020-01-01 00:00:00')
        self.assertTrue(ac.sanitize_account(old, now)['stale'])

    def test_extra_accounts_are_read_only_labelled_and_capped(self):
        now = ac._now()
        stamp = now.strftime('%Y-%m-%d %H:%M:%S')
        rows = [{'label': '일반', 'asOf': stamp, 'orderable': '1000', 'acntNo': '9', 'holdings': [{'code': '005930', 'qty': 1}]},
                {'label': '', 'asOf': stamp}, 'junk', {'label': 'ISA', 'asOf': stamp}] + [{'label': 'X%d' % i, 'asOf': stamp} for i in range(5)]
        out = ac.sanitize_accounts(rows, now)
        self.assertEqual([r['label'] for r in out], ['일반', 'ISA'])      # 앞 4개만 보고, 라벨·모양이 틀린 행은 버린다
        self.assertEqual(out[0]['orderable'], 1000)
        self.assertNotIn('9', str(out[0].get('acntNo')))
        self.assertEqual(ac.sanitize_accounts(None, now), [])

    def test_missing_account_is_none_and_unknown_not_zero(self):
        now = ac._now()
        self.assertIsNone(ac.sanitize_account(None, now))
        out = ac.sanitize_account({'asOf': 'bad', 'pending': [{'code': '005930'}]}, now)
        self.assertIsNone(out['orderable'])
        self.assertIsNone(out['pending'][0]['qty'])
        self.assertTrue(out['stale'])
