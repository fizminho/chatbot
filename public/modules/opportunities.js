import { $, el } from "./dom.js";
import { money, number } from "./format.js";
import { renderResearchArtifactInto } from "./research-artifact.js?v=20261208-ui12f";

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
  const selection=market.selection||{},processing=market.processing||{};
  const meta=el("p","muted","Fetched "+new Date(market.fetchedAt).toLocaleString("en-MY")+(market.asOf?" · Provider timestamp "+market.asOf:"")+" · Provider pool "+(processing.providerCandidates??selection.poolSize??market.candidates.length)+" · Eligible "+(processing.eligibleCandidates??selection.eligibleCount??"N/A")+" · Assessed "+(processing.assessedCandidates??"N/A")+" · Potential setups "+(processing.potentialSetups??market.candidates.length)+(processing.pendingCandidates?" · Pending "+processing.pendingCandidates:"")+(market.historyBudget?" · Yahoo history budget "+market.historyBudget.used+"/"+market.historyBudget.limit+(market.historyBudget.deferred?" · "+market.historyBudget.deferred+" deferred":""):"")+(market.analysisBudget?" · Last analysis budget "+money(market.analysisBudget,loserCurrency(market)):""));
  section.append(meta);if(market.losersV2Enabled)section.append(el("p","loser-note","Only confirmed V2 potential setups are displayed. Other provider decliners remain in the progressive research queue. The V2 verdict is a research classification, not an order instruction."));
  const status=el("p","muted",market.analysisAt?"Legacy v1 reference analysis · "+new Date(market.analysisAt).toLocaleString("en-MY"):"Legacy v1 reference analysis not run yet.");status.className="loser-market-status";section.append(status);
  const table=el("div","loser-table"+(market.losersV2Enabled?" loser-table-v2":""));
  const header=el("div","loser-row loser-row-head");for(const label of ["Potential setup","Change","Volume (shares)","Today value","20D avg value","Liquidity"])header.append(el("strong","",label));table.append(header);
  let visibleSetupCount=0;
  for(const candidate of market.candidates||[]){
   if(market.losersV2Enabled&&candidate.losersV2?.plan?.losersVerdict!=="candidate_stabilising")continue;
   visibleSetupCount++;
   const row=el("div","loser-row"),tickerCell=el("strong","","");
   tickerCell.textContent=candidate.ticker;tickerCell.title=candidate.name||candidate.ticker;
   const resultCell=el("span","loser-analysis");renderSavedLoserResult(resultCell,candidate.analysisResult,market);const v2Cell=el("span","loser-v2");if(market.losersV2Enabled)renderLoserV2Result(v2Cell,candidate.losersV2,market);
   const volume=el("span","loser-metric",candidate.volume===null?"N/A":number(candidate.volume,0));const todayValue=el("span","loser-metric",candidate.tradedValue===null?"N/A":money(candidate.tradedValue,loserCurrency(market),0));const average=el("span","loser-metric",candidate.avgDailyTradedValue20d===null||candidate.avgDailyTradedValue20d===undefined?"N/A":money(candidate.avgDailyTradedValue20d,loserCurrency(market),0));const liquidityLabel=candidate.liquidityStatus==="liquid"?"Pass":candidate.liquidityStatus==="illiquid"?"Low":"Insufficient data";const tickLabel=market.market==="MY"&&Number.isFinite(candidate.tickToPriceRatioPct)?" · tick "+number(candidate.tickToPriceRatioPct,2)+"%":"";const skewLabel=candidate.dataFreshnessStatus==="pass"&&Number.isFinite(candidate.dataSkewSessions)?" · skew "+candidate.dataSkewSessions+" session"+(candidate.dataSkewSessions===1?"":"s"):candidate.dataFreshnessStatus==="stale"?" · date mismatch":"";const suspensionLabel=market.market==="MY"?(candidate.suspensionStatus==="suspended"?" · suspended":candidate.suspensionStatus==="halted"?" · halted":candidate.suspensionStatus==="active_by_recent_volume"?" · volume proxy":candidate.suspensionStatus==="active"?" · active":""):"";const liquidity=el("span","status-chip "+(candidate.liquidityStatus==="liquid"?"positive":candidate.liquidityStatus==="illiquid"?"warning":"neutral"),liquidityLabel+tickLabel+skewLabel+suspensionLabel);row.append(tickerCell,el("span","loser-change",number(candidate.changePercent,2)+"%"),volume,todayValue,average,liquidity);
   table.append(row);candidate._row=row;
  }
  if(market.losersV2Enabled&&visibleSetupCount===0)table.append(el("p","empty-note","No potential setups have qualified yet. Remaining eligible decliners are processed progressively; existing thresholds remain unchanged."));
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


