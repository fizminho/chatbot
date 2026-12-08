import unittest
from datetime import date, timedelta
from decision_outcomes_reference import calculate_decision_outcomes

def candles(count):
    result = []
    day = date(2026, 1, 1)
    for index in range(count):
        day += timedelta(days=1)
        close = 100 + index
        result.append({"date": day.isoformat(), "open": close, "high": close + 3, "low": close - 4, "close": close})
    return result

class DecisionOutcomeReferenceTests(unittest.TestCase):
    def test_completed_horizons_use_future_highs_and_lows(self):
        result = calculate_decision_outcomes("2026-01-01", 100, 95, 102, 120, candles(60), "2026-04-01T00:00:00.000Z")
        self.assertEqual([item["horizonDays"] for item in result], [5, 20, 60])
        self.assertAlmostEqual(result[0]["fwdReturnPct"], 4)
        self.assertAlmostEqual(result[0]["maePct"], -4)
        self.assertAlmostEqual(result[0]["mfePct"], 7)
        self.assertFalse(result[0]["stopHit"])
        self.assertTrue(result[0]["tp1Hit"])
        self.assertFalse(result[0]["tp2Hit"])
        self.assertIsNone(result[0]["stopRegret10"])
        self.assertFalse(result[1]["stopRegret10"])

    def test_stop_hit_followed_by_recovery_is_flagged_only_for_ten_or_more_future_bars(self):
        result = calculate_decision_outcomes("2026-01-01", 100, 98, None, None, candles(20))
        self.assertIsNone(result[0]["stopRegret10"])
        self.assertTrue(result[1]["stopRegret10"])

    def test_excludes_decision_day_and_incomplete_horizons(self):
        result = calculate_decision_outcomes("2026-01-01", 100, None, None, None,
            [{"date": "2026-01-01", "high": 500, "low": 1, "close": 100}] + candles(4))
        self.assertEqual(result, [])

    def test_invalid_input_fails_closed(self):
        self.assertEqual(calculate_decision_outcomes("not-a-date", 100, 90, 110, 120, candles(60)), [])

if __name__ == "__main__":
    unittest.main()
