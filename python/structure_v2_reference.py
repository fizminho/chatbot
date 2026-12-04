"""Python reference for confirmed swing pivots and prior 20-bar base ranges."""


def find_confirmed_swing_levels(candles, lookback=2, period=60):
    if not isinstance(lookback, int) or lookback < 1 or not isinstance(period, int) or period < lookback * 2 + 1:
        raise ValueError("Swing structure lookback and period are invalid.")
    highs, lows = [], []
    start = max(lookback, len(candles) - period)
    end = len(candles) - lookback
    for index in range(start, end):
        candle = candles[index]
        left, right = candles[index - lookback:index], candles[index + 1:index + lookback + 1]
        if len(left) != lookback or len(right) != lookback:
            continue
        if all(candle["high"] > item["high"] for item in left) and all(candle["high"] >= item["high"] for item in right):
            highs.append({"index": index, "price": candle["high"]})
        if all(candle["low"] < item["low"] for item in left) and all(candle["low"] <= item["low"] for item in right):
            lows.append({"index": index, "price": candle["low"]})
    higher_low = None
    for index in range(len(lows) - 1, 0, -1):
        if lows[index]["price"] > lows[index - 1]["price"]:
            higher_low = lows[index]["price"]
            break
    previous20 = candles[-21:-1] if len(candles) >= 21 else []
    return {
        "swing_highs60": highs,
        "swing_lows60": lows,
        "confirmed_higher_low": higher_low,
        "prior_high20": max(item["high"] for item in previous20) if len(previous20) == 20 else None,
        "prior_low20": min(item["low"] for item in previous20) if len(previous20) == 20 else None,
    }
