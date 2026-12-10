from __future__ import annotations
import math
from statistics import mean, stdev
def _valid(value):
    return isinstance(value,(int,float)) and math.isfinite(value)
def classify_drop_cause(stock,benchmark):
    if len(stock)<60:return {"drop_cause":"unclassified","residual_z":None,"benchmark_available":False}
    latest,previous=stock[-1],stock[-2]
    if not all(_valid(latest.get(key)) and latest[key]>0 for key in ("close","high","low")) or not _valid(previous.get("close")) or previous["close"]<=0 or latest["high"]<latest["low"] or not latest["low"]<=latest["close"]<=latest["high"]:
        return {"drop_cause":"unclassified","residual_z":None,"benchmark_available":False}
    ret_day=latest["close"]/previous["close"]-1
    valid_open=latest.get("open") if _valid(latest.get("open")) and latest["open"]>0 and latest["low"]<=latest["open"]<=latest["high"] else None
    gap_pct=valid_open/previous["close"]-1 if valid_open is not None else None
    intraday_pct=latest["close"]/valid_open-1 if valid_open is not None else None
    gap_share=max(0.0,min(1.0,gap_pct/ret_day)) if gap_pct is not None and ret_day<0 else None
    volumes=[row["volume"] for row in stock[-21:-1] if _valid(row.get("volume")) and row["volume"]>=0]
    avg_volume=mean(volumes) if len(volumes)==20 else None
    rel_volume=latest["volume"]/avg_volume if avg_volume and avg_volume>0 and _valid(latest.get("volume")) and latest["volume"]>=0 else None
    highs=[row.get("high") for row in stock[-20:]]
    prior_high=max(highs) if all(_valid(value) and value>0 for value in highs) else None
    drawdown20=latest["close"]/prior_high-1 if prior_high is not None else None
    ranges=[]
    if len(stock)>=15:
        for index in range(len(stock)-14,len(stock)):
            row,prev_close=stock[index],stock[index-1]["close"]
            if (not _valid(row.get("high")) or not _valid(row.get("low")) or row["low"]<=0 or
                    row["high"]<row["low"] or not _valid(prev_close) or prev_close<=0):
                ranges=[];break
            ranges.append(max(row["high"]-row["low"],abs(row["high"]-prev_close),abs(row["low"]-prev_close)))
    atr_pct=mean(ranges)/latest["close"] if len(ranges)==14 and latest["close"]>0 else None
    if benchmark and len(benchmark)>=40:
        def returns(rows):
            return {rows[i]["date"]:rows[i]["close"]/rows[i-1]["close"]-1 for i in range(1,len(rows))
                    if rows[i].get("date") and rows[i-1].get("date") and _valid(rows[i]["close"]) and rows[i]["close"]>0 and _valid(rows[i-1]["close"]) and rows[i-1]["close"]>0}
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
                    cause="unclassified"
                    if z> -1.5:cause="market_wide"
                    elif z<=-2 and gap_share is not None and gap_share>=.7 and rel_volume is not None and rel_volume>=2:cause="gap_event"
                    elif z<=-2 and rel_volume is not None and rel_volume>=3 and latest["high"]>latest["low"] and (latest["close"]-latest["low"])/(latest["high"]-latest["low"])<=.25:cause="capitulation"
                    elif z<=-2 and gap_share is not None and gap_share<.5 and rel_volume is not None and rel_volume<1.5:cause="drift_selloff"
                    return {"drop_cause":cause,"residual_z":z,"benchmark_available":True}
    return {"drop_cause":"large_unexplained" if atr_pct is not None and ret_day<=-2*atr_pct else "unclassified","residual_z":None,"benchmark_available":False}
