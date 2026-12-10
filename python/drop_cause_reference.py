from __future__ import annotations
import math
from statistics import mean, stdev
def _valid(value):
    return isinstance(value,(int,float)) and math.isfinite(value)
def classify_residual_drop_cause(residual_z,gap_share,rel_volume,close_in_lower_quarter):
    if not _valid(residual_z):return "unclassified"
    if residual_z> -1.5:return "market_wide"
    if residual_z<=-2 and gap_share is not None and gap_share>=.7 and rel_volume is not None and rel_volume>=2:return "gap_event"
    if residual_z<=-2 and rel_volume is not None and rel_volume>=3 and close_in_lower_quarter:return "capitulation"
    if residual_z<=-2 and gap_share is not None and gap_share<.5 and rel_volume is not None and rel_volume<1.5:return "drift_selloff"
    return "unclassified"
def classify_drop_cause(stock,benchmark):
    if len(stock)<60:return {"drop_cause":"unclassified","residual_z":None,"benchmark_available":False}
    latest,previous=stock[-1],stock[-2]
    if not all(_valid(latest.get(key)) for key in ("close","high","low")) or not _valid(previous.get("close")) or previous["close"]<=0:
        return {"drop_cause":"unclassified","residual_z":None,"benchmark_available":False}
    ret_day=latest["close"]/previous["close"]-1
    gap_pct=latest["open"]/previous["close"]-1 if _valid(latest.get("open")) else None
    intraday_pct=latest["close"]/latest["open"]-1 if _valid(latest.get("open")) and latest["open"]>0 else None
    gap_share=max(0.0,min(1.0,gap_pct/ret_day)) if gap_pct is not None and ret_day<0 else None
    volumes=[row["volume"] for row in stock[-21:-1] if _valid(row.get("volume"))]
    avg_volume=mean(volumes) if len(volumes)==20 else None
    rel_volume=latest["volume"]/avg_volume if avg_volume and avg_volume>0 and _valid(latest.get("volume")) else None
    prior_high=max(row["high"] for row in stock[-20:])
    drawdown20=latest["close"]/prior_high-1 if prior_high>0 else None
    ranges=[]
    if len(stock)>=15:
        for index in range(len(stock)-14,len(stock)):
            row,prev_close=stock[index],stock[index-1]["close"]
            ranges.append(max(row["high"]-row["low"],abs(row["high"]-prev_close),abs(row["low"]-prev_close)))
    atr_pct=mean(ranges)/latest["close"] if ranges and latest["close"]>0 else None
    if benchmark and len(benchmark)>=40:
        def returns(rows):
            return {rows[i]["date"]:rows[i]["close"]/rows[i-1]["close"]-1 for i in range(1,len(rows))
                    if rows[i].get("date") and rows[i-1].get("date") and _valid(rows[i]["close"]) and _valid(rows[i-1]["close"]) and rows[i-1]["close"]>0}
        sr,mr=returns(stock),returns(benchmark)
        aligned=[(sr[date],mr[date]) for date in sr if date in mr][-60:]
        current_market=mr.get(latest.get("date"))
        if len(aligned)>=40 and current_market is not None:
            historical=aligned[:-1]
            market_mean,stock_mean=mean(row[1] for row in historical),mean(row[0] for row in historical)
            variance=mean((row[1]-market_mean)**2 for row in historical)
            covariance=mean((row[0]-stock_mean)*(row[1]-market_mean) for row in historical)
            beta=covariance/variance if variance>0 else None
            if beta is not None and math.isfinite(beta):
                residuals=[stock_return-beta*market_return for stock_return,market_return in historical]
                residual_std=stdev(residuals) if len(residuals)>=2 else None
                residual=ret_day-beta*current_market
                z=residual/residual_std if residual_std and residual_std>0 else None
                if z is not None and math.isfinite(z):
                    close_in_lower_quarter=latest["high"]>latest["low"] and (latest["close"]-latest["low"])/(latest["high"]-latest["low"])<=.25
                    cause=classify_residual_drop_cause(z,gap_share,rel_volume,close_in_lower_quarter)
                    return {"drop_cause":cause,"residual_z":z,"benchmark_available":True}
    return {"drop_cause":"large_unexplained" if atr_pct is not None and ret_day<=-2*atr_pct else "unclassified","residual_z":None,"benchmark_available":False}
