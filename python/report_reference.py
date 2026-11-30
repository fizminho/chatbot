"""Independent stdlib reference for report-level native-currency aggregation."""
from dataclasses import dataclass
from typing import Optional

@dataclass(frozen=True)
class Position:
    ticker: str
    currency: str
    quantity: float
    average_cost: float
    market_price: Optional[float]
    asset_type: str = "equity"
    stop_loss: Optional[float] = None

def compute_report_reference(positions, cash):
    currencies = {}
    for currency in ("USD", "MYR"):
        rows = [p for p in positions if p.currency == currency]
        cash_value = float(cash.get(currency, 0))
        priced = [p for p in rows if p.market_price is not None]
        missing = [p for p in rows if p.market_price is None]
        invested = sum(p.quantity * p.market_price for p in priced)
        total = None if missing else invested + cash_value
        cost = sum(p.quantity * p.average_cost for p in rows)
        risk_rows = [p for p in rows if p.asset_type != "mmf" and p.quantity != 0]
        incomplete = [p.ticker for p in risk_rows if p.stop_loss is None]
        net_at_stops = None if incomplete else sum((p.stop_loss - p.average_cost) * p.quantity for p in risk_rows)
        currencies[currency] = {
            "cash": cash_value, "invested_value": invested, "total_value": total,
            "cost_basis": cost, "positions_priced": len(priced), "positions_unpriced": len(missing),
            "risk_eligible": len(risk_rows), "risk_covered": len(risk_rows) - len(incomplete),
            "risk_incomplete": incomplete,
            "worst_case_loss": None if net_at_stops is None else max(0.0, -net_at_stops),
        }
    return currencies
