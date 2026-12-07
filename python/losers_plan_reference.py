from __future__ import annotations
import math

def get_loser_stop_anchor_low(candles):
    recent = candles[-5:]
    if len(recent) != 5 or any(not isinstance(row.get("low"), (int, float)) or not math.isfinite(row["low"]) or row["low"] <= 0 for row in recent):
        return None
    return min(row["low"] for row in recent)

def get_loser_gap_buffer(close, p95_abs_gap_pct):
    if not isinstance(close, (int, float)) or not math.isfinite(close) or close <= 0 or not isinstance(p95_abs_gap_pct, (int, float)) or not math.isfinite(p95_abs_gap_pct) or p95_abs_gap_pct < 0:
        return 0.0
    return close * p95_abs_gap_pct / 200

def build_losers_plan(data):
    def result(verdict,reason):
        return {"losers_verdict":verdict,"trigger":None,"stop_loss":None,"target":None,"risk_reward":None,"volatility_size_factor":1.0,"reasons":[reason]}
    candles=data["candles"];drop=data["drop"];trend=data["trend"]
    if not data["liquidity_passed"]:return result("blocked_liquidity","A mandatory liquidity, price, instrument, tick or freshness gate failed.")
    if len(candles)<60 or trend["trend_context"]=="unknown" or not trend.get("atr14") or len(candles)<6:return result("insufficient_data","At least 60 valid daily bars and a usable trend/ATR assessment are required.")
    if drop["drop_cause"] in ("unclassified","large_unexplained"):return result("watch_only","Drop cause is not sufficiently explained to form a research candidate.")
    if trend["trend_context"]=="breakdown":return result("avoid_falling_knife","Price is below a declining SMA50 and has made a recent 20-bar low.")
    if data.get("material_negative_news") is True:return result("avoid_news_driven","Material negative news blocks candidate status regardless of technical stabilisation.")
    if data.get("material_negative_news") is None and drop["drop_cause"] in ("gap_event","capitulation","drift_selloff"):return result("watch_only","Required recent-news evidence is unavailable; no positive verdict is inferred.")
    required=5 if drop["drop_cause"]=="gap_event" and (data.get("earnings_event") or data.get("unexplained_gap")) else 3 if drop["drop_cause"]=="gap_event" else 0
    if data["sessions_since_drop"]<required:return result("avoid_news_driven",f"The gap-event waiting period has not elapsed ({required} sessions required).")
    if drop["drop_cause"]=="market_wide" and (trend["trend_context"]!="pullback_in_uptrend" or data.get("relative_strength_ok") is not True):
        return result("watch_only","A market-wide decline needs an intact uptrend and non-negative relative-strength assessment.")
    if drop["drop_cause"]=="drift_selloff" and (trend["trend_context"]!="pullback_in_uptrend" or trend["stabilisation_count"]<3):
        return result("avoid_falling_knife","A drift selloff needs an uptrend and at least three stabilisation signals.")
    if drop["drop_cause"]=="capitulation" and candles[-1]["close"]<=candles[-2]["high"]:
        return result("watch_only","Capitulation requires a confirming close above the prior session high.")
    if trend["stabilisation_count"]<trend["required_stabilisation_count"]:
        return result("watch_only","The required stabilisation checklist has not been met.")
    latest,previous=candles[-1],candles[-2]
    sma5=sum(row["close"] for row in candles[-5:])/5
    trigger=max(previous["high"],sma5);atr=trend["atr14"]
    low=data.get("capitulation_low");buffer=data.get("gap_buffer") or 0
    if not isinstance(low,(int,float)) or not math.isfinite(low) or low<=0 or not isinstance(data.get("gap_buffer"),(int,float)) or not math.isfinite(buffer) or buffer<0:
        return result("insufficient_data","Capitulation low or gap-buffer evidence is unavailable.")
    stop=low-.25*atr-buffer
    tick=data.get("tick_size")
    if not tick or not math.isfinite(tick) or tick<=0 or stop<=0 or stop>=latest["close"]:
        return result("insufficient_data","A valid exchange tick and structural stop below the latest close are required.")
    stop=math.floor((stop+tick*1e-9)/tick)*tick
    trigger=math.ceil((trigger-tick*1e-9)/tick)*tick
    distance=trigger-stop
    if distance<=0 or distance>3*atr:
        out=result("watch_only","Structural stop distance exceeds three ATR or does not produce positive risk.")
        out.update({"stop_loss":stop,"trigger":trigger});return out
    targets=sorted(value for value in data["resistance_candidates"] if isinstance(value,(int,float)) and math.isfinite(value) and value>=trigger+2*distance)
    if not targets:
        out=result("watch_only","No observed structural resistance offers at least 2R above the trigger.")
        out.update({"trigger":trigger,"stop_loss":stop});return out
    volumes=[row.get("volume") for row in candles[-21:-1]]
    if len(volumes)!=20 or any(not isinstance(v,(int,float)) or not math.isfinite(v) or v<0 for v in volumes) or latest.get("volume") is None:
        return result("insufficient_data","A complete 20-session volume baseline is required for trigger confirmation.")
    average=sum(volumes)/20
    if average<=0:return result("insufficient_data","A complete 20-session volume baseline is required for trigger confirmation.")
    target=targets[0];rr=(target-trigger)/distance
    if rr<2:return result("watch_only","The nearest observed structural target is below the required 2R.")
    met=latest["close"]>trigger and latest["volume"]>=average
    factor=.5 if drop["drop_cause"]=="capitulation" or data.get("regime")=="TREND_DOWN" or data.get("high_vol") is True else 1.0
    return {"losers_verdict":"candidate_stabilising" if met else "watch_trigger_pending","trigger":trigger,"stop_loss":stop,"target":target,"risk_reward":rr,"volatility_size_factor":factor,"reasons":["Structural stop is below the capitulation low with a 0.25 ATR and gap buffer.","Trigger requires a close above the prior high/SMA5 threshold and volume at least 1.0× the 20-session average.","Nearest observed resistance provides at least 2R from the trigger.","The close and volume trigger is confirmed." if met else "The confirmation trigger is still pending."]}
