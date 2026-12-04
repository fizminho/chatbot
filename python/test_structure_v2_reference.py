import unittest
from structure_v2_reference import find_confirmed_swing_levels


class SwingStructureReferenceTests(unittest.TestCase):
    def test_confirmed_pivots_and_higher_low(self):
        highs = [5,7,10,8,6,9,11,9,7,10,8,6,8,7]
        lows = [3,4,7,6,2,6,8,7,4,6,5,3,5,4]
        candles = [{"high": high, "low": lows[index], "close": (high + lows[index]) / 2} for index, high in enumerate(highs)]
        result = find_confirmed_swing_levels(candles, 1, 60)
        self.assertEqual([item["price"] for item in result["swing_highs60"]], [10,11,10])
        self.assertEqual([item["price"] for item in result["swing_lows60"]], [2,3])
        self.assertEqual(result["confirmed_higher_low"], 3)

    def test_prior_range_excludes_current_bar(self):
        candles = [{"high": 100 + index, "low": 90 + index, "close": 95 + index} for index in range(25)]
        candles[-1] = {"high": 1000, "low": 1, "close": 999}
        result = find_confirmed_swing_levels(candles, 2, 60)
        self.assertEqual(result["prior_high20"], 123)
        self.assertEqual(result["prior_low20"], 94)


if __name__ == "__main__":
    unittest.main()
