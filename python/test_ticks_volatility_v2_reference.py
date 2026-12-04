import unittest
from ticks_v2_reference import get_tick_size, round_to_tick, is_valid_tick_price
from volatility_v2_reference import classify_volatility


class TickReferenceTests(unittest.TestCase):
    def test_bursa_general_and_etf_bands(self):
        self.assertEqual(get_tick_size("MYR", .99), .005)
        self.assertEqual(get_tick_size("MYR", 1), .01)
        self.assertEqual(get_tick_size("MYR", 10), .02)
        self.assertEqual(get_tick_size("MYR", 100), .1)
        self.assertEqual(get_tick_size("MYR", .99, "etf"), .001)
        self.assertEqual(get_tick_size("MYR", 1, "etf"), .005)
        self.assertEqual(get_tick_size("MYR", 3, "etf"), .01)
        self.assertEqual(get_tick_size("MYR", 25, security_type="bond_etf"), .001)
        self.assertEqual(get_tick_size("MYR", .5, security_type="etbs"), .01)

    def test_current_sec_rule_612_bands(self):
        self.assertEqual(get_tick_size("USD", .99), .0001)
        self.assertEqual(get_tick_size("USD", 1), .01)
        self.assertIsNone(get_tick_size("USD", 10, exchange="US_OTC"))
        self.assertEqual(get_tick_size("USD", 10, exchange="BURSA"), .02)
        self.assertIsNone(get_tick_size("USD", 10, exchange="UNKNOWN"))

    def test_directional_rounding(self):
        self.assertEqual(round_to_tick(.12345, .0001, "down"), .1234)
        self.assertEqual(round_to_tick(.12345, .0001, "up"), .1235)
        self.assertEqual(round_to_tick(10.013, .02, "nearest"), 10.02)
        self.assertTrue(is_valid_tick_price(10.02, .02))
        self.assertFalse(is_valid_tick_price(10.01, .02))


class VolatilityReferenceTests(unittest.TestCase):
    def test_absolute_atr_percent_thresholds(self):
        self.assertEqual(classify_volatility(100, 1, 50)["volatility_class"], "low")
        self.assertEqual(classify_volatility(100, 2.5, 50)["volatility_class"], "normal")
        self.assertEqual(classify_volatility(100, 4, 50)["volatility_class"], "high")

    def test_percentile_overrides(self):
        self.assertEqual(classify_volatility(100, 3, 90)["volatility_class"], "high")
        self.assertEqual(classify_volatility(100, 3, 10)["volatility_class"], "low")

    def test_missing_atr_is_provisional(self):
        self.assertEqual(classify_volatility(100, None, None)["source"], "unavailable")


if __name__ == "__main__":
    unittest.main()
