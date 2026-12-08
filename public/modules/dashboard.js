import { $, el, chip } from "./dom.js";
import { money, number, signedMoney } from "./format.js";
import { decisionChip, decisionNeedsAttention } from "./decision.js";

export function renderDashboard(data,{renderHoldings,loadPosition}){
 const report=data.report,positions=report.positions||[],currencies=report.currencies||[];
 $("#updated-at").textContent="Updated "+new Date(data.generatedAt||report.generatedAt).toLocaleString("en-MY",{dateStyle:"medium",timeStyle:"short"});
 const freshness=report.freshness?.status||"unknown";
 const freshnessNode=$("#market-freshness");freshnessNode.textContent=freshness==="fresh"?"Market data fresh":freshness==="stale"?"Stale market data":"Freshness unknown";freshnessNode.className="freshness-pill "+freshness;
 if(data.fx?.combinedMyr!==null&&data.fx?.combinedMyr!==undefined){
  $("#combined-value").textContent=money(data.fx.combinedMyr,"MYR");
  $("#combined-note").textContent="Indicative only · USD/MYR "+number(data.fx.rate,4)+" · Yahoo daily close "+data.fx.asOf;
 }else{
  $("#combined-value").textContent="Unavailable";
  $("#combined-note").textContent="No combined figure is shown. Review the separate USD and MYR totals below.";
 }
 renderCurrencyCards(currencies);
 const open=positions.filter(p=>p.portfolio.quantity>0).length;
 const priced=report.completeness?.pricedPositions??0,unpriced=report.completeness?.unpricedPositions??positions.filter(p=>p.portfolio.marketPrice===null).length;
 const alerts=positions.filter(p=>!["monitor","cash_equivalent"].includes(p.management.status)).length;
 const stale=positions.filter(p=>p.assetType!=="mmf"&&(p.freshness.status==="stale"||p.freshness.status==="unknown")).length;
 $("#position-count").textContent=open+" open positions";
 const metrics=[
  ["Open positions",String(open),"Active holdings"],
  ["Priced positions",String(priced),unpriced?unpriced+" without a usable price":"All positions priced"],
  ["Need attention",String(alerts),alerts?"Review position statuses":"No active warning states"],
  ["Stale / undated",String(stale),stale?"Daily observations need review":"No stale/unknown equity prices"]
 ];
 const grid=$("#health-grid");grid.replaceChildren();
 for(const [label,value,note] of metrics){const card=el("article","metric-card");card.append(el("div","metric-label",label),el("div","metric-value",value),el("div","metric-note",note));grid.append(card)}
 renderAllocation(currencies,positions);
 renderAttention(positions,report.concentration||[],report.actionQueue||[],loadPosition);
 renderHoldings();
 renderAnalysis(report);
 void loadDecisionTriggers();
}

async function loadDecisionTriggers(){
 const root=$("#decision-trigger-content");
 if(!root)return;
 root.replaceChildren(el("p","empty-note","Loading review triggers…"));
 try{
  const response=await fetch("/api/decision-triggers",{headers:{Accept:"application/json"},cache:"no-store"});
  const data=await response.json();
  if(!response.ok||data.status!=="available")throw new Error(data.error||"Review triggers are unavailable.");
  root.replaceChildren();
  const unseen=data.triggeredSinceLastLook||[],active=data.active||[],recent=data.recent||[];
  const appendRows=(rows)=>{
   const list=el("div","decision-performance-list");
   for(const row of rows){
    const item=el("article","attention-item");
    const top=el("div","attention-top");
    top.append(el("strong","",row.ticker),chip(row.status));
    item.append(top,el("p","",row.condition));
    if(row.status==="unable_to_evaluate")item.append(el("p","muted","Market data is stale or missing. This warning has been retained, not cleared."));
    if(row.first_seen_at)item.append(el("small","muted","First observed "+new Date(row.first_seen_at).toLocaleString("en-MY",{dateStyle:"medium",timeStyle:"short"})));
    list.append(item);
   }
   return list;
  };
  const newSection=el("section","decision-section");
  newSection.append(el("h3","","Triggered since you last looked"));
  if(unseen.length)newSection.append(appendRows(unseen));
  else newSection.append(el("p","empty-note","No new review triggers since your last visit."));
  root.append(newSection);
  const alreadySeen=active.filter(row=>row.seen_at!==null);
  if(alreadySeen.length){const section=el("section","decision-section");section.append(el("h3","","Still active"));section.append(appendRows(alreadySeen));root.append(section)}
  if(recent.length){const details=el("details","decision-section"),summary=el("summary","","Recently resolved or expired");details.append(summary,appendRows(recent));root.append(details)}
  if(unseen.length)await fetch("/api/decision-triggers/ack",{method:"POST",headers:{Accept:"application/json"}}).catch(()=>null);
 }catch(error){
  root.replaceChildren(el("p","empty-note",error instanceof Error?error.message:"Review triggers could not be loaded."));
 }
}

