from __future__ import annotations
import math
from statistics import mean

def _finite(value):
    return isinstance(value, (int, float)) and math.isfinite(value)

def _sma(values, end, period):
    if end + 1 < period:
        return None
    return mean(values[end - period + 1:end + 1])

def _sma_slope(values, period):
    sample = [_sma(values, end, period) for end in range(len(values) - 10, len(values))]
    if len(sample) != 10 or any(value is None for value in sample):
        return None
    x_mean, y_mean = 4.5, mean(sample)
    denominator = sum((i - x_mean) ** 2 for i in range(10))
    return sum((i - x_mean) * (sample[i] - y_mean) for i in range(10)) / denominator if denominator else None

def _atr14(candles):
    if len(candles) < 14:
        return None
    ranges = []
    for index in range(len(candles) - 14, len(candles)):
        candle = candles[index]
        previous = candles[index - 1]["close"]
        ranges.append(max(candle["high"] - candle["low"], abs(candle["high"] - previous), abs(candle["low"] - previous)))
    return mean(ranges)

def _rsi_series(closes, period=14):
    result = [None] * len(closes)
    if len(closes) <= period:
        return result
    gains, losses = [], []
    for index in range(1, period + 1):
        change = closes[index] - closes[index - 1]
        gains.append(max(change, 0))
        losses.append(max(-change, 0))
    avg_gain, avg_loss = mean(gains), mean(losses)
    def value():
        if avg_loss == 0:
            return 50 if avg_gain == 0 else 100
        return 0 if avg_gain == 0 else 100 - 100 / (1 + avg_gain / avg_loss)
    result[period] = value()
    for index in range(period + 1, len(closes)):
        change = closes[index] - closes[index - 1]
        avg_gain = (avg_gain * (period - 1) + max(change, 0)) / period
        avg_loss = (avg_loss * (period - 1) + max(-change, 0)) / period
        result[index] = value()
    return result

def _new20_low(candles):
    if len(candles) < 22:
        return False
    for index in range(max(20, len(candles) - 3), len(candles)):
        if candles[index]["low"] <= min(row["low"] for row in candles[index - 20:index]):
            return True
    return False

def _volume_contraction(candles):
    if len(candles) < 26:
        return False
    last = len(candles) - 1
    current = candles[last].get("volume")
    prior = [row.get("volume") for row in candles[last - 20:last]]
    if not _finite(current) or len(prior) != 20 or not all(_finite(value) for value in prior):
        return False
    average = mean(prior)
    if average <= 0 or current >= .8 * average:
        return False
    for index in range(max(20, last - 5), last):
        volume = candles[index].get("volume")
        baseline = [row.get("volume") for row in candles[index - 20:index]]
        if _finite(volume) and len(baseline) == 20 and all(_finite(value) for value in baseline):
            baseline_average = mean(baseline)
            if baseline_average > 0 and volume >= 2 * baseline_average:
                return True
    return False

def assess_loser_trend_and_stabilisation(candles, drop_cause, capitulation_candle=None):
    required = 3 if drop_cause == "drift_selloff" else 2
    signals = {"higher_low": False, "volume_contraction_after_spike": False, "rsi_turned_up": False, "reclaim": False}
    unknown = {"trend_context": "unknown", "sma50": None, "sma50_slope": None, "sma60": None, "sma60_slope": None,
               "sma200": None, "sma200_slope": None, "atr14": None, "drawdown_atr": None,
               "new20_bar_low_within3bars": None, "stabilisation": signals, "stabilisation_count": 0,
               "required_stabilisation_count": required, "stabilised": False}
    if len(candles) < 60:
        return unknown
    for candle in candles:
        if not all(_finite(candle.get(key)) for key in ("high", "low", "close")) or candle["low"] <= 0 or candle["high"] < candle["low"] or candle["close"] <= 0:
            return unknown
        if candle.get("open") is not None and (not _finite(candle["open"]) or candle["open"] <= 0 or not candle["low"] <= candle["open"] <= candle["high"]):
            return unknown
        if candle.get("volume") is not None and (not _finite(candle["volume"]) or candle["volume"] < 0):
            return unknown
    closes = [row["close"] for row in candles]
    last = len(candles) - 1
    latest = candles[-1]
    sma50, slope50 = _sma(closes, last, 50), _sma_slope(closes, 50)
    sma60, slope60 = _sma(closes, last, 60), _sma_slope(closes, 60)
    sma200 = _sma(closes, last, 200)
    slope200 = _sma_slope(closes, 200) if len(candles) >= 209 else None
    atr = _atr14(candles)
    high20 = max(row["high"] for row in candles[-20:])
    drawdown = (high20 - latest["close"]) / atr if atr is not None and atr > 0 else None
    low_break = _new20_low(candles)
    breakdown = sma50 is not None and slope50 is not None and latest["close"] < sma50 and slope50 < 0 and low_break
    if len(candles) >= 200 and sma200 is not None:
        uptrend = latest["close"] > sma200 or (slope200 is not None and slope200 >= 0)
    else:
        uptrend = sma60 is not None and slope60 is not None and latest["close"] > sma60 and slope60 >= 0
    trend = "breakdown" if breakdown else "pullback_in_uptrend" if uptrend and drawdown is not None and .8 <= drawdown <= 2.5 else "unknown"
    prior_three_low = min(row["low"] for row in candles[-4:-1])
    prior_high = candles[-2]["high"]
    signals["higher_low"] = latest["low"] > prior_three_low or latest["close"] > prior_high
    signals["volume_contraction_after_spike"] = _volume_contraction(candles)
    rsi = _rsi_series(closes)
    recent_oversold = any(value is not None and value <= 35 for value in rsi[-5:])
    signals["rsi_turned_up"] = recent_oversold and rsi[-1] is not None and rsi[-2] is not None and rsi[-1] > rsi[-2]
    sma5 = _sma(closes, last, 5)
    midpoint = None
    if capitulation_candle is not None and _finite(capitulation_candle.get("high")) and _finite(capitulation_candle.get("low")) and capitulation_candle["high"] >= capitulation_candle["low"]:
        midpoint = (capitulation_candle["high"] + capitulation_candle["low"]) / 2
    signals["reclaim"] = sma5 is not None and midpoint is not None and latest["close"] > sma5 and latest["close"] > midpoint
    count = sum(signals.values())
    return {"trend_context": trend, "sma50": sma50, "sma50_slope": slope50, "sma60": sma60, "sma60_slope": slope60,
            "sma200": sma200, "sma200_slope": slope200, "atr14": atr, "drawdown_atr": drawdown,
            "new20_bar_low_within3bars": low_break, "stabilisation": signals, "stabilisation_count": count,
            "required_stabilisation_count": required, "stabilised": count >= required}
