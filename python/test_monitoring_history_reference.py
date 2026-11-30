import unittest
from monitoring_history_reference import compare_snapshots


PREVIOUS = {
    "close_price": 354.535, "status": "protect_gains", "stop_loss": 323.32,
    "take_profit1": 360.83, "take_profit2": 432.58,
}


class MonitoringHistoryTests(unittest.TestCase):
    def test_status_price_and_tightening(self):
        current = dict(PREVIOUS, close_price=360, status="tp1_reached",
                       stop_loss=330, take_profit1=365, take_profit2=440)
        result = compare_snapshots(PREVIOUS, current)
        self.assertEqual(result["status_change"], "protect_gains → tp1_reached")
        self.assertAlmostEqual(result["close_change_pct"], (360 / 354.535 - 1) * 100)
        self.assertEqual(result["stop_change"], "tightened")
        self.assertEqual(result["tp1_change"], "raised")
        self.assertEqual(result["tp2_change"], "raised")

    def test_loosened_stop_and_lower_targets(self):
        current = dict(PREVIOUS, stop_loss=320, take_profit1=355, take_profit2=420)
        result = compare_snapshots(PREVIOUS, current)
        self.assertEqual(result["stop_change"], "loosened")
        self.assertEqual(result["tp1_change"], "lowered")
        self.assertEqual(result["tp2_change"], "lowered")

    def test_first_snapshot(self):
        self.assertIsNone(compare_snapshots(None, PREVIOUS)["status_change"])

    def test_missing_values(self):
        previous = dict(PREVIOUS, close_price=None, stop_loss=None)
        result = compare_snapshots(previous, PREVIOUS)
        self.assertIsNone(result["close_change_pct"])
        self.assertIsNone(result["stop_change"])


if __name__ == "__main__":
    unittest.main()
