import unittest
from bracket_reference import calculate_bracket


BASE = {
    "asset_type": "equity", "currency": "USD", "last": 100,
    "average_cost": 90, "volatility_class": "normal", "atr14": 2,
    "swing_low20": 94, "bollinger_upper20": 110, "sma30": 98,
    "high52_week": 120,
}


class BracketReferenceTests(unittest.TestCase):
    def test_ready_bracket(self):
        result = calculate_bracket(BASE)
        self.assertEqual(result["status"], "ready")
        self.assertEqual(result["stop_loss"], 93.5)
        self.assertAlmostEqual(result["take_profit1"], 109.75)
        self.assertAlmostEqual(result["risk_reward1"], 1.5)
        self.assertEqual(result["profit_lock_level"], 95)
        self.assertEqual(result["profit_lock_gain_per_share"], 5)

    def test_weak_reward_risk(self):
        data = dict(BASE, bollinger_upper20=101, sma30=None, high52_week=None)
        result = calculate_bracket(data)
        self.assertEqual(result["status"], "weak_reward_risk")
        self.assertLess(result["risk_reward1"], 1)

    def test_target_methods_reflect_actual_tp1_calculation(self):
        result = calculate_bracket(BASE)
        self.assertEqual(result["take_profit1_method"], "risk_multiple")
        self.assertIsNone(result["take_profit1_reference"])
        self.assertEqual(result["take_profit2_method"], "risk_multiple")

    def test_resistance_only_classifies_tp1_when_it_caps_target(self):
        result = calculate_bracket(dict(BASE, bollinger_upper20=101, sma30=None, high52_week=None))
        self.assertEqual(result["take_profit1_method"], "technical_resistance")
        self.assertEqual(result["take_profit1_reference"], 101)

    def test_tp2_reports_52_week_high_cap(self):
        result = calculate_bracket(dict(BASE, high52_week=110.5))
        self.assertEqual(result["take_profit2_method"], "risk_multiple_capped_by_52_week_high")
        self.assertEqual(result["take_profit2_reference"], 110.5)
        self.assertEqual(result["take_profit2"], 110.5)

    def test_insufficient_and_cash_equivalent(self):
        self.assertEqual(calculate_bracket(dict(BASE, atr14=None))["status"], "insufficient_data")
        self.assertEqual(calculate_bracket(dict(BASE, asset_type="mmf"))["status"], "cash_equivalent")

    def test_no_profit_lock_when_below_cost(self):
        result = calculate_bracket(dict(BASE, last=80))
        self.assertIsNone(result["profit_lock_level"])

    def test_invalid_profit_lock_ratio(self):
        with self.assertRaises(ValueError):
            calculate_bracket(dict(BASE, profit_lock_ratio=1))

    def test_invalid_settings(self):
        with self.assertRaises(ValueError):
            calculate_bracket(dict(BASE, max_loss_pct=101))


if __name__ == "__main__":
    unittest.main()
