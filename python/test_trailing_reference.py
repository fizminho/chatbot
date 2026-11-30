import unittest
from trailing_reference import update_trailing

PREVIOUS = {
    "ticker": "AAPL", "quantity": 10, "average_cost": 100, "highest_close": 120,
    "high_watermark_date": "2026-11-30", "trailing_stop": 110, "last_close": 118,
    "last_candle_date": "2026-11-30", "atr_multiplier": 2.5, "updated_at": "yesterday",
}

def run_case(**overrides):
    data = {"ticker": "AAPL", "quantity": 10, "average_cost": 100, "close": 119,
            "atr14": 3, "technical_stop": 108, "as_of": "2026-12-01", **overrides}
    return update_trailing(data, PREVIOUS)

class TrailingReferenceTests(unittest.TestCase):
    def test_ratchets_up_with_new_closing_high(self):
        result = run_case(close=125)
        self.assertEqual(result["state"]["highest_close"], 125)
        self.assertAlmostEqual(result["effective_stop"], 117.5)

    def test_never_loosens_on_price_drop_or_atr_expansion(self):
        result = run_case(close=115, atr14=8, technical_stop=105)
        self.assertEqual(result["state"]["highest_close"], 120)
        self.assertEqual(result["effective_stop"], 110)

    def test_missing_atr_retains_prior_stop(self):
        result = run_case(atr14=None, technical_stop=None)
        self.assertEqual(result["effective_stop"], 110)
        self.assertIsNone(result["candidate_chandelier"])

    def test_added_shares_reset_watermark_but_not_existing_stop(self):
        result = run_case(quantity=15, average_cost=105, close=112)
        self.assertEqual(result["reset_reason"], "added_shares")
        self.assertEqual(result["state"]["highest_close"], 112)
        self.assertEqual(result["effective_stop"], 110)

    def test_changed_cost_basis_resets_watermark(self):
        result = run_case(average_cost=102, close=114, atr14=2)
        self.assertEqual(result["reset_reason"], "cost_basis_changed")
        self.assertEqual(result["state"]["highest_close"], 114)
        self.assertEqual(result["effective_stop"], 110)

    def test_partial_sale_preserves_watermark(self):
        result = run_case(quantity=6, close=115)
        self.assertEqual(result["state"]["highest_close"], 120)
        self.assertEqual(result["effective_stop"], 112.5)

    def test_full_exit_clears_state(self):
        result = run_case(quantity=0)
        self.assertIsNone(result["state"])
        self.assertIsNone(result["effective_stop"])

    def test_split_adjusts_watermark_and_stop(self):
        result = run_case(quantity=40, average_cost=25, close=30, atr14=1,
                          technical_stop=26, split_ratio_since_previous=4)
        self.assertEqual(result["reset_reason"], "split_adjusted")
        self.assertEqual(result["state"]["highest_close"], 30)
        self.assertEqual(result["effective_stop"], 27.5)

    def test_ignores_out_of_order_candle(self):
        result = run_case(as_of="2026-11-29", close=200, technical_stop=190)
        self.assertEqual(result["state"], PREVIOUS)
        self.assertFalse(result["changed"])

    def test_new_position_starts_tracking(self):
        result = update_trailing({"ticker": "AAPL", "quantity": 10, "average_cost": 100,
                                  "close": 110, "atr14": 2, "technical_stop": 100,
                                  "as_of": "2026-12-01"})
        self.assertEqual(result["reset_reason"], "new_position")
        self.assertEqual(result["state"]["highest_close"], 110)
        self.assertEqual(result["effective_stop"], 105)

if __name__ == "__main__":
    unittest.main()
