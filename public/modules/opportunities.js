import { $, el } from "./dom.js";
import { money, number } from "./format.js";

export function loserCurrency(market){return market.market==="US"?"USD":"MYR"}

export function renderSavedLoserResult(cell,result,market){
 if(!result){cell.textContent="Not analysed";return}
 if(result.status==="blocked"){const verdict=el("span","status-chip warning","Watchlist only");const detail=el("small","loser-detail",result.message||"Liquidity requirements not met.");cell.replaceChildren(verdict,detail);cell.title=result.message||"";return;}
 if(result.status==="success"){
  const verdict=el("span","status-chip "+(result.verdict==="potential_setup"?"positive":result.verdict==="wait_for_better_entry"?"warning":"neutral"),"v1 · "+String(result.verdict||"unknown").replaceAll("_"," "));
  const detail=el("small","loser-detail","Qty "+number(result.quantity,4)+" · SL "+(result.stopLoss===null?"N/A":number(result.stopLoss,market.market==="MY"?3:2))+" · TP1 "+(result.takeProfit1===null?"N/A":number(result.takeProfit1,market.market==="MY"?3:2))+" · Fee "+(result.fee===null?"N/A":money(result.fee,loserCurrency(market))));
  cell.replaceChildren(verdict,detail);cell.title=(result.reasons||[]).join(" ");return;
 }
 showLoserFailure(cell,result.label||"Unavailable",result.message||"Analysis unavailable");
}

function renderLoserV2Result(cell,assessment,market){
 if(!assessment){cell.textContent="Not computed";return}
 const plan=assessment.plan||{},verdict=plan.losersVerdict||"insufficient_data";
 const labels={candidate_stabilising:"Candidate (research)",watch_trigger_pending:"Trigger pending",watch_only:"Watch only",avoid_falling_knife:"Avoid falling knife",avoid_news_driven:"News wait",blocked_liquidity:"Blocked",insufficient_data:"Insufficient data"};
 const tone=verdict==="candidate_stabilising"?"positive":verdict==="avoid_falling_knife"||verdict==="avoid_news_driven"||verdict==="blocked_liquidity"?"warning":"neutral";
 const badge=el("span","status-chip "+tone,labels[verdict]||verdict.replaceAll("_"," "));
 const digits=market.market==="MY"?3:2;
 const value=(amount)=>amount===null||amount===undefined||!Number.isFinite(amount)?"N/A":number(amount,digits);
 const cause=assessment.drop?.dropCause||"unknown",trend=assessment.trend?.trendContext||"unknown";
 const stable=assessment.trend?assessment.trend.stabilisationCount+"/"+assessment.trend.requiredStabilisationCount:"N/A";
 const signals=assessment.trend?.stabilisation||{};
 const checklist=["higherLow","volumeContractionAfterSpike","rsiTurnedUp","reclaim"].map(key=>(signals[key]===true?"✓ ":"✗ ")+key.replace(/[A-Z]/g,letter=>" "+letter.toLowerCase())).join(" · ");
 const news=assessment.news?.status||"not checked";
 const levels=verdict==="candidate_stabilising"
  ?"Trigger "+value(plan.trigger)+" · SL "+value(plan.stopLoss)+" · TP "+value(plan.target)+" · R "+(Number.isFinite(plan.riskReward)?number(plan.riskReward,2):"N/A")
  :"Trigger "+value(plan.trigger)+" · Plan pending trigger";
 const detail=el("small","loser-detail","Cause "+cause.replaceAll("_"," ")+" · "+trend.replaceAll("_"," ")+" · Stable "+stable+" ("+checklist+") · News "+news.replaceAll("_"," ")+" · "+levels+" · Legacy map "+String(plan.legacyVerdict||"unavailable").replaceAll("_"," "));
 cell.replaceChildren(badge,detail);
 cell.title=[...(plan.reasons||[]),...(assessment.notes||[])].join(" ");
}

