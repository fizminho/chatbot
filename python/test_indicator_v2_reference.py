import unittest
from datetime import date, timedelta
from indicator_v2_reference import calculate_indicators_v2, classify_regime


def rising_bars(count, with_open=True, with_volume=True):
    bars = []
    for index in range(count):
        close = 100 + index
        bar = {"high": close + 1, "low": close - 1, "close": close}
        if with_open:
            bar["open"] = close if index == 0 else close - 1
        if with_volume:
            bar["volume"] = 100
        bars.append(bar)
    return bars


class IndicatorV2ReferenceTests(unittest.TestCase):
    def test_rising_market_and_same_benchmark(self):
        bars = rising_bars(260)
        result = calculate_indicators_v2(bars, bars)
        self.assertAlmostEqual(result["adx14"], 100)
        self.assertIsNotNone(result["macd"]["histogram"])
        self.assertIn("histogram_slope", result["macd"])
        self.assertAlmostEqual(result["sma20_slope_atr"], 0.5)
        self.assertAlmostEqual(result["distance_sma20_atr"], 4.75)
        self.assertAlmostEqual(result["distance_sma60_atr"], 14.75)
        self.assertEqual(result["high52_week"], 360)
        self.assertEqual(result["low52_week"], 107)
        self.assertAlmostEqual(result["atr_pct_percentile"], 100 / 120)
        self.assertAlmostEqual(result["bb_width_percentile"], 100 / 120)
        self.assertEqual(result["donchian20"]["high"], 360)
        self.assertEqual(result["donchian20"]["low"], 339)
        self.assertAlmostEqual(result["donchian20"]["position"], 20 / 21)
        self.assertEqual(result["volume_ratio"], 1)
        self.assertTrue(result["volume_available"])
        self.assertGreater(result["up_volume20"], 0)
        self.assertEqual(result["down_volume20"], 0)
        self.assertIsNone(result["up_down_volume_ratio"])
        self.assertAlmostEqual(result["relative_strength60"], 0)
        self.assertAlmostEqual(result["median_abs_gap_pct"], 0)
        self.assertAlmostEqual(result["p95_abs_gap_pct"], 0)

    def test_insufficient_lookbacks_and_missing_volume_or_open(self):
        bars = rising_bars(39, with_open=False, with_volume=False)
        result = calculate_indicators_v2(bars, bars)
        self.assertIsNone(result["adx14"])
        self.assertIsNone(result["atr_pct_percentile"])
        self.assertIsNone(result["bb_width_percentile"])
        self.assertIsNone(result["donchian55"]["high"])
        self.assertIsNone(result["high52_week"])
        self.assertIsNone(result["relative_strength60"])
        self.assertIsNone(result["volume_ratio"])
        self.assertIsNone(result["median_abs_gap_pct"])

    def test_relative_strength_aligns_by_latest_prior_benchmark_timestamp(self):
        day = 86400
        stock = []
        benchmark = []
        for index in range(61):
            stock_close = 100 + index
            benchmark_close = 90 + index
            stock.append({"timestamp": (10 + index) * day, "high": stock_close + 1, "low": stock_close - 1, "close": stock_close})
            benchmark.append({"timestamp": index * day, "high": benchmark_close + 1, "low": benchmark_close - 1, "close": benchmark_close})
        self.assertAlmostEqual(calculate_indicators_v2(stock, benchmark)["relative_strength60"], .1)

    def test_relative_strength_aligns_shared_session_dates(self):
        stock = rising_bars(80)
        for index, bar in enumerate(stock):
            bar["date"] = (date(2026, 1, 1) + timedelta(days=index)).isoformat()
        benchmark = []
        for index, bar in enumerate(stock):
            if index % 9 == 0:
                continue
            benchmark.append(dict(bar, close=200 + int(bar["date"][-2:]) + len(benchmark) * .5))
        benchmark_by_date = {bar["date"]: bar["close"] for bar in benchmark}
        common = [bar for bar in stock if bar["date"] in benchmark_by_date][-61:]
        expected = (common[-1]["close"] / common[0]["close"] - 1) - (
            benchmark_by_date[common[-1]["date"]] / benchmark_by_date[common[0]["date"]] - 1
        )
        self.assertAlmostEqual(calculate_indicators_v2(stock, benchmark)["relative_strength60"], expected)

    def test_gap_statistics(self):
        bars = rising_bars(80)
        for index in range(1, len(bars)):
            bars[index]["open"] = (bars[index]["close"] - 1) * 1.01
            bars[index]["high"] = max(bars[index]["high"], bars[index]["open"])
            bars[index]["low"] = min(bars[index]["low"], bars[index]["open"])
        result = calculate_indicators_v2(bars)
        self.assertAlmostEqual(result["median_abs_gap_pct"], 1)
        self.assertAlmostEqual(result["p95_abs_gap_pct"], 1)

    def test_invalid_open_is_rejected(self):
        bars = rising_bars(40)
        bars[-1]["open"] = bars[-1]["high"] + 1
        with self.assertRaises(ValueError):
            calculate_indicators_v2(bars)

    def test_regime_requires_two_consecutive_candidate_bars(self):
        up = {
            "bars_available": 80, "adx14": 30, "sma20_slope_atr": 0.2,
            "close": 110, "sma60": 100, "bb_width_percentile": 55,
            "atr_pct_percentile": 90,
        }
        first = classify_regime(up)
        self.assertEqual(first["regime"], "UNKNOWN")
        self.assertEqual(first["candidate"], "TREND_UP")
        second = classify_regime(up, up)
        self.assertEqual(second["regime"], "TREND_UP")
        self.assertTrue(second["confirmed"])
        self.assertTrue(second["high_vol"])

    def test_regime_transition_holds_previous_classification(self):
        up = {
            "bars_available": 80, "adx14": 30, "sma20_slope_atr": 0.2,
            "close": 110, "sma60": 100, "bb_width_percentile": 55,
            "atr_pct_percentile": 40,
        }
        range_input = dict(up, adx14=15, sma20_slope_atr=0.01, bb_width_percentile=30)
        result = classify_regime(up, range_input)
        self.assertEqual(result["regime"], "RANGE")
        self.assertEqual(result["candidate"], "TREND_UP")
        self.assertFalse(result["confirmed"])


if __name__ == "__main__":
    unittest.main()
