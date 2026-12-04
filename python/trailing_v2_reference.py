"""Reference implementation of the shadow high-watermark trailing state machine."""
from math import ceil, floor


def _tick(currency, price, asset_type, market):
    if currency == "USD" and market != "BURSA":
        if market in ("US_OTC", "UNKNOWN"):
            return None
        return .0001 if price < 1 else .01
    if asset_type == "etf":
        return None
    return .005 if price < 1 else .01 if price < 10 else .02 if price < 100 else .1


def _round(value, tick, direction):
    if tick is None:
        return value
    units = (value + tick * 1e-9) / tick if direction == "down" else (value - tick * 1e-9) / tick
    return round((floor(units) if direction == "down" else ceil(units)) * tick, 8)

def update_trailing_v2(data, previous=None):
    qty=float(data["quantity"]); close=float(data["close"]); high=float(data["high"]); mode=data.get("watermark", previous.get("watermark_mode","high") if previous else "high")
    cost=float(data["average_cost"]); atr=data.get("atr14"); technical=data.get("technical_stop")
    as_of=data["as_of"]; ratio=float(data.get("split_ratio_since_previous",1) or 1)
    if not data.get("ticker") or len(as_of)!=10 or qty<0 or close<=0 or high<=0 or cost<0 or ratio<=0 or mode not in ("close","high"):
        raise ValueError("Invalid v2 trailing input")
    if atr is not None and atr<=0: raise ValueError("ATR must be positive")
    if qty==0:
        return {"state":None,"effective_stop":None,"candidate_chandelier":None,"watermark_value":None,"watermark_mode":None,"changed":previous is not None}
    if previous and as_of<previous["last_candle_date"]:
        lot_entry=data.get("new_lot_entry_price")
        lot_stop=lot_entry-previous["atr_multiplier"]*atr if lot_entry is not None and atr is not None else None
        if lot_stop is not None:
            lot_stop=_round(lot_stop,_tick(data.get("currency","USD"),lot_stop,data.get("asset_type","equity"),data.get("market","US_NMS")),"down")
        return {"state":previous,"effective_stop":previous["trailing_stop"],"candidate_chandelier":None,"watermark_value":previous.get("highest_high") if previous.get("watermark_mode","high")=="high" else previous.get("highest_close_v2",previous["highest_close"]),"watermark_mode":previous.get("watermark_mode","high"),"lot_protective_stop":lot_stop,"changed":False}
    reason="new_position" if previous is None else None
    observed_high=max(high,close)
    historical_high=data.get("historical_highest_high")
    highest=max(observed_high,historical_high) if historical_high is not None else observed_high
    high_date=data.get("historical_highest_high_date",as_of) if historical_high is not None and historical_high>observed_high else as_of
    historical_close=data.get("historical_highest_close")
    highest_close=max(close,historical_close) if historical_close is not None else close
    close_date=data.get("historical_highest_close_date",as_of) if historical_close is not None and historical_close>close else as_of
    prior_stop=None
    if previous:
        adjusted=previous.get("highest_high",previous["highest_close"])/ratio
        adjusted_close=previous.get("highest_close_v2",previous["highest_close"])/ratio
        prior_stop=previous["trailing_stop"]/ratio if previous["trailing_stop"] is not None else None
        added=qty>previous["quantity"]*ratio+1e-9
        cost_changed=abs(previous["average_cost"]/ratio-cost)>max(1,abs(cost))*1e-8
        if previous["quantity"]<=0: reason="new_position"
        elif added: reason="added_shares"
        elif cost_changed: reason="cost_basis_changed"
        elif ratio!=1: reason="split_adjusted"
        candidate_high=highest
        highest=max(adjusted,candidate_high)
        high_date=high_date if candidate_high>=adjusted else previous.get("high_watermark_high_date",previous["high_watermark_date"])
        candidate_close=highest_close
        highest_close=max(adjusted_close,candidate_close)
        close_date=close_date if candidate_close>=adjusted_close else previous.get("high_watermark_close_date",previous["high_watermark_date"])
    prior_initial=previous.get("initial_risk_per_share_v2") if previous else None
    initial=prior_initial/ratio if prior_initial is not None else data.get("initial_risk_per_share")
    tp1=data.get("tp1_filled",False)
    watermark_value=highest if mode=="high" else highest_close
    r=(watermark_value-cost)/initial if initial and initial>0 else None
    multiplier=2 if tp1 else 2.5 if r is not None and r>=1 else 3
    candidate=watermark_value-multiplier*atr if atr is not None else None
    lot_entry=data.get("new_lot_entry_price")
    currency=data.get("currency", "USD")
    asset_type=data.get("asset_type", "equity")
    market=data.get("market", "US_NMS")
    lot_stop=lot_entry-multiplier*atr if lot_entry is not None and atr is not None else None
    if lot_stop is not None:
        lot_stop=_round(lot_stop,_tick(currency,lot_stop,asset_type,market),"down")
    floor=cost if tp1 and r is not None and r>=1.5 else None
    stops=[v for v in (prior_stop,candidate,technical,floor) if v is not None and v>0]
    effective=max(stops) if stops else None
    if effective is not None:
        tick=_tick(currency,effective,asset_type,market)
        if tick is not None:
            rounded=_round(effective,tick,"up" if floor is not None else "down")
            effective=max(prior_stop or 0,floor or 0,rounded)
    state={"ticker":data["ticker"],"quantity":qty,"average_cost":cost,"highest_close":previous.get("highest_close",close) if previous else close,
           "high_watermark_date":previous.get("high_watermark_date",as_of) if previous else as_of,
           "highest_high":highest,"high_watermark_high_date":high_date,"highest_close_v2":highest_close,"high_watermark_close_date":close_date,"watermark_mode":mode,"initial_risk_per_share_v2":initial,"trailing_stop":effective,"last_close":close,
           "last_candle_date":as_of,"atr_multiplier":multiplier,"updated_at":data.get("updated_at","")}
    changed=previous is None or any(previous.get(k)!=state[k] for k in ("quantity","average_cost","highest_high","high_watermark_high_date","highest_close_v2","high_watermark_close_date","watermark_mode","trailing_stop","last_candle_date","last_close","atr_multiplier","initial_risk_per_share_v2"))
    now=data.get("now_epoch_ms"); market_time=data.get("regular_market_time"); price=data.get("regular_market_price")
    elapsed=now-market_time*1000 if now is not None and market_time is not None else float("inf")
    intraday=price is not None and 0<=elapsed<20*60*1000 and effective is not None and price<effective
    ret_atr=(close-cost)/atr if atr else None
    time_stop=data.get("bars_held",0)>=30 and ret_atr is not None and abs(ret_atr)<0.5 and data.get("decision_score") is not None and data["decision_score"]<=0
    return {"state":state,"effective_stop":effective,"candidate_chandelier":candidate,"highest_high":highest,"watermark_value":watermark_value,"watermark_mode":mode,
            "atr_multiplier":multiplier,"lot_protective_stop":lot_stop,"time_stop_advisory":time_stop,
            "intraday_stop_breach_possible":intraday,"reset_reason":reason,"changed":changed}
