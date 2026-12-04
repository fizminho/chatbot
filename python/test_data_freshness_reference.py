import unittest

from data_freshness_reference import evaluate_data_freshness


class DataFreshnessReferenceTests(unittest.TestCase):
    def test_matching_sessions_pass(self):
        result = evaluate_data_freshness("2026-12-04T12:00:00Z", "2026-12-04", "America/New_York")
        self.assertEqual(result["status"], "pass")
        self.assertEqual(result["session_skew"], 0)

    def test_weekend_is_not_counted_as_two_sessions(self):
        result = evaluate_data_freshness("2026-12-07", "2026-12-04", "America/New_York")
        self.assertEqual(result["status"], "stale")
        self.assertEqual(result["session_skew"], 1)

    def test_more_than_two_sessions_is_stale(self):
        result = evaluate_data_freshness("2026-12-10", "2026-12-04", "America/New_York")
        self.assertEqual(result["status"], "stale")
        self.assertEqual(result["session_skew"], 4)

    def test_weekend_date_mismatch_is_still_stale(self):
        result = evaluate_data_freshness("2026-12-05", "2026-12-04", "UTC")
        self.assertEqual(result["status"], "stale")
        self.assertEqual(result["session_skew"], 0)

    def test_exchange_timezone_conversion(self):
        result = evaluate_data_freshness("2026-12-04T18:00:00Z", "2026-12-05", "Asia/Kuala_Lumpur")
        self.assertEqual(result["provider_session_date"], "2026-12-05")
        self.assertEqual(result["status"], "pass")

    def test_missing_or_invalid_timestamps_fail_closed(self):
        self.assertEqual(evaluate_data_freshness(None, "2026-12-04", "UTC")["status"], "unavailable")
        self.assertEqual(evaluate_data_freshness("not-a-date", "2026-12-04", "UTC")["status"], "unavailable")
        self.assertEqual(evaluate_data_freshness("2026-12-04", None, "UTC")["status"], "unavailable")


if __name__ == "__main__":
    unittest.main()
