from dataclasses import dataclass

def analyse_opportunity(entry, quantity, spend, fee, cash, existing_quantity,
                        existing_average_cost, existing_market_value,
                        currency_portfolio_value, stop, tp1, tp2, weak_reward_risk=False, freshness_status="fresh", level_source="provisional"):
    reasons = []
    qty = quantity if quantity is not None else ((spend-fee)/entry if spend is not None and spend>fee else None)
    required = qty*entry+fee if qty is not None else None
    remaining = cash-required if required is not None else None
    sufficient = None if remaining is None else remaining >= -1e-8
    minimum_rr = 2.0 if level_source == "structural" else 1.0
    setup = "insufficient_data" if freshness_status != "fresh" or None in (stop,tp1,tp2) else ("wait_for_better_entry" if weak_reward_risk or (tp1-entry)/(entry-stop) < minimum_rr else "potential_setup")
    if setup == "insufficient_data": reasons.append("Technical history is insufficient to calculate a complete stop and target plan.")
    if setup == "wait_for_better_entry": reasons.append(f"TP1 offers less than {minimum_rr:g}R of reward relative to the proposed stop.")
    if sufficient is False: reasons.append("The proposed purchase exceeds available cash in this currency.")
    total_qty = existing_quantity+qty if qty is not None else None
    avg = ((existing_quantity*existing_average_cost+qty*entry+fee)/total_qty if total_qty else None)
    market_value = existing_market_value+qty*entry if existing_market_value is not None and qty is not None else None
    weight = (market_value/(currency_portfolio_value-fee)*100
              if market_value is not None and currency_portfolio_value is not None and currency_portfolio_value>0 and required is not None else None)
    fit = "insufficient_data"
    if sufficient is False: fit = "insufficient_cash"
    elif sufficient is True and weight is not None: fit = "concentration_review" if weight>25 else "fits"
    verdict = "insufficient_data"
    if sufficient is False or fit == "concentration_review": verdict = "avoid_adding_risk"
    elif setup == "wait_for_better_entry": verdict = "wait_for_better_entry"
    elif setup == "potential_setup" and fit == "fits": verdict = "potential_setup"
    return {"estimated_quantity":qty,"estimated_spend":required,"cash_after":remaining,
            "cash_sufficient":sufficient,"projected_quantity":total_qty,
            "projected_average_cost":avg,"projected_market_value":market_value,
            "projected_weight_pct":weight,"potential_loss":((entry-stop)*qty+fee if qty is not None and stop is not None else None),
            "potential_gain_tp1":((tp1-entry)*qty-fee if qty is not None and tp1 is not None else None),
            "potential_gain_tp2":((tp2-entry)*qty-fee if qty is not None and tp2 is not None else None),
            "setup_status":setup,"portfolio_fit":fit,"verdict":verdict,"reasons":reasons}
