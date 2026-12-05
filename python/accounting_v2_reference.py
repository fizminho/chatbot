import math
from datetime import date

EPSILON = 1e-8

def _date(value):
    if not isinstance(value, str) or len(value) < 10:
        return None
    try:
        return date.fromisoformat(value[:10])
    except ValueError:
        return None

def replay_fifo_reference(ticker, currency, as_of_date, current_quantity, current_price,
                          current_fx_rate, trades, splits):
    as_of = _date(as_of_date)
    if as_of is None:
        return {"history_complete": False, "realized_pnl_native": None}
    valid_splits = [s for s in (splits or []) if _date(s.get("date")) and _date(s["date"]) <= as_of]
    split_complete = all(isinstance(s.get("ratio"), (int, float)) and math.isfinite(s["ratio"]) and s["ratio"] > 0 for s in valid_splits)
    lots, realized, adjusted_count = [], 0.0, 0
    valid_trades = bool(trades)
    realized_price, realized_fx, realized_sell_fees = 0.0, 0.0, 0.0
    realized_price_ok = realized_fx_ok = realized_fees_ok = True
    ordered = sorted([t for t in (trades or []) if t.get("ticker") == ticker],
                     key=lambda t: ((_date(t.get("ts")) or date.min), t.get("id", 0)))
    for trade in ordered:
        trade_date = _date(trade.get("ts"))
        if trade_date is None:
            valid_trades = False
            split_complete = False
            continue
        if trade_date > as_of:
            continue
        qty, price, fee = trade.get("qty"), trade.get("price"), trade.get("fee")
        if (not all(isinstance(x, (int, float)) and math.isfinite(x) for x in (qty, price, fee)) or
                qty <= 0 or price <= 0 or fee < 0 or trade.get("side") not in ("buy", "sell")):
            valid_trades = False
            continue
        ratio = 1.0
        for split in valid_splits:
            split_date = _date(split["date"])
            if split_date is None or not isinstance(split.get("ratio"), (int, float)) or split["ratio"] <= 0:
                split_complete = False
                continue
            if trade_date < split_date <= as_of:
                ratio *= split["ratio"]
        if not math.isfinite(ratio) or ratio <= 0:
            valid_trades = False
            continue
        if abs(ratio - 1) > EPSILON:
            adjusted_count += 1
        adjusted_qty, adjusted_price = qty * ratio, price / ratio
        fee_per_share = fee / adjusted_qty
        fx = 1.0 if currency == "MYR" else trade.get("usdMyrRate")
        if not isinstance(fx, (int, float)) or not math.isfinite(fx) or fx <= 0:
            fx = None
        if trade["side"] == "buy":
            lots.append({"quantity": adjusted_qty, "cost_price": adjusted_price + fee_per_share,
                         "buy_date": trade_date.isoformat(), "fx": fx})
            continue
        remaining = adjusted_qty
        while remaining > EPSILON and lots:
            lot = lots[0]
            matched = min(lot["quantity"], remaining)
            gross_after_buy_cost = (adjusted_price - lot["cost_price"]) * matched
            realized += gross_after_buy_cost - fee_per_share * matched
            if currency == "MYR":
                realized_price += gross_after_buy_cost
                realized_sell_fees += fee_per_share * matched
            elif lot["fx"] is not None and fx is not None:
                realized_price += gross_after_buy_cost * lot["fx"]
                realized_fx += adjusted_price * matched * (fx - lot["fx"])
                realized_sell_fees += fee_per_share * matched * fx
            else:
                realized_price_ok = realized_fx_ok = realized_fees_ok = False
            lot["quantity"] -= matched
            remaining -= matched
            if lot["quantity"] <= EPSILON:
                lots.pop(0)
        if remaining > EPSILON:
            valid_trades = False
    replayed_qty = sum(lot["quantity"] for lot in lots)
    matches = (isinstance(current_quantity, (int, float)) and math.isfinite(current_quantity) and
               current_quantity >= 0 and abs(replayed_qty - current_quantity) <= max(0.000001, current_quantity * 0.00001))
    complete = valid_trades and split_complete and matches
    unrealized = None
    unrealized_price = unrealized_fx = 0.0
    unrealized_price_ok = unrealized_fx_ok = True
    if isinstance(current_price, (int, float)) and math.isfinite(current_price) and current_price > 0:
        unrealized = sum((current_price - lot["cost_price"]) * lot["quantity"] for lot in lots)
        if currency == "MYR":
            unrealized_price = unrealized
        else:
            for lot in lots:
                if lot["fx"] is None:
                    unrealized_price_ok = unrealized_fx_ok = False
                else:
                    unrealized_price += (current_price - lot["cost_price"]) * lot["quantity"] * lot["fx"]
                    if isinstance(current_fx_rate, (int, float)) and math.isfinite(current_fx_rate) and current_fx_rate > 0:
                        unrealized_fx += current_price * lot["quantity"] * (current_fx_rate - lot["fx"])
                    else:
                        unrealized_fx_ok = False
    elif currency == "USD" and lots:
        unrealized_price_ok = unrealized_fx_ok = False
    return {
        "history_complete": complete,
        "quantity_replayed": replayed_qty,
        "split_adjusted_trade_count": adjusted_count,
        "realized_pnl_native": realized if complete else None,
        "unrealized_pnl_native": unrealized if complete else None,
        "total_return_pnl_native": realized + unrealized if complete and unrealized is not None else None,
        "realized_price_effect_myr": realized_price if complete and realized_price_ok else None,
        "realized_fx_effect_myr": realized_fx if complete and realized_fx_ok else None,
        "realized_sell_fees_myr": realized_sell_fees if complete and realized_fees_ok else None,
        "unrealized_price_effect_myr": unrealized_price if complete and unrealized is not None and unrealized_price_ok else None,
        "unrealized_fx_effect_myr": unrealized_fx if complete and unrealized is not None and unrealized_fx_ok else None,
        "fx_effect_available": currency == "MYR" or (complete and realized_price_ok and realized_fx_ok and realized_fees_ok and unrealized_price_ok and unrealized_fx_ok),
        "open_lots": lots if complete else [],
    }

