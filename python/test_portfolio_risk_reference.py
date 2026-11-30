import unittest
from portfolio_risk_reference import Position, calculate_portfolio_risk

class PortfolioRiskReferenceTests(unittest.TestCase):
    def test_aggregates_stop_losses_in_native_currency(self):
        result = calculate_portfolio_risk([
            Position("AAPL", "USD", "equity", 10, 200, 180),
            Position("MSFT", "USD", "equity", 5, 100, 90),
        ], {"USD": 3000})[0]
        self.assertEqual(result["worst_case_loss"], 250)
        self.assertAlmostEqual(result["worst_case_loss_pct"], 8.33333333)

    def test_gains_at_stops_offset_losses(self):
        result = calculate_portfolio_risk([
            Position("AAPL", "USD", "equity", 10, 100, 120),
            Position("MSFT", "USD", "equity", 10, 100, 80),
        ], {"USD": 2000})[0]
        self.assertEqual(result["net_pnl_at_stops"], 0)
        self.assertEqual(result["worst_case_loss"], 0)

    def test_missing_stop_makes_result_incomplete(self):
        result = calculate_portfolio_risk([
            Position("AAPL", "USD", "equity", 1, 100, 90),
            Position("BAD", "USD", "etf", 1, 10, None),
        ], {"USD": 1000})[0]
        self.assertIsNone(result["worst_case_loss"])
        self.assertEqual(result["incomplete_tickers"], ["BAD"])

    def test_empty_position_is_ignored(self):
        result = calculate_portfolio_risk([
            Position("EMPTY", "USD", "equity", 0, 0, None),
        ], {"USD": 500})[0]
        self.assertEqual(result["eligible_positions"], 0)
        self.assertEqual(result["worst_case_loss"], 0)

    def test_mmf_is_excluded(self):
        result = calculate_portfolio_risk([
            Position("MMF", "MYR", "mmf", 100, 1, None),
        ], {"MYR": 100})[0]
        self.assertEqual(result["worst_case_loss"], 0)

if __name__ == "__main__":
    unittest.main()
