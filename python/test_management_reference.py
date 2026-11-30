import unittest
from management_reference import advise_position


BASE = {
    "asset_type": "equity", "quantity": 7, "average_cost": 200.10,
    "last": 356.119, "atr14": 7.94, "stop_loss": 323.34,
    "take_profit1": 360.83, "take_profit2": 438.07,
    "stop_above_cost": True, "bracket_status": "weak_reward_risk",
    "signal": "Positive", "rsi14": 57.43,
}


class ManagementReferenceTests(unittest.TestCase):
    def test_protect_gains_and_warn_weak_reward_risk(self):
        result = advise_position(BASE)
        self.assertEqual(result["status"], "protect_gains")
        self.assertAlmostEqual(result["stop_distance_atr"], (356.119 - 323.34) / 7.94)
        self.assertTrue(any("less than 1R" in flag for flag in result["flags"]))

    def test_tp1_partial_profit_review(self):
        result = advise_position(dict(BASE, last=361))
        self.assertEqual(result["status"], "tp1_reached")
        self.assertTrue(any("No default trim percentage" in reason for reason in result["reasons"]))

    def test_tp2_precedes_tp1(self):
        self.assertEqual(advise_position(dict(BASE, last=440))["status"], "tp2_reached")

    def test_stop_breach_is_not_automatic_sell(self):
        result = advise_position(dict(BASE, last=320))
        self.assertEqual(result["status"], "stop_breached")
        self.assertIn("not an automatic sell instruction", result["action"])

    def test_stop_watch(self):
        self.assertEqual(advise_position(dict(BASE, last=326))["status"], "stop_watch")

    def test_monitor(self):
        result = advise_position(dict(BASE, last=340, stop_above_cost=False, bracket_status="ready"))
        self.assertEqual(result["status"], "monitor")

    def test_mmf(self):
        self.assertEqual(advise_position(dict(BASE, asset_type="mmf"))["status"], "cash_equivalent")

    def test_missing_data(self):
        self.assertEqual(advise_position(dict(BASE, atr14=None))["status"], "insufficient_data")

    def test_negative_signal_and_overbought_are_cautions(self):
        result = advise_position(dict(BASE, signal="Negative", rsi14=72))
        self.assertEqual(result["status"], "protect_gains")
        self.assertTrue(any("Negative" in flag for flag in result["flags"]))
        self.assertTrue(any("overbought" in flag for flag in result["flags"]))


if __name__ == "__main__":
    unittest.main()
