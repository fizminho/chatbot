"""Point-in-time historical indicator timeline reference using existing indicator tests."""
from indicator_v2_reference import calculate_indicators_v2, classify_regime


def historical_technical_timeline(bars, entry_date, exit_date):
    if exit_date < entry_date:
        raise ValueError("exit date must not precede entry date")
    ordered = sorted((bar for bar in bars if bar.get("date") and bar["date"] <= exit_date),
                     key=lambda bar: bar["date"])
    requested = [bar for bar in ordered if entry_date <= bar["date"] <= exit_date]
    if len(requested) > 260:
        raise ValueError("maximum 260 sessions")
    snapshots, previous = [], None
    for index, bar in enumerate(ordered):
        indicators = calculate_indicators_v2(ordered[:index + 1])
        regime = classify_regime(indicators, previous)
        previous = indicators
        if bar["date"] < entry_date:
            continue
        snapshots.append({
            "as_of_date": bar["date"], "close": bar["close"],
            "regime": regime["regime"], "regime_candidate": regime["candidate"],
            "regime_confirmed": regime["confirmed"], "rsi14": indicators["rsi14"],
            "adx14": indicators["adx14"], "sma60": indicators["sma60"],
            "bars_available": indicators["bars_available"],
        })
    return snapshots
