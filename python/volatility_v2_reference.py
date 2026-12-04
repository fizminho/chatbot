"""Python reference for the v2 ATR-percent volatility class."""
def classify_volatility(close, atr14, atr_pct_percentile):
    atr_pct = atr14 / close * 100 if close is not None and atr14 is not None and close > 0 and atr14 > 0 else None
    if atr_pct is None:
        return {"volatility_class": "normal", "atr_pct": None, "atr_pct_percentile": atr_pct_percentile, "source": "unavailable"}
    if atr_pct_percentile is not None:
        if atr_pct_percentile >= 80:
            return {"volatility_class": "high", "atr_pct": atr_pct, "atr_pct_percentile": atr_pct_percentile, "source": "absolute_and_percentile"}
        if atr_pct_percentile <= 20:
            return {"volatility_class": "low", "atr_pct": atr_pct, "atr_pct_percentile": atr_pct_percentile, "source": "absolute_and_percentile"}
    volatility_class = "low" if atr_pct < 1.5 else "high" if atr_pct >= 4 else "normal"
    return {"volatility_class": volatility_class, "atr_pct": atr_pct, "atr_pct_percentile": atr_pct_percentile,
            "source": "absolute_only" if atr_pct_percentile is None else "absolute_and_percentile"}