export function renderOpportunity(data){
 const root=$("#opportunity-result"),a=data.analysis,b=data.bracket,currency=data.currency,fmt=v=>v===null||v===undefined?"N/A":money(v,currency,currency==="MYR"&&v<1?3:2);
 renderResearchArtifactInto($("#opportunity-research-content"),data.researchArtifact);
 root.hidden=false;$("#opportunity-name").textContent=(data.name||data.ticker)+" · "+data.ticker;
 $("#opportunity-meta").textContent=data.yahooSymbol+" · "+data.assetType.toUpperCase()+" · "+data.currency+" · "+data.asOf+" · "+data.freshness.status+" market data · "+data.exchangeTimezone;
 $("#opportunity-verdict").textContent=a.verdict.replaceAll("_"," ");$("#opportunity-verdict").className="status-chip "+(a.verdict==="potential_setup"?"positive":a.verdict==="insufficient_data"||a.verdict==="hold_manage_existing"?"neutral":"warning");
 $("#opportunity-price").textContent="Hypothetical entry reference · "+fmt(data.latestClose);
 $("#opportunity-setup").textContent=a.setupStatus.replaceAll("_"," ");$("#opportunity-fit").textContent=a.portfolioFit.replaceAll("_"," ");
 $("#opportunity-setup-note").textContent=b.note+(data.freshness.status!=="fresh"?" Freshness is not confirmed, so the setup verdict is withheld.":"");
 const levels=$("#opportunity-levels");levels.replaceChildren();for(const [label,value] of [["Entry reference",data.latestClose],["Stop loss",b.stopLoss],["Take profit 1",b.takeProfit1],["Take profit 2",b.takeProfit2],["Reward / risk TP1",b.riskReward1],["Reward / risk TP2",b.riskReward2],["Risk per unit",b.stopLoss===null?null:data.latestClose-b.stopLoss]]){const row=el("div","level-row");row.append(el("span","",label),el("strong","",label.includes("risk TP")?number(value,2):fmt(value)));levels.append(row)}
 const chart=$("#opportunity-level-chart");chart.replaceChildren();if(b.stopLoss!==null&&b.takeProfit2!==null){const min=Math.min(b.stopLoss,data.latestClose),max=Math.max(b.takeProfit2,data.latestClose),span=max-min||1;const track=el("div","opportunity-track");chart.append(track);for(const [label,value] of [["SL",b.stopLoss],["Entry",data.latestClose],["TP1",b.takeProfit1],["TP2",b.takeProfit2]]){if(value===null)continue;const dot=el("span","opportunity-dot");dot.style.left=((value-min)/span*100)+"%";dot.setAttribute("aria-label",label+" "+fmt(value));chart.append(dot)}const key=el("div","opportunity-key-grid");for(const [label,value] of [["Stop loss",b.stopLoss],["Entry",data.latestClose],["Take profit 1",b.takeProfit1],["Take profit 2",b.takeProfit2]]){const cell=el("div","opportunity-key");cell.append(el("span","",label),el("strong","",fmt(value)));key.append(cell)}chart.append(key)}else chart.append(el("p","empty-note","Not enough daily history to draw TP/SL levels."));
 const indicators=$("#opportunity-indicators");indicators.replaceChildren();for(const [label,value] of [["RSI (14)",data.indicators.rsi14],["ATR (14)",data.indicators.atr14],["ATR %",data.indicators.atrPct],["Signal",data.indicators.signal.label]]){const cell=el("div","indicator-cell");cell.append(el("span","",label),el("strong","",value===null?"N/A":typeof value==="number"?number(value,2):value));indicators.append(cell)}
 const impact=$("#opportunity-impact");impact.replaceChildren();
 const feeText=data.feeEstimate?(fmt(data.feeEstimate.totalKnownFees)+" · "+data.feeEstimate.completeness+" estimate"):"N/A";
 const cashText=data.cash.complete?fmt(data.cash.available):"Native wallet only; combined total unverified";
 for(const [label,value] of [["Combined buying power (USD + MYR)",cashText],["Estimated purchase value + fees",fmt(a.estimatedSpend)],["Estimated Moomoo MY buy fees",feeText],["Cash remaining after hypothetical buy",fmt(a.cashAfter)],["Estimated quantity",number(a.estimatedQuantity,4)],["Potential loss at stop",fmt(a.potentialLoss)],["Potential gain at TP1",fmt(a.potentialGainTp1)],["Potential gain at TP2",fmt(a.potentialGainTp2)],["Projected position weight",a.projectedWeightPct===null?"N/A":number(a.projectedWeightPct,2)+"%"],["Projected average cost",fmt(a.projectedAverageCost)],["Configured lot size",a.lotSize===null?"Not configured":number(a.lotSize,4)],["Lot-size validity",a.lotSizeValid===null?"Unknown":a.lotSizeValid?"Valid":"Invalid quantity"]]){const row=el("div","review-row");row.append(el("span","",label),el("strong","",value));impact.append(row)}
 if(data.feeEstimate?.completeness==="partial")impact.append(el("p","form-warning","Fee estimate is partial because the USD/MYR rate needed for US stamp duty is unavailable. Do not treat the omitted fee as zero."));
 const exitPlan=data.proposedExitPlan;if(exitPlan){for(const [label,value] of [["TP1 status / sell quantity",exitPlan.configured?(exitPlan.tp1AlreadyFilled?"Marked filled":"Sell "+number(exitPlan.tp1Quantity,4)+" ("+number((exitPlan.tp1Fraction||0)*100,1)+"%)"):"Not configured"],["Remaining after TP1",exitPlan.configured?number(exitPlan.tp1Remaining,4):"N/A"],["TP2 sell after TP1 fills",exitPlan.configured?number(exitPlan.tp2QuantityAfterTp1,4):"N/A"],["SL sell quantity",exitPlan.slQuantity===null?"N/A":number(exitPlan.slQuantity,4)]]){const row=el("div","review-row");row.append(el("span","",label),el("strong","",value));impact.append(row)}}
 if(exitPlan.decision?.status==="sell_all_stop"){const stopRow=el("div","review-row");stopRow.append(el("span","","Protective stop review"),el("strong","","Stop reached on the latest fresh daily close"));impact.append(stopRow);const reason=el("p","",exitPlan.decision.reason);impact.append(reason)}
 if(data.existingManagement){const row=el("div","review-row");row.append(el("span","","Current holding advice"),el("strong","",data.existingManagement.title+" · "+data.existingManagement.action));impact.prepend(row)}
 const reasons=$("#opportunity-reasons");reasons.replaceChildren();for(const reason of a.reasons)reasons.append(el("li","",reason));if(data.freshness.status!=="fresh")reasons.append(el("li","","Market data is stale or undated. Do not treat this as a current entry reference."));if(!data.cash.valuationComplete)reasons.append(el("li","","Existing portfolio valuation is incomplete; concentration fit is not confirmed."));
 const accumulation=data.accumulation,panel=$("#accumulation-panel");panel.hidden=!accumulation;if(accumulation){$("#accumulation-title").textContent="Add more or protect?";$("#accumulation-verdict").textContent=accumulation.verdict.replaceAll("_"," ");$("#accumulation-verdict").className="status-chip "+(accumulation.verdict==="add_more"?"positive":accumulation.verdict==="reduce_risk"?"warning":"neutral");$("#accumulation-summary").textContent=accumulation.title+" This is a hypothetical decision aid, not an instruction to trade.";const metrics=$("#accumulation-metrics");metrics.replaceChildren();for(const [label,value] of [["Existing stop distance",accumulation.stopDistancePct===null?"N/A":number(accumulation.stopDistancePct,2)+"%"],["Projected total-position loss at unchanged stop",fmt(accumulation.projectedStopRisk)],["Current average cost",data.existingPosition?fmt(data.existingPosition.averageCost):"N/A"],["Average cost after hypothetical add",fmt(a.projectedAverageCost)]]){const row=el("div","review-row");row.append(el("span","",label),el("strong","",value));metrics.append(row)}const list=$("#accumulation-reasons");list.replaceChildren();for(const reason of accumulation.reasons)list.append(el("li","",reason));}
 $("#opportunity-disclaimer").textContent="Daily close as of "+data.asOf+" from Yahoo Finance ("+data.source+"). Fees and combined wallet buying power are indicative estimates. FX conversion is display-only and no wallet transfer, holding or order is created. Levels are formula-based educational references, not forecasts or order instructions.";
}
