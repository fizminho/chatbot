from __future__ import annotations
import math
from datetime import date

def calculate_loser_outcomes(data):
    as_of=data["as_of_date"];decision_close=data["decision_close"];stop=data.get("stop")
    try: date.fromisoformat(as_of)
    except Exception:return []
    if not isinstance(decision_close,(int,float)) or not math.isfinite(decision_close) or decision_close<=0:return []
    if stop is not None and (not isinstance(stop,(int,float)) or not math.isfinite(stop) or stop<=0 or stop>=decision_close):return []
    future_by_date={}
    for row in data["stock_candles"]:
        try: date.fromisoformat(row.get("date",""))
        except Exception: continue
        if row["date"]>as_of and all(isinstance(row.get(k),(int,float)) and math.isfinite(row[k]) and row[k]>0 for k in ("high","low","close")) and row["high"]>=row["low"]:
            future_by_date[row["date"]]=row
    future=sorted(future_by_date.values(),key=lambda row:row["date"])
    benchmark={row["date"]:row for row in data["benchmark_candles"] if row.get("date")}
    base=benchmark.get(as_of);resolved=data.get("resolved_at","")
    output=[]
    for horizon in (1,5,10,20):
        if len(future)<horizon:continue
        window=future[:horizon];end=window[-1]
        forward=(end["close"]/decision_close-1)*100
        mae=(min(row["low"] for row in window)/decision_close-1)*100
        mfe=(max(row["high"] for row in window)/decision_close-1)*100
        bench_end=benchmark.get(end["date"])
        bench_return=(bench_end["close"]/base["close"]-1)*100 if base and bench_end and base.get("close",0)>0 and bench_end.get("close",0)>0 else None
        output.append({"horizon_days":horizon,"fwd_return_pct":forward,"fwd_excess_vs_benchmark_pct":None if bench_return is None else forward-bench_return,"mae_pct":mae,"mfe_pct":mfe,"stop_hit":None if stop is None else any(row["low"]<=stop for row in window),"resolved_at":resolved})
    return output
