import unittest
from position_sizing_v2_reference import apply_v2_volatility_factor


class PositionSizingV2ReferenceTests(unittest.TestCase):
    def test_v2_volatility_haircuts(self):
        self.assertEqual(apply_v2_volatility_factor(1, "low"), 1)
        self.assertEqual(apply_v2_volatility_factor(1, "normal"), .9)
        self.assertEqual(apply_v2_volatility_factor(1, "high"), .75)
        self.assertEqual(apply_v2_volatility_factor(.5, "high"), .375)


if __name__ == "__main__":
    unittest.main()