export function renderLoserMarkets(markets,analyseLoserMarket){
 const root=$("#losers-results");root.replaceChildren();
 for(const market of markets){
  const section=el("section","loser-market");section.dataset.market=market.market;
  const heading=el("div","loser-market-heading");
  const title=el("h3","",market.market==="US"?"United States · USD":"Bursa Malaysia · MYR");
  const actions=el("div","loser-market-actions");
  actions.append(el("span","muted",market.source));
  const refresh=el("button","secondary-button","Refresh analysis");refresh.type="button";refresh.dataset.market=market.market;
  refresh.addEventListener("click",()=>void analyseLoserMarket(market,refresh));
  actions.append(refresh);heading.append(title,actions);section.append(heading);
  if(market.error){section.append(el("p","form-warning",market.error));root.append(section);continue}
  const selection=market.selection||{};
  const meta=el("p","muted","Fetched "+new Date(market.fetchedAt).toLocaleString("en-MY")+(market.asOf?" · Provider timestamp "+market.asOf:"")+" · Retrieved "+(selection.poolSize??market.candidates.length)+" · Eligible "+(selection.eligibleCount??"N/A")+" · Shortlisted "+(selection.selectedCount??market.candidates.length)+" · Ranked by "+(selection.provider?selection.provider+" AI":"traded value (deterministic)")+(market.historyBudget?" · Yahoo history budget "+market.historyBudget.used+"/"+market.historyBudget.limit+(market.historyBudget.deferred?" · "+market.historyBudget.deferred+" deferred":""):"")+(market.analysisBudget?" · Last analysis budget "+money(market.analysisBudget,loserCurrency(market)):""));
  section.append(meta);if(market.losersV2Enabled)section.append(el("p","loser-note","V2 verdict is authoritative for the research label. Legacy v1 sizing is shown for reference. Benchmark: "+(market.benchmark?.symbol||"N/A")+" · "+(market.benchmark?.status||"unavailable")+(market.newsBudget?" · News checks "+market.newsBudget.checked+"/"+market.newsBudget.requested:"")));
  const status=el("p","muted",market.analysisAt?"Legacy v1 reference analysis · "+new Date(market.analysisAt).toLocaleString("en-MY"):"Legacy v1 reference analysis not run yet.");status.className="loser-market-status";section.append(status);
  const table=el("div","loser-table"+(market.losersV2Enabled?" loser-table-v2":""));
  const header=el("div","loser-row loser-row-head");for(const label of ["Ticker","Change","Volume (shares)","Today value","20D avg value","Liquidity","Legacy v1 (reference)",...(market.losersV2Enabled?["V2 verdict (authoritative)"]:[])])header.append(el("strong","",label));table.append(header);
  for(const candidate of market.candidates||[]){
   const row=el("div","loser-row"),tickerCell=el("strong","","");
   tickerCell.textContent=candidate.ticker;tickerCell.title=candidate.name||candidate.ticker;
   const resultCell=el("span","loser-analysis");renderSavedLoserResult(resultCell,candidate.analysisResult,market);const v2Cell=el("span","loser-v2");if(market.losersV2Enabled)renderLoserV2Result(v2Cell,candidate.losersV2,market);
   const volume=el("span","loser-metric",candidate.volume===null?"N/A":number(candidate.volume,0));const todayValue=el("span","loser-metric",candidate.tradedValue===null?"N/A":money(candidate.tradedValue,loserCurrency(market),0));const average=el("span","loser-metric",candidate.avgDailyTradedValue20d===null||candidate.avgDailyTradedValue20d===undefined?"N/A":money(candidate.avgDailyTradedValue20d,loserCurrency(market),0));const liquidityLabel=candidate.liquidityStatus==="liquid"?"Pass":candidate.liquidityStatus==="illiquid"?"Low":"Insufficient data";const tickLabel=market.market==="MY"&&Number.isFinite(candidate.tickToPriceRatioPct)?" · tick "+number(candidate.tickToPriceRatioPct,2)+"%":"";const skewLabel=candidate.dataFreshnessStatus==="pass"&&Number.isFinite(candidate.dataSkewSessions)?" · skew "+candidate.dataSkewSessions+" session"+(candidate.dataSkewSessions===1?"":"s"):candidate.dataFreshnessStatus==="stale"?" · date mismatch":"";const suspensionLabel=market.market==="MY"?(candidate.suspensionStatus==="suspended"?" · suspended":candidate.suspensionStatus==="halted"?" · halted":candidate.suspensionStatus==="active_by_recent_volume"?" · volume proxy":candidate.suspensionStatus==="active"?" · active":""):"";const liquidity=el("span","status-chip "+(candidate.liquidityStatus==="liquid"?"positive":candidate.liquidityStatus==="illiquid"?"warning":"neutral"),liquidityLabel+tickLabel+skewLabel+suspensionLabel);row.append(tickerCell,el("span","loser-change",number(candidate.changePercent,2)+"%"),volume,todayValue,average,liquidity,resultCell);if(market.losersV2Enabled)row.append(v2Cell);
   table.append(row);candidate._row=row;
  }
  section.append(table);
  if(market.losersV2Enabled){
   const journalStatus=market.journal?.status==="saved"?"Journal rows "+(market.journal.rowsUpserted??0)+" (baseline "+(market.journal.baselineRows??0)+")":market.journal?.status||"not configured";
   const watchlistItems=market.watchlist?.active||[];
   const v2Meta=section.querySelector(".loser-note");
   if(v2Meta)v2Meta.textContent=v2Meta.textContent+" · "+journalStatus+" · 10-session watchlist "+watchlistItems.length;
   if(watchlistItems.length){
    const watch=el("div","loser-watchlist");
    watch.append(el("h4","","10-session watchlist"));
    const watchTable=el("div","loser-watchlist-list");
    for(const item of watchlistItems){
     const line=el("div","loser-watchlist-row");
     line.append(el("strong","",item.ticker));
     line.append(el("span","",item.trigger_level===null?"Trigger pending":"Trigger "+number(item.trigger_level,market.market==="MY"?3:2)));
     line.append(el("span","",item.last_verdict==="triggered"?"Triggered":String(item.last_verdict||"watch_trigger_pending").replaceAll("_"," ")));
     line.append(el("small","", "Expires "+item.expires_date));
     if(item.trigger_text)line.title=item.trigger_text;
     watchTable.append(line);
    }
    watch.append(watchTable);section.append(watch);
   }
  }
  root.append(section);
 }
 const triggered=markets.flatMap(market=>(market.watchlist?.active||[])
  .filter(item=>item.last_verdict==="triggered")
  .map(item=>({...item,market:market.market})));
 const triggeredRoot=$("#losers-triggered");
 if(triggeredRoot){
  triggeredRoot.replaceChildren();
  triggeredRoot.hidden=triggered.length===0;
  if(triggered.length){
   triggeredRoot.append(el("h4","","Triggered since last visit"));
   for(const item of triggered){
    const line=el("div","loser-watchlist-row");
    line.append(el("strong","",item.ticker));
    line.append(el("span","",item.market==="MY"?"Bursa Malaysia":"United States"));
    line.append(el("span","status-chip warning","Triggered"));
    line.append(el("small","","Expires "+item.expires_date));
    if(item.trigger_text)line.title=item.trigger_text;
    triggeredRoot.append(line);
   }
  }
 }
}

