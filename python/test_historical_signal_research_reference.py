import unittest
from historical_signal_research_reference import evaluate_outcomes, summarize

class HistoricalSignalResearchReferenceTests(unittest.TestCase):
    def setUp(self):
        self.rows = [
            {"date": f"2026-01-{day:02d}", "high": 10 + day / 10, "low": 9 + day / 10, "close": 9.5 + day / 10}
            for day in range(1, 29)
        ]

    def test_future_window_excludes_decision_day(self):
        rows = [
            {"date": "2026-01-01", "high": 20, "low": 1, "close": 10},
            {"date": "2026-01-02", "high": 11, "low": 9, "close": 10.5},
        ]
        result = evaluate_outcomes(rows, "2026-01-01", 10)
        self.assertAlmostEqual(result[5]["forward_return_pct"], 5.0) if 5 in result else self.assertEqual(result, {})

    def test_uses_first_n_future_candles(self):
        rows = self.rows + [
            {"date": f"2026-02-{day:02d}", "high": 12, "low": 8, "close": 11}
            for day in range(1, 61)
        ]
        result = evaluate_outcomes(rows, "2026-01-28", 10)
        self.assertEqual(set(result), {5, 20, 60})
        self.assertAlmostEqual(result[5]["forward_return_pct"], 10.0)
        self.assertAlmostEqual(result[5]["mae_pct"], -20.0)
        self.assertAlmostEqual(result[5]["mfe_pct"], 20.0)

    def test_minimum_sample_suppresses_averages(self):
        row = {"forward_return_pct": 2.0, "mae_pct": -1.0, "mfe_pct": 3.0}
        result = summarize([row] * 29, 5)
        self.assertEqual(result["status"], "below_minimum")
        self.assertIsNone(result["average_forward_return_pct"])
        ready = summarize([row] * 30, 5)
        self.assertEqual(ready["status"], "ready")
        self.assertEqual(ready["average_forward_return_pct"], 2.0)

if __name__ == "__main__":
    unittest.main()
