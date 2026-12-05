import math
from statistics import mean, variance

MIN_HISTORY = 40
WINDOW = 60
OVERLAP_FRACTION = 0.8
ANNUAL_SESSIONS = 252

def _clean(points, as_of_date):
    latest = {}
    for point in points or []:
        date = point.get("date")
        value = point.get("returnPct")
        if (isinstance(date, str) and len(date) == 10 and date <= as_of_date and
                isinstance(value, (int, float)) and math.isfinite(value) and -100 < value < 1000):
            latest[date] = float(value)
    return [{"date": d, "returnPct": latest[d]} for d in sorted(latest)[-WINDOW:]]

def _aligned(left, right):
    right_map = {p["date"]: p["returnPct"] for p in right}
    return [(p["returnPct"], right_map[p["date"]]) for p in left if p["date"] in right_map]

def _quantile(values, p):
    ordered = sorted(values)
    if not ordered:
        return None
    index = (len(ordered) - 1) * p
    low, high = math.floor(index), math.ceil(index)
    return ordered[low] + (ordered[high] - ordered[low]) * (index - low)

def calculate_portfolio_risk_v2_reference(positions, total_nav_myr, as_of_date):
    clean = []
    for position in positions:
        rows = _clean(position.get("returnsMyr", []), as_of_date)
        clean.append((position, rows))
    if not isinstance(total_nav_myr, (int, float)) or not math.isfinite(total_nav_myr) or total_nav_myr <= 0:
        return {"status": "incomplete_valuation", "observations": 0}
    if not clean or any(len(rows) < MIN_HISTORY for _, rows in clean):
        return {"status": "insufficient_history", "observations": 0}
    common = set(p["date"] for p in clean[0][1])
    for _, rows in clean[1:]:
        common &= {p["date"] for p in rows}
    shortest = min(len(rows) for _, rows in clean)
    dates = sorted(common)[-WINDOW:]
    if len(dates) < MIN_HISTORY or len(dates) < math.ceil(shortest * OVERLAP_FRACTION):
        return {"status": "insufficient_history", "observations": len(dates)}
    maps = [{p["date"]: p["returnPct"] for p in rows} for _, rows in clean]
    weights = [float(position["marketValueMyr"]) / total_nav_myr for position, _ in clean]
    portfolio_returns = [sum(weights[i] * maps[i][date] for i in range(len(clean))) for date in dates]
    daily_vol = math.sqrt(variance(portfolio_returns)) if len(portfolio_returns) > 1 else 0.0
    q = _quantile(portfolio_returns, 0.05)
    tail = [value for value in portfolio_returns if value <= q] if q is not None else []
    es = mean(tail) if tail else None
    wealth = peak = 1.0
    max_drawdown = 0.0
    for value in portfolio_returns:
        wealth *= 1 + value / 100
        peak = max(peak, wealth)
        max_drawdown = min(max_drawdown, wealth / peak - 1)
    invested_weight = sum(weights)
    effective_bets = 1 / sum((w / invested_weight) ** 2 for w in weights) if invested_weight > 0 else None
    return {
        "status": "ready",
        "observations": len(dates),
        "portfolio_volatility_daily_pct": daily_vol,
        "portfolio_volatility_annualized_pct": daily_vol * math.sqrt(ANNUAL_SESSIONS),
        "historical_var_95_one_day_pct": max(0.0, -q) if q is not None else None,
        "historical_es_95_one_day_pct": max(0.0, -es) if es is not None else None,
        "max_drawdown_pct": abs(max_drawdown) * 100,
        "current_drawdown_pct": (wealth / peak - 1) * 100,
        "effective_bets_value_weighted": effective_bets,
    }

def build_myr_returns_reference(prices, fx_rates=None):
    fx = {p["date"]: p["myrPerUsd"] for p in (fx_rates or [])
          if isinstance(p.get("myrPerUsd"), (int, float)) and math.isfinite(p["myrPerUsd"]) and p["myrPerUsd"] > 0}
    values = []
    for point in sorted(prices or [], key=lambda p: p.get("date", "")):
        close = point.get("close")
        if not isinstance(close, (int, float)) or not math.isfinite(close) or close <= 0:
            continue
        rate = 1.0 if fx_rates is None else fx.get(point.get("date"))
        if rate is not None:
            values.append((point["date"], close * rate))
    result, previous = [], None
    from datetime import date
    for current in values:
        if previous is not None:
            days = (date.fromisoformat(current[0]) - date.fromisoformat(previous[0])).days
            if days > 4:
                previous = current
                continue
            result.append({"date": current[0], "returnPct": (current[1] / previous[1] - 1) * 100})
        previous = current
    return result

def market_down_10_stress_reference(positions, total_nav_myr):
    if not isinstance(total_nav_myr, (int, float)) or not math.isfinite(total_nav_myr) or total_nav_myr <= 0:
        return None
    if not positions or any(not isinstance(p.get("beta"), (int, float)) or not math.isfinite(p["beta"])
                            or not isinstance(p.get("marketValueMyr"), (int, float)) or
                            not math.isfinite(p["marketValueMyr"]) or p["marketValueMyr"] < 0
                            for p in positions):
        return None
    return sum((p["marketValueMyr"] / total_nav_myr) * p["beta"] * -10 for p in positions)

def high_risk_contributor_reference(share_of_portfolio_risk_pct, threshold_pct=35.0):
    return (isinstance(share_of_portfolio_risk_pct, (int, float)) and
            math.isfinite(share_of_portfolio_risk_pct) and share_of_portfolio_risk_pct > threshold_pct)
