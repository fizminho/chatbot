import { $, el, chip } from "./dom.js";
import { money, number, signedMoney } from "./format.js";

export function renderPositionLevels(data,portfolio){
 const root=$("#position-levels");root.replaceChildren();
 const levels=data.levels||{},latest=levels.latestClose,items=[
  ["Latest close",levels.latestClose],["Average cost",levels.averageCost],
  ["Effective stop-loss",levels.stopLoss],["Technical stop",levels.technicalStop],
  ["Trailing stop",levels.trailingStop],["Gain-lock floor",levels.gainLockFloor],
  ["Take profit 1",levels.takeProfit1],["Take profit 2",levels.takeProfit2],
  ["Support",levels.support],["Resistance",levels.resistance]
 ];
 for(const [label,value] of items){
  const row=el("div","level-row"),detail=el("div","level-value-group");
  detail.append(el("strong","",value===null||value===undefined?"N/A":money(value,data.currency,data.currency==="MYR"&&value<1?3:2)));
  if(latest>0&&value!==null&&value!==undefined&&label!=="Latest close")detail.append(el("small","",((value/latest-1)>0?"+":"")+number((value/latest-1)*100,2)+"% from latest close"));
  row.append(el("span","",label),detail);root.append(row);
 }
 const guidance=el("div","target-method-guidance");
 const tp1Method=data.levels?.takeProfit1Method;
 const tp2Method=data.levels?.takeProfit2Method;
 const reference=value=>value===null||value===undefined?"the observed level":money(value,data.currency,data.currency==="MYR"&&value<1?3:2);
 const describeTarget=(method,referenceValue,which)=>{
  if(method==="structure")return which+" uses confirmed chart structure near "+reference(referenceValue)+", with an ATR cushion.";
  if(method==="measured_move")return which+" uses a measured-move projection from a confirmed breakout.";
  if(method==="volatility_projection")return which+" uses a lower-confidence ATR volatility projection because no clean structural target was available.";
  if(method==="no_clean_target")return "No clean structural "+which+" cleared the minimum reward/risk distance; the target is withheld.";
  if(method==="technical_resistance")return "TP1 is capped by observed technical resistance at "+reference(referenceValue)+".";
  if(method==="risk_multiple_capped_by_52_week_high")return "TP2 uses the risk-multiple objective capped by the available 52-week high at "+reference(referenceValue)+".";
  return which+" uses the legacy risk-multiple fallback because a mature structural level was unavailable.";
 };
 const tp1=describeTarget(tp1Method,data.levels?.takeProfit1Reference,"TP1");
 const tp2=describeTarget(tp2Method,data.levels?.takeProfit2Reference,"TP2");
 guidance.append(el("strong","","How targets are calculated"),el("p","",tp1),el("p","",tp2));
 if(data.levels?.analysisMode!=="standard"){
  const bars=Math.max(0,Math.min(20,Number(data.levels?.barsAvailable)||0));
  const progress=el("div","maturity-progress"),labels=el("div","maturity-progress-label");
  labels.append(el("strong","",bars+"/20 sessions"),el("span","",data.levels?.confidence+" confidence"));
  const track=el("div","maturity-progress-track");track.setAttribute("role","progressbar");track.setAttribute("aria-label","Daily sessions toward standard technical lookback");track.setAttribute("aria-valuemin","0");track.setAttribute("aria-valuemax","20");track.setAttribute("aria-valuenow",String(bars));
  const fill=el("div","maturity-progress-fill");fill.style.width=Math.round(bars/20*100)+"%";track.append(fill);progress.append(labels,track,el("small","","Standard 20-session indicators unlock at 20 bars; mature-history classification begins at 60."));
  guidance.append(progress);
 }
 root.append(guidance);
 renderExitPlan(root,data,portfolio);
}
function renderExitPlan(root,data,portfolio){
 const currency=data.currency,qty=Number(portfolio?.quantity),averageCost=Number(portfolio?.averageCost),levels=data.levels||{},plan=data.exitPlan||null;
 const section=el("section","exit-plan"),heading=el("div","exit-plan-heading");
 const configured=!!plan?.configured,alreadyFilled=plan?.tp1AlreadyFilled===true;
 const fraction=Number(plan?.tp1Fraction),allocation=configured&&Number.isFinite(fraction)?number(fraction*100,0)+"% at TP1 · balance at TP2":"Calculated from available technical evidence";
 heading.append(el("strong","","Automatic quantity-aware exit plan"),el("span","",allocation));
 section.append(heading);
 if(!Number.isFinite(qty)||qty<=0||!Number.isFinite(averageCost)||averageCost<=0){
  section.append(el("p","empty-note","Exit quantities are unavailable because holding quantity or average cost is incomplete."));
  root.append(section);return;
 }
 if(!configured){
  section.append(el("p","empty-note",plan?.decision?.reason||"Automatic exit sizing is unavailable because the instrument lot or fractional-share increment is not safely known."));
  root.append(section);return;
 }
 const tp1Qty=alreadyFilled?0:Number(plan.tp1Quantity??0),tp1Remaining=Number(plan.tp1Remaining??qty),tp2Qty=Number(plan.tp2QuantityAfterTp1??tp1Remaining),slQty=Number(plan.slQuantity??qty);
 const fmtQty=value=>number(value,4)+" units";
 const fmtPrice=value=>value===null||value===undefined?"N/A":money(value,currency,currency==="MYR"&&value<1?3:2);
 const scenario=(title,price,sellQty,note)=>{
  const card=el("article","exit-plan-row"),top=el("div","exit-plan-row-top");
  top.append(el("strong","",title),el("span","",fmtQty(sellQty)+" to sell"));
  card.append(top);
  if(price===null||price===undefined||!Number.isFinite(Number(price))){
   card.append(el("p","","Target price unavailable. No proceeds or P/L estimate can be calculated."));
   return card;
  }
  const proceeds=sellQty*price,pnl=sellQty*(price-averageCost),after=Math.max(0,qty-sellQty);
  const metrics=el("div","exit-plan-metrics");
  for(const [label,value] of [["Target price",fmtPrice(price)],["Gross proceeds",money(proceeds,currency)],["Gross P/L",signedMoney(pnl,currency)],["Remaining",fmtQty(after)]]){
   const cell=el("div","exit-plan-metric");cell.append(el("span","",label),el("strong","",value));if(label==="Gross P/L")cell.classList.add(pnl>=0?"pnl-positive":"pnl-negative");metrics.append(cell);
  }
  card.append(metrics,el("small","exit-plan-note",note+" P/L is measured against average cost; fees, taxes and slippage are excluded."));
  return card;
 };
 if(alreadyFilled)section.append(el("p","exit-plan-combined","A recorded sell transaction since the latest buy indicates the first partial exit has already been taken. TP1 will not be recommended again."));
 else section.append(scenario("TP1 · automatic partial sale",levels.takeProfit1,tp1Qty,"Sell "+number(fraction*100,0)+"% based on current confidence, maturity, volatility and reward/risk, rounded to the known lot size."));
 section.append(scenario("TP2 · sell the remaining position",levels.takeProfit2,tp2Qty,"Assumes TP1 has been recorded as sold. If TP2 triggers first, the full current holding is the exit quantity."));
 const bothValid=Number.isFinite(levels.takeProfit1)&&Number.isFinite(levels.takeProfit2);
 if(bothValid&&!alreadyFilled){
  const combined=tp1Qty*(levels.takeProfit1-averageCost)+tp2Qty*(levels.takeProfit2-averageCost);
  section.append(el("p","exit-plan-combined","If both targets execute in sequence: estimated combined gross P/L "+signedMoney(combined,currency)+"."));
 }
 section.append(scenario("Stop-loss · before TP1",levels.stopLoss,slQty,"If the stop triggers before a partial sale, sell the full current holding."));
 section.append(scenario("Stop-loss · after TP1",levels.stopLoss,alreadyFilled?qty:tp1Remaining,"If a partial sale has already been recorded, sell only the current remaining position."));
 section.append(el("p","exit-plan-disclaimer","Automatically calculated on analysis refresh. Planning estimates only. Touching a target does not record a sale or place an order. Record actual trades separately. Fees, taxes, slippage and broker execution rules are excluded."));
 if(Array.isArray(plan.notes))for(const note of plan.notes)section.append(el("p","exit-plan-note",note));
 if(levels.analysisMode!=="standard")section.append(el("p","exit-plan-warning","Provisional plan: this position has limited price history. Its TP/SL levels are lower-confidence references, not confirmed risk controls."));
 root.append(section);
}

