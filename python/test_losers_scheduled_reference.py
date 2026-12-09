import unittest

from losers_scheduled_reference import count_observed_trading_sessions_since_drop


class ObservedTradingSessionsTests(unittest.TestCase):
    def test_counts_observed_sessions_not_weekdays(self):
        self.assertEqual(
            count_observed_trading_sessions_since_drop(
                ["2026-12-04", "2026-12-07", "2026-12-09", "2026-12-10"],
                "2026-12-04",
                "2026-12-09",
            ),
            2,
        )

    def test_excludes_decision_date_and_dates_after_cutoff(self):
        self.assertEqual(
            count_observed_trading_sessions_since_drop(
                ["2026-12-08", "2026-12-09", "2026-12-10"],
                "2026-12-08",
                "2026-12-09",
            ),
            1,
        )

    def test_invalid_dates_and_missing_cutoff_fail_closed(self):
        self.assertEqual(
            count_observed_trading_sessions_since_drop(["2026-12-09"], "2026-02-30", "2026-12-10"),
            0,
        )
        self.assertEqual(
            count_observed_trading_sessions_since_drop(["2026-12-09"], "2026-12-08", None),
            0,
        )


if __name__ == "__main__":
    unittest.main()
