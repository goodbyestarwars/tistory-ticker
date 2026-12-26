# -*- coding: utf-8 -*-
import os
import sys
import tempfile
import unittest
from datetime import datetime
from unittest.mock import patch

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))

import broker_quotes  # noqa: E402
import market_atlas_quotes as atlas  # noqa: E402

KST = atlas.KST
MON = datetime(2026, 12, 28, 10, 0, tzinfo=KST)


def row(code):
    return {'code': code, 'price': 100.0, 'changeRate': 1.5, 'volume': 3.0, 'market': 'KOSPI',
            'marketCap': 5e10, 'time': '10:00:00', 'week52High': 1}


class AtlasQuotesTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        for item in (patch.object(atlas, 'PATH', os.path.join(folder.name, 'atlas_cache.json')),
                     patch.object(broker_quotes, 'available', return_value=True),
                     patch.object(broker_quotes, 'listing', return_value={'000001': ('KOSPI', False), '000002': ('KOSPI', True)}),
                     patch.object(broker_quotes, 'listed_stocks', return_value={'000001', '000002'}),
                     patch.object(broker_quotes, 'BATCH', 1)):
            item.start()
            self.addCleanup(item.stop)
        self.restart()

    def restart(self):
        atlas._state.clear()
        atlas._state.update(atlas._empty, rows={})
        atlas._flags.update(running=False, loaded=False, retry_at=0.0)

    def test_session_key_never_labels_an_old_day_as_today(self):
        self.assertEqual('2026-12-24', atlas.session_key(datetime(2026, 12, 27, 12, 0, tzinfo=KST)))
        self.assertEqual('2026-12-24', atlas.session_key(MON.replace(hour=7)))
        self.assertEqual('2026-12-28', atlas.session_key(MON.replace(hour=8)))

    def test_first_request_starts_one_refresh_and_returns_at_once(self):
        with patch.object(atlas.threading, 'Thread') as thread:
            first, second = atlas.snapshot(MON), atlas.snapshot(MON)
        self.assertEqual(1, thread.call_count)
        self.assertEqual(([], True, False), (first['rows'], second['refreshing'], first['complete']))

    def refresh(self, fetch):
        with patch.object(atlas.threading, 'Thread'):
            atlas.snapshot(MON)
        with patch.object(broker_quotes, 'fetch_screen', side_effect=fetch) as call:
            atlas._refresh('2026-12-28')
        return call

    def test_rows_are_packed_nxt_first_without_week52_and_survive_restart(self):
        call = self.refresh(lambda codes, now, ranges: [row(c) for c in codes])
        self.assertEqual([['000002'], ['000001']], [c.args[0] for c in call.call_args_list])
        self.assertTrue(all(c.kwargs == {'ranges': False} for c in call.call_args_list))
        self.restart()
        with patch.object(atlas.threading, 'Thread'):
            result = atlas.snapshot(MON)
        self.assertEqual(2, len(result['rows']))
        self.assertEqual(dict(zip(result['fields'], result['rows'][0]))['marketCap'], 5e10)
        self.assertTrue(result['complete'])

    def test_next_trading_day_drops_previous_rows(self):
        self.refresh(lambda codes, now, ranges: [row(c) for c in codes])
        with patch.object(atlas.threading, 'Thread'):
            result = atlas.snapshot(MON.replace(day=29))
        self.assertEqual(([], None), (result['rows'], result['asOf']))

    def test_total_failure_is_reported_instead_of_empty_success(self):
        with patch.object(broker_quotes, 'listed_stocks', return_value=set()):
            self.refresh(lambda *a, **k: [])
        with self.assertRaises(RuntimeError):
            atlas.snapshot(MON)

    def test_partial_failure_is_counted(self):
        def fetch(codes, now, ranges):
            if codes == ['000001']:
                raise RuntimeError('x')
            return [row(c) for c in codes]
        self.refresh(fetch)
        self.assertEqual((1, True, 1), (atlas._state['failed'], atlas._state['complete'], len(atlas._state['rows'])))


class ListingTest(unittest.TestCase):
    def test_etf_and_etn_are_left_out_of_stocks(self):
        pages = [{'list': [{'code': '005930', 'marketCode': '0', 'nxtEnable': 'Y'},
                           {'code': '0000D0', 'marketCode': '8'}, {'code': '500067', 'marketCode': '60'}]}]
        saved = dict(broker_quotes._listing)
        self.addCleanup(broker_quotes._listing.update, saved)
        broker_quotes._listing.update(day='', rows={}, stocks=set())
        with patch.object(broker_quotes, '_token', return_value='t'), patch.object(broker_quotes, '_wait'), \
             patch.object(broker_quotes.kiwoom_client, 'call_tr_pages', return_value=pages):
            self.assertEqual({'005930'}, broker_quotes.listed_stocks())
            self.assertEqual(3, len(broker_quotes.listing()))


if __name__ == '__main__':
    unittest.main()
