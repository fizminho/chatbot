import unittest
from backtest_reference import bootstrap_mean_lower_bound, decision_flips_per_20_bars, maximum_drawdown_pct, summarize_trades

class BacktestReferenceTests(unittest.TestCase):
    def test_trade_summary_and_bootstrap_are_deterministic(self):
        values = [1.0, -0.5, 0.5, -0.25]
        summary = summarize_trades(values)
        self.assertEqual(summary["count"], 4)
        self.assertEqual(summary["wins"], 2)
        self.assertEqual(summary["losses"], 2)
        self.assertAlmostEqual(summary["expectancy_r"], 0.1875)
        self.assertEqual(summary["bootstrap_lower_90_r"], bootstrap_mean_lower_bound(values))

    def test_empty_trade_sample_is_not_zero_performance(self):
        summary = summarize_trades([])
        self.assertEqual(summary["count"], 0)
        self.assertIsNone(summary["expectancy_r"])
        self.assertIsNone(summary["bootstrap_lower_90_r"])

    def test_drawdown_and_action_flips(self):
        self.assertAlmostEqual(maximum_drawdown_pct([100, 110, 99, 105]), -10)
        self.assertAlmostEqual(decision_flips_per_20_bars(["HOLD", "HOLD", "WAIT", "HOLD"]), 40 / 3)
        self.assertIsNone(decision_flips_per_20_bars(["HOLD"]))

if __name__ == "__main__":
    unittest.main()
