import math
import unittest
from datetime import date, timedelta
from portfolio_risk_v2_reference import calculate_portfolio_risk_v2_reference, build_myr_returns_reference, market_down_10_stress_reference, high_risk_contributor_reference

def fixture():
    positions = []
    for ticker, weight, fn in [
        ("AAA", 300, lambda i: math.sin(i * 0.7) * 0.8 + 0.15),
        ("BBB", 300, lambda i: (math.sin(i * 0.7) * 0.8 + 0.15) * 0.9 + math.cos(i * 0.31) * 0.1),
        ("CCC", 200, lambda i: math.cos(i * 0.43) * 0.6 - 0.1),
    ]:
        rows = [{"date": (date(2026, 1, 1) + timedelta(days=i)).isoformat(), "returnPct": fn(i)} for i in range(60)]
        positions.append({"ticker": ticker, "marketValueMyr": weight, "returnsMyr": rows})
    return positions

class PortfolioRiskV2ReferenceTests(unittest.TestCase):
    def test_converts_usd_prices_with_same_date_fx(self):
        prices = [
            {"date": "2026-01-01", "close": 100},
            {"date": "2026-01-02", "close": 100},
            {"date": "2026-01-03", "close": 102},
        ]
        fx = [
            {"date": "2026-01-01", "myrPerUsd": 4},
            {"date": "2026-01-02", "myrPerUsd": 4.1},
            {"date": "2026-01-03", "myrPerUsd": 4.1},
        ]
        result = build_myr_returns_reference(prices, fx)
        self.assertAlmostEqual(result[0]["returnPct"], 2.5)
        self.assertAlmostEqual(result[1]["returnPct"], 2.0)
        self.assertEqual(len(build_myr_returns_reference(prices, [fx[0], fx[2]])), 1)

    def test_builds_historical_portfolio_metrics_from_myr_returns(self):
        result = calculate_portfolio_risk_v2_reference(fixture(), 1000, "2026-03-31")
        self.assertEqual(result["status"], "ready")
        self.assertEqual(result["observations"], 60)
        self.assertGreater(result["portfolio_volatility_daily_pct"], 0)
        self.assertGreater(result["portfolio_volatility_annualized_pct"], result["portfolio_volatility_daily_pct"])
        self.assertGreaterEqual(result["historical_var_95_one_day_pct"], 0)
        self.assertGreaterEqual(result["historical_es_95_one_day_pct"], result["historical_var_95_one_day_pct"])
        self.assertGreaterEqual(result["max_drawdown_pct"], 0)
        self.assertGreater(result["effective_bets_value_weighted"], 1)

    def test_calculates_simultaneous_benchmark_down_10_stress(self):
        result = market_down_10_stress_reference([
            {"marketValueMyr": 300, "beta": 1.2},
            {"marketValueMyr": 200, "beta": 0.8},
        ], 1000)
        self.assertAlmostEqual(result, -5.2)
        self.assertIsNone(market_down_10_stress_reference([
            {"marketValueMyr": 300, "beta": None},
        ], 1000))

    def test_flags_risk_contributors_above_35_percent(self):
        self.assertTrue(high_risk_contributor_reference(35.01))
        self.assertFalse(high_risk_contributor_reference(35.0))
        self.assertFalse(high_risk_contributor_reference(None))

    def test_excludes_future_observations(self):
        rows = fixture()
        baseline = calculate_portfolio_risk_v2_reference(rows, 1000, "2026-03-01")
        for position in rows:
            position["returnsMyr"].append({"date": "2026-12-31", "returnPct": 99})
        with_future = calculate_portfolio_risk_v2_reference(rows, 1000, "2026-03-01")
        self.assertEqual(baseline, with_future)

    def test_withholds_metrics_when_history_is_short(self):
        rows = fixture()
        for position in rows:
            position["returnsMyr"] = position["returnsMyr"][:39]
        result = calculate_portfolio_risk_v2_reference(rows, 1000, "2026-03-31")
        self.assertEqual(result["status"], "insufficient_history")

    def test_withholds_metrics_when_nav_is_invalid(self):
        result = calculate_portfolio_risk_v2_reference(fixture(), None, "2026-03-31")
        self.assertEqual(result["status"], "incomplete_valuation")

if __name__ == "__main__":
    unittest.main()
