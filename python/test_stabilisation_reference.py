import unittest
from stabilisation_reference import assess_loser_trend_and_stabilisation

def rising(count=230):
    return [{"high": 101 + i * .2, "low": 99 + i * .2, "close": 100 + i * .2, "volume": 1000} for i in range(count)]
def falling(count=100):
    return [{"high": 200 - i * .5 + .5, "low": 200 - i * .5 - .5, "close": 200 - i * .5, "volume": 1000} for i in range(count)]

class LoserTrendTests(unittest.TestCase):
    def test_pullback_in_uptrend(self):
        candles = rising()
        prev = candles[-2]["close"]
        candles[-1] = {"high": prev - 1.5, "low": prev - 3, "close": prev - 2, "volume": 1000}
        result = assess_loser_trend_and_stabilisation(candles, "market_wide")
        self.assertEqual(result["trend_context"], "pullback_in_uptrend")
        self.assertGreaterEqual(result["drawdown_atr"], .8)
        self.assertLessEqual(result["drawdown_atr"], 2.5)

    def test_breakdown(self):
        result = assess_loser_trend_and_stabilisation(falling(), "drift_selloff")
        self.assertEqual(result["trend_context"], "breakdown")
        self.assertTrue(result["new20_bar_low_within3bars"])

    def test_insufficient_history_is_unknown(self):
        result = assess_loser_trend_and_stabilisation(rising(59), "gap_event")
        self.assertEqual(result["trend_context"], "unknown")
        self.assertFalse(result["stabilised"])

    def test_drift_requires_three_signals_other_causes_two(self):
        candles = rising()
        prev = candles[-2]
        candles[-1] = {"high": prev["close"] + 2, "low": prev["low"] + 1, "close": prev["close"] + 1, "volume": 500}
        drift = assess_loser_trend_and_stabilisation(candles, "drift_selloff")
        other = assess_loser_trend_and_stabilisation(candles, "market_wide")
        self.assertEqual(drift["required_stabilisation_count"], 3)
        self.assertEqual(other["required_stabilisation_count"], 2)
        self.assertEqual(drift["stabilised"], drift["stabilisation_count"] >= 3)
        self.assertEqual(other["stabilised"], other["stabilisation_count"] >= 2)

    def test_volume_contraction_after_spike(self):
        candles = rising(80)
        candles[-2]["volume"] = 3000
        candles[-1]["volume"] = 500
        self.assertTrue(assess_loser_trend_and_stabilisation(candles, "market_wide")["stabilisation"]["volume_contraction_after_spike"])

    def test_no_contraction_without_prior_spike(self):
        candles = rising(80)
        candles[-1]["volume"] = 500
        self.assertFalse(assess_loser_trend_and_stabilisation(candles, "market_wide")["stabilisation"]["volume_contraction_after_spike"])

    def test_reclaim_requires_sma5_and_capitulation_midpoint(self):
        candles = rising(80)
        self.assertFalse(assess_loser_trend_and_stabilisation(candles, "capitulation")["stabilisation"]["reclaim"])
        self.assertTrue(assess_loser_trend_and_stabilisation(candles, "capitulation", {"high": 110, "low": 100})["stabilisation"]["reclaim"])

    def test_malformed_candle_fails_closed(self):
        candles = rising(80)
        candles[10]["close"] = float("nan")
        self.assertEqual(assess_loser_trend_and_stabilisation(candles, "drift_selloff")["trend_context"], "unknown")

if __name__ == "__main__":
    unittest.main()
