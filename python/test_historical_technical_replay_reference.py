import unittest
from datetime import date, timedelta
from historical_technical_replay_reference import historical_technical_timeline


def bars(count):
    rows = []
    for index in range(count):
        close = 50 + index * 0.18
        day = date(2025, 1, 1) + timedelta(days=index)
        rows.append({"date": day.isoformat(), "open": close - .2, "high": close + .8,
                     "low": close - .9, "close": close, "volume": 1000 + index % 7 * 120})
    return rows


class HistoricalTechnicalReplayTests(unittest.TestCase):
    def test_point_in_time_prefix_and_date_window(self):
        rows = bars(180)
        result = historical_technical_timeline(rows, rows[120]["date"], rows[130]["date"])
        self.assertEqual(len(result), 11)
        self.assertEqual(result[0]["as_of_date"], rows[120]["date"])
        self.assertEqual(result[-1]["as_of_date"], rows[130]["date"])
        mutated = [dict(row, close=row["close"] * 3, high=row["high"] * 3,
                        low=row["low"] * 3, open=row["open"] * 3) if i > 125 else row
                   for i, row in enumerate(rows)]
        original = historical_technical_timeline(rows, rows[120]["date"], rows[125]["date"])
        changed = historical_technical_timeline(mutated, rows[120]["date"], rows[125]["date"])
        self.assertEqual(original, changed)

    def test_pre_entry_bars_are_used_for_warmup(self):
        rows = bars(180)
        full = historical_technical_timeline(rows, rows[120]["date"], rows[122]["date"])
        truncated = historical_technical_timeline(rows[120:], rows[120]["date"], rows[122]["date"])
        self.assertEqual(full[0]["bars_available"], 121)
        self.assertEqual(truncated[0]["bars_available"], 1)

    def test_rejects_invalid_range_and_excessive_sessions(self):
        rows = bars(300)
        with self.assertRaises(ValueError):
            historical_technical_timeline(rows, rows[5]["date"], rows[4]["date"])
        with self.assertRaises(ValueError):
            historical_technical_timeline(rows, rows[0]["date"], rows[299]["date"])


if __name__ == "__main__":
    unittest.main()
