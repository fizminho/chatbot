"""Independent reference for the structural bracket v2 calculations."""
from math import ceil, floor, sqrt


def _tick(currency, price, asset_type, etf_class=None, market=None):
    if currency == "USD" and market != "BURSA":
        if market in ("US_OTC", "UNKNOWN"):
            return None
        return 0.0001 if price < 1 else 0.01
    if asset_type == "etf":
        if etf_class == "bond":
            return 0.001
        if etf_class in ("equity", "commodity"):
            return 0.001 if price < 1 else 0.005 if price < 3 else 0.01
        return None
    return 0.005 if price < 1 else 0.01 if price < 10 else 0.02 if price < 100 else 0.1


def _down(value, tick):
    return value if tick is None else floor((value + tick * 1e-9) / tick) * tick


def _up(value, tick):
    return value if tick is None else ceil((value - tick * 1e-9) / tick) * tick


def _pivots(candles):
    sample = candles[-60:]
    values = []
    for i in range(2, len(sample) - 2):
        high = sample[i]["high"]
        if high >= sample[i-1]["high"] and high >= sample[i-2]["high"] and high > sample[i+1]["high"] and high > sample[i+2]["high"]:
            values.append(high)
    return values

def _recent_higher_low(candles):
    sample = candles[-60:]
    values = []
    for i in range(2, len(sample) - 2):
        low = sample[i]["low"]
        if low <= sample[i-1]["low"] and low <= sample[i-2]["low"] and low < sample[i+1]["low"] and low < sample[i+2]["low"]:
            values.append(low)
    return values[-1] if len(values) >= 2 and values[-1] > values[-2] else None


