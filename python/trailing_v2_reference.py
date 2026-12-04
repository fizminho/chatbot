"""Python reference for the additive high-watermark v2 trailing stop."""
from ticks_v2_reference import get_tick_size, round_to_tick


def update_trailing_state_v2(data):
    previous = data.get("previous")
    if data["quantity"] == 0:
        return {"state": None, "reset_reason": None, "effective_stop": None, "candidate_chandelier": None,
                "previous_stop": None, "one_r_reached": False, "one_point_five_r_reached": False,
                "breakeven_floor": None, "stalled_position": False}
    if previous and data["as_of"] < previous["last_candle_date"]:
        risk = previous["initial_risk_per_share"]
        return {"state": previous, "reset_reason": None, "effective_stop": previous["trailing_stop"],
                "candidate_chandelier": previous["candidate_chandelier"], "previous_stop": previous["trailing_stop"],
                "one_r_reached": previous["highest_high"] >= previous["initial_entry_price"] + risk,
                "one_point_five_r_reached": previous["highest_high"] >= previous["initial_entry_price"] + 1.5 * risk,
                "breakeven_floor": None, "stalled_position": False}
    ratio = data.get("split_ratio_since_previous") or 1
    split_adjusted = previous is not None and ratio != 1
    adjusted_high = previous["highest_high"] / ratio if previous else data["high"]
    adjusted_stop = previous["trailing_stop"] / ratio if previous and previous["trailing_stop"] is not None else None
    adjusted_entry = previous["initial_entry_price"] / ratio if previous else data["average_cost"]
    adjusted_risk = previous["initial_risk_per_share"] / ratio if previous else None
    adjusted_lot_entry = previous.get("lot_entry_price") / ratio if previous and previous.get("lot_entry_price") is not None else None
    added = previous is not None and data["quantity"] > previous["quantity"] * ratio + 1e-9
    reset_reason = "new_position" if previous is None else "added_shares" if added else "split_adjusted" if split_adjusted else None
    highest_high = max(adjusted_high, data["high"]) if previous else data["high"]
    watermark_date = data["as_of"] if previous is None or data["high"] >= adjusted_high else previous["high_watermark_date"]
    initial_entry = adjusted_entry
    initial_risk = adjusted_risk if adjusted_risk is not None else (
        data["average_cost"] - data["initial_stop"] if data.get("initial_stop") is not None and data["average_cost"] > data["initial_stop"]
        else (data.get("atr14") or 0) * 2.5
    )
    one_r = initial_risk > 0 and highest_high >= initial_entry + initial_risk
    one_five_r = initial_risk > 0 and highest_high >= initial_entry + 1.5 * initial_risk
    multiplier = 2 if data["tp1_filled"] else 2.5 if one_r else 3
    candidate = highest_high - multiplier * data["atr14"] if data.get("atr14") is not None else None
    tick_at_cost = get_tick_size(data["currency"], data["average_cost"], data["asset_type"], exchange=data.get("exchange"))
    floor = round_to_tick(data["average_cost"], tick_at_cost, "up") if data["tp1_filled"] and one_five_r and tick_at_cost else (
        data["average_cost"] if data["tp1_filled"] and one_five_r else None
    )
    candidates = [value for value in (adjusted_stop, candidate, data.get("technical_stop"), floor) if value is not None and value > 0]
    effective = max(candidates) if candidates else None
    if effective is not None:
        tick = get_tick_size(data["currency"], effective, data["asset_type"], exchange=data.get("exchange"))
        if tick:
            rounded = round_to_tick(effective, tick, "up" if floor is not None and effective == floor else "down")
            effective = max(adjusted_stop or 0, rounded)
    lot_entry = adjusted_lot_entry
    lot_stop = previous.get("lot_protective_stop") / ratio if previous and previous.get("lot_protective_stop") is not None else None
    lot_basis = previous.get("lot_protective_stop_basis") if previous else None
    if previous is None or added:
        lot_entry = data.get("latest_buy_price") or data["average_cost"]
        lot_basis = "latest_buy" if data.get("latest_buy_price") is not None else "average_cost_fallback"
        lot_stop = None
    if data.get("atr14") is not None:
        lot_candidate = lot_entry - multiplier * data["atr14"]
        lot_stop = max(lot_stop, lot_candidate) if previous and not added and lot_stop is not None else lot_candidate
        lot_tick = get_tick_size(data["currency"], lot_stop, data["asset_type"], exchange=data.get("exchange"))
        if lot_tick:
            lot_stop = round_to_tick(lot_stop, lot_tick, "down")
    atr = data.get("atr14")
    stalled = data.get("bars_held") is not None and data["bars_held"] >= 30 and atr is not None and abs((data["close"] - data["average_cost"]) / atr) < .5 and data.get("research_composite") is not None and data["research_composite"] <= 0
    stage = "breakeven_protected" if data["tp1_filled"] and one_five_r else "after_tp1" if data["tp1_filled"] else "after_1r" if one_r else "pre_1r"
    state = {
        "ticker": data["ticker"], "quantity": data["quantity"], "average_cost": data["average_cost"],
        "initial_entry_price": initial_entry, "initial_risk_per_share": initial_risk,
        "highest_high": highest_high, "high_watermark_date": watermark_date,
        "trailing_stop": effective, "candidate_chandelier": candidate,
        "lot_entry_price": lot_entry, "lot_protective_stop": lot_stop, "lot_protective_stop_basis": lot_basis,
        "last_close": data["close"], "last_high": data["high"], "last_candle_date": data["as_of"],
        "atr_multiplier": multiplier, "stage": stage, "updated_at": data["updated_at"],
    }
    return {"state": state, "reset_reason": reset_reason, "effective_stop": effective,
            "candidate_chandelier": candidate, "previous_stop": adjusted_stop,
            "one_r_reached": one_r, "one_point_five_r_reached": one_five_r,
            "breakeven_floor": floor, "stalled_position": stalled}
