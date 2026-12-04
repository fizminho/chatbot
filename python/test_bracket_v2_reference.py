import unittest
from bracket_v2_reference import calculate_bracket_v2


BASE = {
    "asset_type": "equity", "currency": "MYR", "last": 100, "average_cost": 100,
    "quantity": 100, "atr14": 2, "volatility_class": "normal", "regime": "TREND_UP",
    "swing_low20": 90, "swing_highs60": [105, 110], "donchian55_high": 108,
    "high52_week": 120, "prior_high20": 99, "prior_low20": 90, "p95_abs_gap_pct": 1,
}


class BracketV2ReferenceTests(unittest.TestCase):
    def test_structure_atr_gap_buffer_tick_rounding_and_net_break_even(self):
        result = calculate_bracket_v2(BASE, {"complete": True, "buy": 3, "sell_win": 3, "sell_loss": 3})
        self.assertEqual(result["status"], "ready")
        self.assertEqual(result["stop_loss"], 94.5)
        self.assertEqual(result["stop_basis"], "atr")
        self.assertAlmostEqual(result["gap_buffer"], .5)
        self.assertEqual(result["take_profit1"], 105)
        self.assertEqual(result["take_profit2"], 108)
        self.assertAlmostEqual(result["risk_reward1"], 5 / 5.5)
        self.assertGreater(result["breakeven_win_rate_net"], result["breakeven_win_rate"])
        self.assertFalse(result["add_candidate_eligible"])

    def test_structure_fallback_and_loss_cap(self):
        structure = dict(BASE, atr14=10, volatility_class="low", confirmed_higher_low=95,
                         swing_low20=80, swing_highs60=[], donchian55_high=None, high52_week=None,
                         prior_high20=None, prior_low20=None, p95_abs_gap_pct=None)
        result = calculate_bracket_v2(structure)
        self.assertEqual(result["stop_loss"], 92.5)
        self.assertEqual(result["stop_basis"], "structure")
        cap = dict(BASE, atr14=10, swing_low20=50, swing_highs60=[110], donchian55_high=115,
                   high52_week=120, prior_high20=None, prior_low20=None, p95_abs_gap_pct=None)
        self.assertEqual(calculate_bracket_v2(cap)["stop_loss"], 80)
        breached = dict(BASE, last=50, average_cost=100, atr14=2, swing_low20=40,
                        swing_highs60=[55], donchian55_high=60, high52_week=70,
                        prior_high20=None, prior_low20=None, p95_abs_gap_pct=None)
        self.assertEqual(calculate_bracket_v2(breached)["status"], "loss_cap_breached")

    def test_no_clean_target_projection_and_measured_move(self):
        nearby = dict(BASE, swing_highs60=[102], donchian55_high=None, high52_week=None,
                      prior_high20=None, prior_low20=None, p95_abs_gap_pct=None)
        self.assertEqual(calculate_bracket_v2(nearby)["status"], "no_clean_target")
        projection = dict(BASE, swing_highs60=[], donchian55_high=None, high52_week=None,
                          prior_high20=None, prior_low20=None, p95_abs_gap_pct=None)
        result = calculate_bracket_v2(projection)
        self.assertEqual(result["target_method"], "volatility_projection")
        self.assertEqual(result["take_profit1"], 109)
        self.assertEqual(result["take_profit2"], 114.4)
        measured = dict(projection, prior_high20=99, prior_low20=90)
        result = calculate_bracket_v2(measured)
        self.assertEqual(result["target_method"], "measured_move")
        self.assertEqual(result["take_profit1"], 109)

    def test_empirical_hit_rate_requires_thirty_samples_and_ten_point_edge(self):
        supported = dict(BASE, swing_highs60=[105], donchian55_high=None, high52_week=None,
                         prior_high20=None, prior_low20=None, p95_abs_gap_pct=None,
                         empirical_hit_rate=.9, empirical_samples=30)
        self.assertTrue(calculate_bracket_v2(supported)["add_candidate_eligible"])
        unsupported = dict(supported, empirical_samples=29)
        self.assertFalse(calculate_bracket_v2(unsupported)["add_candidate_eligible"])

    def test_otc_withholds_nms_tick_assumption(self):
        otc = dict(BASE, currency="USD", exchange="US_OTC")
        self.assertEqual(calculate_bracket_v2(otc)["status"], "insufficient_data")

    def test_mmf_has_no_bracket(self):
        self.assertEqual(calculate_bracket_v2(dict(BASE, asset_type="mmf"))["status"], "cash_equivalent")


if __name__ == "__main__":
    unittest.main()
