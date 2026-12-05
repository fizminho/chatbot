import unittest
from datetime import date, timedelta
from historical_signal_research_reference import evaluate_outcomes, summarize

class HistoricalSignalResearchReferenceTests(unittest.TestCase):
    def test_future_window_excludes_decision_day(self):
        rows = [{"date": "2026-01-01", "high": 20, "low": 1, "close": 10}]
        for offset in range(1, 6):
            day = date(2026, 1, 1) + timedelta(days=offset)
            close = 10 + offset / 10
            rows.append({"date": day.isoformat(), "high": close + 0.2, "low": close - 0.2, "close": close})
        result = evaluate_outcomes(rows, "2026-01-01", 10)
        self.assertEqual(set(result), {5})
        self.assertAlmostEqual(result[5]["forward_return_pct"], 5.0)
        self.assertGreater(result[5]["mae_pct"], -5.0)

    def test_uses_first_n_future_candles(self):
        rows = []
        start = date(2026, 1, 1)
        for offset in range(61):
            day = start + timedelta(days=offset)
            rows.append({"date": day.isoformat(), "high": 12, "low": 8, "close": 11})
        result = evaluate_outcomes(rows, "2026-01-01", 10)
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
