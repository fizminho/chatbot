import math
import unittest

from bursa_ticks_reference import (
    bursa_equity_tick_size,
    bursa_equity_tick_to_price_ratio_pct,
    passes_bursa_equity_tick_gate,
)


class BursaTickReferenceTests(unittest.TestCase):
    def test_official_ordinary_equity_price_bands(self):
        self.assertEqual(bursa_equity_tick_size(0.99), 0.005)
        self.assertEqual(bursa_equity_tick_size(1), 0.01)
        self.assertEqual(bursa_equity_tick_size(9.99), 0.01)
        self.assertEqual(bursa_equity_tick_size(10), 0.02)
        self.assertEqual(bursa_equity_tick_size(99.98), 0.02)
        self.assertIsNone(bursa_equity_tick_size(99.99))
        self.assertEqual(bursa_equity_tick_size(100), 0.1)

    def test_tick_to_price_ratio_and_gate(self):
        self.assertAlmostEqual(bursa_equity_tick_to_price_ratio_pct(0.33), 1.5151515)
        self.assertAlmostEqual(bursa_equity_tick_to_price_ratio_pct(0.34), 1.4705882)
        self.assertFalse(passes_bursa_equity_tick_gate(0.33))
        self.assertTrue(passes_bursa_equity_tick_gate(0.34))
        self.assertFalse(passes_bursa_equity_tick_gate(99.99))

    def test_invalid_prices_and_thresholds_are_rejected(self):
        for price in (0, -1, math.nan, math.inf):
            with self.assertRaises(ValueError):
                bursa_equity_tick_size(price)
        with self.assertRaises(ValueError):
            passes_bursa_equity_tick_gate(1, 0)


if __name__ == "__main__":
    unittest.main()
