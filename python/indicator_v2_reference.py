"""Independent standard-library reference for the additive v2 indicator set."""
from math import sqrt
from indicator_reference import calculate_indicators


def _sma_series(values, period):
    result = [None] * len(values)
    rolling = 0.0
    for index, value in enumerate(values):
        rolling += value
        if index >= period:
            rolling -= values[index - period]
        if index >= period - 1:
            result[index] = rolling / period
    return result


def _ema_series(values, period):
    result = [None] * len(values)
    if len(values) < period:
        return result
    current = sum(values[:period]) / period
    result[period - 1] = current
    alpha = 2 / (period + 1)
    for index in range(period, len(values)):
        current = values[index] * alpha + current * (1 - alpha)
        result[index] = current
    return result


def _atr_series(bars, period=14):
    result = [None] * len(bars)
    if len(bars) < period:
        return result
    ranges = []
    for index, bar in enumerate(bars):
        if index == 0:
            ranges.append(bar["high"] - bar["low"])
        else:
            previous = bars[index - 1]["close"]
            ranges.append(max(bar["high"] - bar["low"],
                              abs(bar["high"] - previous),
                              abs(bar["low"] - previous)))
    current = sum(ranges[:period]) / period
    result[period - 1] = current
    for index in range(period, len(ranges)):
        current = (current * (period - 1) + ranges[index]) / period
        result[index] = current
    return result


def _adx14(bars):
    if len(bars) < 40:
        return None
    true_ranges, plus_dm, minus_dm = [], [], []
    for index in range(1, len(bars)):
        current, previous = bars[index], bars[index - 1]
        up = current["high"] - previous["high"]
        down = previous["low"] - current["low"]
        plus_dm.append(up if up > down and up > 0 else 0.0)
        minus_dm.append(down if down > up and down > 0 else 0.0)
        true_ranges.append(max(current["high"] - current["low"],
                               abs(current["high"] - previous["close"]),
                               abs(current["low"] - previous["close"])))
    period = 14
    tr_smooth = sum(true_ranges[:period])
    plus_smooth = sum(plus_dm[:period])
    minus_smooth = sum(minus_dm[:period])
    dx = []
    for index in range(period - 1, len(true_ranges)):
        if index >= period:
            tr_smooth = tr_smooth - tr_smooth / period + true_ranges[index]
            plus_smooth = plus_smooth - plus_smooth / period + plus_dm[index]
            minus_smooth = minus_smooth - minus_smooth / period + minus_dm[index]
        if tr_smooth <= 0:
            continue
        plus_di = 100 * plus_smooth / tr_smooth
        minus_di = 100 * minus_smooth / tr_smooth
        denominator = plus_di + minus_di
        dx.append(0.0 if denominator <= 0 else 100 * abs(plus_di - minus_di) / denominator)
    if len(dx) < period:
        return None
    current = sum(dx[:period]) / period
    for value in dx[period:]:
        current = (current * (period - 1) + value) / period
    return current


def _percentile_rank(values):
    if not values:
        return None
    current = values[-1]
    return sum(value <= current for value in values) / len(values) * 100


def _nearest_rank(values, quantile):
    if not values:
        return None
    ordered = sorted(values)
    index = max(0, min(len(ordered) - 1, int(__import__("math").ceil(quantile * len(ordered))) - 1))
    return ordered[index]


def _median(values):
    if not values:
        return None
    ordered = sorted(values)
    middle = len(ordered) // 2
    if len(ordered) % 2:
        return ordered[middle]
    return (ordered[middle - 1] + ordered[middle]) / 2


def _channel(bars, period):
    if len(bars) < period:
        return {"high": None, "low": None, "position": None}
    sample = bars[-period:]
    high = max(bar["high"] for bar in sample)
    low = min(bar["low"] for bar in sample)
    close = sample[-1]["close"]
    position = 0.5 if high == low else max(0.0, min(1.0, (close - low) / (high - low)))
    return {"high": high, "low": low, "position": position}


