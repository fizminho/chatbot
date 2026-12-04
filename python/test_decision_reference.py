import unittest
from decision_reference import decision_conviction, confirm_action


class DecisionReferenceTests(unittest.TestCase):
    def test_conviction_is_coverage_and_agreement_adjusted(self):
        self.assertEqual(decision_conviction(0.9, 0.9, 0.9), "high")
        self.assertEqual(decision_conviction(0.9, 0.5, 1.0), "low")
        self.assertEqual(decision_conviction(None, 1.0, 1.0), "none")

    def test_add_candidate_requires_two_confirmed_snapshots(self):
        self.assertEqual(confirm_action("ADD_CANDIDATE", 0.6, "WATCH", 0.5, True, False),
                         ("WATCH", "held_by_hysteresis"))
        self.assertEqual(confirm_action("ADD_CANDIDATE", 0.6, "WATCH", 0.5, True, True),
                         ("ADD_CANDIDATE", "escalated"))

    def test_defensive_escalation_requires_two_snapshots_unless_severe(self):
        self.assertEqual(confirm_action("TRIM_REVIEW", -0.3, "HOLD", -0.1),
                         ("HOLD", "held_by_hysteresis"))
        self.assertEqual(confirm_action("TRIM_REVIEW", -0.3, "HOLD", -0.3),
                         ("TRIM_REVIEW", "escalated"))
        self.assertEqual(confirm_action("REDUCE_RISK", -0.5, "HOLD", 0.1),
                         ("REDUCE_RISK", "escalated"))

    def test_recovery_threshold_tracks_the_prior_action(self):
        self.assertEqual(confirm_action("HOLD", -0.3, "REDUCE_RISK", -0.3),
                         ("HOLD", "de-escalated"))
        self.assertEqual(confirm_action("WATCH", -0.2, "TRIM_REVIEW", -0.2),
                         ("TRIM_REVIEW", "held_by_hysteresis"))

    def test_de_escalation_requires_recovery_on_two_snapshots(self):
        self.assertEqual(confirm_action("HOLD", -0.3, "REDUCE_RISK", -0.5),
                         ("REDUCE_RISK", "held_by_hysteresis"))
        self.assertEqual(confirm_action("HOLD", 0.2, "REDUCE_RISK", 0.2),
                         ("HOLD", "de-escalated"))

    def test_gate_review_is_immediate_without_history_and_never_downgrades(self):
        self.assertEqual(confirm_action("TRIM_REVIEW", -0.1, forced=True),
                         ("TRIM_REVIEW", "unchanged"))
        self.assertEqual(confirm_action("TRIM_REVIEW", -0.1, "REDUCE_RISK", -0.5, forced=True),
                         ("REDUCE_RISK", "held_by_hysteresis"))

    def test_stop_gate_escalates_from_wait_state(self):
        self.assertEqual(confirm_action("REDUCE_RISK", 0, "WAIT", None, forced=True),
                         ("REDUCE_RISK", "escalated"))

    def test_active_gate_prevents_de_escalation_even_after_score_recovery(self):
        self.assertEqual(confirm_action("HOLD", -0.1, "REDUCE_RISK", -0.1,
                                        forced=False, previous_has_active_gate=True),
                         ("REDUCE_RISK", "held_by_hysteresis"))

    def test_gate_escalation_is_immediate(self):
        self.assertEqual(confirm_action("REDUCE_RISK", 0.0, "HOLD", 0.0, forced=True),
                         ("REDUCE_RISK", "escalated"))


if __name__ == "__main__":
    unittest.main()
