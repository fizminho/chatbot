from __future__ import annotations
from datetime import date, datetime, timezone
import math

def _finite(value):
    return not isinstance(value, bool) and isinstance(value, (int, float)) and math.isfinite(value)

def _fx_fresh(as_of, now):
    try:
        quote = date.fromisoformat(as_of)
        today = now.date()
        age = (today - quote).days
        return 0 <= age <= 3 and quote.isoformat() == as_of
    except (TypeError, ValueError):
        return False

def _empty(reason):
    return {
        "status": "insufficient_data", "allocations": [], "excluded": [],
        "cash_after": {"USD": 0, "MYR": 0}, "combined_cash_after_myr": None,
        "budget_remaining_myr": None, "aggregate_stop_exposure_myr": None,
        "names_selected": 0, "reasons": [reason],
    }

def plan_losers_basket(data):
    now = data.get("now") or datetime.now(timezone.utc)
    fx = data.get("usd_myr_rate")
    cash = data.get("cash_by_currency", {})
    budget_currency = data.get("budget_currency")
    if (not _finite(data.get("total_budget")) or data["total_budget"] <= 0 or
        not _finite(data.get("combined_nav_myr")) or data["combined_nav_myr"] <= 0 or
        not _finite(data.get("current_stop_exposure_myr")) or data["current_stop_exposure_myr"] < 0 or
        not _finite(cash.get("USD")) or cash["USD"] < 0 or
        not _finite(cash.get("MYR")) or cash["MYR"] < 0 or
        not _finite(fx) or fx <= 0 or fx > 100 or
        budget_currency not in ("USD", "MYR") or
        not _fx_fresh(data.get("fx_as_of"), now)):
        return _empty("A positive budget, complete cash/NAV values and a fresh validated MYR=X rate are required.")
    max_names = data.get("max_names", 3)
    per_name_cap = data.get("per_name_cap_pct", 25)
    max_weight = data.get("max_weight_pct", 25)
    risk_per_idea = data.get("risk_per_idea_pct", .5)
    aggregate_cap = data.get("aggregate_stop_exposure_cap_pct", 5)
    if (not isinstance(max_names, int) or max_names < 1 or max_names > 10 or
        any(not _finite(value) or value <= 0 or value > 100 for value in
            (per_name_cap, max_weight, risk_per_idea, aggregate_cap))):
        return _empty("Basket limits are invalid.")
    initial_combined = round(cash["MYR"] + cash["USD"] * fx + 1e-12, 2)
    initial_available = initial_combined if budget_currency == "MYR" else round(initial_combined / fx + 1e-12, 2)
    if initial_available <= 0:
        return _empty("Combined buying power is unavailable; no native-sleeve fallback is used.")
    cash_after = dict(cash)
    initial_budget_myr = data["total_budget"] * (fx if budget_currency == "USD" else 1)
    budget_remaining = min(initial_budget_myr, initial_combined)
    combined_cash_after = initial_combined
    aggregate_exposure = data["current_stop_exposure_myr"]
    aggregate_cap_myr = data["combined_nav_myr"] * aggregate_cap / 100
    allocations, excluded, clusters = [], [], set()
    candidates = sorted(data.get("candidates", []),
                        key=lambda row: (-row.get("research_score", 0), row.get("ticker", "")))
    for candidate in candidates:
        ticker = candidate.get("ticker", "")
        cluster = candidate.get("cluster", "")
        reasons = []
        if len(allocations) >= max_names:
            reasons.append("Maximum basket name count reached.")
        if candidate.get("verdict") != "candidate_stabilising":
            reasons.append("Only candidate_stabilising names can enter the basket.")
        currency = candidate.get("currency")
        if (not ticker or not _finite(candidate.get("research_score")) or
            currency not in ("USD", "MYR") or not _finite(candidate.get("price")) or candidate["price"] <= 0 or
            not _finite(candidate.get("stop_loss")) or candidate["stop_loss"] <= 0 or candidate["stop_loss"] >= candidate["price"] or
            isinstance(candidate.get("lot_size"), bool) or not isinstance(candidate.get("lot_size"), int) or candidate["lot_size"] <= 0 or
            not cluster or not _finite(candidate.get("confidence_factor")) or not 0 < candidate["confidence_factor"] <= 1 or
            not _finite(candidate.get("existing_value_myr")) or candidate["existing_value_myr"] < 0):
            reasons.append("Candidate sizing or identity evidence is invalid.")
        if cluster in clusters:
            reasons.append("Another selected name already occupies this sector/correlation cluster.")
        if reasons:
            excluded.append({"ticker": ticker, "reasons": reasons})
            continue
        rate = fx if currency == "USD" else 1
        price_myr = candidate["price"] * rate
        per_share_risk = (candidate["price"] - candidate["stop_loss"]) * rate
        risk_budget = data["combined_nav_myr"] * risk_per_idea / 100 * candidate["confidence_factor"]
        name_cap = initial_budget_myr * per_name_cap / 100
        weight_room = data["combined_nav_myr"] * max_weight / 100 - candidate["existing_value_myr"]
        risk_room = aggregate_cap_myr - aggregate_exposure
        raw_qty = min(combined_cash_after / price_myr, cash_after[currency] / candidate["price"],
                      min(budget_remaining, name_cap, weight_room) / price_myr,
                      min(risk_budget, risk_room) / per_share_risk)
        quantity = math.floor((raw_qty + 1e-10) / candidate["lot_size"]) * candidate["lot_size"]
        if weight_room <= 0:
            reasons.append("Projected combined portfolio weight would exceed the per-name cap.")
        if risk_room <= 0:
            reasons.append("Aggregate stop-exposure cap is already reached.")
        if cash_after[currency] < candidate["price"] * candidate["lot_size"]:
            reasons.append("Insufficient native-currency wallet cash for one lot.")
        if budget_remaining < price_myr * candidate["lot_size"]:
            reasons.append("Remaining basket budget cannot fund one lot.")
        if risk_budget < per_share_risk * candidate["lot_size"]:
            reasons.append("Per-idea stop-risk budget cannot fund one lot.")
        if quantity <= 0 and not reasons:
            reasons.append("No whole lot fits all cash, budget, weight and stop-risk constraints.")
        if reasons:
            excluded.append({"ticker": ticker, "reasons": reasons})
            continue
        cash_required = quantity * candidate["price"]
        cash_required_myr = cash_required * rate
        stop_risk = quantity * per_share_risk
        cash_after[currency] -= cash_required
        combined_cash_after -= cash_required_myr
        budget_remaining -= cash_required_myr
        aggregate_exposure += stop_risk
        clusters.add(cluster)
        allocations.append({
            "ticker": ticker, "currency": currency, "quantity": quantity, "lot_size": candidate["lot_size"],
            "cash_required": cash_required, "cash_required_myr": cash_required_myr,
            "stop_risk_myr": stop_risk,
            "projected_weight_pct": (candidate["existing_value_myr"] + cash_required_myr) / data["combined_nav_myr"] * 100,
            "cluster": cluster,
        })
    return {
        "status": "ready", "allocations": allocations, "excluded": excluded, "cash_after": cash_after,
        "combined_cash_after_myr": combined_cash_after, "budget_remaining_myr": budget_remaining,
        "aggregate_stop_exposure_myr": aggregate_exposure, "names_selected": len(allocations),
        "reasons": ["Allocations are illustrative research sizing only. Native wallets remain separate; combined MYR limits use the fresh FX quote."]
        if allocations else ["No candidate passed all basket cash, budget, concentration, cluster and stop-risk constraints."],
    }