export function renderIndicators(data){
 const root=$("#position-indicators");root.replaceChildren();const i=data.indicators||{};
 const items=[["RSI 14",i.rsi14],["ATR 14",i.atr14],["ATR %",i.atrPct],["Signal",i.signal?.label||"Insufficient data"]];
 for(const [label,value] of items){const cell=el("div","indicator-cell");cell.append(el("span","",label),el("strong","",value===null||value===undefined?"N/A":typeof value==="number"?number(value,2):String(value)));root.append(cell)}
}

const provenanceLabels={
 available:["Available","positive"],
 stale:["Stale","warning"],
 missing:["Missing","neutral"],
 estimated:["Estimated","warning"],
 partial:["Partial","warning"],
 fetch_failed:["Fetch failed","danger"],
 fallback:["Fallback","warning"],
 not_supported:["Not supported","neutral"]
};
function displayedProvenance(data,item){
 const provenance=item.provenance||{};
 const sourceLabel=provenance.source||"Source unavailable";
 const dateLabel=provenance.observedAt?"Observation "+provenance.observedAt:"Observation date unavailable";
 const state=provenance.state||(
  data.assetType==="mmf"?"not_supported":
  data.freshness?.status==="stale"||item.level==="stale"?"stale":
  data.source==="cache"?"fallback":
  data.source==="manual"?"partial":
  item.level==="missing"?"missing":
  data.source==="yahoo"&&data.asOf?"available":"missing"
 );
 const detail=provenance.detail||(
  state==="available"?"Inputs are based on the dated Yahoo Finance market series.":
  state==="stale"?"The dated observation is outside the freshness threshold. Refresh before relying on this assessment.":
  state==="fallback"?"Cached market data is being used instead of a live Yahoo Finance response.":
  state==="partial"?"Only part of the required evidence is available. A manual price or provisional inputs do not replace dated candles.":
  state==="missing"?"Required evidence is not available. This is a data gap, not negative market evidence.":
  state==="not_supported"?"Technical evidence is not applicable to this money-market fund.":
  state==="fetch_failed"?"Market-data retrieval failed and no usable fallback is available.":
  "The assessment uses estimated inputs rather than a fully measured market observation."
 );
 return {state,sourceLabel,dateLabel,detail};
}