function renderCurrencyCards(currencies){
 const grid=$("#currency-cards");grid.replaceChildren();
 for(const currency of currencies){
  const card=el("article","currency-card");
  card.append(el("div","currency-label",currency.currency+" PORTFOLIO"));
  card.append(el("div","currency-value",currency.totalValue===null?"Incomplete":money(currency.totalValue,currency.currency)));
  const pnl=el("div","currency-meta",currency.unrealizedPnl===null?"Unrealised P/L unavailable":"Unrealised P/L "+signedMoney(currency.unrealizedPnl,currency.currency));
  if(currency.unrealizedPnl!==null)pnl.classList.add(currency.unrealizedPnl>=0?"pnl-positive":"pnl-negative");
  card.append(pnl);
  card.append(el("div","currency-meta","Cost "+money(currency.costBasis,currency.currency)+" · Cash "+money(currency.cash,currency.currency)));
  card.append(el("div","currency-meta","Realised P/L (verified) "+signedMoney(currency.realizedPnlKnown,currency.currency)));
  grid.append(card);
 }
 if(!currencies.length)grid.append(el("div","empty-note","No currency balances yet. Add a position or record a cash movement to get started."));
}

function renderAllocation(currencies,positions){
 const root=$("#allocation-content");root.replaceChildren();
 for(const currency of currencies){
  const heading=el("div","allocation-head");heading.append(el("strong","",currency.currency+" allocation"),el("span","muted",currency.totalValue===null?"Incomplete":money(currency.totalValue,currency.currency)));root.append(heading);
  const members=positions.filter(p=>p.portfolio.currency===currency.currency&&p.portfolio.weightPct!==null).sort((a,b)=>b.portfolio.weightPct-a.portfolio.weightPct);
  for(const position of members.slice(0,6)){
   const row=el("div","allocation-row"),head=el("div","allocation-head");
   head.append(el("span","",position.portfolio.ticker),el("strong","",number(position.portfolio.weightPct,1)+"%"));
   const track=el("div","allocation-track"),fill=el("progress","allocation-progress");fill.max=100;fill.value=Math.max(0,Math.min(100,position.portfolio.weightPct));fill.setAttribute("role","progressbar");fill.setAttribute("aria-valuemin","0");fill.setAttribute("aria-valuemax","100");fill.setAttribute("aria-valuenow",String(Math.max(0,Math.min(100,position.portfolio.weightPct))));fill.setAttribute("aria-valuetext",position.portfolio.ticker+" is "+number(position.portfolio.weightPct,1)+" percent of "+currency.currency+" portfolio");fill.setAttribute("aria-label",position.portfolio.ticker+" allocation");track.append(fill);row.append(head,track);root.append(row);
  }
  if(currency.cashWeightPct!==null&&currency.cashWeightPct>0){
   const row=el("div","allocation-row"),head=el("div","allocation-head");head.append(el("span","","Cash"),el("strong","",number(currency.cashWeightPct,1)+"%"));const track=el("div","allocation-track"),fill=el("progress","allocation-progress");fill.max=100;fill.value=Math.max(0,Math.min(100,currency.cashWeightPct));fill.setAttribute("role","progressbar");fill.setAttribute("aria-valuemin","0");fill.setAttribute("aria-valuemax","100");fill.setAttribute("aria-valuenow",String(Math.max(0,Math.min(100,currency.cashWeightPct))));fill.setAttribute("aria-valuetext",currency.currency+" cash is "+number(currency.cashWeightPct,1)+" percent of portfolio");fill.setAttribute("aria-label",currency.currency+" cash allocation");track.append(fill);row.append(head,track);root.append(row);
  }
  if(!members.length&&currency.cash===0)root.append(el("p","allocation-empty","No priced positions in "+currency.currency+"."));
 }
 if(!currencies.length)root.append(el("p","allocation-empty","Allocation will appear when holdings are added."));
}

