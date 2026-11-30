import unittest
from indicator_reference import calculate_indicators


def rising_bars(count):
    return [{"high": 101 + i, "low": 99 + i, "close": 100 + i} for i in range(count)]


class IndicatorReferenceTests(unittest.TestCase):
    def test_rising_market(self):
        result = calculate_indicators(rising_bars(80))
        self.assertEqual(result["as_of_close"], 179)
        self.assertAlmostEqual(result["sma"][10], 174.5)
        self.assertEqual(result["rsi14"], 100)
        self.assertAlmostEqual(result["atr14"], 2)
        self.assertEqual(result["swing20"]["low"], 159)
        self.assertEqual(result["signal"]["label"], "Positive")

    def test_insufficient_history(self):
        result = calculate_indicators(rising_bars(9))
        self.assertIsNone(result["sma"][10])
        self.assertIsNone(result["rsi14"])
        self.assertIsNone(result["atr14"])
        self.assertIsNone(result["signal"]["label"])

    def test_flat_market(self):
        bars = [{"high": 11, "low": 9, "close": 10} for _ in range(20)]
        result = calculate_indicators(bars)
        self.assertEqual(result["rsi14"], 50)
        self.assertAlmostEqual(result["atr14"], 2)

    def test_gap_true_range(self):
        bars = [{"high": 11, "low": 9, "close": 10}]
        bars += [{"high": 21, "low": 19, "close": 20} for _ in range(13)]
        result = calculate_indicators(bars)
        self.assertAlmostEqual(result["atr14"], (11 + 13 * 2) / 14)

    def test_invalid_candle(self):
        with self.assertRaises(ValueError):
            calculate_indicators([{"high": 9, "low": 10, "close": 10}])


if __name__ == "__main__":
    unittest.main()
