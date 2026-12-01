"""Python reference for Sembang's deterministic stop/target rules."""
from math import floor, ceil


def calculate_bracket(data):
    if data["asset_type"] == "mmf":
        return {"status": "cash_equivalent", "stop_loss": None, "take_profit1": None,
                "take_profit2": None, "risk_reward1": None, "risk_reward2": None,
                "support": None, "resistance": None}
    last, average_cost = data.get("last"), data.get("average_cost")
    atr, swing_low = data.get("atr14"), data.get("swing_low20")
    if any(value is None for value in (last, average_cost, atr, swing_low)) or min(last, average_cost, atr, swing_low) <= 0:
        return {"status": "insufficient_data", "stop_loss": None, "take_profit1": None,
                "take_profit2": None, "risk_reward1": None, "risk_reward2": None,
                "support": None, "resistance": None}
    max_loss = data.get("max_loss_pct", 20)
    min_rr = data.get("minimum_reward_risk", 1.5)
    lock_ratio = data.get("profit_lock_ratio", 0.5)
    if not 0 < max_loss <= 100 or min_rr <= 0 or not 0 < lock_ratio < 1:
        raise ValueError("Bracket settings must be positive, max loss cannot exceed 100%, and profit lock ratio must be between 0 and 1.")
    multiplier = {"low": 2, "normal": 2.5, "high": 3}[data["volatility_class"]]
    volatility_stop = last - multiplier * atr
    technical_stop = swing_low - 0.25 * atr
    loss_cap = last * (1 - max_loss / 100)
    raw_stop = max(min(volatility_stop, technical_stop), loss_cap)
    tick = 0.001 if data["currency"] == "MYR" and last < 1 else 0.01
    stop = floor((raw_stop + 1e-10) / tick) * tick
    if stop <= 0 or stop >= last:
        return {"status": "no_valid_bracket", "stop_loss": None, "take_profit1": None,
                "take_profit2": None, "risk_reward1": None, "risk_reward2": None,
                "support": None, "resistance": None}
    risk = last - stop
    candidates = [data.get("bollinger_upper20"), data.get("sma30"), data.get("high52_week")]
    candidates = sorted(value for value in candidates if value is not None and value > last)
    resistance = candidates[0] if candidates else None
    risk_multiple_tp1 = last + min_rr * risk
    tp1_uses_resistance = resistance is not None and resistance < risk_multiple_tp1
    raw_tp1 = min(risk_multiple_tp1, resistance if resistance is not None else float("inf"))
    tp1 = ceil((raw_tp1 - 1e-10) / tick) * tick
    high52 = data.get("high52_week")
    raw_tp2_target = last + 2.5 * risk
    tp2_capped_by_52_week = high52 is not None and high52 > tp1 and high52 < raw_tp2_target
    raw_tp2 = high52 if tp2_capped_by_52_week else raw_tp2_target
    tp2 = ceil((raw_tp2 - 1e-10) / tick) * tick
    if tp1 <= last or tp2 <= tp1:
        return {"status": "no_valid_bracket", "stop_loss": None, "take_profit1": None,
                "take_profit2": None, "risk_reward1": None, "risk_reward2": None,
                "support": None, "resistance": None}
    rr1, rr2 = (tp1 - last) / risk, (tp2 - last) / risk
    raw_lock = average_cost + (last - average_cost) * lock_ratio if last > average_cost else None
    lock_level = floor((raw_lock + 1e-10) / tick) * tick if raw_lock is not None else None
    lock_gain = lock_level - average_cost if lock_level is not None and lock_level > average_cost else None
    return {
        "status": "weak_reward_risk" if rr1 < 1 else "ready",
        "stop_loss": stop, "take_profit1": tp1, "take_profit2": tp2,
        "risk_reward1": rr1, "risk_reward2": rr2,
        "support": swing_low, "resistance": resistance,
        "stop_pct_from_last": (stop / last - 1) * 100,
        "take_profit1_pct_from_last": (tp1 / last - 1) * 100,
        "take_profit2_pct_from_last": (tp2 / last - 1) * 100,
        "stop_pct_from_average_cost": (stop / average_cost - 1) * 100,
        "profit_lock_level": lock_level if lock_gain is not None else None,
        "profit_lock_gain_per_share": lock_gain,
        "profit_lock_pct_from_last": (lock_level / last - 1) * 100 if lock_gain is not None else None,
        "take_profit1_pct_from_average_cost": (tp1 / average_cost - 1) * 100,
        "take_profit2_pct_from_average_cost": (tp2 / average_cost - 1) * 100,
        "target_method": "technical_resistance" if tp1_uses_resistance else "risk_multiple",
        "take_profit1_method": "technical_resistance" if tp1_uses_resistance else "risk_multiple",
        "take_profit1_reference": resistance if tp1_uses_resistance else None,
        "take_profit2_method": "risk_multiple_capped_by_52_week_high" if tp2_capped_by_52_week else "risk_multiple",
        "take_profit2_reference": high52 if tp2_capped_by_52_week else None,
    }
