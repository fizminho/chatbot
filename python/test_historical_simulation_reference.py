import unittest
from historical_simulation_reference import simulate

class HistoricalSimulationReferenceTests(unittest.TestCase):
    def setUp(self):
        self.rows = [
            {"date":"2026-06-01","high":10.5,"low":9.8,"close":10},
            {"date":"2026-06-02","high":11,"low":9.9,"close":10.8},
            {"date":"2026-06-03","high":11.2,"low":10.2,"close":10.5},
            {"date":"2026-06-04","high":10.7,"low":9.5,"close":10},
            {"date":"2026-06-05","high":12,"low":9.9,"close":11.5},
        ]
    def test_replay(self):
        result = simulate("2026-06-01", "2026-06-05", 10, self.rows)
        self.assertAlmostEqual(result["profit_loss"], 15)
        self.assertAlmostEqual(result["return_pct"], 15)
        self.assertAlmostEqual(result["max_drawdown_pct"], -15.1785714286)
        self.assertAlmostEqual(result["max_favourable_excursion_pct"], 20)
        self.assertAlmostEqual(result["max_adverse_excursion_pct"], -5)
        self.assertEqual(result["trading_intervals"], 4)

    def test_entry_day_intraday_extremes_are_excluded(self):
        rows = [
            {"date":"2026-07-01","high":15,"low":5,"close":10},
            {"date":"2026-07-02","high":10,"low":9,"close":9.5},
            {"date":"2026-07-03","high":9.8,"low":9.2,"close":9.6},
        ]
        result = simulate("2026-07-01", "2026-07-03", 1, rows)
        self.assertEqual(result["highest_price"], 10)
        self.assertEqual(result["lowest_price"], 9)
        self.assertAlmostEqual(result["max_favourable_excursion_pct"], 0)
        self.assertAlmostEqual(result["max_adverse_excursion_pct"], -10)
        self.assertAlmostEqual(result["max_drawdown_pct"], -10)
        self.assertEqual(result["peak_date"], "2026-07-01")
        self.assertEqual(result["trading_intervals"], 2)

    def test_exact_sessions_required(self):
        self.assertIsNone(simulate("2026-06-06", "2026-06-05", 1, self.rows))
        self.assertIsNone(simulate("2026-06-01", "2026-06-06", 1, self.rows))

if __name__ == "__main__":
    unittest.main()
