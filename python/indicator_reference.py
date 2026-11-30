"""Independent, standard-library reference for Sembang's technical indicators.

Input bars are dictionaries with high, low and close, ordered oldest to newest.
The TypeScript Worker implementation is the production runtime; this module is
kept as a Python reference and validation harness.
"""
from math import sqrt


def calculate_indicators(bars):
    for index, bar in enumerate(bars):
        high, low, close = bar["high"], bar["low"], bar["close"]
        if not all(isinstance(v, (int, float)) and v > 0 for v in (high, low, close)) or high < low:
            raise ValueError(f"Invalid OHLC candle at index {index}")

    closes = [bar["close"] for bar in bars]
    last = closes[-1] if closes else None

    def sma(period):
        if len(closes) < period:
            return None
        return sum(closes[-period:]) / period

    def ema(period):
        if len(closes) < period:
            return None
        current = sum(closes[:period]) / period
        alpha = 2 / (period + 1)
        for value in closes[period:]:
            current = value * alpha + current * (1 - alpha)
        return current

    def rsi(period=14):
        if len(closes) <= period:
            return None
        gains = losses = 0.0
        for index in range(1, period + 1):
            change = closes[index] - closes[index - 1]
            gains += max(change, 0)
            losses += max(-change, 0)
        avg_gain, avg_loss = gains / period, losses / period
        for index in range(period + 1, len(closes)):
            change = closes[index] - closes[index - 1]
            avg_gain = (avg_gain * (period - 1) + max(change, 0)) / period
            avg_loss = (avg_loss * (period - 1) + max(-change, 0)) / period
        if avg_loss == 0:
            return 50 if avg_gain == 0 else 100
        if avg_gain == 0:
            return 0
        return 100 - 100 / (1 + avg_gain / avg_loss)

    def atr(period=14):
        if len(bars) < period:
            return None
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
        for value in ranges[period:]:
            current = (current * (period - 1) + value) / period
        return current

    bands = {"middle": None, "upper": None, "lower": None}
    if len(closes) >= 20:
        sample = closes[-20:]
        middle = sum(sample) / 20
        deviation = sqrt(sum((value - middle) ** 2 for value in sample) / 20)
        bands = {"middle": middle, "upper": middle + 2 * deviation,
                 "lower": middle - 2 * deviation}

    averages = {period: sma(period) for period in (10, 20, 30, 60)}
    exponential = {period: ema(period) for period in (10, 20, 30, 60)}
    rsi_value, atr_value = rsi(), atr()
    swing = bars[-20:] if len(bars) >= 20 else []
    bullish = bearish = 0
    if last is not None:
        if rsi_value is not None:
            bullish += rsi_value < 30
            bearish += rsi_value > 70
        if averages[20] is not None:
            bullish += last > averages[20]
            bearish += last < averages[20]
        if averages[60] is not None:
            bullish += last > averages[60]
            bearish += last < averages[60]
        if bands["lower"] is not None:
            bullish += last < bands["lower"]
            bearish += last > bands["upper"]
    has_inputs = last is not None and any(
        value is not None for value in (rsi_value, averages[20], averages[60], bands["lower"])
    )
    label = None if not has_inputs else (
        "Positive" if bullish > bearish else
        "Negative" if bearish > bullish else "Neutral"
    )
    return {
        "as_of_close": last, "sma": averages, "ema": exponential,
        "rsi14": rsi_value, "bollinger20": bands, "atr14": atr_value,
        "atr_pct": None if atr_value is None or last is None else atr_value / last * 100,
        "swing20": {
            "low": min(bar["low"] for bar in swing) if swing else None,
            "high": max(bar["high"] for bar in swing) if swing else None,
        },
        "signal": {"bullish_count": bullish, "bearish_count": bearish, "label": label},
        "bars_available": len(bars),
    }
