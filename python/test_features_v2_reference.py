import unittest
from features_v2_reference import calculate_v2_features


def indicators(rsi):
    return {
        "close": 100, "atr14": 2, "rsi14": rsi,
        "distance_sma60_atr": 1, "sma20_slope_atr": .15,
        "donchian20": {"position": 1}, "macd": {"histogram": 1, "histogram_slope": .2},
        "relative_strength60": .05, "volume_available": True, "up_volume20": 30, "down_volume20": 10, "up_down_volume_ratio": 3,
    }


class V2FeatureReferenceTests(unittest.TestCase):
    def test_regime_conditional_rsi(self):
        up = calculate_v2_features(indicators(45), "TREND_UP", 99, 1.5)
        overbought = calculate_v2_features(indicators(90), "TREND_UP", 99, 1.5)
        down = calculate_v2_features(indicators(20), "TREND_DOWN", 99, 1.5)
        range_input = calculate_v2_features(indicators(20), "RANGE", 99, 1.5)
        self.assertAlmostEqual(up["values"]["momentum_rsi"], .375)
        self.assertEqual(overbought["values"]["momentum_rsi"], .5)
        self.assertGreater(overbought["values"]["momentum_rsi"], 0)
        self.assertLess(down["values"]["momentum_rsi"], 0)
        self.assertEqual(range_input["values"]["momentum_rsi"], 1)

    def test_family_contribution_is_capped_at_its_total_weight(self):
        strong = indicators(70)
        strong["distance_sma60_atr"] = 10
        result = calculate_v2_features(strong, "TREND_UP", 99, 2)
        self.assertAlmostEqual(result["families"]["trend"]["weight"], .45)
        self.assertAlmostEqual(result["families"]["trend"]["contribution"], .45)
        self.assertLessEqual(result["research_composite"], 1)

    def test_news_cap_and_missing_data(self):
        result = calculate_v2_features(indicators(50), "TREND_UP", 99, .5, .8)
        self.assertEqual(result["values"]["news"], .15)
        self.assertEqual(result["values"]["reward_room"], -1)
        missing = calculate_v2_features({
            "close": None, "atr14": None, "rsi14": None,
            "distance_sma60_atr": None, "sma20_slope_atr": None,
            "donchian20": {"position": None}, "macd": {},
            "relative_strength60": None, "volume_available": False, "up_volume20": None, "down_volume20": None, "up_down_volume_ratio": None,
        }, "UNKNOWN", None, None)
        self.assertIsNone(missing["research_composite"])
        self.assertEqual(missing["weight_coverage"], 0)
        self.assertIsNone(missing["values"]["risk_room"])
        self.assertEqual(missing["values"]["volume_conf"], 0)


if __name__ == "__main__":
    unittest.main()
