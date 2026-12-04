"""Python reference for the deterministic v2 feature mappings and family caps."""

FEATURE_FAMILIES = {
    "trend_ma": "trend", "trend_slope": "trend", "breakout": "trend",
    "momentum_rsi": "momentum", "momentum_macd": "momentum",
    "rel_strength": "relative_strength", "volume_conf": "volume",
    "risk_room": "risk", "reward_room": "risk", "news": "news",
}
WEIGHTS = {
    "TREND_UP": {"trend_ma": .20, "trend_slope": .15, "breakout": .10, "momentum_rsi": .10, "momentum_macd": .10, "rel_strength": .15, "volume_conf": .05, "risk_room": .10, "reward_room": .05},
    "TREND_DOWN": {"trend_ma": .25, "trend_slope": .20, "breakout": .05, "momentum_rsi": .10, "momentum_macd": .10, "rel_strength": .15, "volume_conf": .05, "risk_room": .05, "reward_room": .05},
    "RANGE": {"trend_ma": .05, "trend_slope": .05, "breakout": .10, "momentum_rsi": .25, "momentum_macd": .05, "rel_strength": .10, "volume_conf": .10, "risk_room": .20, "reward_room": .10},
    "TRANSITION": {"trend_ma": .15, "trend_slope": .10, "breakout": .05, "momentum_rsi": .15, "momentum_macd": .10, "rel_strength": .15, "volume_conf": .05, "risk_room": .15, "reward_room": .10},
}


def _clamp(value, minimum=-1, maximum=1):
    return max(minimum, min(maximum, value))


def _rsi_feature(rsi, regime):
    if rsi is None or regime == "UNKNOWN":
        return None
    if regime == "TREND_UP":
        if rsi < 40:
            return _clamp((rsi - 40) / 40)
        if rsi <= 50:
            return .25 + ((rsi - 40) / 10) * .25
        if rsi <= 70:
            return .5 + ((rsi - 50) / 20) * .3
        if rsi <= 80:
            return .8
        return .5
    if regime == "TREND_DOWN":
        return _clamp((rsi - 50) / 50)
    if regime == "RANGE":
        return _clamp((50 - rsi) / 20)
    return _clamp((50 - rsi) / 50)


def _reward_room(value):
    if value is None:
        return None
    if value < 1:
        return -1
    if value < 2:
        return -1 + (value - 1) * 1.3
    if value < 3:
        return .3 + (value - 2) * .5
    return .8


def _risk_room(value):
    if value is None:
        return None
    if value <= .5:
        return -1
    if value >= 2.5:
        return .5
    return -1 + ((value - .5) / 2) * 1.5


def calculate_v2_features(indicators, regime, stop_loss, risk_reward1, news_signal=None):
    close, atr = indicators.get("close"), indicators.get("atr14")
    stop_distance = (close - stop_loss) / atr if close is not None and stop_loss is not None and atr is not None and atr > 0 else None
    macd = indicators.get("macd") or {}
    histogram, histogram_slope = macd.get("histogram"), macd.get("histogram_slope")
    macd_feature = None
    if histogram is not None and atr is not None and atr > 0:
        base = (1 if histogram > 0 else -1 if histogram < 0 else 0) * min(1, abs(histogram) / atr * 3)
        slope_part = 0 if histogram_slope is None else _clamp(histogram_slope / atr * 3)
        macd_feature = _clamp(base * .7 + slope_part * .3)
    up_down = indicators.get("up_down_volume_ratio")
    values = {
        "trend_ma": None if indicators.get("distance_sma60_atr") is None else _clamp(indicators["distance_sma60_atr"] / 2),
        "trend_slope": None if indicators.get("sma20_slope_atr") is None else _clamp(indicators["sma20_slope_atr"] / .15),
        "breakout": None if indicators.get("donchian20", {}).get("position") is None else _clamp((indicators["donchian20"]["position"] - .5) * 2),
        "momentum_rsi": _rsi_feature(indicators.get("rsi14"), regime),
        "momentum_macd": macd_feature,
        "rel_strength": None if indicators.get("relative_strength60") is None else _clamp(indicators["relative_strength60"] / .10),
        "volume_conf": 0.0 if not indicators.get("volume_available", False) else (
            _clamp((up_down - 1) / (up_down + 1)) if up_down is not None
            else 1.0 if (indicators.get("up_volume20") or 0) > 0
            else -1.0 if (indicators.get("down_volume20") or 0) > 0 else 0.0
        ),
        "risk_room": _risk_room(stop_distance),
        "reward_room": _reward_room(risk_reward1),
        "news": None if news_signal is None else max(-.15, min(.15, news_signal)),
    }
    weights = WEIGHTS.get(regime, {})
    family_names = ("trend", "momentum", "relative_strength", "volume", "risk")
    families = {}
    total_weight = sum(weights.values())
    active_weight = weighted_total = 0.0
    for family in family_names:
        family_weight = contribution = available_weight = 0.0
        for key, weight in weights.items():
            if FEATURE_FAMILIES[key] != family:
                continue
            family_weight += weight
            value = values[key]
            if value is None:
                continue
            contribution += value * weight
            available_weight += weight
        capped = _clamp(contribution, -family_weight, family_weight) if family_weight > 0 and available_weight > 0 else None
        families[family] = {
            "contribution": capped,
            "weight": family_weight,
            "coverage": available_weight / family_weight if family_weight > 0 else 0,
        }
        if capped is not None:
            weighted_total += capped
            active_weight += available_weight
    return {
        "regime": regime,
        "values": values,
        "families": families,
        "news": values["news"],
        "research_composite": _clamp(weighted_total / active_weight) if active_weight > 0 else None,
        "weight_coverage": active_weight / total_weight if total_weight > 0 else 0,
    }
