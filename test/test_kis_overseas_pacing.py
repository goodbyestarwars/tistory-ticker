# -*- coding: utf-8 -*-
"""해외 시세·순위 호출은 동시에 불러도 간격을 두고 나간다(KIS 초당 한도 EGW00201 대응)."""
import io
import os
import sys
import time
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'scripts', 'cloud-vm'))
import kis_client as k  # noqa: E402


class OverseasPacingTest(unittest.TestCase):
    def test_parallel_calls_are_spaced(self):
        starts, urls = [], []

        def fake(req, timeout=None):
            starts.append(time.monotonic())
            urls.append(req.full_url)
            return io.BytesIO(b'{"rt_cd":"0","output":{},"output2":[]}')

        with mock.patch.object(k.urllib.request, 'urlopen', fake), \
                mock.patch.object(k, 'OVERSEAS_MIN_GAP_SEC', 0.05), ThreadPoolExecutor(8) as pool:
            jobs = [pool.submit(k.fetch_us_volume_surge_rank, 't', 'a', 's', 'NAS') for _ in range(4)]
            jobs += [pool.submit(k.fetch_overseas_price, 't', 'a', 's', 'NAS', 'AAPL') for _ in range(4)]
            for job in jobs:
                job.result()
        starts.sort()
        self.assertEqual(len(starts), 8)
        self.assertGreaterEqual(starts[-1] - starts[0], 0.05 * 7 * 0.8)
        surge = [u for u in urls if 'volume-surge' in u]
        self.assertTrue(surge and all('MINX=0' in u for u in surge))

    def test_sweep_stays_under_limit_and_warmer_timeout(self):
        self.assertLessEqual(1 / k.OVERSEAS_MIN_GAP_SEC, 10)
        self.assertLess(27 * k.OVERSEAS_MIN_GAP_SEC, 10)


if __name__ == '__main__':
    unittest.main()
