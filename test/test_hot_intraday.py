import sqlite3, unittest
from unittest.mock import patch
import test_market_temp_industry_flow
import market_temp_data as data

class HotIntraday(unittest.TestCase):
    def test_same_time_sector_and_stock(self):
        db = sqlite3.connect(':memory:')
        universe = [{'code': i} for i in ('A', 'B', 'C')]
        classification = {i: {'industry': '항공운송'} for i in ('A', 'B', 'C')}
        def quotes(volume, changes):
            return [dict(code=i, price=10000, volume=volume, changeRate=r)
                    for i, r in zip(('A','B','C'), changes)]
        with patch('industry_classification.load_map', return_value=classification):
            sector, stock, _ = data.intraday_hot(quotes(400000, [2,-2,-2]), universe, db, '2026-12-01', 570)
            self.assertIsNone(sector)
            self.assertEqual(stock['baseline_kind'], 'absolute')
            for day in ('02', '03'):
                data.intraday_hot(quotes(400000, [2,-2,-2]), universe, db, '2026-12-'+day, 570)
            sector, stock, volume = data.intraday_hot(quotes(800000, [2,3,-1]), universe, db, '2026-12-04', 570)
            self.assertEqual(sector['flow_multiple'], 2)
            self.assertEqual(sector['rising_count'], 2)
            self.assertEqual(volume[0]['volume'], 2400000)
