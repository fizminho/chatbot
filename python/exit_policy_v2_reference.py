"""Python reference for v2 volatility-aware TP1 allocation."""
def calculate_automatic_exit_policy_v2(data):
    if data["asset_type"] == "mmf" or data["quantity"] <= 0 or not data["ticker"].strip():
        return None
    rr1, rr2 = data.get("risk_reward1"), data.get("risk_reward2")
    if rr1 is None or rr2 is None or rr1 <= 0 or rr2 <= 0:
        return None
    config = data.get("instrument_config") or {}
    if config.get("sellable") is False:
        return None
    fractional = config.get("fractional", False)
    if data["asset_type"] == "etf" and not fractional:
        return None
    if data["asset_type"] == "equity" and not fractional and not float(data["quantity"]).is_integer():
        return None
    fraction = .30
    fraction += {"standard": 0, "moderate": .05, "low": .10, "very_low": .15}[data["confidence"]]
    fraction += {"mature": 0, "developing": .05, "early_technical": .05, "ipo_discovery": .10}[data["maturity_stage"]]
    fraction += {"low": 0, "normal": .05, "high": .10}[data["volatility_class_v2"]]
    if rr1 < 1:
        fraction += .10
    if rr2 < 2:
        fraction += .05
    fraction = min(.65, max(.30, fraction))
    if not data.get("tp1_filled", False) and data.get("distance_sma20_atr_at_tp1_at_tp1") is not None and data["distance_sma20_atr_at_tp1_at_tp1"] > 2.5:
        fraction = min(.65, fraction + .05)
    return round(fraction, 2)
