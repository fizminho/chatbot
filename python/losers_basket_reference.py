from __future__ import annotations
import math
from datetime import date, datetime, timezone

def plan_losers_basket(data):
    def empty(reason):
        return {"status":"insufficient_data","allocations":[],"excluded":[],"cash_after":{"USD":0,"MYR":0},"combined_cash_after_myr":None,"budget_remaining_myr":None,"aggregate_stop_exposure_myr":None,"names_selected":0,"reasons":[reason]}
    fx=data.get("usd_myr_rate");as_of=data.get("fx_as_of")
    try:
        age=(date.fromisoformat(data["now"])-date.fromisoformat(as_of)).days
    except Exception:
        age=999
    if not isinstance(fx,(int,float)) or not math.isfinite(fx) or fx<=0 or fx>100 or age<0 or age>3:
        return empty("A positive budget, complete cash/NAV values and a fresh validated MYR=X rate are required.")
    cash=data["cash_by_currency"].copy()
    nav=data["combined_nav_myr"];budget=data["total_budget"]
    if not all(isinstance(v,(int,float)) and math.isfinite(v) for v in [nav,budget,data["current_stop_exposure_myr"],cash["USD"],cash["MYR"]]) or nav<=0 or budget<=0 or min(cash.values())<0:
        return empty("A positive budget, complete cash/NAV values and a fresh validated MYR=X rate are required.")
    combined=cash["MYR"]+cash["USD"]*fx
    budget_initial=budget*(fx if data["budget_currency"]=="USD" else 1)
    budget_remaining=min(budget_initial,combined);combined_remaining=combined
    exposure=data["current_stop_exposure_myr"]
    max_names=data.get("max_names",3);per_name=data.get("per_name_cap_pct",25);max_weight=data.get("max_weight_pct",25)
    risk_pct=data.get("risk_per_idea_pct",.5);aggregate_pct=data.get("aggregate_stop_exposure_cap_pct",5)
    if not isinstance(max_names,int) or max_names<1 or max_names>10 or any(not isinstance(v,(int,float)) or not math.isfinite(v) or v<=0 or v>100 for v in [per_name,max_weight,risk_pct,aggregate_pct]):
        return empty("Basket limits are invalid.")
    allocations=[];excluded=[];clusters=set()
    for c in sorted(data["candidates"],key=lambda row:(-row["research_score"],row["ticker"])):
        reasons=[]
        if len(allocations)>=max_names:reasons.append("Maximum basket name count reached.")
        if c["verdict"]!="candidate_stabilising":reasons.append("Only candidate_stabilising names can enter the basket.")
        if not c["ticker"] or not all(isinstance(c.get(k),(int,float)) and math.isfinite(c[k]) for k in ["research_score","price","stop_loss","lot_size","confidence_factor","existing_value_myr"]) or c["price"]<=0 or c["stop_loss"]<=0 or c["stop_loss"]>=c["price"] or c["lot_size"]<=0 or int(c["lot_size"])!=c["lot_size"] or not c["cluster"] or not 0<c["confidence_factor"]<=1 or c["existing_value_myr"]<0:
            reasons.append("Candidate sizing or identity evidence is invalid.")
        if c["cluster"] in clusters:reasons.append("Another selected name already occupies this sector/correlation cluster.")
        if reasons:excluded.append({"ticker":c["ticker"],"reasons":reasons});continue
        rate=fx if c["currency"]=="USD" else 1
        price_myr=c["price"]*rate;share_risk=(c["price"]-c["stop_loss"])*rate
        risk_budget=nav*(risk_pct/100)*c["confidence_factor"]
        weight_room=nav*max_weight/100-c["existing_value_myr"]
        risk_room=nav*aggregate_pct/100-exposure
        name_budget=budget_initial*per_name/100
        raw=min(combined_remaining/price_myr,cash[c["currency"]]/c["price"],min(budget_remaining,name_budget,weight_room)/price_myr,min(risk_budget,risk_room)/share_risk)
        qty=math.floor((raw+1e-10)/c["lot_size"])*c["lot_size"]
        if weight_room<=0:reasons.append("Projected combined portfolio weight would exceed the per-name cap.")
        if risk_room<=0:reasons.append("Aggregate stop-exposure cap is already reached.")
        if cash[c["currency"]]<c["price"]*c["lot_size"]:reasons.append("Insufficient native-currency wallet cash for one lot.")
        if budget_remaining<price_myr*c["lot_size"]:reasons.append("Remaining basket budget cannot fund one lot.")
        if risk_budget<share_risk*c["lot_size"]:reasons.append("Per-idea stop-risk budget cannot fund one lot.")
        if qty<=0 and not reasons:reasons.append("No whole lot fits all cash, budget, weight and stop-risk constraints.")
        if reasons:excluded.append({"ticker":c["ticker"],"reasons":reasons});continue
        cash_required=qty*c["price"];cost_myr=cash_required*rate;risk=qty*share_risk
        cash[c["currency"]]-=cash_required;combined_remaining-=cost_myr;budget_remaining-=cost_myr;exposure+=risk;clusters.add(c["cluster"])
        allocations.append({"ticker":c["ticker"],"currency":c["currency"],"quantity":qty,"lot_size":c["lot_size"],"cash_required":cash_required,"cash_required_myr":cost_myr,"stop_risk_myr":risk,"projected_weight_pct":(c["existing_value_myr"]+cost_myr)/nav*100,"cluster":c["cluster"]})
    return {"status":"ready","allocations":allocations,"excluded":excluded,"cash_after":cash,"combined_cash_after_myr":combined_remaining,"budget_remaining_myr":budget_remaining,"aggregate_stop_exposure_myr":exposure,"names_selected":len(allocations),"reasons":["Allocations are illustrative research sizing only. Native wallets remain separate; combined MYR limits use the fresh FX quote."] if allocations else ["No candidate passed all basket cash, budget, concentration, cluster and stop-risk constraints."]}
