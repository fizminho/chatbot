"""Independent standard-library reference for the ATR chandelier state machine."""

def update_trailing(data, previous=None):
    quantity = float(data["quantity"])
    close = float(data["close"])
    average_cost = float(data["average_cost"])
    atr = data.get("atr14")
    technical_stop = data.get("technical_stop")
    multiplier = float(data.get("atr_multiplier", previous.get("atr_multiplier", 2.5) if previous else 2.5))
    as_of = data["as_of"]
    split_ratio = float(data.get("split_ratio_since_previous", 1) or 1)
    if not data.get("ticker") or len(as_of) != 10 or quantity < 0 or close <= 0 or average_cost < 0 or multiplier <= 0 or split_ratio <= 0:
        raise ValueError("Invalid trailing-stop input")
    if atr is not None and atr <= 0:
        raise ValueError("ATR must be positive")
    if technical_stop is not None and technical_stop <= 0:
        raise ValueError("Technical stop must be positive")
    if quantity == 0:
        return {"state": None, "reset_reason": None, "effective_stop": None, "candidate_chandelier": None, "changed": previous is not None}
    if previous and as_of < previous["last_candle_date"]:
        return {"state": previous, "reset_reason": None, "effective_stop": previous["trailing_stop"], "candidate_chandelier": None, "changed": False}

    reset_reason = "new_position" if previous is None else None
    highest = close
    watermark_date = as_of
    prior_stop = None
    if previous:
        adjusted_high = previous["highest_close"] / split_ratio
        adjusted_stop = previous["trailing_stop"] / split_ratio if previous["trailing_stop"] is not None else None
        cost_changed = abs(previous["average_cost"] / split_ratio - average_cost) > max(1, abs(previous["average_cost"] / split_ratio), abs(average_cost)) * 1e-8
        added = quantity > previous["quantity"] * split_ratio + 1e-9
        split_adjusted = split_ratio != 1
        if previous["quantity"] <= 0:
            reset_reason = "new_position"
        elif added:
            reset_reason = "added_shares"
        elif cost_changed:
            reset_reason = "cost_basis_changed"
        elif split_adjusted:
            reset_reason = "split_adjusted"
        if reset_reason in ("new_position", "added_shares", "cost_basis_changed"):
            highest = close
            watermark_date = as_of
            prior_stop = adjusted_stop
        else:
            highest = max(adjusted_high, close)
            watermark_date = as_of if close >= adjusted_high else previous["high_watermark_date"]
            prior_stop = adjusted_stop

    candidate = highest - multiplier * atr if atr is not None else None
    candidates = [x for x in (prior_stop, candidate, technical_stop) if x is not None and x > 0]
    effective = max(candidates) if candidates else None
    state = {
        "ticker": data["ticker"], "quantity": quantity, "average_cost": average_cost,
        "highest_close": highest, "high_watermark_date": watermark_date,
        "trailing_stop": effective, "last_close": close, "last_candle_date": as_of,
        "atr_multiplier": multiplier, "updated_at": data.get("updated_at", ""),
    }
    changed = previous is None or any(previous.get(k) != state[k] for k in (
        "quantity", "average_cost", "highest_close", "high_watermark_date",
        "trailing_stop", "last_candle_date", "last_close"
    ))
    return {"state": state, "reset_reason": reset_reason, "effective_stop": effective,
            "candidate_chandelier": candidate, "changed": changed}
