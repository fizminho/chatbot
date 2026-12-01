def advise_accumulation(freshness, asset_type, current_price, stop_loss, take_profit1, reward_risk1, signal, rsi14, management_status, cash_after, projected_weight_pct, projected_quantity, fee=0):
    if asset_type == "mmf":
        return {"verdict":"insufficient_data","title":"Not applicable to a money-market fund","projected_stop_risk":None,"reasons":["MMFs are cash equivalents and do not use equity accumulation or stop-loss analysis."]}
    if freshness != "fresh" or current_price is None or current_price <= 0 or projected_quantity is None or cash_after is None or projected_weight_pct is None:
        return {"verdict":"insufficient_data","title":"Insufficient current data","projected_stop_risk":None,"reasons":["A fresh daily close and a valid hypothetical purchase size are required before assessing whether to add."]}
    if management_status == "stop_breached" or (stop_loss is not None and current_price <= stop_loss):
        return {"verdict":"reduce_risk","title":"Do not average down into a breached stop","projected_stop_risk":0,"reasons":["The latest daily close is at or below the existing reference stop.","Adding shares must not move the existing stop lower."]}
    reasons=[]
    if cash_after is not None and cash_after < -1e-8: reasons.append("The hypothetical purchase exceeds available cash in this currency.")
    if projected_weight_pct is not None and projected_weight_pct > 25: reasons.append("The projected position exceeds the 25% single-position review threshold.")
    if signal == "Negative": reasons.append("The technical rule-count signal is Negative.")
    if rsi14 is not None and rsi14 >= 70: reasons.append("RSI(14) is overbought; wait for a better entry.")
    if management_status == "stop_watch": reasons.append("The current close is too close to the existing stop reference.")
    if reward_risk1 is None or reward_risk1 < 1: reasons.append("The remaining upside to TP1 is less than 1R from the current close.")
    if stop_loss is None or take_profit1 is None: reasons.append("A complete stop and TP1 plan is unavailable.")
    risk=max(0,(current_price-stop_loss)*projected_quantity+max(0,fee)) if stop_loss is not None and stop_loss < current_price else None
    if (cash_after is not None and cash_after < -1e-8) or (projected_weight_pct is not None and projected_weight_pct > 25):
        return {"verdict":"hold","title":"Keep the current position size","projected_stop_risk":risk,"reasons":reasons}
    if signal == "Negative" or (rsi14 is not None and rsi14 >= 70) or management_status == "stop_watch" or reward_risk1 is None or reward_risk1 < 1 or stop_loss is None or take_profit1 is None:
        return {"verdict":"wait","title":"Wait. Do not add yet","projected_stop_risk":risk,"reasons":reasons}
    if management_status in ("tp1_reached","tp2_reached","protect_gains"):
        reasons.append("The existing position is already in a profit-management phase. Protect the current stop.")
        return {"verdict":"hold","title":"Hold and protect existing gains","projected_stop_risk":risk,"reasons":reasons}
    reasons.append("Fresh daily-close setup, unbreached stop, at least 1R to TP1, and acceptable cash and concentration fit.")
    reasons.append("Keep the existing stop reference unchanged.")
    return {"verdict":"add_more","title":"Adding may be reasonable to consider","projected_stop_risk":risk,"reasons":reasons}
