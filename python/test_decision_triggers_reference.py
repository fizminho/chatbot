import unittest

from decision_triggers_reference import decision_trigger_key, reconcile_decision_triggers


def active_row():
    return {"id": "t1", "trigger_key": "stop_breached"}


def candidate(key="stop_breached"):
    return {"ticker": "NVDA", "triggerKey": key, "condition": key, "level": 100}


class DecisionTriggerReferenceTests(unittest.TestCase):
    def test_normalises_identity(self):
        self.assertEqual(
            decision_trigger_key("  Stop breached: review at $100.00  "),
            "stop_breached_review_at_100_00",
        )

    def test_active_condition_is_updated_and_new_condition_is_inserted(self):
        result = reconcile_decision_triggers(
            [active_row()],
            [candidate(), candidate("known_event")],
            can_evaluate=True,
        )
        self.assertEqual(result["updates"][0]["status"], "still_active")
        self.assertEqual([item["triggerKey"] for item in result["inserts"]], ["known_event"])

    def test_stale_data_does_not_resolve_a_trigger(self):
        result = reconcile_decision_triggers([active_row()], [], can_evaluate=False)
        self.assertEqual(result["updates"], [{"id": "t1", "status": "unable_to_evaluate"}])
        self.assertEqual(result["inserts"], [])

    def test_fresh_data_resolves_a_missing_condition(self):
        result = reconcile_decision_triggers([active_row()], [], can_evaluate=True)
        self.assertEqual(result["updates"], [{"id": "t1", "status": "resolved"}])

    def test_closed_position_resolves_active_conditions(self):
        result = reconcile_decision_triggers(
            [active_row()], [], can_evaluate=True, position_closed=True
        )
        self.assertEqual(result["updates"], [{"id": "t1", "status": "resolved"}])


if __name__ == "__main__":
    unittest.main()