export function renderLoserBasketPlan(data){
 const root=$("#losers-basket-result");if(!root)return;
 root.replaceChildren();
 const plan=data?.plan;
 if(!plan){root.textContent=data?.message||"Basket plan unavailable.";return}
 root.append(el("p","muted","As of "+data.asOfDate+" · FX as of "+(data.fxAsOf||"unavailable")+" · Eligible "+data.eligibleCount+"/"+data.selectedCount));
 const summary=el("p","loser-basket-summary",plan.namesSelected+" of the allowed names fit the shared cash, budget, weight, cluster and stop-risk limits.");
 root.append(summary);
 if(plan.allocations?.length){
  const list=el("div","loser-watchlist-list");
  for(const item of plan.allocations){
   const line=el("div","loser-watchlist-row");
   line.append(el("strong","",item.ticker));
   line.append(el("span","",number(item.quantity,0)+" shares"));
   line.append(el("span","",money(item.cashRequired,item.currency)));
   line.append(el("small","", "Stop risk "+money(item.stopRiskMyr,"MYR")+" · Weight "+number(item.projectedWeightPct,2)+"%"));
   list.append(line);
  }
  root.append(list);
 }
 if(plan.excluded?.length){
  const excluded=el("div","loser-watchlist-list");
  excluded.append(el("strong","","Not included"));
  for(const item of plan.excluded){
   excluded.append(el("p","muted",item.ticker+": "+(item.reasons||[]).join(" ")));
  }
  root.append(excluded);
 }
 for(const reason of [...(data.excludedForMissingEvidence||[]),...(plan.reasons||[])]){
  root.append(el("small","muted",reason));
 }
 if(plan.cashAfter){
  root.append(el("p","muted","Cash remaining: USD "+money(plan.cashAfter.USD,"USD")+" · MYR "+money(plan.cashAfter.MYR,"MYR")+
   (plan.aggregateStopExposureMyr===null?"":" · Aggregate stop exposure "+money(plan.aggregateStopExposureMyr,"MYR"))));
 }
}