def calculate_xirr_reference(cash_flows):
    grouped = {}
    for flow in cash_flows or []:
        d = _date(flow.get("date"))
        amount = flow.get("amount")
        if d is None or not isinstance(amount, (int, float)) or not math.isfinite(amount):
            return None
        grouped[d] = grouped.get(d, 0.0) + amount
    flows = sorted([(d, amount) for d, amount in grouped.items() if abs(amount) > EPSILON])
    if len(flows) < 2 or not any(v < 0 for _, v in flows) or not any(v > 0 for _, v in flows):
        return None
    start = flows[0][0]
    def npv(rate):
        return sum(amount / ((1 + rate) ** ((d - start).days / 365.0)) for d, amount in flows)
    low, high = -0.9999, 1.0
    low_value, high_value = npv(low), npv(high)
    while low_value * high_value > 0 and high < 1e6:
        high = high * 2 + 1
        high_value = npv(high)
    if low_value * high_value > 0:
        return None
    for _ in range(100):
        mid = (low + high) / 2
        value = npv(mid)
        if abs(value) < 1e-7 or abs(high - low) < 1e-9:
            return mid
        if low_value * value <= 0:
            high, high_value = mid, value
        else:
            low, low_value = mid, value
    return None

def calculate_twr_reference(snapshots, max_gap_days=7):
    rows = sorted(snapshots or [], key=lambda s: s.get("snapshotDate", ""))
    if len(rows) < 2:
        return {"status": "insufficient_history", "total_return_pct": None, "annualized_return_pct": None}
    for i, row in enumerate(rows):
        if (row.get("completeness") != "complete" or not isinstance(row.get("totalValue"), (int, float)) or
                row["totalValue"] <= 0 or not isinstance(row.get("netExternalFlow"), (int, float))):
            return {"status": "incomplete_data", "total_return_pct": None, "annualized_return_pct": None}
        if i and (_date(row["snapshotDate"]) - _date(rows[i-1]["snapshotDate"])).days > max_gap_days or (i and row["snapshotDate"] <= rows[i-1]["snapshotDate"]):
            return {"status": "incomplete_data", "total_return_pct": None, "annualized_return_pct": None}
    growth = 1.0
    for i in range(1, len(rows)):
        period = (rows[i]["totalValue"] - rows[i]["netExternalFlow"]) / rows[i-1]["totalValue"] - 1
        if period <= -1:
            return {"status": "incomplete_data", "total_return_pct": None, "annualized_return_pct": None}
        growth *= 1 + period
    days = (_date(rows[-1]["snapshotDate"]) - _date(rows[0]["snapshotDate"])).days
    annualized = (growth ** (365 / days) - 1) * 100 if days >= 30 else None
    return {"status": "ready", "total_return_pct": (growth - 1) * 100, "annualized_return_pct": annualized}

def calculate_xirr_from_snapshots_reference(snapshots, external_flows):
    rows = sorted(list(snapshots or []), key=lambda s: s.get("snapshotDate", ""))
    if len(rows) < 2:
        return None
    if any(_date(row.get("snapshotDate")) is None for row in rows):
        return None
    if any(rows[i]["snapshotDate"] == rows[i - 1]["snapshotDate"] for i in range(1, len(rows))):
        return None
    for anchor in (rows[0], rows[-1]):
        if (anchor.get("completeness") != "complete" or
                not isinstance(anchor.get("totalValue"), (int, float)) or
                not math.isfinite(anchor["totalValue"]) or anchor["totalValue"] <= 0):
            return None
    flows = [{"date": rows[0]["snapshotDate"], "amount": -rows[0]["totalValue"]}]
    for flow in external_flows or []:
        after_start = (flow.get("timestamp", "") > rows[0].get("recordedAt", "") if flow.get("timestamp") and rows[0].get("recordedAt") else flow["date"] > rows[0]["snapshotDate"])
        if after_start and flow["date"] <= rows[-1]["snapshotDate"]:
            flows.append({"date": flow["date"], "amount": -flow["amount"]})
    flows.append({"date": rows[-1]["snapshotDate"], "amount": rows[-1]["totalValue"]})
    return calculate_xirr_reference(flows)

def aggregate_dividends_reference(records, as_of_date):
    result = {}
    for row in records or []:
        if (_date(row.get("payDate")) is None or row["payDate"] > as_of_date or
                any(not isinstance(row.get(k), (int, float)) or not math.isfinite(row[k]) for k in ("grossAmount", "taxAmount", "netAmount")) or
                abs(row["grossAmount"] - row["taxAmount"] - row["netAmount"]) > 0.02):
            continue
        key = (row["ticker"], row["currency"])
        bucket = result.setdefault(key, {"ticker": row["ticker"], "currency": row["currency"],
                                         "grossAmount": 0.0, "taxAmount": 0.0, "netAmount": 0.0})
        for field in ("grossAmount", "taxAmount", "netAmount"):
            bucket[field] += row[field]
    return sorted(result.values(), key=lambda row: (row["currency"], row["ticker"]))
