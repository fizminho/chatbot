from __future__ import annotations

import math


def classify_volatility(atr_pct: float | None, atr_pct_percentile: float | None = None) -> str | None:
    percentile_valid = (
        atr_pct_percentile is not None
        and math.isfinite(atr_pct_percentile)
        and 0 <= atr_pct_percentile <= 100
    )
    if percentile_valid:
        if atr_pct_percentile >= 80:
            return "high"
        if atr_pct_percentile <= 20:
            return "low"

    if atr_pct is None or not math.isfinite(atr_pct) or atr_pct < 0:
        return None
    if atr_pct < 1.5:
        return "low"
    if atr_pct >= 4:
        return "high"
    return "normal"
