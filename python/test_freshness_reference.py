import unittest
from datetime import datetime, timezone
from freshness_reference import assess_freshness

class FreshnessReferenceTests(unittest.TestCase):
    def test_us_monday_close_tuesday_morning_is_fresh(self):
        result = assess_freshness("2026-11-30", "America/New_York", datetime(2026, 12, 1, 13, tzinfo=timezone.utc))
        self.assertEqual(result["status"], "fresh")
        self.assertEqual(result["missed_trading_sessions"], 0)

    def test_bursa_friday_candle_tuesday_evening_is_stale(self):
        result = assess_freshness("2026-11-27", "Asia/Kuala_Lumpur", datetime(2026, 12, 1, 13, tzinfo=timezone.utc))
        self.assertEqual(result["status"], "stale")
        self.assertEqual(result["missed_trading_sessions"], 2)

    def test_weekend_does_not_count_as_a_session(self):
        result = assess_freshness("2026-11-27", "Asia/Kuala_Lumpur", datetime(2026, 11, 30, 5, tzinfo=timezone.utc))
        self.assertEqual(result["missed_trading_sessions"], 0)

    def test_one_weekday_holiday_is_tolerated_by_threshold(self):
        result = assess_freshness("2026-11-27", "Asia/Kuala_Lumpur", datetime(2026, 11, 30, 13, tzinfo=timezone.utc))
        self.assertEqual(result["status"], "fresh")
        self.assertEqual(result["missed_trading_sessions"], 1)

if __name__ == "__main__":
    unittest.main()
