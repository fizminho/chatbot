from dataclasses import dataclass
from typing import Optional

@dataclass(frozen=True)
class Position:
    ticker: str
    currency: str
    asset_type: str
    quantity: float
    average_cost: float
    stop_loss: Optional[float]

def calculate_portfolio_risk(positions, totals):
    results = []
    for currency in ("USD", "MYR"):
        eligible = [p for p in positions if p.currency == currency and p.asset_type != "mmf" and p.quantity != 0]
        if not eligible and currency not in totals:
            continue
        missing, covered, net = [], 0, 0.0
        for p in eligible:
            if (p.quantity < 0 or p.average_cost < 0 or
                    p.stop_loss is None or p.stop_loss <= 0):
                missing.append(p.ticker)
                continue
            covered += 1
            net += (p.stop_loss - p.average_cost) * p.quantity
        total = totals.get(currency)
        complete_value = total is not None and total > 0
        complete_stops = not missing
        results.append({
            "currency": currency,
            "total_value": total,
            "eligible_positions": len(eligible),
            "covered_positions": covered,
            "incomplete_tickers": missing,
            "net_pnl_at_stops": round(net, 8) if complete_stops else None,
            "worst_case_loss": round(max(0.0, -net), 8) if complete_stops else None,
            "worst_case_loss_pct": round(max(0.0, -net) / total * 100, 8)
                if complete_stops and complete_value else None,
        })
    return results
