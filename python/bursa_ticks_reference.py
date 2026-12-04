from __future__ import annotations

import math


def bursa_equity_tick_size(price: float) -> float:
    if not math.isfinite(price) or price <= 0:
        raise ValueError("Tick lookup requires a positive finite price.")
    if price < 1:
        return 0.005
    if price < 10:
        return 0.01
    if price < 100:
        return 0.02
    return 0.1


def bursa_equity_tick_to_price_ratio_pct(price: float) -> float:
    return bursa_equity_tick_size(price) / price * 100


def passes_bursa_equity_tick_gate(price: float, maximum_ratio_pct: float = 1.5) -> bool:
    if not math.isfinite(maximum_ratio_pct) or maximum_ratio_pct <= 0:
        raise ValueError("Maximum tick ratio must be positive and finite.")
    return bursa_equity_tick_to_price_ratio_pct(price) <= maximum_ratio_pct
