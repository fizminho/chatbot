"""Python reference for Bursa and SEC tick tables and directional rounding."""
import math


def get_tick_size(currency, price, asset_type="equity", security_type=None, exchange=None):
    if not isinstance(price, (int, float)) or not math.isfinite(price) or price <= 0 or asset_type == "mmf":
        return None
    if currency == "USD" and exchange != "BURSA":
        if exchange in ("US_OTC", "UNKNOWN"):
            return None
        return .0001 if price < 1 else .01
    security_type = security_type or ("equity_etf" if asset_type == "etf" else "equity")
    if security_type == "bond_etf":
        return .001
    if security_type == "etbs":
        return .01
    if security_type in ("equity_etf", "commodity_etf"):
        return .001 if price < 1 else .005 if price < 3 else .01
    return .005 if price < 1 else .01 if price < 10 else .02 if price < 100 else .1


def round_to_tick(value, tick_size, direction):
    if not math.isfinite(value) or value <= 0 or not math.isfinite(tick_size) or tick_size <= 0:
        raise ValueError("Tick rounding requires a positive price and tick size.")
    units = value / tick_size
    if direction == "down":
        rounded = math.floor(units + 1e-10)
    elif direction == "up":
        rounded = math.ceil(units - 1e-10)
    elif direction == "nearest":
        rounded = math.floor(units + .5)
    else:
        raise ValueError("Unknown tick rounding direction.")
    decimals = max(0, len(f"{tick_size:.8f}".rstrip("0").rstrip(".").split(".")[-1]) if "." in f"{tick_size:.8f}".rstrip("0").rstrip(".") else 0)
    return round(rounded * tick_size, decimals)


def is_valid_tick_price(value, tick_size):
    if not math.isfinite(value) or value <= 0 or not math.isfinite(tick_size) or tick_size <= 0:
        return False
    return abs(value / tick_size - round(value / tick_size)) <= 1e-8