def calculate_indicators_v2(bars, benchmark_bars=None):
    legacy = calculate_indicators(bars)
    for index, bar in enumerate(bars):
        if "open" in bar and (not isinstance(bar["open"], (int, float)) or
                              bar["open"] <= 0 or bar["open"] < bar["low"] or bar["open"] > bar["high"]):
            raise ValueError(f"Invalid OHLC candle at index {index}")

    closes = [bar["close"] for bar in bars]
    atrs = _atr_series(bars)
    current_atr = legacy["atr14"]
    close = closes[-1] if closes else None
    sma20_series = _sma_series(closes, 20)
    sma60_series = _sma_series(closes, 60)
    sma20_values = [value for value in sma20_series if value is not None]
    slope20 = None
    if len(bars) >= 30:
        sample = sma20_values[-10:]
        y_mean = sum(sample) / len(sample)
        slope20 = sum((index - 4.5) * (value - y_mean) for index, value in enumerate(sample)) / sum((index - 4.5) ** 2 for index in range(10))
    sma20_slope_atr = slope20 / current_atr if slope20 is not None and current_atr and current_atr > 0 else None
    distance_sma20 = ((close - sma20_series[-1]) / current_atr
                      if close is not None and sma20_series[-1] is not None and current_atr and current_atr > 0 else None)
    distance_sma60 = ((close - sma60_series[-1]) / current_atr
                      if close is not None and sma60_series[-1] is not None and current_atr and current_atr > 0 else None)

    atr_pct_values = [atr / bar["close"] * 100 for atr, bar in zip(atrs, bars) if atr is not None and bar["close"] > 0]
    atr_pct_percentile = _percentile_rank(atr_pct_values[-120:]) if len(bars) >= 134 and len(atr_pct_values) >= 120 else None

    bb_width_values = []
    if len(closes) >= 140:
        for end in range(19, len(closes)):
            sample = closes[end - 19:end + 1]
            middle = sum(sample) / 20
            if middle > 0:
                variance = sum((value - middle) ** 2 for value in sample) / 20
                bb_width_values.append(4 * sqrt(variance) / middle)
    bb_width_percentile = _percentile_rank(bb_width_values[-120:]) if len(bb_width_values) >= 120 else None

    macd_line = macd_signal = macd_histogram = macd_histogram_slope = None
    if len(closes) >= 35:
        fast, slow = _ema_series(closes, 12), _ema_series(closes, 26)
        macd_values = [fast_value - slow_value for fast_value, slow_value in zip(fast, slow)
                       if fast_value is not None and slow_value is not None]
        signal_values = _ema_series(macd_values, 9)
        macd_line = macd_values[-1]
        macd_signal = signal_values[-1]
        histogram_values = [line_value - signal_value for line_value, signal_value in zip(macd_values, signal_values) if signal_value is not None]
        if histogram_values:
            macd_histogram = histogram_values[-1]
            macd_histogram_slope = histogram_values[-1] - histogram_values[-2] if len(histogram_values) > 1 else None

    last20 = bars[-20:]
    volumes = [bar.get("volume") for bar in last20]
    valid_volumes = len(volumes) == 20 and all(isinstance(value, (int, float)) for value in volumes)
    average_volume = sum(volumes) / 20 if valid_volumes else None
    volume_ratio = volumes[-1] / average_volume if average_volume and average_volume > 0 else None
    up_volume = down_volume = 0.0
    if valid_volumes:
        for index in range(max(1, len(bars) - 20), len(bars)):
            volume = bars[index].get("volume", 0)
            if bars[index]["close"] > bars[index - 1]["close"]:
                up_volume += volume
            elif bars[index]["close"] < bars[index - 1]["close"]:
                down_volume += volume
    up_down_volume_ratio = up_volume / down_volume if valid_volumes and down_volume > 0 else None

    gap_values = []
    for index in range(max(1, len(bars) - 60), len(bars)):
        if isinstance(bars[index].get("open"), (int, float)) and bars[index - 1]["close"] > 0:
            gap_values.append(abs(bars[index]["open"] / bars[index - 1]["close"] - 1) * 100)

    relative_strength = None
    if benchmark_bars is not None and len(bars) >= 61 and len(benchmark_bars) >= 61:
        stock_has_dates = all(isinstance(bar.get("date"), str) for bar in bars)
        benchmark_has_dates = all(isinstance(bar.get("date"), str) for bar in benchmark_bars)
        if stock_has_dates and benchmark_has_dates:
            benchmark_by_date = {bar["date"]: bar["close"] for bar in benchmark_bars}
            common = [bar for bar in bars if bar["date"] in benchmark_by_date][-61:]
            if len(common) >= 61:
                stock_start, stock_end = common[0]["close"], common[-1]["close"]
                benchmark_start = benchmark_by_date[common[0]["date"]]
                benchmark_end = benchmark_by_date[common[-1]["date"]]
                if stock_start > 0 and benchmark_start > 0 and benchmark_end > 0:
                    relative_strength = (stock_end / stock_start - 1) - (benchmark_end / benchmark_start - 1)
        else:
            stock_has_timestamps = all(isinstance(bar.get("timestamp"), (int, float)) for bar in bars)
            benchmark_has_timestamps = all(isinstance(bar.get("timestamp"), (int, float)) for bar in benchmark_bars)
            if stock_has_timestamps and benchmark_has_timestamps:
                stock_start, stock_end = bars[-61], bars[-1]
                benchmark_start = [bar for bar in benchmark_bars if bar["timestamp"] <= stock_start["timestamp"]]
                benchmark_end = [bar for bar in benchmark_bars if bar["timestamp"] <= stock_end["timestamp"]]
                if benchmark_start and benchmark_end:
                    benchmark_start, benchmark_end = benchmark_start[-1], benchmark_end[-1]
                    if stock_start["close"] > 0 and benchmark_start["close"] > 0:
                        relative_strength = (stock_end["close"] / stock_start["close"] - 1) - (
                            benchmark_end["close"] / benchmark_start["close"] - 1
                        )
            elif not stock_has_dates and not benchmark_has_dates and not stock_has_timestamps and not benchmark_has_timestamps:
                stock_start, benchmark_start = bars[-61]["close"], benchmark_bars[-61]["close"]
                if stock_start > 0 and benchmark_start > 0:
                    relative_strength = (bars[-1]["close"] / stock_start - 1) - (benchmark_bars[-1]["close"] / benchmark_start - 1)

    recent252 = bars[-252:]
    high52 = max(bar["high"] for bar in recent252) if len(bars) >= 252 else None
    low52 = min(bar["low"] for bar in recent252) if len(bars) >= 252 else None
    return {
        "bars_available": len(bars),
        "close": close,
        "sma60": legacy["sma"][60],
        "atr14": legacy["atr14"],
        "rsi14": legacy["rsi14"],
        "adx14": _adx14(bars),
        "macd": {"line": macd_line, "signal": macd_signal, "histogram": macd_histogram, "histogram_slope": macd_histogram_slope},
        "sma20_slope_atr": sma20_slope_atr,
        "distance_sma20_atr": distance_sma20,
        "distance_sma60_atr": distance_sma60,
        "atr_pct_percentile": atr_pct_percentile,
        "bb_width_percentile": bb_width_percentile,
        "donchian20": _channel(bars, 20),
        "donchian55": _channel(bars, 55),
        "volume_ratio": volume_ratio,
        "volume_available": valid_volumes,
        "up_volume20": up_volume if valid_volumes else None,
        "down_volume20": down_volume if valid_volumes else None,
        "up_down_volume_ratio": up_down_volume_ratio,
        "high52_week": high52,
        "low52_week": low52,
        "relative_strength60": relative_strength,
        "median_abs_gap_pct": _median(gap_values) if len(gap_values) >= 40 else None,
        "p95_abs_gap_pct": _nearest_rank(gap_values, 0.95) if len(gap_values) >= 40 else None,
    }