export function renderEvidenceImprovement(data){
 const root=$("#evidence-improvement");if(!root)return;root.replaceChildren();
 const evidence=data.evidence;
 if(!evidence||!Array.isArray(evidence.dimensions)){root.append(el("p","empty-note","Evidence breakdown is unavailable for this review."));return}
 const head=el("div","evidence-plan-summary"),score=el("strong","evidence-plan-score",String(evidence.score)+"/100"),confidence=el("span","status-chip "+(evidence.confidence==="high"?"positive":evidence.confidence==="moderate"?"warning":"danger"),String(evidence.confidence||"low").toUpperCase());
 head.append(score,confidence,el("span","muted","Evidence quality, not probability of profit"));root.append(head);
 const list=el("div","evidence-dimension-list");
 for(const item of evidence.dimensions){
  const row=el("article","evidence-dimension"),top=el("div","evidence-dimension-top");
  const provenance=displayedProvenance(data,item),[provenanceLabel,provenanceTone]=provenanceLabels[provenance.state]||provenanceLabels.missing;
  top.append(el("strong","",item.label),el("span","evidence-points",item.status==="pending"?"Pending data":item.points+"/"+item.maxPoints));
  top.append(el("span","status-chip "+provenanceTone,provenanceLabel));
  if(item.status==="provisional")top.append(el("span","status-chip warning","Provisional"));
  else if(item.status==="adverse")top.append(el("span","status-chip danger","Adverse"));
  else if(item.status==="pending")top.append(el("span","status-chip neutral","Unassessed"));
  const track=el("div","evidence-meter"),fill=el("span","evidence-meter-fill");
  fill.style.width=Math.max(0,Math.min(100,item.maxPoints>0?item.points/item.maxPoints*100:0))+"%";
  track.append(fill);
  const metadata=el("p","evidence-dimension-detail",provenance.sourceLabel+" · "+provenance.dateLabel);
  const explanation=el("p","evidence-dimension-detail",provenance.detail);
  row.append(top,track,el("p","evidence-dimension-detail",item.detail),metadata,explanation);
  list.append(row);
 }
 root.append(list);

 // Keep evidence quality, market direction and exit readiness as separate judgements.
 const trend=data.indicators?.adaptive?.trend;
 const management=data.management||{};
 const levels=data.levels||{};
 const marketLabel=trend?.label||"Unassessed";
 const marketTone=/positive|bullish/i.test(marketLabel)?"positive":/negative|bearish/i.test(marketLabel)?"danger":"warning";
 const marketDetail=trend?.agreementDetail||"Directional agreement is not available for this review.";
 const recoverySnapshot=trend?.recovery;
 const recoveryText=recoverySnapshot
  ? (recoverySnapshot.status==="improving"?"Early recovery evidence":recoverySnapshot.status==="not_improving"?"No recovery confirmation":"Insufficient recovery data")+" · "+recoverySnapshot.improvingCount+"/"+recoverySnapshot.availableCount+" checks improving"
  : "Recovery checks are unavailable.";
 const exitStates={
  stop_breached:["Stop reference reached or breached","danger"],
  stop_watch:["Near reference stop","warning"],
  tp1_reached:["TP1 reached","positive"],
  tp2_reached:["TP2 reached","positive"],
  protect_gains:["Protect existing gains","positive"],
  review_risk:["Review risk","warning"],
  monitor:["Monitoring · no exit threshold reached","neutral"],
  limited_history:["Provisional exit plan","warning"],
  ipo_early_stage:["Insufficient listing history","warning"],
  insufficient_data:["Exit assessment unavailable","danger"]
 };
 const [exitLabel,exitTone]=exitStates[management.status]||["Exit status unassessed","neutral"];
 const bracketReady=[levels.stopLoss,levels.takeProfit1,levels.takeProfit2].every(value=>value!==null&&value!==undefined&&Number.isFinite(Number(value))&&Number(value)>0);
 const lenses=el("div","assessment-lens-grid");
 const lens=(title,label,tone,detail)=>{
  const card=el("article","assessment-lens");
  const top=el("div","assessment-lens-top");
  top.append(el("strong","",title),el("span","status-chip "+tone,label));
  card.append(top,el("p","assessment-lens-detail",detail));
  return card;
 };
 lenses.append(
  lens("1 · Evidence quality",String(evidence.score)+"/100 · "+String(evidence.confidence||"low").toUpperCase(),"neutral","Completeness, freshness and reliability of inputs. This score is not a profit probability."),
  lens("2 · Market condition",marketLabel,marketTone,marketDetail+" "+recoveryText),
  lens("3 · Exit readiness",exitLabel,exitTone,(management.action||"No management guidance is available.")+" "+(bracketReady?"Stop, TP1 and TP2 references are present.":"One or more stop/target references are unavailable.")+" Status uses the latest daily close.")
 );
 root.append(lenses);

 const trendRules=trend?.rules||data.indicators?.signal?.rules;
 if(trend){
  const diagnostics=el("div","evidence-next-steps");
  diagnostics.append(el("strong","","Trend direction and rule agreement"));
  const agreementLabel=String(trend.ruleAgreement||"unavailable");
  const maturityLabel=trend.status==="provisional"?"Provisional":trend.status==="standard"?"Standard":"Unassessed";
  diagnostics.append(el("p","evidence-dimension-detail",(trend.label||"Pending")+" · "+agreementLabel.charAt(0).toUpperCase()+agreementLabel.slice(1)+" directional agreement · "+maturityLabel));
  if(trend.agreementDetail)diagnostics.append(el("p","evidence-dimension-detail",trend.agreementDetail));
  const recovery=trend.recovery;
  if(recovery){
   diagnostics.append(el("strong","","Recovery evidence"));
   const label=recovery.status==="improving"?"Early recovery evidence":recovery.status==="not_improving"?"No recovery confirmation":"Insufficient recovery data";
   diagnostics.append(el("p","evidence-dimension-detail",label+" · "+recovery.improvingCount+"/"+recovery.availableCount+" available checks improving"));
   for(const [name,value] of [["RSI improving",recovery.rsiImproving],["Price above anchored VWAP",recovery.vwapReclaimed],["Higher swing low",recovery.higherSwingLow]]){
    const row=el("div","evidence-dimension-top");row.append(el("span","",name),chip(value===null?"unavailable":value?"positive":"negative"));diagnostics.append(row);
   }
  }
  root.append(diagnostics);
 }
 if(Array.isArray(trendRules)&&trendRules.length){
  const rules=el("div","evidence-next-steps");rules.append(el("strong","","Trend rule breakdown"));
  for(const rule of trendRules){const row=el("div","evidence-dimension-top");row.append(el("span","",rule.label+" · "+rule.observation),chip(rule.direction));rules.append(row,el("p","evidence-dimension-detail","Rule: "+rule.threshold))}
  root.append(rules);
 }
 const actions=Array.isArray(evidence.nextEvidence)?evidence.nextEvidence:[];
 const actionBox=el("div","evidence-next-steps");
 actionBox.append(el("strong","","What would improve the evidence"));
 if(actions.length){const ul=el("ul","");for(const action of actions)ul.append(el("li","",action));actionBox.append(ul)}
 else actionBox.append(el("p","muted","No additional evidence gaps are currently identified by the scoring rules."));
 root.append(actionBox);
 if(Array.isArray(evidence.limitations)&&evidence.limitations.length){
  const limits=el("div","evidence-limitations");limits.append(el("strong","","Current limitations"));
  const ul=el("ul","");for(const item of evidence.limitations)ul.append(el("li","",item));limits.append(ul);root.append(limits);
 }
 root.append(el("p","muted evidence-guardrail","A higher score must come from better or more complete evidence. Adverse trend or high volatility remain genuine risks and cannot be edited away."));
}

