# 기상청 초단기실황: 정시 계산, 형태 변환, 결측, 캐시, 실패 시 available=false(오류 원문·키 미노출).
import os
import sys
import unittest
from datetime import datetime
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))
import kma_weather as k  # noqa: E402
import public_data  # noqa: E402


def payload(date, hour, **values):
    rows = [{'baseDate': date, 'baseTime': hour, 'category': c, 'obsrValue': v} for c, v in values.items()]
    return {'response': {'header': {'resultCode': '00'}, 'body': {'items': {'item': rows}}}}


class KmaWeather(unittest.TestCase):
    def setUp(self):
        k._cache.update(until=0.0, data=None)

    def test_base_time_and_types(self):
        seen = {}

        def reply(url, params, kind):
            seen.update(params, kind=kind)
            return payload(params['base_date'], params['base_time'], T1H='-0.6', PTY='3', RN1='0')
        with mock.patch.object(public_data, '_request_json', reply):
            data = k.fetch(datetime(2027, 1, 1, 0, 5, tzinfo=k.KST))
            self.assertEqual((seen['base_date'], seen['base_time'], seen['kind']), ('20261231', '2300', 'weather'))
            self.assertEqual((data['precipitation'], data['temperature'], data['observedAt']), ('snow', -0.6, '2026-12-31T23:00:00+09:00'))
            k.fetch(datetime(2026, 12, 31, 15, 12, tzinfo=k.KST))
            self.assertEqual(seen['base_time'], '1500')

    def test_missing_is_not_zero(self):
        base = datetime(2026, 12, 31, 15, tzinfo=k.KST)
        rows = lambda **v: payload('20261231', '1500', **v)['response']['body']['items']['item']
        for bad in (rows(T1H='-999', PTY='0'), rows(T1H='1'), rows(T1H='1', PTY='9'), []):
            with self.assertRaises(public_data.PublicDataUnavailable):
                k.parse(bad, base)
        self.assertIsNone(k.parse(rows(T1H='1', PTY='1', RN1='-998.9'), base)['rainMm1h'])
        self.assertEqual([k.parse(rows(T1H='1', PTY=str(p)), base)['precipitation'] for p in (0, 1, 2, 5, 6, 7)],
                         ['none', 'rain', 'sleet', 'rain', 'sleet', 'snow'])

    def test_cache_and_failure(self):
        with mock.patch.object(k, 'fetch', return_value={'available': True}) as f:
            k.current(); k.current()
            self.assertEqual(f.call_count, 1)
        k._cache.update(until=0.0, data=None)
        with mock.patch.object(k, 'fetch', side_effect=public_data.PublicDataUnavailable('serviceKey=SECRET')) as f:
            out = k.current(); k.current()
            self.assertEqual(f.call_count, 1)
            self.assertEqual(out, {'available': False, 'source': '기상청 초단기실황'})


if __name__ == '__main__':
    unittest.main()
