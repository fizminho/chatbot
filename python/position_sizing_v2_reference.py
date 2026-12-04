"""Python reference for the v2 volatility multiplier applied to base sizing confidence."""
def apply_v2_volatility_factor(base_confidence_factor, volatility_class):
    if volatility_class not in ("low", "normal", "high"):
        raise ValueError("Unknown v2 volatility class.")
    factor = {"low": 1.0, "normal": .9, "high": .75}[volatility_class]
    return base_confidence_factor * factor
