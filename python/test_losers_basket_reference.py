import unittest
from losers_basket_reference import plan_losers_basket

def candidate(ticker, **overrides):
    row={"ticker":ticker,"verdict":"candidate_stabilising","research_score":90,"currency":"USD","price":10,"stop_loss":9,"lot_size":1,"cluster":ticker,"confidence_factor":1,"existing_value_myr":0}
    row.update(overrides);return row
def base(candidates):
    return {"candidates":candidates,"total_budget":10000,"budget_currency":"MYR","cash_by_currency":{"USD":1000,"MYR":10000},"combined_nav_myr":100000,"usd_myr_rate":4.4,"fx_as_of":"2026-12-04","current_stop_exposure_myr":0,"now":"2026-12-04"}
class LosersBasketTests(unittest.TestCase):
    def test_lot_rounding_and_only_candidates(self):
        data=base([candidate("A",currency="MYR",price=2,stop_loss=1.8,lot_size=100),candidate("B",verdict="watch_only")])
        result=plan_losers_basket(data);self.assertEqual(len(result["allocations"]),1);self.assertEqual(result["allocations"][0]["quantity"]%100,0)
    def test_one_per_cluster(self):
        result=plan_losers_basket(base([candidate("A",cluster="tech",research_score=100),candidate("B",cluster="tech",research_score=90),candidate("C",cluster="bank",research_score=80)]))
        self.assertEqual([row["ticker"] for row in result["allocations"]],["A","C"])
    def test_weight_cap(self):
        result=plan_losers_basket(base([candidate("A",currency="MYR",price=10,stop_loss=9,existing_value_myr=25000)]))
        self.assertEqual(len(result["allocations"]),0)
    def test_fx_missing_or_stale(self):
        data=base([candidate("A")]);data["usd_myr_rate"]=None
        self.assertEqual(plan_losers_basket(data)["status"],"insufficient_data")
        data=base([candidate("A")]);data["fx_as_of"]="2026-11-20"
        self.assertEqual(plan_losers_basket(data)["status"],"insufficient_data")
    def test_aggregate_stop_cap(self):
        data=base([candidate("A",currency="MYR",price=10,stop_loss=9)]);data["current_stop_exposure_myr"]=5000;result=plan_losers_basket(data)
        self.assertEqual(len(result["allocations"]),0)
    def test_cumulative_cash_and_budget_never_go_negative(self):
        data=base([candidate("A",research_score=100),candidate("B",research_score=90)])
        data["cash_by_currency"]={"USD":15,"MYR":0}
        data["total_budget"]=100
        data["budget_currency"]="USD"
        result=plan_losers_basket(data)
        self.assertLessEqual(len(result["allocations"]),1)
        self.assertGreaterEqual(result["cash_after"]["USD"],0)
        self.assertGreaterEqual(result["cash_after"]["MYR"],0)
        self.assertGreaterEqual(result["combined_cash_after_myr"],0)
        self.assertGreaterEqual(result["budget_remaining_myr"],0)
    def test_tied_scores_have_deterministic_ticker_order(self):
        data=base([candidate("B",research_score=90),candidate("A",research_score=90)])
        result=plan_losers_basket(data)
        self.assertEqual([row["ticker"] for row in result["allocations"]],["A","B"])
    def test_invalid_candidate_is_excluded_without_corrupting_cash(self):
        data=base([candidate("BAD",price=float("nan")),candidate("GOOD")])
        result=plan_losers_basket(data)
        self.assertEqual([row["ticker"] for row in result["allocations"]],["GOOD"])
        self.assertGreaterEqual(result["cash_after"]["USD"],0)
    def test_max_names_and_per_idea_risk(self):
        data=base([candidate("A",research_score=100),candidate("B",research_score=90),candidate("C",research_score=80),candidate("D",research_score=70)])
        data["max_names"]=2;result=plan_losers_basket(data)
        self.assertLessEqual(result["names_selected"],2)
        for row in result["allocations"]:self.assertLessEqual(row["stop_risk_myr"],500+1e-8)
if __name__=="__main__":unittest.main()