export function renderPositionHistory(data){
 const root=$("#position-history");root.replaceChildren();const history=(data.history||[]).slice(-5).reverse();
 if(!history.length){root.append(el("p","empty-note","No dated monitoring snapshots have been recorded for this position yet."));return}
 root.append(el("p","muted","Last five dated reviews · evidence score measures data quality, not probability of profit."));
 for(const item of history){const row=el("div","history-row"),top=el("div","history-row-top");top.append(el("strong","",item.as_of_date),chip(item.status));if(item.evidence_confidence){const confidence=el("span","evidence-history-confidence",String(item.evidence_score??"N/A")+"/100 · "+item.evidence_confidence.toUpperCase());confidence.setAttribute("aria-label","Evidence confidence "+item.evidence_confidence+", score "+(item.evidence_score??"not available")+" out of 100, not a probability of profit");top.append(confidence)}else top.append(el("span","muted","Evidence not recorded"));
  const details=el("span","", "Close "+(item.close_price===null?"N/A":money(item.close_price,data.currency))+" · Stop "+(item.stop_loss===null?"N/A":money(item.stop_loss,data.currency))+" · TP1 "+(item.take_profit1===null?"N/A":money(item.take_profit1,data.currency))+" · TP2 "+(item.take_profit2===null?"N/A":money(item.take_profit2,data.currency)));row.append(top,details);root.append(row)}
}

