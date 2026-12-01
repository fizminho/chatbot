import unittest

from portfolio_history_reference import enrich_history


class PortfolioHistoryReferenceTests(unittest.TestCase):
    def test_external_deposits_are_removed_from_value_change(self):
        rows = enrich_history([
            {"snapshot_date": "2026-12-01", "total_value": 1000.0, "net_external_flow": 0.0, "completeness": "complete"},
            {"snapshot_date": "2026-12-02", "total_value": 1250.0, "net_external_flow": 200.0, "completeness": "complete"},
            {"snapshot_date": "2026-12-03", "total_value": 1200.0, "net_external_flow": -50.0, "completeness": "complete"},
        ])
        self.assertEqual([r["change_excluding_external_flows"] for r in rows], [0.0, 50.0, 50.0])

    def test_incomplete_days_remain_gaps_and_do_not_reset_baseline(self):
        rows = enrich_history([
            {"snapshot_date": "2026-12-01", "total_value": 1000.0, "net_external_flow": 0.0, "completeness": "complete"},
            {"snapshot_date": "2026-12-02", "total_value": None, "net_external_flow": 100.0, "completeness": "incomplete"},
            {"snapshot_date": "2026-12-03", "total_value": 1150.0, "net_external_flow": 0.0, "completeness": "complete"},
        ])
        self.assertIsNone(rows[1]["change_excluding_external_flows"])
        self.assertEqual(rows[2]["change_excluding_external_flows"], 50.0)

    def test_manual_data_after_complete_baseline_remains_labelled(self):
        rows = enrich_history([
            {"snapshot_date": "2026-12-01", "total_value": 1000.0, "net_external_flow": 0.0, "completeness": "complete"},
            {"snapshot_date": "2026-12-02", "total_value": 1050.0, "net_external_flow": 0.0, "completeness": "manual_data"},
            {"snapshot_date": "2026-12-03", "total_value": 1100.0, "net_external_flow": 0.0, "completeness": "complete"},
        ])
        self.assertEqual(rows[1]["change_excluding_external_flows"], 50.0)
        self.assertEqual(rows[2]["change_excluding_external_flows"], 100.0)
        self.assertEqual(rows[1]["completeness"], "manual_data")

    def test_manual_only_valuations_do_not_establish_a_baseline(self):
        rows = enrich_history([
            {"snapshot_date": "2026-12-01", "total_value": 1000.0, "net_external_flow": 0.0, "completeness": "manual_data"},
            {"snapshot_date": "2026-12-02", "total_value": 1050.0, "net_external_flow": 0.0, "completeness": "manual_data"},
        ])
        self.assertTrue(all(row["change_excluding_external_flows"] is None for row in rows))

    def test_no_complete_baseline_means_no_adjusted_change(self):
        rows = enrich_history([
            {"snapshot_date": "2026-12-01", "total_value": None, "net_external_flow": 0.0, "completeness": "incomplete"},
        ])
        self.assertIsNone(rows[0]["change_excluding_external_flows"])


if __name__ == "__main__":
    unittest.main()
