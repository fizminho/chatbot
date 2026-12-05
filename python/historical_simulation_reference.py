def simulate(entry_date, exit_date, quantity, candles):
    if quantity <= 0 or exit_date <= entry_date:
        return None
    rows = {row["date"]: row for row in candles if entry_date <= row["date"] <= exit_date and row["close"] > 0 and row["high"] >= row["low"] > 0 and row["low"] <= row["close"] <= row["high"]}
    if entry_date not in rows or exit_date not in rows:
        return None
    window = [rows[key] for key in sorted(rows)]
    if len(window) < 2:
        return None
    entry, exit_row = rows[entry_date]["close"], rows[exit_date]["close"]
    # Entry is filled at the entry-date close. Its earlier intraday high/low
    # must not affect post-entry excursions or drawdown.
    peak, peak_date, drawdown, trough_date = entry, entry_date, 0.0, entry_date
    highest = lowest = entry
    for row in window[1:]:
        highest = max(highest, row["high"])
        lowest = min(lowest, row["low"])
        # OHLC does not reveal the order of the day's high and low. Compare
        # the low with the prior-session peak, then advance the peak to high.
        current = (row["low"] / peak - 1) * 100
        if current < drawdown:
            drawdown, trough_date = current, row["date"]
        if row["high"] > peak:
            peak, peak_date = row["high"], row["date"]
    return {"entry_price": entry, "exit_price": exit_row, "profit_loss": (exit_row-entry)*quantity,
            "return_pct": (exit_row/entry-1)*100, "max_drawdown_pct": drawdown,
            "peak_date": peak_date, "trough_date": trough_date,
            "highest_price": highest, "lowest_price": lowest,
            "max_favourable_excursion_pct": (highest/entry-1)*100,
            "max_adverse_excursion_pct": (lowest/entry-1)*100,
            "trading_intervals": len(window)-1}