export function renderLoserEvaluation(data){
 const root=$("#losers-evaluation-result");if(!root)return;
 root.replaceChildren();
 const buckets=data?.buckets||[];
 if(!buckets.length){root.textContent="No completed benchmark outcomes are available yet.";return}
 for(const bucket of buckets){
  const group=el("div","loser-evaluation-row");
  group.append(el("strong","",bucket.market+" · "+bucket.horizonDays+" sessions · "+bucket.verdict.replaceAll("_"," ")+" · "+String(bucket.dropCause||"unknown").replaceAll("_"," ")));
  if(bucket.status!=="ready"){
   group.append(el("small","muted","Insufficient sample · "+bucket.n+"/30 completed benchmark outcomes · no performance metrics shown"));
  }else{
   const pct=value=>value===null||value===undefined?"N/A":number(value,2)+"%";
   group.append(el("small","muted","n "+bucket.n+" · Mean excess "+pct(bucket.meanExcessPct)+" · Median "+pct(bucket.medianExcessPct)+" · Hit rate "+pct(bucket.hitRatePct)));
   group.append(el("small","muted","Mean MAE "+pct(bucket.meanMaePct)+" · MAE vs stop "+pct(bucket.meanMaeVsStopPct)+" · Stop-hit rate "+pct(bucket.stopHitRatePct)));
   group.append(el("small","muted","Provider-decliner baseline n "+bucket.baselineN+" · Mean excess "+pct(bucket.baselineMeanExcessPct)+" · Difference "+pct(bucket.excessVsBaselinePct)));
  }
  root.append(group);
 }
 root.append(el("small","muted",data.note||"Live journal evaluation only; no backtested edge is implied."));
}

export function showLoserFailure(cell,label,message){cell.replaceChildren(el("span","status-chip warning",label),el("small","loser-detail",message));cell.title=message}

export function renderOpportunityWallets(cash){
 const root=$("#opportunity-cash");root.replaceChildren();
 for(const currency of ["USD","MYR"]){const amount=Number(cash.wallets?.[currency]??0),card=el("article","cash-balance-card");card.append(el("span","",currency+" wallet"),el("strong","",money(amount,currency)));root.append(card)}
 const card=el("article","cash-balance-card");card.append(el("span","","Combined buying power (MYR)"),el("strong","",cash.combinedMyr===null?"Unverified":money(cash.combinedMyr,"MYR")));
 if(cash.usdMyrRate!==null)card.append(el("small","","USD/MYR "+number(cash.usdMyrRate,4)+" · "+cash.fxAsOf));else card.append(el("small","","Fresh FX quote unavailable; foreign wallet not included"));
 root.append(card);
}