def classify_regime(current, previous=None):
    def raw(item):
        if item["bars_available"] < 40 or any(item.get(key) is None for key in ("adx14", "sma20_slope_atr", "close", "sma60")):
            return "UNKNOWN"
        if item["adx14"] >= 25 and item["sma20_slope_atr"] > 0 and item["close"] > item["sma60"]:
            return "TREND_UP"
        if item["adx14"] >= 25 and item["sma20_slope_atr"] < 0 and item["close"] < item["sma60"]:
            return "TREND_DOWN"
        if item["adx14"] < 20 and item.get("bb_width_percentile") is not None and item["bb_width_percentile"] <= 40:
            return "RANGE"
        return "TRANSITION"

    candidate = raw(current)
    previous_candidate = raw(previous) if previous is not None else None
    confirmed = candidate != "UNKNOWN" and previous_candidate == candidate
    regime = candidate if confirmed else (
        previous_candidate if previous_candidate not in (None, "UNKNOWN") and candidate != "UNKNOWN" else "UNKNOWN"
    )
    atr_percentile = current.get("atr_pct_percentile")
    return {
        "regime": regime,
        "candidate": candidate,
        "previous_candidate": previous_candidate,
        "confirmed": confirmed,
        "high_vol": None if atr_percentile is None else atr_percentile >= 80,
    }
