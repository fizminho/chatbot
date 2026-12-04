import math
import unittest

from volatility_reference import classify_volatility


class VolatilityReferenceTests(unittest.TestCase):
    def test_absolute_atr_percent_bands(self):
        self.assertEqual(classify_volatility(1.49, None), "low")
        self.assertEqual(classify_volatility(1.5, None), "normal")
        self.assertEqual(classify_volatility(3.99, None), "normal")
        self.assertEqual(classify_volatility(4, None), "high")

    def test_percentile_overrides(self):
        self.assertEqual(classify_volatility(1, 80), "high")
        self.assertEqual(classify_volatility(5, 20), "high")
        self.assertEqual(classify_volatility(None, 20), "low")
        self.assertEqual(classify_volatility(None, 80), "high")

    def test_missing_or_invalid_atr(self):
        self.assertIsNone(classify_volatility(None, None))
        with self.assertRaises(ValueError):
            classify_volatility(math.nan, None)
        with self.assertRaises(ValueError):
            classify_volatility(-1, None)

    def test_invalid_percentile_is_rejected(self):
        with self.assertRaises(ValueError):
            classify_volatility(4, 101)
        with self.assertRaises(ValueError):
            classify_volatility(1, math.nan)


if __name__ == "__main__":
    unittest.main()
