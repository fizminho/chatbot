import unittest

from research_artifact_reference import build_research_change


class ResearchArtifactReferenceTests(unittest.TestCase):
    def test_action_gate_and_driver_diff(self):
        result = build_research_change(
            {"action": "HOLD", "asOfDate": "2026-12-05", "gates": ["concentration_over_25"], "driverKeys": ["trend_ma", "trend_slope"], "driverEvidenceAvailable": True, "drivers": [{"key": "trend_slope", "contribution": -0.1}], "counterEvidenceAvailable": True, "counterEvidenceKeys": ["old_risk"]},
            "REDUCE_RISK", ["stop_breached", "concentration_over_25"], ["trend_slope", "momentum_rsi"], "escalated",
            [{"key": "trend_slope", "contribution": -0.3}, {"key": "momentum_rsi", "contribution": 0.2}], ["momentum_macd"],
        )
        self.assertEqual(result["actionChanged"], True)
        self.assertEqual(result["addedGates"], ["stop_breached"])
        self.assertEqual(result["removedGates"], [])
        self.assertEqual(result["addedDrivers"], ["momentum_rsi"])
        self.assertEqual(result["removedDrivers"], ["trend_ma"])
        self.assertEqual(result["changedDrivers"], [{"key": "trend_slope", "previousContribution": -0.1, "currentContribution": -0.3}])
        self.assertEqual(result["addedCounterEvidence"], ["momentum_macd"])
        self.assertEqual(result["removedCounterEvidence"], ["old_risk"])
        self.assertEqual(result["transition"], "escalated")
        self.assertIn("Action changed from HOLD to REDUCE_RISK (escalated).", result["summary"])

    def test_unchanged_action_and_gates_are_reported_as_unchanged(self):
        result = build_research_change(
            {"action": "HOLD", "asOfDate": "2026-12-05", "gates": ["stale_data"], "driverKeys": ["trend_ma"], "driverEvidenceAvailable": True, "drivers": [{"key": "trend_ma", "contribution": 0.1}], "counterEvidenceAvailable": True, "counterEvidenceKeys": ["stale_gate"]},
            "HOLD", ["stale_data"], ["trend_ma"], "unchanged", [{"key": "trend_ma", "contribution": 0.1}], ["stale_gate"],
        )
        self.assertFalse(result["actionChanged"])
        self.assertIn("Action remains HOLD (unchanged); no new action transition was confirmed.", result["summary"])
        self.assertIn("No tracked gate changed.", result["summary"])
        self.assertIn("Top driver keys and their recorded strengths are unchanged.", result["summary"])
        self.assertIn("Counter-evidence keys are unchanged.", result["summary"])

    def test_no_prior_snapshot_does_not_infer_a_change(self):
        result = build_research_change(None, "HOLD", [], [])
        self.assertIsNone(result["actionChanged"])
        self.assertIn("No prior DecisionV2 journal snapshot", result["summary"])


if __name__ == "__main__":
    unittest.main()