def calculate_bracket_v2(data):
    if data["asset_type"] == "mmf":
        return {"status": "cash_equivalent", "stop_loss": None, "take_profit1": None, "take_profit2": None}
    if data["currency"] == "USD" and data.get("market") in ("US_OTC", "UNKNOWN"):
        return {"status": "insufficient_data", "stop_loss": None, "take_profit1": None, "take_profit2": None}
    last, cost, atr, swing = (data.get(k) for k in ("last", "average_cost", "atr14", "swing_low20"))
    candles = data.get("candles", [])
    if any(v is None or v <= 0 for v in (last, cost, atr, swing)) or len(candles) < 20:
        return {"status": "insufficient_data", "stop_loss": None, "take_profit1": None, "take_profit2": None}
    max_loss = data.get("max_loss_pct", 20)
    if not 0 < max_loss <= 100:
        raise ValueError("Invalid maximum loss")
    atr_pct = atr / last * 100
    percentile = data.get("atr_pct_percentile")
    vol = "high" if atr_pct >= 4 or (percentile is not None and percentile >= 80) else "low" if atr_pct < 1.5 or (percentile is not None and percentile <= 20) else "normal"
    multiplier = {"low": 2, "normal": 2.5, "high": 3}[vol]
    recent_higher_low = _recent_higher_low(candles)
    structure_reference = max(swing, recent_higher_low) if recent_higher_low is not None else swing
    atr_stop, structure_stop = last - multiplier * atr, structure_reference - 0.25 * atr
    higher = max(atr_stop, structure_stop)
    basis = "atr" if higher == atr_stop else "structure"
    raw_stop = higher if last - higher >= atr else structure_stop
    if last - higher < atr:
        basis = "structure"
    gap = data.get("p95_abs_gap_pct")
    if gap is not None and gap > 0:
        raw_stop -= raw_stop * 0.5 * gap / 100
    loss_cap = last * (1 - max_loss / 100)
    cap_binding = loss_cap > raw_stop
    if cap_binding:
        basis = "loss_cap"
    stop = _down(max(raw_stop, loss_cap), _tick(data["currency"], last, data["asset_type"], data.get("bursa_etf_class"), data.get("market")))
    if stop <= 0 or stop >= last:
        return {"status": "no_valid_bracket", "stop_loss": None, "take_profit1": None, "take_profit2": None, "recent_higher_low": recent_higher_low}
    risk = last - stop
    prior20 = candles[-21:-1]
    base_high = max((c["high"] for c in prior20), default=None) if len(prior20) == 20 else None
    base_low = min((c["low"] for c in prior20), default=None) if len(prior20) == 20 else None
    derived_move = last + (base_high - base_low) if data.get("regime") == "TREND_UP" and base_high is not None and base_low is not None and base_high > base_low and last > base_high else None
    measured_move = data.get("measured_move_target", derived_move)
    high52 = data.get("high52_week")
    records = [{"price": value, "method": "structure"} for value in _pivots(candles)]
    if data.get("donchian55_high") is not None:
        records.append({"price": data["donchian55_high"], "method": "structure"})
    if high52 is not None:
        records.append({"price": high52, "method": "structure"})
    if data.get("regime") == "RANGE" and data.get("bollinger_upper20") is not None:
        records.append({"price": data["bollinger_upper20"], "method": "structure"})
    if measured_move is not None:
        records.append({"price": measured_move, "method": "measured_move"})
    by_price = {}
    for item in records:
        if item["price"] > last:
            key = round(item["price"], 8)
            if key not in by_price or item["method"] == "structure":
                by_price[key] = {"price": key, "method": item["method"]}
    candidates = sorted(by_price.values(), key=lambda item: item["price"])
    holding_policy = data.get("target_policy") == "holding"
    minimum_target = last if holding_policy else last + 0.75 * risk
    eligible = [dict(item, target=item["price"] + 0.1 * atr) for item in candidates if item["price"] + 0.1 * atr >= minimum_target]
    eligible.sort(key=lambda item: item["target"])
    first = eligible[0] if eligible else None
    tp1_raw = first["target"] if first else None
    method = first["method"] if first else None
    if tp1_raw is None and not candidates:
        tp1_raw, method = last + atr * sqrt(20), "volatility_projection"
    if tp1_raw is None:
        return {"status": "no_clean_target", "stop_loss": stop, "take_profit1": None, "take_profit2": None,
                "stop_basis": basis, "loss_cap_binding": cap_binding, "resistance_candidates": [x["price"] for x in candidates], "recent_higher_low": recent_higher_low}
    tick = _tick(data["currency"], last, data["asset_type"], data.get("bursa_etf_class"), data.get("market"))
    tp1 = _up(tp1_raw, tick)
    later = [dict(item, target=item["price"] + 0.1 * atr) for item in candidates if item["price"] + 0.1 * atr > tp1]
    later.sort(key=lambda item: item["target"])
    second = later[0] if later else None
    tp2_raw = second["target"] if second else None
    tp2_method = second["method"] if second else None
    if tp2_raw is None and (method == "volatility_projection" or holding_policy):
        tp2_raw, tp2_method = last + 1.6 * atr * sqrt(20), "volatility_projection"
    if tp2_raw is not None and high52 is not None and not (holding_policy and tp2_method == "volatility_projection"):
        capped = min(tp2_raw, high52)
        tp2_raw = capped if capped > tp1 else None
    tp2 = _up(tp2_raw, tick) if tp2_raw is not None else None
    rr1 = (tp1 - last) / risk
    rr2 = (tp2 - last) / risk if tp2 is not None and tp2 > tp1 else None
    return {"status": "ready" if holding_policy or rr1 >= 0.75 else "no_clean_target", "stop_loss": stop,
            "take_profit1": tp1, "take_profit2": tp2, "risk_reward1": rr1, "risk_reward2": rr2,
            "stop_basis": basis, "loss_cap_binding": cap_binding, "volatility_class": vol,
            "atr_multiplier": multiplier, "target_method": method, "target2_method": tp2_method, "recent_higher_low": recent_higher_low,
            "breakeven_win_rate_gross": 1 / (1 + rr1), "resistance_candidates": [x["price"] for x in candidates]}
