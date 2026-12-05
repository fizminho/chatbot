HORIZONS = (5, 20, 60)
MINIMUM_SAMPLE_COUNT = 30

def evaluate_outcomes(candles, as_of_date, decision_close):
    if decision_close <= 0:
        return {}
    future = sorted(
        (row for row in candles if row["date"] > as_of_date and row["close"] > 0
         and row["low"] > 0 and row["high"] >= row["low"]
         and row["low"] <= row["close"] <= row["high"]),
        key=lambda row: row["date"],
    )
    results = {}
    for horizon in HORIZONS:
        if len(future) < horizon:
            continue
        window = future[:horizon]
        results[horizon] = {
            "forward_return_pct": (window[-1]["close"] / decision_close - 1) * 100,
            "mae_pct": (min(row["low"] for row in window) / decision_close - 1) * 100,
            "mfe_pct": (max(row["high"] for row in window) / decision_close - 1) * 100,
        }
    return results

def summarize(rows, horizon):
    sample_count = len(rows)
    if sample_count < MINIMUM_SAMPLE_COUNT:
        return {"sample_count": sample_count, "status": "below_minimum" if sample_count else "no_samples",
                "average_forward_return_pct": None, "average_mae_pct": None, "average_mfe_pct": None}
    return {
        "sample_count": sample_count,
        "status": "ready",
        "average_forward_return_pct": sum(row["forward_return_pct"] for row in rows) / sample_count,
        "average_mae_pct": sum(row["mae_pct"] for row in rows) / sample_count,
        "average_mfe_pct": sum(row["mfe_pct"] for row in rows) / sample_count,
    }
