import { $, el, chip } from "./dom.js";
import { money, number, signedMoney } from "./format.js";
import { decisionChip, decisionNeedsAttention } from "./decision.js";

export function renderDashboard(data,{renderHoldings,renderAnalysis,loadPosition}){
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
