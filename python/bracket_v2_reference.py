"""Python reference for v2 bracket stop, resistance, projection and reward/risk logic."""
import math
from ticks_v2_reference import get_tick_size, round_to_tick


def calculate_bracket_v2(data, fee_estimates=None):
    def empty(status, note):
        return {
            "status": status, "stop_loss": None, "take_profit1": None, "take_profit2": None,
            "risk_reward1": None, "risk_reward2": None, "stop_basis": None,
            "target_method": None, "target2_method": None,
            "support": data.get("confirmed_higher_low") or data.get("swing_low20"),
            "resistance": None, "gap_buffer": None, "tick_size_stop": None,
            "tick_size_tp1": None, "tick_size_tp2": None,
            "breakeven_win_rate": None, "breakeven_win_rate_net": None,
            "add_candidate_eligible": False, "empirical_samples": data.get("empirical_samples", 0),
            "note": note,
        }

    if data["asset_type"] == "mmf":
        return empty("cash_equivalent", "Money-market funds are cash equivalents.")
    max_loss_pct = data.get("max_loss_pct", 20)
    minimum_target_risk = data.get("minimum_target_risk", .75)
    samples = data.get("empirical_samples", 0)
    hit_rate = data.get("empirical_hit_rate")
    if not math.isfinite(max_loss_pct) or max_loss_pct <= 0 or max_loss_pct > 100 or not math.isfinite(minimum_target_risk) or minimum_target_risk <= 0:
        raise ValueError("V2 bracket settings are invalid.")
    if not isinstance(samples, int) or samples < 0 or (hit_rate is not None and (not math.isfinite(hit_rate) or hit_rate < 0 or hit_rate > 1)):
        raise ValueError("V2 bracket settings are invalid.")

    last, average_cost, atr = data.get("last"), data["average_cost"], data.get("atr14")
    support = data.get("confirmed_higher_low") or data.get("swing_low20")
    if last is None or atr is None or support is None or min(last, average_cost, atr, support) <= 0:
        return empty("insufficient_data", "A fresh close, ATR14 and confirmed structure support are required.")
    multiplier = {"low": 2, "normal": 2.5, "high": 3}[data["volatility_class"]]
    atr_stop = last - multiplier * atr
    structure_stop = support - .25 * atr
    tighter_stop = max(atr_stop, structure_stop)
    chosen_stop = tighter_stop if last - tighter_stop >= atr else structure_stop
    stop_basis = "structure" if chosen_stop == structure_stop else "atr"
    gap_pct = data.get("p95_abs_gap_pct")
    gap_buffer = last * gap_pct / 100 * .5 if gap_pct is not None and math.isfinite(gap_pct) and gap_pct >= 0 else None
    buffered_stop = chosen_stop - (gap_buffer or 0)
    loss_cap = average_cost * (1 - max_loss_pct / 100)
    stop_candidate, final_basis = buffered_stop, stop_basis
    if buffered_stop < loss_cap:
        if loss_cap >= last:
            result = empty("loss_cap_breached", "The position is already beyond the maximum-loss cap.")
            result.update({"gap_buffer": gap_buffer, "support": support})
            return result
        stop_candidate, final_basis = loss_cap, "loss_cap"
    stop_tick = get_tick_size(data["currency"], stop_candidate, data["asset_type"], exchange=data.get("exchange"))
    if stop_tick is None:
        return empty("insufficient_data", "The exchange tick size is unavailable.")
    stop = round_to_tick(stop_candidate, stop_tick, "up" if final_basis == "loss_cap" else "down")
    if stop <= 0 or stop >= last:
        result = empty("no_valid_stop", "No valid stop below the current close.")
        result.update({"gap_buffer": gap_buffer, "support": support, "stop_basis": final_basis, "tick_size_stop": stop_tick})
        return result

    risk, cushion = last - stop, last + .1 * atr
    candidates = []
    for price in data.get("swing_highs60") or []:
        if math.isfinite(price) and price > cushion:
            candidates.append((price, "structure"))
    donchian = data.get("donchian55_high")
    if donchian is not None and math.isfinite(donchian) and donchian > cushion:
        candidates.append((donchian, "structure"))
    high52 = data.get("high52_week")
    if high52 is not None and math.isfinite(high52) and high52 > cushion:
        candidates.append((high52, "structure"))
    bollinger = data.get("bollinger_upper20")
    if data["regime"] == "RANGE" and bollinger is not None and math.isfinite(bollinger) and bollinger > cushion:
        candidates.append((bollinger, "structure"))
    prior_high, prior_low = data.get("prior_high20"), data.get("prior_low20")
    if prior_high is not None and prior_low is not None and math.isfinite(prior_high) and math.isfinite(prior_low) and last > prior_high > prior_low:
        measured = last + prior_high - prior_low
        if measured > cushion:
            candidates.append((measured, "measured_move"))
    candidates.sort(key=lambda item: item[0])
    unique = []
    for item in candidates:
        if not unique or abs(item[0] - unique[-1][0]) > 1e-8:
            unique.append(item)
    projection1 = last + atr * math.sqrt(20)
    projection2 = last + 1.6 * atr * math.sqrt(20)
    resistance = None
    if not unique:
        tp1_raw, tp2_raw = projection1, projection2
        target_method = target2_method = "volatility_projection"
    else:
        resistance = unique[0][0]
        if (resistance - last) / risk < minimum_target_risk:
            result = empty("no_clean_target", "Nearest confirmed resistance is less than 0.75R away.")
            result.update({"stop_loss": stop, "stop_basis": final_basis, "support": support,
                           "resistance": resistance, "gap_buffer": gap_buffer, "tick_size_stop": stop_tick})
            return result
        tp1_raw, target_method = resistance, unique[0][1]
        next_candidate = next((item for item in unique if item[0] > tp1_raw + 1e-8), None)
        if next_candidate:
            tp2_raw, target2_method = next_candidate
            tp2_raw, target2_method = tp2_raw, target2_method
        else:
            tp2_raw = projection2 if projection2 > tp1_raw else None
            target2_method = "volatility_projection" if tp2_raw is not None else None

    tp1_tick = get_tick_size(data["currency"], tp1_raw, data["asset_type"], exchange=data.get("exchange"))
    if tp1_tick is None:
        return empty("insufficient_data", "TP1 tick size unavailable.")
    tp1 = round_to_tick(tp1_raw, tp1_tick, "up")
    tp2, tp2_tick = None, None
    if tp2_raw is not None:
        if high52 is not None and high52 > tp1 and tp2_raw > high52:
            tp2_raw, target2_method = high52, "structure"
        elif high52 is not None and high52 <= tp1 and tp2_raw > high52:
            tp2_raw, target2_method = None, None
        if tp2_raw is not None and tp2_raw > tp1:
            tp2_tick = get_tick_size(data["currency"], tp2_raw, data["asset_type"], exchange=data.get("exchange"))
            if tp2_tick is not None:
                rounded = round_to_tick(tp2_raw, tp2_tick, "down" if high52 is not None and abs(tp2_raw - high52) < 1e-8 else "up")
                if rounded > tp1:
                    tp2 = rounded
    if tp1 <= last:
        return empty("no_clean_target", "TP1 does not clear the latest close.")
    rr1 = (tp1 - last) / risk
    rr2 = (tp2 - last) / risk if tp2 is not None else None
    breakeven = 1 / (1 + rr1)
    net_breakeven = None
    if fee_estimates and fee_estimates.get("complete"):
        buy = fee_estimates["buy"]
        win_sell = fee_estimates["sell_win"]
        loss_sell = fee_estimates["sell_loss"]
        qty = data.get("quantity", 1)
        net_gain = (tp1 - last) * qty - buy - win_sell
        net_loss = (last - stop) * qty + buy + loss_sell
        if net_gain > 0 and net_loss > 0:
            net_breakeven = net_loss / (net_gain + net_loss)
    required = net_breakeven if net_breakeven is not None else breakeven
    add_eligible = rr1 >= 2 or (hit_rate is not None and samples >= 30 and hit_rate >= required + .10)
    return {
        "status": "ready", "stop_loss": stop, "take_profit1": tp1, "take_profit2": tp2,
        "risk_reward1": rr1, "risk_reward2": rr2, "stop_basis": final_basis,
        "target_method": target_method, "target2_method": target2_method,
        "support": support, "resistance": resistance, "gap_buffer": gap_buffer,
        "tick_size_stop": stop_tick, "tick_size_tp1": tp1_tick, "tick_size_tp2": tp2_tick,
        "breakeven_win_rate": breakeven, "breakeven_win_rate_net": net_breakeven,
        "add_candidate_eligible": add_eligible, "empirical_samples": samples,
        "note": "V2 bracket is shadow-only; it never changes the v1 action.",
    }
