import unittest
from exit_policy_v2_reference import calculate_automatic_exit_policy_v2


class ExitPolicyV2ReferenceTests(unittest.TestCase):
    def setUp(self):
        self.base = {
            "ticker": "AAA", "asset_type": "equity", "currency": "MYR", "quantity": 100,
            "confidence": "standard", "maturity_stage": "mature",
            "risk_reward1": 1.5, "risk_reward2": 2.5, "tp1_filled": False,
            "volatility_class_v2": "low", "distance_sma20_atr_at_tp1_at_tp1": 2.6,
        }

    def test_extension_rule_adds_five_points(self):
        self.assertEqual(calculate_automatic_exit_policy_v2(self.base), .35)
        self.assertEqual(calculate_automatic_exit_policy_v2(dict(self.base, distance_sma20_atr_at_tp1_at_tp1=2.5)), .30)

    def test_volatility_and_fraction_cap(self):
        high = dict(self.base, volatility_class_v2="high")
        self.assertEqual(calculate_automatic_exit_policy_v2(high), .45)
        very_high = dict(self.base, volatility_class_v2="high", confidence="very_low",
                         maturity_stage="ipo_discovery", risk_reward1=.5, risk_reward2=1)
        self.assertEqual(calculate_automatic_exit_policy_v2(very_high), .65)

    def test_tp1_filled_does_not_apply_extension(self):
        self.assertEqual(calculate_automatic_exit_policy_v2(dict(self.base, tp1_filled=True)), .30)


if __name__ == "__main__":
    unittest.main()
