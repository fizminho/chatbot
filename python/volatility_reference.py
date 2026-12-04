from __future__ import annotations

import math


def classify_volatility(atr_pct: float | None, atr_pct_percentile: float | None) -> str | None:
    if atr_pct is not None and (not math.isfinite(atr_pct) or atr_pct < 0):
        raise ValueError("ATR percent must be finite and non-negative.")
    if atr_pct_percentile is not None and (
        not math.isfinite(atr_pct_percentile) or atr_pct_percentile < 0 or atr_pct_percentile > 100
    ):
        raise ValueError("ATR percentile must be between 0 and 100.")
    if atr_pct is None and atr_pct_percentile is None:
        return None
    if (atr_pct or 0) >= 4 or (atr_pct_percentile or 0) >= 80:
        return "high"
    if (atr_pct is not None and atr_pct < 1.5) or (
        atr_pct_percentile is not None and atr_pct_percentile <= 20
    ):
        return "low"
    return "normal"
