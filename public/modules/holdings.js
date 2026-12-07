import { $, el, chip } from "./dom.js";
import { money, number, signedMoney } from "./format.js";
import { decisionChip } from "./decision.js";

export function renderHoldingsView(data,{needsAttention,sortHoldings,saveHoldingPrefs}){
 if(!data)return;
 const positions=data.report.positions||[],search=($("#holding-search").value||"").trim().toLowerCase(),currency=$("#currency-filter").value,status=$("#holding-status").value;
 const statusMatch=p=>status==="all"||(status==="attention"&&needsAttention(p))||(status==="stale"&&(["stale","unknown"].includes(p.freshness.status)||p.portfolio.marketValue===null))||(status==="active"&&Number(p.portfolio.quantity)>0)||(status==="draft"&&!(Number(p.portfolio.quantity)>0));
 const filtered=sortHoldings(positions.filter(p=>(currency==="all"||p.portfolio.currency===currency)&&statusMatch(p)&&(!search||p.portfolio.ticker.toLowerCase().includes(search)||String(p.name||"").toLowerCase().includes(search))),$("#holding-sort").value);
 $("#holdings-count").textContent="Showing "+filtered.length+" of "+positions.length+" position"+(positions.length===1?"":"s")+". Sorting and filters change the view only, never your values.";
 saveHoldingPrefs();
 const root=$("#holdings-list");root.replaceChildren();
 if(!filtered.length){root.append(el("div","state-card","No matching positions. Try clearing the search or filters."));return}
 for(const p of filtered){
  const v=p.portfolio,b=p.bracket,a=p.management;
  const card=el("article","holding-card"+(Number(v.quantity)>0?"":" holding-draft"));if(!(Number(v.quantity)>0))card.setAttribute("aria-label",v.ticker+" draft position, zero quantity");
  const main=el("div","holding-main"),title=el("div","holding-title");
  title.append(el("strong","",v.ticker),el("small","",p.name||""),el("small","",p.assetType.toUpperCase()+" · "+v.currency+" · "+number(v.quantity,4)+" units"));
  const value=el("div","holding-value",v.marketValue===null?"Unpriced":money(v.marketValue,v.currency));
  const pnl=el("div","holding-pnl",signedMoney(v.unrealizedPnl,v.currency)+(v.unrealizedReturnPct===null?"":" · "+(v.unrealizedReturnPct>0?"+":"")+number(v.unrealizedReturnPct,2)+"%"));
  if(v.unrealizedPnl!==null)pnl.classList.add(v.unrealizedPnl>=0?"pnl-positive":"pnl-negative");
  const valueWrap=el("div","");valueWrap.append(value,pnl);main.append(title,valueWrap);card.append(main);
  const meta=el("div","holding-meta");if(a.status!=="monitor"||!p.decisionV2)meta.append(chip(a.status));meta.append(p.decisionV2?decisionChip(p.decisionV2):el("span","status-chip neutral",a.actionLabel||"Review"),chip(p.freshness.status));meta.append(el("span","muted",(p.source||"unavailable")+" · "+(p.asOf||"undated")));if(p.bracket.analysisMode!=="standard"){meta.append(el("span","muted",p.bracket.barsAvailable+" bars · "+p.bracket.confidence+" confidence · "+p.bracket.maturityStage.replaceAll("_"," ")));meta.append(el("span","muted","Recovery: "+(a.recoveryStatus||"unavailable").replaceAll("_"," ")+" · "+(a.recoverySignals?.length||0)+"/4 checks"));}card.append(meta);if(p.decisionV2&&Number(v.quantity)>0){const d=p.decisionV2,inv=d.invalidation?.level;card.append(el("p","holding-decision-line",(d.score===null?"Evidence score N/A":"Evidence score "+number(d.score,3))+" · "+String(d.regime||"UNKNOWN").replaceAll("_"," ").toLowerCase()+(inv===null||inv===undefined?"":" · invalidation "+money(inv,v.currency,v.currency==="MYR"&&inv<1?3:2))+(d.transition&&d.transition!=="unchanged"?" · "+d.transition.replaceAll("_"," "):"")))}
  if(p.bracket.analysisMode!=="standard"){
   const progress=el("div","maturity-progress"),labels=el("div","maturity-progress-label");
   const bars=Math.max(0,Math.min(20,Number(p.bracket.barsAvailable)||0)),pct=Math.round(bars/20*100);
   labels.append(el("strong","",bars+"/20 sessions"),el("span","",bars>=20?"Standard lookback available":"Building IPO chart history"));
   const track=el("div","maturity-progress-track");track.setAttribute("role","progressbar");track.setAttribute("aria-label","Daily sessions toward standard technical lookback");track.setAttribute("aria-valuemin","0");track.setAttribute("aria-valuemax","20");track.setAttribute("aria-valuenow",String(bars));
   const fill=el("div","maturity-progress-fill");fill.style.width=pct+"%";track.append(fill);progress.append(labels,track);
   progress.append(el("small","",bars>=20?"Standard 20-session indicators are available. Mature-history classification begins at 60 sessions.":"Collecting "+(20-bars)+" more valid daily sessions before standard 20-session indicators are available."));
   card.append(progress);
  }
  const levels=el("div","holding-levels");
  for(const [label,amount] of [["Stop",b.stopLoss],["TP1",b.takeProfit1],["TP2",b.takeProfit2]]){const cell=el("div","level-cell");cell.append(el("span","",label),el("strong","",amount===null?"N/A":money(amount,v.currency, v.currency==="MYR"&&amount<1?3:2)));levels.append(cell)}
  card.append(levels);const actions=el("div","holding-actions");
  const open=el("button","holding-open","Chart & analysis");open.type="button";open.dataset.position=v.ticker;actions.append(open);
  if(p.assetType==="mmf"){const nav=el("button","holding-action","Update NAV");nav.type="button";nav.dataset.action="nav";nav.dataset.ticker=v.ticker;actions.append(nav);if(p.sellable!==false){const sell=el("button","holding-action","Sell / Redeem");sell.type="button";sell.dataset.action="trade";sell.dataset.ticker=v.ticker;sell.dataset.side="sell";actions.append(sell)}else{actions.append(el("span","status-chip warning","Non-sellable · NAV tracking only"))}}
  else{for(const side of ["Buy","Sell"]){const trade=el("button","holding-action",side);trade.type="button";trade.dataset.action="trade";trade.dataset.ticker=v.ticker;actions.append(trade)}}
  if(p.assetType!=="mmf"&&Number(v.quantity)>0){const ai=el("button","holding-action holding-ai-quick","AI review");ai.type="button";ai.dataset.aiAnalyse=v.ticker;actions.append(ai)}
  const edit=el("button","holding-action","Edit details");edit.type="button";edit.dataset.action="edit";edit.dataset.ticker=v.ticker;actions.append(edit);
  card.append(actions);root.append(card);
 }
}
