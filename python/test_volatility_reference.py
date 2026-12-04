import math
import unittest

from volatility_reference import classify_volatility


class VolatilityReferenceTests(unittest.TestCase):
    def test_absolute_atr_percent_bands(self):
        self.assertEqual(classify_volatility(1.49), "low")
        self.assertEqual(classify_volatility(1.5), "normal")
        self.assertEqual(classify_volatility(3.99), "normal")
        self.assertEqual(classify_volatility(4), "high")

    def test_percentile_overrides(self):
        self.assertEqual(classify_volatility(1, 80), "high")
        self.assertEqual(classify_volatility(5, 20), "low")

    def test_missing_or_invalid_atr(self):
        self.assertIsNone(classify_volatility(None))
        self.assertIsNone(classify_volatility(math.nan))
        self.assertIsNone(classify_volatility(-1))
        self.assertEqual(classify_volatility(None, 95), "high")

    def test_invalid_percentile_falls_back_to_atr(self):
        self.assertEqual(classify_volatility(4, 101), "high")
        self.assertEqual(classify_volatility(1, math.nan), "low")


if __name__ == "__main__":
    unittest.main()
