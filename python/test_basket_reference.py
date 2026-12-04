import unittest
from datetime import datetime, timezone
from basket_reference import plan_losers_basket

def candidate(ticker, **overrides):
    row = {
        "ticker": ticker, "verdict": "candidate_stabilising", "research_score": 90,
        "currency": "USD", "price": 10, "stop_loss": 9, "lot_size": 1,
        "cluster": ticker, "confidence_factor": 1, "existing_value_myr": 0,
    }
    row.update(overrides)
    return row

def base(candidates):
    return {
        "candidates": candidates, "total_budget": 10000, "budget_currency": "MYR",
        "cash_by_currency": {"USD": 1000, "MYR": 10000}, "combined_nav_myr": 100000,
        "usd_myr_rate": 4.4, "fx_as_of": "2026-12-04", "current_stop_exposure_myr": 0,
        "now": datetime(2026, 12, 4, 12, tzinfo=timezone.utc),
    }

class LosersBasketReferenceTests(unittest.TestCase):
    def test_lot_rounding_and_only_stabilised_candidates(self):
        result = plan_losers_basket(base([
            candidate("A", currency="MYR", price=2, stop_loss=1.8, lot_size=100),
            candidate("B", verdict="watch_only"),
        ]))
        self.assertEqual(result["status"], "ready")
        self.assertEqual(len(result["allocations"]), 1)
        self.assertEqual(result["allocations"][0]["quantity"] % 100, 0)
        self.assertEqual(result["excluded"][0]["ticker"], "B")

    def test_one_name_per_cluster(self):
        result = plan_losers_basket(base([
            candidate("A", cluster="technology", research_score=100),
            candidate("B", cluster="technology", research_score=90),
            candidate("C", cluster="banking", research_score=80),
        ]))
        self.assertEqual([row["ticker"] for row in result["allocations"]], ["A", "C"])
        self.assertIn("cluster", " ".join(result["excluded"][0]["reasons"]))

    def test_cumulative_native_cash_and_budget(self):
        data = base([
            candidate("A", currency="USD", price=10, stop_loss=9, research_score=100),
            candidate("B", currency="USD", price=10, stop_loss=9, research_score=90),
        ])
        data.update(cash_by_currency={"USD": 15, "MYR": 0}, total_budget=100, budget_currency="USD")
        result = plan_losers_basket(data)
        self.assertLessEqual(len(result["allocations"]), 1)
        self.assertGreaterEqual(result["cash_after"]["USD"], 0)
        self.assertGreaterEqual(result["budget_remaining_myr"], 0)

    def test_missing_or_stale_fx_withholds_combined_basket(self):
        data = base([candidate("A")])
        data["usd_myr_rate"] = None
        self.assertEqual(plan_losers_basket(data)["status"], "insufficient_data")
        data = base([candidate("A")])
        data["fx_as_of"] = "2026-11-20"
        self.assertEqual(plan_losers_basket(data)["status"], "insufficient_data")

    def test_weight_and_aggregate_stop_risk_caps(self):
        data = base([candidate("A", currency="MYR", price=10, stop_loss=9, existing_value_myr=25000)])
        result = plan_losers_basket(data)
        self.assertEqual(len(result["allocations"]), 0)
        self.assertIn("weight", " ".join(result["excluded"][0]["reasons"]))
        data = base([candidate("A", currency="MYR", price=10, stop_loss=9)])
        data["current_stop_exposure_myr"] = 5000
        result = plan_losers_basket(data)
        self.assertEqual(len(result["allocations"]), 0)
        self.assertIn("aggregate stop-exposure", " ".join(result["excluded"][0]["reasons"]).lower())

    def test_max_names_and_per_idea_risk(self):
        data = base([
            candidate("A", research_score=100), candidate("B", research_score=90),
            candidate("C", research_score=80), candidate("D", research_score=70),
        ])
        data["max_names"] = 2
        result = plan_losers_basket(data)
        self.assertLessEqual(result["names_selected"], 2)
        for row in result["allocations"]:
            self.assertLessEqual(row["stop_risk_myr"], 500 + 1e-8)

if __name__ == "__main__":
    unittest.main()