export function renderResearchArtifact(artifact){
 const root=$("#position-research-content");
 if(!root)return;
 root.replaceChildren();
 if(!artifact){root.append(el("p","empty-note","A structured research record is unavailable because a deterministic decision snapshot could not be assembled."));return}
 const section=(title)=>{const node=el("section","research-artifact-section");node.append(el("h3","",title));root.append(node);return node};
 const thesis=section("Thesis");
 thesis.append(el("p","",artifact.thesis?.reason||"No thesis context is available."));
 const evidenceList=(title,items,emptyText)=>{
  const node=section(title);
  if(!Array.isArray(items)||!items.length){node.append(el("p","empty-note",emptyText));return}
  const list=el("div","research-artifact-evidence");
  for(const item of items){
   const row=el("article","research-artifact-item"),top=el("div","research-artifact-item-top");
   top.append(el("strong","",item.key||"Evidence"),el("span","muted",item.contribution===null||item.contribution===undefined?"":number(item.contribution,3)));
   row.append(top,el("p","",item.text||""));
   row.append(el("small","muted",(item.source||"Source unavailable")+(item.asOf?" · "+item.asOf:" · undated")));
   list.append(row);
  }
  node.append(list);
 };
 evidenceList("Supporting evidence",artifact.supportingEvidence,"No supporting driver is currently available from the deterministic decision.");
 evidenceList("Counter-evidence and risks",artifact.counterEvidence,"No counter-evidence item was recorded. This does not prove the absence of risk.");
 const invalidation=section("Invalidation");
 const level=artifact.invalidation?.level;
 invalidation.append(el("p","",level===null||level===undefined
  ? "No numeric invalidation level can be determined from the available evidence."
  : "Invalidation reference: "+money(level,artifact.currency,artifact.currency==="MYR"&&level<1?3:2)));
 invalidation.append(el("p","muted",artifact.invalidation?.basis||"Invalidation basis unavailable."));
 const next=section("Next action and review trigger");
 next.append(el("div","research-artifact-action",artifact.nextAction?.label||artifact.nextAction?.action||"Unavailable"));
 next.append(el("p","", "Next review: "+(artifact.nextAction?.reviewAt||"not specified")));
 for(const trigger of artifact.nextAction?.triggers||[]){
  next.append(el("p","research-artifact-trigger",trigger.condition+(trigger.level===null||trigger.level===undefined?"":" · "+money(trigger.level,artifact.currency,artifact.currency==="MYR"&&trigger.level<1?3:2))));
 }
 const changed=section("What changed");
 changed.append(el("p","",artifact.whatChanged?.summary||"No journal comparison is available."));
 const changeLists=[
  ["Gates added",artifact.whatChanged?.addedGates||[]],
  ["Gates cleared",artifact.whatChanged?.removedGates||[]],
  ["Evidence drivers added",artifact.whatChanged?.addedDrivers||[]],
  ["Evidence drivers removed",artifact.whatChanged?.removedDrivers||[]],
 ];
 for(const [label,values] of changeLists)if(values.length)changed.append(el("p","muted",label+": "+values.join(", ")));
 const quality=section("Data quality and provenance");
 quality.append(el("p","",artifact.dataQuality?.source||"Source unavailable"));
 quality.append(el("p","muted","As of "+(artifact.dataQuality?.asOf||"unknown")+" · freshness "+(artifact.dataQuality?.freshness||"unknown")));
 quality.append(el("p","muted","Evidence quality "+number(artifact.dataQuality?.evidenceScore,0)+"/100 · "+(artifact.dataQuality?.evidenceConfidence||"unknown")+" confidence. This is not a probability of profit."));
 for(const flag of artifact.dataQuality?.flags||[])quality.append(el("p","research-artifact-flag","Flag: "+flag));
 for(const limitation of artifact.dataQuality?.limitations||[])quality.append(el("p","research-artifact-limitation",limitation));
}
