from datetime import date, datetime
from math import isfinite
from typing import Any

HORIZONS = (5, 20, 60)


def stop_regret_10(window: list[dict[str, Any]], stop: float | None, decision_close: float) -> bool | None:
    if stop is None or len(window) < 10:
        return None
    first_ten = window[:10]
    stop_index = next((index for index, item in enumerate(first_ten) if item["low"] <= stop), None)
    if stop_index is None:
        return False
    return any(item["close"] > decision_close for item in first_ten[stop_index + 1:])

def calculate_decision_outcomes(as_of_date: str, decision_close: float, stop: float | None,
                                tp1: float | None, tp2: float | None,
                                candles: list[dict[str, Any]],
                                resolved_at: str = "2026-12-05T00:00:00.000Z") -> list[dict[str, Any]]:
    try:
        decision_date = date.fromisoformat(as_of_date)
        if decision_date.isoformat() != as_of_date or not isinstance(decision_close, (int, float)) or decision_close <= 0:
            return []
        if any(value is not None and (not isinstance(value, (int, float)) or not isfinite(value) or value <= 0) for value in (stop, tp1, tp2)):
            return []
        datetime.fromisoformat(resolved_at.replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return []
    future_by_date = {}
    for candle in candles:
        try:
            day = date.fromisoformat(candle.get("date", ""))
            high, low, close = candle.get("high"), candle.get("low"), candle.get("close")
            if (day.isoformat() != candle.get("date") or day <= decision_date or
                any(not isinstance(value, (int, float)) or not isfinite(value) or value <= 0 for value in (high, low, close)) or
                high < low or close < low or close > high):
                continue
            future_by_date[day.isoformat()] = candle
        except (TypeError, ValueError):
            continue
    future = [future_by_date[key] for key in sorted(future_by_date)]
    results = []
    for horizon in HORIZONS:
        if len(future) < horizon:
            continue
        window = future[:horizon]
        end = window[-1]
        results.append({
            "horizonDays": horizon,
            "fwdReturnPct": (end["close"] / decision_close - 1) * 100,
            "maePct": (min(item["low"] for item in window) / decision_close - 1) * 100,
            "mfePct": (max(item["high"] for item in window) / decision_close - 1) * 100,
            "stopHit": None if stop is None else any(item["low"] <= stop for item in window),
            "tp1Hit": None if tp1 is None else any(item["high"] >= tp1 for item in window),
            "tp2Hit": None if tp2 is None else any(item["high"] >= tp2 for item in window),
            "stopRegret10": stop_regret_10(window, stop, decision_close),
            "resolvedAt": resolved_at,
        })
    return results
