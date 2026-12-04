import unittest
from trailing_v2_reference import update_trailing_state_v2


BASE = {
    "ticker": "AAA", "quantity": 100, "average_cost": 100, "close": 104, "high": 105,
    "atr14": 2, "initial_stop": 90, "technical_stop": 95, "latest_buy_price": 100,
    "tp1_filled": False, "bars_held": None, "research_composite": None,
    "currency": "MYR", "asset_type": "equity",
    "as_of": "2026-01-01", "updated_at": "2026-01-01T16:00:00Z", "previous": None,
}


class TrailingV2ReferenceTests(unittest.TestCase):
    def test_new_position_uses_high_watermark_and_three_atr(self):
        result = update_trailing_state_v2(BASE)
        self.assertEqual(result["state"]["highest_high"], 105)
        self.assertEqual(result["candidate_chandelier"], 99)
        self.assertEqual(result["effective_stop"], 99)
        self.assertEqual(result["state"]["atr_multiplier"], 3)

    def test_added_shares_preserve_watermark_and_add_lot_stop(self):
        first = update_trailing_state_v2(BASE)
        data = dict(BASE, quantity=200, average_cost=102, close=103, high=103,
                    latest_buy_price=110, technical_stop=94, as_of="2026-01-02",
                    updated_at="2026-01-02T16:00:00Z", previous=first["state"])
        result = update_trailing_state_v2(data)
        self.assertEqual(result["reset_reason"], "added_shares")
        self.assertEqual(result["state"]["highest_high"], 105)
        self.assertEqual(result["state"]["high_watermark_date"], "2026-01-01")
        self.assertEqual(result["effective_stop"], 99)
        self.assertEqual(result["state"]["lot_protective_stop"], 104)

    def test_profit_stages_tighten_and_apply_break_even_floor(self):
        first = update_trailing_state_v2(BASE)
        one_r = update_trailing_state_v2(dict(BASE, close=118, high=120, technical_stop=110,
            as_of="2026-01-02", updated_at="2026-01-02T16:00:00Z", previous=first["state"]))
        self.assertEqual(one_r["state"]["atr_multiplier"], 2.5)
        self.assertEqual(one_r["effective_stop"], 115)
        tp1 = update_trailing_state_v2(dict(BASE, close=118, high=120, technical_stop=110,
            tp1_filled=True, as_of="2026-01-02", updated_at="2026-01-02T16:00:00Z", previous=first["state"]))
        self.assertEqual(tp1["state"]["atr_multiplier"], 2)
        self.assertEqual(tp1["breakeven_floor"], 100)
        self.assertEqual(tp1["state"]["stage"], "breakeven_protected")
        self.assertEqual(tp1["effective_stop"], 116)

    def test_break_even_floor_rounds_up_to_bursa_tick(self):
        first = update_trailing_state_v2(dict(BASE, average_cost=100.01, initial_stop=90))
        result = update_trailing_state_v2(dict(BASE, average_cost=100.01, close=118, high=120,
            atr14=15, initial_stop=90, technical_stop=80, tp1_filled=True,
            as_of="2026-01-02", updated_at="2026-01-02T16:00:00Z", previous=first["state"]))
        self.assertEqual(result["breakeven_floor"], 100.02)
        self.assertEqual(result["effective_stop"], 100.02)

    def test_unknown_exchange_withholds_actionable_stops(self):
        result = update_trailing_state_v2(dict(BASE, currency="USD", exchange="UNKNOWN"))
        self.assertEqual(result["state"]["highest_high"], 105)
        self.assertIsNone(result["effective_stop"])
        self.assertIsNone(result["state"]["lot_protective_stop"])

    def test_split_adjustment_and_time_stop(self):
        first = update_trailing_state_v2(BASE)
        split = update_trailing_state_v2(dict(BASE, quantity=400, close=29, high=31, average_cost=25,
            atr14=.5, initial_stop=22.5, technical_stop=27, split_ratio_since_previous=4,
            as_of="2026-01-02", updated_at="2026-01-02T16:00:00Z", previous=first["state"]))
        self.assertEqual(split["reset_reason"], "split_adjusted")
        self.assertEqual(split["state"]["highest_high"], 31)
        self.assertEqual(split["state"]["initial_entry_price"], 25)
        self.assertEqual(split["state"]["lot_entry_price"], 25)
        self.assertEqual(split["state"]["lot_protective_stop"], 23.5)
        stalled = update_trailing_state_v2(dict(BASE, close=99.5, high=100, bars_held=30, research_composite=-.1))
        self.assertTrue(stalled["stalled_position"])


if __name__ == "__main__":
    unittest.main()
