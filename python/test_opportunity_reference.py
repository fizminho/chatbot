import unittest
from opportunity_reference import analyse_opportunity

class OpportunityReferenceTests(unittest.TestCase):
    def test_spend_sizing_and_cash_remaining(self):
        r=analyse_opportunity(100,None,500,0,1000,0,0,0,1000,90,115,125)
        self.assertEqual(r["estimated_quantity"],5)
        self.assertEqual(r["cash_after"],500)
    def test_insufficient_cash_blocks(self):
        r=analyse_opportunity(10,20,None,1,100,0,0,0,100,9,12,14)
        self.assertEqual(r["verdict"],"avoid_adding_risk")
        self.assertFalse(r["cash_sufficient"])
    def test_concentration_review(self):
        r=analyse_opportunity(100,5,None,0,1000,2,90,200,1000,90,115,125)
        self.assertEqual(r["portfolio_fit"],"concentration_review")
    def test_missing_bracket_is_insufficient(self):
        r=analyse_opportunity(100,1,None,0,1000,0,0,0,1000,None,None,None)
        self.assertEqual(r["verdict"],"insufficient_data")

    def test_structural_entry_requires_two_risk_units(self):
        r=analyse_opportunity(100,1,None,0,1000,0,0,0,1000,90,115,125,level_source="structural")
        self.assertEqual(r["setup_status"],"wait_for_better_entry")
        self.assertIn("less than 2R",r["reasons"][0])

    def test_stale_market_data_withholds_setup(self):
        r=analyse_opportunity(100,1,None,0,1000,0,0,0,1000,90,115,125,freshness_status="stale")
        self.assertEqual(r["setup_status"],"insufficient_data")
        self.assertEqual(r["verdict"],"insufficient_data")

if __name__ == "__main__":
    unittest.main()