function renderAttention(positions,concentration,queue,loadPosition){
 const root=$("#attention-content");root.replaceChildren();
 const byTicker=new Map(positions.map(p=>[p.portfolio.ticker,p])),items=[],seen=new Set();
 for(const entry of queue||[]){const p=byTicker.get(entry.ticker);if(p&&!seen.has(entry.ticker)){seen.add(entry.ticker);items.push({p,action:entry.action,reasons:entry.reasons||[]})}}
 for(const p of positions){if(seen.has(p.portfolio.ticker))continue;if(!["monitor","cash_equivalent"].includes(p.management.status)||p.freshness.status==="stale"||p.freshness.status==="unknown"||concentration.some(item=>item.ticker===p.portfolio.ticker)||decisionNeedsAttention(p)){seen.add(p.portfolio.ticker);items.push({p,action:p.decisionV2?.action||null,reasons:[]})}}
 if(!items.length){root.append(el("p","empty-note","Nothing currently needs attention. This is based on the latest available daily data."));return}
 for(const {p,action,reasons} of items.slice(0,8)){
  const item=el("article","attention-item"),top=el("div","attention-top");
  top.append(el("strong","",p.portfolio.ticker),p.decisionV2?decisionChip(p.decisionV2):chip(p.management.status));
  item.append(top);
  const lines=reasons.length?reasons.slice(0,2):[p.management.title+" · "+p.management.action];
  for(const line of lines)item.append(el("p","",line));
  if(p.freshness.status!=="fresh"&&p.assetType!=="mmf")item.append(el("p","muted","Market data: "+p.freshness.status+(p.asOf?" · "+p.asOf:" · no dated close")));
  const open=el("button","attention-open","View position");open.type="button";open.addEventListener("click",()=>void loadPosition(p.portfolio.ticker));item.append(open);
  root.append(item);
 }
}


function pctText(value,digits=2){return value===null||value===undefined||!Number.isFinite(Number(value))?"N/A":number(value,digits)+"%"}
function renderPortfolioRiskV2(report){
 const root=$("#portfolio-risk-content");root.replaceChildren();
 const risk=report.portfolioRiskV2;
 if(!risk){root.append(el("p","empty-note","Portfolio risk analytics appear once the portfolio report includes them."));return}
 const head=el("div","risk-card-heading");
 head.append(el("h3","","Portfolio risk (historical)"),chip(risk.status==="ready"?"calculated":"incomplete"));
 root.append(head);
 root.append(el("p","risk-meta","Historical daily-return measures on the current weights. These describe past behaviour; they are not forecasts. Method: "+risk.methodology+", "+risk.observations+" observations."));
 if(risk.status!=="ready"){
  root.append(el("p","risk-meta","Status: "+risk.status.replaceAll("_"," ")+". Figures are withheld until the required history, valuation or FX is complete."));
  for(const note of risk.notes||[])root.append(el("p","risk-meta",note));
  return;
 }
 const metrics=[
  ["Volatility (annualised)",pctText(risk.portfolioVolatilityAnnualizedPct)],
  ["Historical VaR 95% (1-day)",pctText(risk.historicalVaR95OneDayPct)],
  ["Historical ES 95% (1-day)",pctText(risk.historicalES95OneDayPct)],
  ["Historical VaR 95% (10-day, √t)",pctText(risk.historicalVaR95TenDayPct)],
  ["Max drawdown",pctText(risk.maxDrawdownPct)],
  ["Current drawdown",pctText(risk.currentDrawdownPct)],
  ["Effective bets (value)",number(risk.effectiveBetsValueWeighted,2)],
  ["Effective bets (risk)",number(risk.effectiveBetsRiskWeighted,2)],
  ["USD share of NAV",pctText(risk.usdExposurePctNav)],
  ["USD/MYR +5% impact",pctText(risk.usdFxUp5PctNavImpact)],
  ["USD/MYR −5% impact",pctText(risk.usdFxDown5PctNavImpact)],
  ["Market −10% stress (beta)",pctText(risk.marketDown10PctStressNavImpact)]
 ];
 const grid=el("div","metric-grid");
 for(const [label,value] of metrics){const card=el("div","metric-card");card.append(el("div","metric-label",label),el("div","metric-value",value));grid.append(card)}
 root.append(grid);
 const clusters=(risk.clusters||[]).filter(c=>c.tickers&&c.tickers.length>1);
 if(clusters.length){
  root.append(el("p","risk-list-label","Correlated clusters (corr ≥ 0.7)"));
  for(const c of clusters){const row=el("div","concentration-row");row.append(el("span","",c.tickers.join(" + ")),el("span","status-chip "+(c.overStopExposureCap?"danger":"neutral"),pctText(c.stopExposurePctNav)+" stop exposure"));root.append(row)}
 }
 const contributors=(risk.positions||[]).filter(p=>p.shareOfPortfolioRiskPct!==null&&p.shareOfPortfolioRiskPct>35);
 if(contributors.length)root.append(el("p","risk-meta","Largest risk contributors above 35%: "+contributors.map(p=>p.ticker+" ("+pctText(p.shareOfPortfolioRiskPct,1)+")").join(", ")+"."));
 for(const note of risk.notes||[])root.append(el("p","risk-meta",note));
}

function renderAnalysis(report){
 const root=$("#risk-content");root.replaceChildren();
 const positions=report.positions||[];
 const riskRows=report.risk||[];
 for(const risk of riskRows){
  const card=el("article","risk-card"),heading=el("div","risk-card-heading");
  heading.append(el("h3","",risk.currency+" combined stop-risk scenario"));
  heading.append(chip(risk.incompleteTickers?.length?"incomplete":"calculated"));
  card.append(heading);
  const loss=risk.worstCaseLoss;
  card.append(el("div","risk-amount",loss===null?"Incomplete":money(loss,risk.currency)));
  card.append(el("div","risk-meta",loss===null?"A complete stop-risk amount cannot be calculated.":number(risk.worstCaseLossPct,2)+"% of "+money(risk.totalValue,risk.currency)+" portfolio value"));
  const breakdown=el("div","risk-breakdown");
  for(const [label,scenario,note] of [
   ["Confirmed stops",risk.confirmed,"Excludes limited-history / IPO provisional stops."],
   ["Provisional stops",risk.provisional,"Short-history reference levels only. Not confirmed risk controls."]
  ]){
   if(!scenario)continue;
   const row=el("div","risk-breakdown-row"),copy=el("div","");
   copy.append(el("strong","",label),el("small","",note));
   row.append(copy,el("strong","",scenario.worstCaseLoss===null?"Incomplete":money(scenario.worstCaseLoss,risk.currency)));
   if(scenario.worstCaseLossPct!==null)row.append(el("small","",number(scenario.worstCaseLossPct,2)+"% of native-currency portfolio value"));
   breakdown.append(row);
  }
  if(breakdown.childElementCount)card.append(breakdown);
  if(risk.provisionalTickers?.length)card.append(el("p","risk-meta","Provisional positions: "+risk.provisionalTickers.join(", ")+". Combined risk includes these reference levels; confirmed risk above does not."));
  const coverage=el("div","risk-coverage");
  coverage.append(el("strong","",risk.coveredPositions+" of "+risk.eligiblePositions+" covered"));
  coverage.append(el("span","",risk.eligiblePositions===0?"No open equity/ETF positions are eligible for stop-risk.":risk.incompleteTickers?.length?"Missing or invalid stop data excludes a complete estimate.":"All eligible positions have a usable stop level."));
  card.append(coverage);
  if(risk.incompleteTickers?.length){
   const missing=el("div","risk-ticker-list");missing.append(el("span","risk-list-label","Needs review"));
   for(const ticker of risk.incompleteTickers){const button=el("button","analysis-ticker-link",ticker+" · review");button.type="button";button.dataset.analysisTicker=ticker;missing.append(button)}
   card.append(missing);
  }
  const covered=positions.filter(p=>p.portfolio.currency===risk.currency&&p.assetType!=="mmf"&&p.portfolio.quantity>0&&!risk.incompleteTickers?.includes(p.portfolio.ticker)&&p.bracket.stopLoss!==null);
  if(covered.length){
   const details=el("details","risk-covered-details"),summary=el("summary","","Covered positions ("+covered.length+")");
   details.append(summary);
   for(const p of covered){const row=el("div","risk-covered-row");const label=el("span","",p.portfolio.ticker+" · stop "+money(p.bracket.stopLoss,risk.currency));const button=el("button","analysis-ticker-link","View");button.type="button";button.dataset.analysisTicker=p.portfolio.ticker;row.append(label,button);details.append(row)}
   card.append(details);
  }
  root.append(card);
 }
 if(!riskRows.length)root.append(el("p","empty-note","Stop-risk analysis will appear when the portfolio report contains currency totals."));
 const concentration=$("#concentration-content");concentration.replaceChildren();
 const concentrated=report.concentration||[];
 if(!concentrated.length){concentration.append(el("p","empty-note","No priced position currently exceeds the 25% review threshold. Unpriced positions and incomplete currency totals can limit this check."));}
 else for(const item of concentrated){
  const row=el("div","concentration-row"),button=el("button","analysis-ticker-link",item.ticker+" · "+item.currency);
  button.type="button";button.dataset.analysisTicker=item.ticker;
  row.append(button,el("span","status-chip warning",number(item.weightPct,2)+"% of "+item.currency+" portfolio"));concentration.append(row);
 }
 renderPortfolioRiskV2(report);
 renderDataQuality(report);
}
function renderDataQuality(report){
 const positions=report.positions||[],root=$("#quality-list"),summary=$("#quality-summary-grid");
 root.replaceChildren();summary.replaceChildren();
 const issuesByPosition=positions.map(p=>{
  const v=p.portfolio,issues=[];
  if(v.marketPrice===null)issues.push("No usable market price");
  if(p.assetType!=="mmf"&&p.freshness.status==="stale")issues.push("Daily price is stale");
  else if(p.assetType!=="mmf"&&p.freshness.status==="unknown")issues.push("Price observation is undated");
  if(p.source==="manual")issues.push("Manual fallback valuation, not a dated market observation");
  if(p.source==="unavailable")issues.push("Market-data provider did not return a usable observation");
  if(p.assetType!=="mmf"&&p.bracket.stopLoss===null)issues.push("Stop-loss cannot be calculated");
  if(p.assetType!=="mmf"&&!p.indicators)issues.push("Technical indicators unavailable");
  if(!v.realizedHistoryComplete)issues.push("Trade history does not reconcile to current quantity and average cost");
  return {position:p,issues};
 });
 const noPrice=issuesByPosition.filter(x=>x.position.portfolio.marketPrice===null).length;
 const stale=issuesByPosition.filter(x=>x.position.assetType!=="mmf"&&["stale","unknown"].includes(x.position.freshness.status)).length;
 const manual=issuesByPosition.filter(x=>x.position.source==="manual").length;
 const noBrackets=issuesByPosition.filter(x=>x.position.assetType!=="mmf"&&x.position.bracket.stopLoss===null).length;
 const incomplete=issuesByPosition.filter(x=>!x.position.portfolio.realizedHistoryComplete).length;
 for(const [label,value] of [["Unpriced",noPrice],["Stale / undated",stale],["Manual valuation",manual],["No stop level",noBrackets],["History incomplete",incomplete]]){
  const card=el("div","quality-metric");card.append(el("span","",label),el("strong","",String(value)));summary.append(card);
 }
 const flagged=issuesByPosition.filter(x=>x.issues.length);
 $("#quality-summary").textContent=flagged.length+" of "+positions.length+" positions flagged";
 if(!positions.length){root.append(el("p","empty-note","No positions to assess yet."));return}
 for(const item of issuesByPosition){
  const p=item.position,v=p.portfolio,row=el("article","quality-row"),heading=el("div","quality-heading");
  heading.append(el("strong","",""+v.ticker),el("span","muted",(p.name||v.ticker)+" · "+v.currency));
  heading.append(el("span","status-chip "+(item.issues.length?"warning":"positive"),item.issues.length?"Review":"No flags"));row.append(heading);
  row.append(el("p","quality-source","Source: "+(p.source||"unavailable")+" · Observation: "+(p.asOf||"no date")+" · Freshness: "+p.freshness.status));
  const details=el("ul","quality-issues");
  for(const issue of (item.issues.length?item.issues:["No current data-quality flags detected."]))details.append(el("li","",issue));
  row.append(details);
  const action=el("button","analysis-ticker-link","Open position details");action.type="button";action.dataset.analysisTicker=v.ticker;row.append(action);
  root.append(row);
 }
}
