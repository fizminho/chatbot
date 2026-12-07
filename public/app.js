const $=selector=>document.querySelector(selector);
const $$=selector=>Array.from(document.querySelectorAll(selector));
const form=$("#chat-form"),input=$("#message-input"),messages=$("#messages"),send=$("#send-button"),notice=$("#notice");
const SESSION_KEY="portfolio-advisor-session-v1";
let dashboardData=null,refreshing=false;

function sessionId(){let id=localStorage.getItem(SESSION_KEY);if(!id){id=crypto.randomUUID();localStorage.setItem(SESSION_KEY,id)}return id}
function notify(message){notice.textContent=message;notice.classList.add("visible");window.clearTimeout(notify.timer);notify.timer=window.setTimeout(()=>notice.classList.remove("visible"),3600)}
function number(value,digits=2){if(value===null||value===undefined||!Number.isFinite(Number(value)))return "N/A";return Number(value).toLocaleString("en-US",{minimumFractionDigits:digits,maximumFractionDigits:digits})}
function money(value,currency,digits=2){if(value===null||value===undefined||!Number.isFinite(Number(value)))return "N/A";return new Intl.NumberFormat("en-US",{style:"currency",currency,minimumFractionDigits:digits,maximumFractionDigits:digits}).format(value)}
function signedMoney(value,currency){if(value===null||value===undefined||!Number.isFinite(Number(value)))return "N/A";return (value>0?"+":"")+money(value,currency)}
function statusClass(status){if(["stop_breached","stale"].includes(status))return "danger";if(["tp1_reached","tp2_reached","protect_gains","fresh"].includes(status))return "positive";if(["monitor","cash_equivalent","not_applicable"].includes(status))return "neutral";return "warning"}
function chip(status){const node=document.createElement("span");node.className="status-chip "+statusClass(status);const labels={limited_history:"Limited history",ipo_early_stage:"IPO early stage",review_risk:"Review risk",stop_watch:"Stop watch",stop_breached:"Stop breached",tp1_reached:"TP1 reached",tp2_reached:"TP2 reached",protect_gains:"Protect gains",cash_equivalent:"Cash equivalent"};node.textContent=labels[status]||String(status||"unknown").replaceAll("_"," ");return node}
function el(tag,className,text){const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node}

const ACTION_LABELS={ADD_CANDIDATE:"Add candidate (research)",HOLD:"Hold",HOLD_NO_ADD:"Hold, no adding",WATCH:"Watch",TRIM_REVIEW:"Trim review",REDUCE_RISK:"Reduce risk",EXIT_REVIEW:"Exit review",WAIT:"Wait",WAIT_DATA:"Waiting for data"};
const ACTION_TONES={ADD_CANDIDATE:"positive",HOLD:"neutral",HOLD_NO_ADD:"neutral",WATCH:"warning",TRIM_REVIEW:"warning",REDUCE_RISK:"danger",EXIT_REVIEW:"danger",WAIT:"warning",WAIT_DATA:"warning"};
const CODE_TEXT={
 invalid_or_insufficient_position_data:"Position data is incomplete.",stop_breached:"The latest close is at or below the stop.",market_data_stale:"Market data is stale.",market_data_unknown:"Market data is undated, so freshness cannot be confirmed.",
 ipo_or_limited_history:"Too little price history for a mature assessment.",concentration_over_25:"The position is above 25% of the combined portfolio.",combined_nav_or_weight_incomplete:"Combined portfolio value or weight is incomplete.",
 projected_add_risk_unavailable:"The risk of an added purchase cannot be sized.",projected_concentration_over_25:"An addition would take the position above 25% of the portfolio.",projected_stop_exposure_over_5:"An addition would push total stop exposure above 5% of the portfolio.",
 portfolio_stop_exposure_over_5:"Total stop exposure is above 5% of the portfolio.",portfolio_stop_exposure_over_5_top_contributor:"This position is a top contributor to total stop exposure, which is above 5%.",portfolio_stop_exposure_unavailable:"Total stop exposure cannot be calculated.",
 next_event_date_invalid_or_expired:"The recorded next-event date is invalid or in the past.",known_event_within_3_trading_days:"A known event is within three trading days.",negative_material_news:"Recent material negative news.",negative_news_tone:"Recent headlines are negative in tone.",news_assessment_unavailable:"News has not been checked yet.",
 v2_features_or_regime_unavailable:"Indicators or market regime are unavailable.",structural_bracket_unavailable:"Structural stop and targets are unavailable.",score_below_0_45:"The evidence score is below the 0.45 needed to add.",evidence_coverage_below_0_7:"Evidence coverage is below 70%.",indicators_unavailable:"Indicators are unavailable.",
 reward_risk_below_2:"Reward to the first target is under 2R.",fee_estimate_incomplete:"The fee estimate is incomplete, so net reward/risk is unknown.",regime_not_trend_up_or_range:"The market regime is neither an uptrend nor a range.",relative_strength_unavailable_or_negative:"Relative strength versus the benchmark is negative or unavailable.",
 stop_distance_over_3_atr:"The stop is more than 3 ATR away.",extended_above_sma20:"Price is extended more than 2.5 ATR above its 20-day average.",no_pullback_or_breakout_setup:"No pullback or volume-confirmed breakout setup.",range_not_near_higher_low:"Price is not near a higher low inside the range.",atr_unavailable:"ATR is unavailable.",
 sizing_or_portfolio_fit_unavailable:"Sizing or portfolio fit is unavailable or outside the limits.",stalled_position:"No meaningful progress for 30+ sessions with a non-positive score.",limited_history_provisional:"Levels are provisional because of limited history."
};
function codeText(code){return CODE_TEXT[code]||String(code).replaceAll("_"," ")}
function decisionActionLabel(d){return ACTION_LABELS[d.action]||String(d.action).replaceAll("_"," ")}
function decisionChip(d){return el("span","status-chip "+(ACTION_TONES[d.action]||"neutral"),decisionActionLabel(d)+(d.conviction&&d.conviction!=="none"?" · "+d.conviction+" conviction":""))}
function decisionNeedsAttention(p){return!!p.decisionV2&&["TRIM_REVIEW","REDUCE_RISK","EXIT_REVIEW","ADD_CANDIDATE","WAIT_DATA"].includes(p.decisionV2.action)}
function renderDecisionPanel(summary){
 const root=$("#decision-content"),chipNode=$("#decision-chip"),d=summary?.decisionV2;
 if(!root||!chipNode)return;
 root.replaceChildren();chipNode.replaceChildren();
 if(!d){chipNode.className="status-chip neutral";chipNode.textContent="Not available";root.append(el("p","empty-note","A deterministic decision is not available for this position yet. It needs dated daily price history and a complete portfolio report."));return}
 chipNode.className="status-chip "+(ACTION_TONES[d.action]||"neutral");chipNode.textContent=decisionActionLabel(d);
 const facts=el("div","decision-grid");
 for(const [label,value] of [["Action",decisionActionLabel(d)],["Conviction",d.conviction==="none"?"None":d.conviction],["Evidence score",d.score===null?"N/A":number(d.score,3)],["Evidence coverage",number(d.coverage*100,0)+"%"],["Market regime",String(d.regime||"UNKNOWN").replaceAll("_"," ").toLowerCase()+(d.highVol?" · high volatility":"")],["Next review",d.nextReview||"Next daily close"]]){
  const cell=el("div","decision-cell");cell.append(el("span","",label),el("strong","",value));facts.append(cell);
 }
 root.append(facts);
 const section=(title,items,empty)=>{if(!items.length&&!empty)return;const box=el("div","decision-section");box.append(el("h3","",title));if(!items.length)box.append(el("p","muted",empty));else{const list=el("ul","decision-list");for(const value of items)list.append(el("li","",value));box.append(list)}root.append(box)};
 section("What supports it",(d.drivers||[]).map(item=>item.text),"No single factor stands out.");
 section("What argues against it",(d.counterEvidence||[]).map(item=>item.text),"No material counter-evidence in the available data.");
 const level=d.invalidation?.level,currency=summary.portfolio.currency;
 section("Invalidation",[level===null||level===undefined?"No validated stop level is available.":"The case is invalidated at or below "+money(level,currency,currency==="MYR"&&level<1?3:2)+" ("+d.invalidation.basis+")."]);
 section("Review triggers",(d.reviewTriggers||[]).map(item=>item.condition+(item.level===null||item.level===undefined?"":" ("+money(item.level,currency,currency==="MYR"&&item.level<1?3:2)+")")));
 section("Safety gates active",(d.gatesTriggered||[]).map(codeText));
 if(d.action!=="ADD_CANDIDATE"&&Number(summary.portfolio.quantity)>0)section("Why adding is not supported",(d.addBlockers||[]).map(codeText));
 section("Notes",[...(d.advisories||[]),...(d.dataQualityFlags||[])].map(codeText));
 root.append(el("p","disclaimer","The evidence score and conviction summarise available evidence. They are not a probability of profit. Thresholds are documented defaults, not backtested performance claims. Levels are references, not broker orders."));
}
function showView(name,opts={}){$$(".view").forEach(view=>view.classList.toggle("active",view.id==="view-"+name));$$("[data-view]").forEach(button=>button.classList.toggle("active",button.dataset.view===name));const main=$("#main-content");if(main)window.scrollTo({top:0,behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth"});document.title="Sembang · "+(name.charAt(0).toUpperCase()+name.slice(1));if(opts.push!==false&&location.hash!=="#"+name)history.pushState(null,"","#"+name)}
function enterView(name){if(name==="activity"){void loadActivity(false);void loadCashMovements()}else if(name==="performance")void loadPortfolioHistory();else if(name==="opportunities")void loadOpportunityCash()}
$$("[data-view]").forEach(button=>button.addEventListener("click",()=>{showView(button.dataset.view);enterView(button.dataset.view)}));
function routeFromLocation(){const name=location.hash.replace(/^#\/?/,"").split("/")[0];const valid=$$(".view").some(view=>view.id==="view-"+name);if(!valid){showView("overview",{push:false});return}if(name==="position"){if(activePositionTicker&&dashboardData)void loadPosition(activePositionTicker);else showView("holdings",{push:false});return}showView(name,{push:false});enterView(name)}
window.addEventListener("popstate",routeFromLocation);
$("#refresh-button").addEventListener("click",()=>void loadDashboard(true));
$("#retry-button").addEventListener("click",()=>void loadDashboard(true));
$("#holding-search").addEventListener("input",renderHoldings);
$("#opportunity-sizing").addEventListener("change",toggleOpportunitySizing);
$("#opportunity-form").addEventListener("submit",event=>{event.preventDefault();void submitOpportunity()});
$("#opportunity-cash-refresh").addEventListener("click",()=>void loadOpportunityCash());
$("#losers-us-refresh").addEventListener("click",()=>void refreshLoserList("US"));
$("#losers-my-refresh").addEventListener("click",()=>void refreshLoserList("MY"));
$("#losers-run-baseline").addEventListener("click",()=>void runLoserBaselineBatch());
$("#losers-basket-plan").addEventListener("click",()=>void submitLoserBasket());
$("#losers-evaluation-load").addEventListener("click",()=>void loadLoserEvaluation());
$("#opportunity-add-cash").addEventListener("click",()=>openAction("cash"));
$("#currency-filter").addEventListener("change",renderHoldings);
$("#holding-status").addEventListener("change",renderHoldings);
$("#holding-sort").addEventListener("change",renderHoldings);
$("#holding-reset").addEventListener("click",()=>{$("#holding-search").value="";$("#currency-filter").value="all";$("#holding-status").value="all";$("#holding-sort").value="value";renderHoldings()});

function renderDashboard(data){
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
 renderAttention(positions,report.concentration||[],report.actionQueue||[]);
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

function renderAttention(positions,concentration,queue){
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
const HOLDING_PREFS_KEY="portfolio-advisor-holding-prefs-v1";
function needsAttention(p){return!["monitor","cash_equivalent"].includes(p.management.status)||["stale","unknown"].includes(p.freshness.status)||decisionNeedsAttention(p)}
function attentionRank(p){const status=p.management.status;if(status==="stop_breached"||["REDUCE_RISK","EXIT_REVIEW"].includes(p.decisionV2?.action))return 0;if(["stale","unknown"].includes(p.freshness.status)&&p.assetType!=="mmf")return 1;if(needsAttention(p))return 2;return 3}
function loadHoldingPrefs(){try{const saved=JSON.parse(sessionStorage.getItem(HOLDING_PREFS_KEY)||"{}");for(const [id,key] of [["#currency-filter","currency"],["#holding-status","status"],["#holding-sort","sort"]]){const node=$(id);if(node&&typeof saved[key]==="string"&&Array.from(node.options).some(option=>option.value===saved[key]))node.value=saved[key]}}catch{/* preferences are optional */}}
function saveHoldingPrefs(){try{sessionStorage.setItem(HOLDING_PREFS_KEY,JSON.stringify({currency:$("#currency-filter").value,status:$("#holding-status").value,sort:$("#holding-sort").value}))}catch{/* storage may be unavailable */}}
function sortHoldings(list,mode){const num=value=>value===null||value===undefined||!Number.isFinite(Number(value))?null:Number(value);const byDesc=pick=>(a,b)=>{const x=num(pick(a)),y=num(pick(b));if(x===null&&y===null)return 0;if(x===null)return 1;if(y===null)return-1;return y-x};const copy=[...list];if(mode==="ticker")return copy.sort((a,b)=>a.portfolio.ticker.localeCompare(b.portfolio.ticker));if(mode==="return")return copy.sort(byDesc(p=>p.portfolio.unrealizedReturnPct));if(mode==="weight")return copy.sort(byDesc(p=>p.portfolio.weightPct));if(mode==="attention")return copy.sort((a,b)=>attentionRank(a)-attentionRank(b)||a.portfolio.ticker.localeCompare(b.portfolio.ticker));return copy.sort(byDesc(p=>p.portfolio.marketValue))}
function renderHoldings(){
 if(!dashboardData)return;
 const positions=dashboardData.report.positions||[],search=($("#holding-search").value||"").trim().toLowerCase(),currency=$("#currency-filter").value,status=$("#holding-status").value;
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
 renderDataQuality(report);
}
function openAnalysisPosition(event){
 const button=event.target.closest("[data-analysis-ticker]");
 if(!button)return;
 void loadPosition(button.dataset.analysisTicker);
}
$("#risk-content").addEventListener("click",openAnalysisPosition);
$("#concentration-content").addEventListener("click",openAnalysisPosition);
$("#quality-list").addEventListener("click",openAnalysisPosition);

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


let actionMode=null,actionTicker=null,actionReviewed=false,actionPayload=null,actionIdempotencyKey=null,activityCursor=null,activityLoading=false,historyCurrency="USD",cashMovementsLoading=false;
$("#add-position-button").addEventListener("click",()=>openAction("create"));
$("#activity-refresh").addEventListener("click",()=>{void loadActivity(false);void loadCashMovements()});
$("#activity-load-more").addEventListener("click",()=>void loadActivity(true));
["activity-type-filter","activity-currency-filter"].forEach(id=>$("#"+id).addEventListener("change",renderActivityFeed));
$("#activity-search").addEventListener("input",renderActivityFeed);
$("#add-cash-movement").addEventListener("click",()=>openAction("cash"));
$("#action-close").addEventListener("click",closeAction);
$("#action-cancel").addEventListener("click",()=>{if(actionReviewed){actionReviewed=false;actionPayload=null;$("#action-fields").hidden=false;$("#action-review").hidden=true;$("#action-review").replaceChildren();$("#action-error").hidden=true;$("#action-submit").textContent="Review";$("#action-cancel").textContent="Cancel"}else closeAction()});
$("#action-modal").addEventListener("click",event=>{if(event.target===$("#action-modal"))closeAction()});
document.addEventListener("keydown",event=>{if(event.key==="Escape"&&!$("#action-modal").hidden)closeAction()});
$("#action-form").addEventListener("submit",async event=>{event.preventDefault();if(!actionReviewed){await reviewAction();return}void confirmAction()});
function field(label,name,type="text",options){
 const wrap=el("label","form-field"),caption=el("span","",label);let control;
 if(type==="select"){control=el("select","");for(const option of options){const item=el("option","",option.label);item.value=option.value;control.append(item)}}
 else{control=el("input","");control.type=type==="optional"?"text":type;control.name=name;if(type==="number"){control.min="0";control.step="any";control.inputMode="decimal"}}
 control.name=name;control.required=type!=="optional";wrap.append(caption,control);return wrap;
}
function openAction(mode,ticker){
 actionMode=mode;actionTicker=ticker||null;actionReviewed=false;actionPayload=null;actionIdempotencyKey=null;
 const fields=$("#action-fields");fields.hidden=false;fields.replaceChildren();$("#action-review").hidden=true;$("#action-review").replaceChildren();$("#action-error").hidden=true;
 const titles={create:"Add position",trade:"Record transaction",nav:"Update MMF NAV",edit:"Edit position details",cash:"Record cash movement"};
 $("#action-title").textContent=titles[mode]||"Portfolio action";
 if(mode==="create"){
  fields.append(field("Ticker","ticker"),field("Instrument name","name"),field("Asset type","assetType","select",[{value:"equity",label:"Equity"},{value:"etf",label:"ETF"},{value:"mmf",label:"Money market fund"}]),field("Currency","currency","select",[{value:"USD",label:"USD"},{value:"MYR",label:"MYR"}]));
  fields.append(el("p","form-context","Yahoo Finance symbols are detected automatically for Bursa Malaysia instruments."));
 }else if(mode==="trade"){
  fields.append(el("p","form-context",ticker+" · "+(dashboardData?.report.positions.find(p=>p.portfolio.ticker===ticker)?.portfolio.currency||"")));
  fields.append(field("Action","side","select",[{value:"buy",label:"Buy"},{value:"sell",label:"Sell"}]),field("Quantity","quantity","number"),field("Price per unit","price","number"),field("Actual fee (leave blank to estimate)","fee","number"));
  fields.querySelector('[name="fee"]').value="";fields.querySelector('[name="fee"]').placeholder="Auto-estimated on review";fields.querySelector('[name="fee"]').required=false;for(const name of ["side","quantity","price"]){const control=fields.querySelector('[name="'+name+'"]');control.addEventListener(name==="side"?"change":"input",()=>{fields.querySelector('[name="fee"]').value="";});}
 }else if(mode==="nav"){
  fields.append(el("p","form-context",ticker+" · Manual NAV"),field("NAV per unit","price","number"));
 }else if(mode==="edit"){
  fields.append(el("p","form-context",ticker+" · Metadata only. Quantity and average cost are never edited here."),field("New instrument name (optional)","name","optional"),field("Volatility class","volClass","select",[{value:"unchanged",label:"Keep current"},{value:"low",label:"Low"},{value:"normal",label:"Normal"},{value:"high",label:"High"}]));
 }else if(mode==="cash"){
  fields.append(field("Currency","currency","select",[{value:"USD",label:"USD"},{value:"MYR",label:"MYR"}]),field("Movement type","type","select",[{value:"deposit",label:"Deposit"},{value:"withdrawal",label:"Withdrawal"},{value:"dividend",label:"Dividend"},{value:"interest",label:"Interest"},{value:"fee",label:"Fee"},{value:"adjustment",label:"Balance adjustment"}]),field("Amount","amount","number"),field("Description","description"));
  const type=fields.querySelector('[name="type"]'),amount=fields.querySelector('[name="amount"]');
  const optionalField=(label,name,inputType)=>{const node=field(label,name,inputType);node.dataset.dividendField="true";node.querySelector("input").required=false;return node};
  const addDividendFields=()=>{
   fields.querySelectorAll('[data-dividend-field="true"]').forEach(node=>node.remove());
   if(type.value==="dividend"){
    const nodes=[field("Ticker","ticker"),optionalField("Gross amount (optional)","grossAmount","number"),optionalField("Tax withheld (optional)","taxAmount","number"),optionalField("Shares (optional)","shares","number"),optionalField("Dividend per share (optional)","perShare","number"),optionalField("Ex-date (optional)","exDate","date"),optionalField("Pay date (optional)","payDate","date")];
    fields.append(...nodes);
   }
   const caption=amount.closest(".form-field")?.querySelector("span");
   if(caption)caption.textContent=type.value==="dividend"?"Net dividend received":"Amount";
   amount.min=type.value==="adjustment"?"-1000000000":"0";
   amount.placeholder=type.value==="adjustment"?"Use negative to reduce cash":type.value==="dividend"?"Net cash received":"Enter a positive amount";
  };
  type.addEventListener("change",addDividendFields);addDividendFields();
  amount.min="0";
 }
 $("#action-submit").textContent="Review";$("#action-submit").disabled=false;
 $("#action-modal").hidden=false;document.body.classList.add("modal-open");
 const first=fields.querySelector("input,select");if(first)first.focus();
}
function closeAction(){
 $("#action-modal").hidden=true;document.body.classList.remove("modal-open");actionMode=null;actionTicker=null;actionReviewed=false;actionPayload=null;actionIdempotencyKey=null;
}
function readActionPayload(){
 const formData=new FormData($("#action-form"));
 if(actionMode==="create")return{ticker:String(formData.get("ticker")||"").trim().toUpperCase(),name:String(formData.get("name")||"").trim(),assetType:formData.get("assetType"),currency:formData.get("currency")};
 if(actionMode==="trade")return{side:formData.get("side"),quantity:Number(formData.get("quantity")),price:Number(formData.get("price")),fee:formData.get("fee")===""?null:Number(formData.get("fee"))};
 if(actionMode==="nav")return{price:Number(formData.get("price"))};
 if(actionMode==="edit"){const value={};const name=String(formData.get("name")||"").trim(),volClass=formData.get("volClass");if(name)value.name=name;if(volClass&&volClass!=="unchanged")value.volClass=volClass;return value}
 if(actionMode==="cash"){const type=formData.get("type"),value={currency:formData.get("currency"),type,amount:Number(formData.get("amount")),description:String(formData.get("description")||"").trim()};if(type==="dividend"){value.ticker=String(formData.get("ticker")||"").trim().toUpperCase();for(const name of ["grossAmount","taxAmount","shares","perShare"]){const raw=formData.get(name);if(raw!==""&&raw!==null)value[name]=Number(raw)}for(const name of ["exDate","payDate"]){const raw=formData.get(name);if(raw)value[name]=String(raw)}}return value}
 return null;
}
function fieldsFeeValue(value){const input=$("#action-fields [name='fee']");if(input)input.value=String(value)}
async function reviewAction(){
 const payload=readActionPayload();
 if(!payload){showActionError("Please complete the form.");return false}
 if(actionMode==="create"&&(!payload.ticker||!payload.name)){showActionError("Ticker and instrument name are required.");return false}
 let feeContext=null;
 if(actionMode==="trade"){
  if(!Number.isFinite(payload.quantity)||payload.quantity<=0||!Number.isFinite(payload.price)||payload.price<=0||(payload.fee!==null&&(!Number.isFinite(payload.fee)||payload.fee<0))){showActionError("Enter a positive quantity and price, and a non-negative fee.");return false}
  try{
   const response=await fetch("/api/fees/estimate",{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({ticker:actionTicker,side:payload.side,quantity:payload.quantity,price:payload.price}),cache:"no-store"});
   const estimateData=await response.json();if(!response.ok)throw new Error(estimateData.message||estimateData.error||"Fee estimate unavailable");
   feeContext=estimateData;
   if(payload.fee===null){
    if(!estimateData.estimate){showActionError("No equity fee profile is available for this asset. Enter the actual broker fee, or enter 0 if no fee was charged.");return false}
    if(estimateData.estimate.completeness!=="complete"){showActionError("The fee estimate is partial because the USD/MYR rate is unavailable. Enter the actual broker fee manually before continuing.");return false}
    payload.fee=estimateData.estimate.totalKnownFees;
    fieldsFeeValue(payload.fee);
   }
  }catch(error){if(payload.fee===null){showActionError(error instanceof Error?error.message:"Fee estimate unavailable. Enter the actual broker fee manually.");return false}}
 }
 if(actionMode==="nav"&&(!Number.isFinite(payload.price)||payload.price<=0)){showActionError("Enter a valid NAV greater than zero.");return false}
 if(actionMode==="edit"&&!Object.keys(payload).length){showActionError("Enter at least one metadata change.");return false}
 if(actionMode==="cash"&&(!Number.isFinite(payload.amount)||payload.amount===0||(payload.type!=="adjustment"&&payload.amount<0)||!payload.description||payload.description.length>120)){showActionError("Enter a valid non-zero amount and a description up to 120 characters. Use a positive amount for normal movements; adjustments may be negative.");return false}
 let tradeImpact=null;
 if(actionMode==="trade"){
  try{tradeImpact=tradeImpactFor(payload)}catch(error){showActionError(error instanceof Error?error.message:"Trade impact could not be calculated.");return false}
 }
 actionPayload=payload;actionReviewed=true;actionIdempotencyKey=crypto.randomUUID();
 const summary=$("#action-review");summary.replaceChildren();summary.hidden=false;summary.append(el("strong","","Please confirm this action"));
 const details=actionMode==="create"?[["Ticker",payload.ticker],["Name",payload.name],["Type",payload.assetType],["Currency",payload.currency],["Yahoo symbol",payload.yahooSymbol||"Use ticker"]]:
  actionMode==="trade"?[["Ticker",actionTicker],["Action",payload.side],["Quantity",number(payload.quantity,4)],["Price",number(payload.price,4)],["Gross trade value",money(payload.quantity*payload.price,feeContext?.currency||"MYR")],["Fee",number(payload.fee,2)],["USD wallet",feeContext?money(feeContext.wallets.USD,"USD"):"Not verified"],["MYR wallet",feeContext?money(feeContext.wallets.MYR,"MYR"):"Not verified"],["Combined wallet buying power",feeContext?.buyingPower===null?"FX unavailable":feeContext?money(feeContext.buyingPower,feeContext.buyingPowerCurrency):"Not verified"],["Estimated cash after transaction",feeContext?.buyingPower===null?"FX unavailable":feeContext?money(feeContext.buyingPower+(payload.side==="buy"?-(payload.quantity*payload.price)-payload.fee:(payload.quantity*payload.price)-payload.fee),feeContext.buyingPowerCurrency):"Not verified"],["Affordability",feeContext?.buyingPower===null?"Cannot verify without FX":feeContext?(payload.side==="sell"||feeContext.buyingPower>=payload.quantity*payload.price+payload.fee?"Within combined wallet":"Exceeds combined wallet"):"Not verified"]]:
  actionMode==="nav"?[["Ticker",actionTicker],["New NAV",number(payload.price,4)]]:
  actionMode==="cash"?[["Currency",payload.currency],["Type",payload.type],["Amount",number(payload.amount,2)],["Description",payload.description]]:
  [["Ticker",actionTicker],...Object.entries(payload).map(([key,value])=>[key,value])];
 for(const [label,value] of details){const row=el("div","review-row");row.append(el("span","",label),el("strong","",String(value)));summary.append(row)}
 if(actionMode==="trade"&&tradeImpact)appendTradeImpact(summary,tradeImpact,payload.side);
 summary.append(el("p","form-warning",actionMode==="trade"?"Fee is estimated from the Moomoo MY profile unless you entered the actual broker fee. Combined buying power is an indicative USD/MYR conversion only; this record does not transfer cash between wallets. Verify the actual wallet debit before saving. This updates portfolio records and cannot be undone from this form.":"This updates your portfolio records. Check the details before confirming. A completed action cannot be undone from this form. If the connection fails during submission, check Holdings and Activity before trying again."));
 $("#action-fields").hidden=true;$("#action-submit").textContent="Confirm and save";$("#action-cancel").textContent="Back";
 return true;
}
function tradeImpactFor(payload){
 const position=dashboardData?.report?.positions?.find(item=>item.portfolio.ticker.toUpperCase()===String(actionTicker).toUpperCase());
 if(!position)throw new Error("Current holding data is unavailable. Refresh the portfolio before recording this trade.");
 const p=position.portfolio,qty=Number(p.quantity),avg=Number(p.averageCost),market=p.marketPrice===null?null:Number(p.marketPrice),tradeQty=Number(payload.quantity),gross=tradeQty*Number(payload.price),fee=Number(payload.fee);
 if(!Number.isFinite(qty)||!Number.isFinite(avg)||qty<0||avg<0)throw new Error("Current quantity or average cost is unavailable.");
 if(payload.side==="sell"&&tradeQty>qty+1e-8)throw new Error("Sell quantity exceeds the "+number(qty,4)+" shares currently held.");
 const currentBasis=qty*avg,currentMarket=market===null?null:qty*market,currentUnrealized=currentMarket===null?null:currentMarket-currentBasis;
 let afterQty,afterBasis,afterAverage,tradeRealized,afterUnrealized;
 if(payload.side==="buy"){
  afterQty=qty+tradeQty;afterBasis=currentBasis+gross+fee;afterAverage=afterQty>0?afterBasis/afterQty:0;tradeRealized=null;
 }else{
  const allocatedBasis=tradeQty*avg;tradeRealized=gross-allocatedBasis-fee;afterQty=Math.max(0,qty-tradeQty);afterBasis=afterQty<=1e-8?0:afterQty*avg;afterAverage=afterQty<=1e-8?0:avg;
 }
 const afterMarket=market===null?null:afterQty*market;
 afterUnrealized=afterMarket===null?null:afterMarket-afterBasis;
 return {currency:p.currency,quantity:qty,averageCost:avg,costBasis:currentBasis,marketPrice:market,marketAsOf:position.asOf||null,currentUnrealized,historyPnl:p.realizedPnl,historyComplete:p.realizedHistoryComplete,tradeQuantity:tradeQty,tradePrice:Number(payload.price),gross,fee,afterQuantity:afterQty,afterAverageCost:afterAverage,afterCostBasis:afterBasis,afterMarketValue:afterMarket,afterUnrealized,tradeRealized};
}
function appendTradeImpact(summary,impact,side){
 const section=(title,rows)=>{const group=el("div","trade-impact-section");group.append(el("strong","trade-impact-heading",title));for(const [label,value,emphasis] of rows){const row=el("div","review-row"+(emphasis?" trade-impact-emphasis":""));row.append(el("span","",label),el("strong","",String(value)));group.append(row)}summary.append(group)};
 const c=impact.currency,fmt=(value,d=2)=>value===null?"Unavailable":money(value,c,d),qty=value=>number(value,4);
 section("POSITION BEFORE",[
  ["Current quantity",qty(impact.quantity)+" shares"],
  ["Current average cost",fmt(impact.averageCost,4)+" / share"],
  ["Current cost basis",fmt(impact.costBasis)],
  ["Market price",impact.marketPrice===null?"Unavailable":fmt(impact.marketPrice,4)+(impact.marketAsOf?" · "+impact.marketAsOf:"")],
  ["Current unrealised P/L",impact.currentUnrealized===null?"Unavailable":signedMoney(impact.currentUnrealized,c)],
  ["Historical realised P/L",impact.historyComplete?signedMoney(impact.historyPnl,c):"Unavailable · transaction history incomplete"]
 ]);
 if(side==="sell"){
  section("SALE IMPACT",[
   ["Cost basis allocated",fmt(impact.tradeQuantity*impact.averageCost)],
   ["Gross sale proceeds",fmt(impact.gross)],
   ["Selling fee",fmt(impact.fee)],
   ["Realised P/L from this sale",signedMoney(impact.tradeRealized,c),true]
  ]);
 }else{
  section("PURCHASE IMPACT",[
   ["Purchase value",fmt(impact.gross)],
   ["Buy fee added to cost basis",fmt(impact.fee)],
   ["Total cost added",fmt(impact.gross+impact.fee),true]
  ]);
 }
 section("POSITION AFTER TRANSACTION",[
  ["New quantity",qty(impact.afterQuantity)+" shares",true],
  ["New average cost",fmt(impact.afterAverageCost,4)+" / share",true],
  ["New cost basis",fmt(impact.afterCostBasis),true],
  ["Projected market value",fmt(impact.afterMarketValue)],
  ["Projected unrealised P/L",impact.afterUnrealized===null?"Unavailable":signedMoney(impact.afterUnrealized,c),true]
 ]);
 if(impact.marketPrice===null)summary.append(el("p","form-warning","Latest market price is unavailable. Projected market value and unrealised P/L are withheld rather than estimated."));
 else summary.append(el("p","form-note","Projected unrealised P/L uses the latest available Yahoo daily close"+(impact.marketAsOf?" dated "+impact.marketAsOf:"")+". It is a snapshot, not a live quote."));
}
function showActionError(message){const node=$("#action-error");node.textContent=message;node.hidden=false}
async function confirmAction(){
 const button=$("#action-submit");button.disabled=true;button.textContent="Saving…";$("#action-error").hidden=true;
 let url=actionMode==="cash"?"/api/cash-movements":"/api/positions",method="POST",body=actionPayload;
 if(actionMode==="trade"){url+="/"+encodeURIComponent(actionTicker)+"/trades"}
 else if(actionMode==="nav"){url+="/"+encodeURIComponent(actionTicker)+"/nav";method="PUT"}
 else if(actionMode==="edit"){url+="/"+encodeURIComponent(actionTicker);method="PATCH"}
 try{
  const response=await fetch(url,{method,headers:{"Content-Type":"application/json",Accept:"application/json","Idempotency-Key":actionIdempotencyKey},body:JSON.stringify(body)});
  const data=await response.json();if(!response.ok)throw new Error(data.message||data.error||"Action could not be saved.");
  const savedMode=actionMode,savedTicker=actionTicker;closeAction();notify(data.message||"Portfolio updated.");await loadDashboard(false);if(savedMode==="cash"){await loadCashMovements();if($("#view-opportunities").classList.contains("active"))await loadOpportunityCash();}if($("#view-activity").classList.contains("active"))await loadActivity(false);if(savedTicker&&$("#view-position").classList.contains("active"))await loadPosition(savedTicker);
 }catch(error){showActionError(error instanceof Error?error.message:"Please try again.");button.disabled=false;button.textContent="Confirm and save"}
}
async function loadCashMovements(){
 if(cashMovementsLoading)return;cashMovementsLoading=true;
 const cards=$("#cash-balance-cards"),status=$("#cash-balance-status");
 cards.replaceChildren(el("p","empty-note","Loading cash balances…"));status.replaceChildren();
 try{
  const response=await fetch("/api/cash-movements?limit=1",{headers:{Accept:"application/json"},cache:"no-store"}),data=await response.json();
  if(!response.ok)throw new Error(data.error||"Cash ledger could not be loaded.");
  cards.replaceChildren();
  for(const currency of ["USD","MYR"]){
   const balance=(data.balances||[]).find(item=>item.currency===currency)?.balance??0;
   const card=el("article","cash-balance-card");card.append(el("span","",currency+" cash"),el("strong","",money(balance,currency)));
   if(balance<0)card.append(el("small","negative-cash","Negative balance · review funding"));
   cards.append(card);
  }
 }catch(error){cards.replaceChildren();status.append(el("p","form-error",error instanceof Error?error.message:"Cash ledger could not be loaded."))}
 finally{cashMovementsLoading=false}
}

let historyRange=90,historyMetric="value",portfolioHistoryData=null;
function renderPortfolioHistory(data){
 portfolioHistoryData=data;const summary=$("#performance-summary"),root=$("#portfolio-history-chart"),status=$("#portfolio-history-status"),table=$("#performance-snapshot-table");summary.replaceChildren();root.replaceChildren();status.replaceChildren();table.replaceChildren();
 const s=data.summary,allPoints=data.points||[],points=allPoints.slice(-historyRange);
 if(!allPoints.length){root.append(el("p","empty-note","No portfolio snapshots yet. The first snapshot is recorded by the next scheduled weekday run after deployment."));$("#performance-asof").textContent="No snapshots";return}
 const twr=data.performance?.twr,xirr=data.performance?.xirr,pct=value=>value==null?"N/A":(Number(value)>=0?"+":"")+Number(value).toFixed(2)+"%",period=metric=>metric?.startDate&&metric?.endDate?" · "+metric.startDate+" to "+metric.endDate:"";
 const cards=[["Latest value",s?.latestValue==null?"Incomplete":money(s.latestValue,data.currency)],["Net external flows · since baseline",s?.netExternalFlowSinceBaseline==null?"N/A":signedMoney(s.netExternalFlowSinceBaseline,data.currency)],["Change excluding flows · since baseline",s?.changeExcludingExternalFlows==null?"N/A":signedMoney(s.changeExcludingExternalFlows,data.currency)],["Time-weighted return · "+data.currency,twr?.status==="ready"?pct(twr.totalReturnPct)+" total · "+(twr.annualizedReturnPct===null?"annualization withheld":pct(twr.annualizedReturnPct)+" annualized")+period(twr):"Unavailable · "+(twr?.status||"no history")],["Money-weighted return (XIRR) · "+data.currency,xirr?.status==="ready"?pct(xirr.annualizedReturnPct)+" annualized"+period(xirr):"Unavailable · "+(xirr?.status||"no history")]];
 for(const [label,value] of cards){const card=el("article","performance-metric");card.append(el("span","",label),el("strong","",value));summary.append(card)}
 summary.append(el("p","performance-note","Returns are shown in "+data.currency+" only. TWR requires complete snapshots, assumes external flows at period end and withholds annualization under 30 days; XIRR uses dated external cash flows. Dividends and trades are internal portfolio movements."));
 const metricLabel=historyMetric==="value"?"portfolio value":"change excluding external flows";$("#performance-chart-title").textContent=data.currency+" "+metricLabel;$("#performance-asof").textContent="Latest snapshot · "+(s?.latestDate||"N/A");
 const metric=point=>historyMetric==="value"?point.totalValue:point.changeExcludingExternalFlows,valid=points.map((point,index)=>({point,index,value:metric(point)})).filter(item=>item.value!==null&&Number.isFinite(Number(item.value)));
 if(!valid.length)root.append(el("p","empty-note",historyMetric==="value"?"Portfolio value is incomplete for every snapshot in this period.":"Flow-adjusted change is unavailable until a complete baseline and comparable snapshots exist."));
 else{
  const left=82,right=866,top=22,bottom=230,values=valid.map(item=>Number(item.value));let min=Math.min(...values),max=Math.max(...values);if(historyMetric==="change"){min=Math.min(0,min);max=Math.max(0,max)}if(min===max){const pad=Math.max(1,Math.abs(max)*.04);min-=pad;max+=pad}const pad=(max-min)*.1;min-=pad;max+=pad;
  const x=i=>left+(points.length<=1?0:i/(points.length-1))*(right-left),y=v=>bottom-((v-min)/(max-min))*(bottom-top),fmt=v=>historyMetric==="value"?new Intl.NumberFormat("en-US",{notation:"compact",maximumFractionDigits:2}).format(v):((v>0?"+":"")+new Intl.NumberFormat("en-US",{notation:"compact",maximumFractionDigits:2}).format(v));
  const svg=svgNode("svg",{viewBox:"0 0 900 286",class:"chart-svg portfolio-history-svg",role:"slider",tabindex:"0","aria-label":data.currency+" "+metricLabel+" for last "+historyRange+" snapshots","aria-valuemin":"0","aria-valuemax":String(Math.max(0,points.length-1)),"aria-valuenow":String(Math.max(0,points.length-1))});
  const defs=svgNode("defs"),gradient=svgNode("linearGradient",{id:"portfolio-area-gradient",x1:"0",x2:"0",y1:"0",y2:"1"});gradient.append(svgNode("stop",{offset:"0%","stop-color":"#66d7cf","stop-opacity":".28"}),svgNode("stop",{offset:"100%","stop-color":"#66d7cf","stop-opacity":"0"}));defs.append(gradient);svg.append(defs);
  for(let i=0;i<=4;i++){const v=min+(max-min)*i/4,yy=y(v);svg.append(svgNode("line",{x1:left,y1:yy,x2:right,y2:yy,class:"chart-gridline"}),svgNode("text",{x:left-12,y:yy+4,class:"chart-axis-label","text-anchor":"end"},fmt(v)))}
  if(historyMetric==="change"&&min<0&&max>0)svg.append(svgNode("line",{x1:left,y1:y(0),x2:right,y2:y(0),class:"chart-zero-line"}));
  let segment=[];const flush=()=>{if(segment.length>1){const line=segment.map((item,i)=>(i?"L":"M")+x(item.index).toFixed(2)+" "+y(Number(item.value)).toFixed(2)).join(" "),area=line+" L"+x(segment.at(-1).index).toFixed(2)+" "+bottom+" L"+x(segment[0].index).toFixed(2)+" "+bottom+" Z";svg.append(svgNode("path",{d:area,class:"portfolio-area-fill"}),svgNode("path",{d:line,class:"portfolio-line"}))}segment=[]};
  points.forEach((point,index)=>{const value=metric(point);if(value===null||!Number.isFinite(Number(value))){flush();return}segment.push({index,value})});flush();
  const last=valid[valid.length-1],selected=svgNode("circle",{cx:x(last.index),cy:y(Number(last.value)),r:5,class:"chart-selected-dot"}),cross=svgNode("line",{x1:x(last.index),x2:x(last.index),y1:top,y2:bottom,class:"chart-crosshair"});svg.append(cross,selected,svgNode("text",{x:left,y:265,class:"chart-axis-label"},points[0].snapshotDate),svgNode("text",{x:right,y:265,class:"chart-axis-label","text-anchor":"end"},points[points.length-1].snapshotDate));
  const detail=el("div","portfolio-chart-detail");const showPoint=index=>{const point=points[index];if(!point)return;const value=metric(point);svg.setAttribute("aria-valuenow",String(index));svg.setAttribute("aria-valuetext",point.snapshotDate+" "+(value==null?"incomplete":money(value,data.currency)));cross.setAttribute("x1",x(index));cross.setAttribute("x2",x(index));if(value==null){selected.setAttribute("visibility","hidden");detail.replaceChildren(el("strong","",point.snapshotDate),el("span","muted","Valuation incomplete for this snapshot."));return}selected.setAttribute("visibility","visible");selected.setAttribute("cx",x(index));selected.setAttribute("cy",y(Number(value)));detail.replaceChildren(el("strong","",point.snapshotDate),el("span","",historyMetric==="value"?"Portfolio value "+money(value,data.currency):"Change excluding flows "+signedMoney(value,data.currency)),el("span","muted","External flow "+signedMoney(point.netExternalFlow,data.currency)))};
  svg.addEventListener("pointerdown",event=>{const rect=svg.getBoundingClientRect(),plotLeft=rect.left+rect.width*left/900,plotWidth=rect.width*(right-left)/900;showPoint(Math.max(0,Math.min(points.length-1,Math.round((event.clientX-plotLeft)/plotWidth*(points.length-1)))))});svg.addEventListener("keydown",event=>{if(!["ArrowLeft","ArrowRight","Home","End"].includes(event.key))return;event.preventDefault();const current=Number(svg.getAttribute("aria-valuenow")||0);showPoint(event.key==="Home"?0:event.key==="End"?points.length-1:Math.max(0,Math.min(points.length-1,current+(event.key==="ArrowLeft"?-1:1))))});root.append(svg,detail);showPoint(last.index);
 }
 const flagged=points.filter(point=>point.completeness!=="complete");status.append(el("p","history-status-note","Baseline: "+(data.baselineDate||"not established")+" · "+allPoints.length+" total snapshots · showing "+points.length+" of "+allPoints.length+"."));if(flagged.length)status.append(el("p","history-status-note","Incomplete/manual snapshots in this range: "+flagged.length+". Gaps are not interpolated."));
 const flows=points.filter(point=>Math.abs(point.netExternalFlow)>1e-8);if(flows.length){const list=el("div","history-flow-list");list.append(el("strong","","External cash flows"));for(const point of flows.slice(-12).reverse())list.append(el("div","history-flow-row",point.snapshotDate+" · "+signedMoney(point.netExternalFlow,data.currency)));status.append(list)}
 const heading=el("div","snapshot-table-heading");heading.append(el("strong","","Snapshot details"),el("span","muted","Latest 10"));table.append(heading);for(const point of points.slice(-10).reverse()){const row=el("div","snapshot-table-row");row.append(el("span","snapshot-date",point.snapshotDate),el("span","",point.totalValue===null?"Incomplete":money(point.totalValue,data.currency)),el("span","snapshot-detail","Invested "+money(point.investedValue,data.currency)+" · Cash "+money(point.cashBalance,data.currency)+" · Priced "+point.pricedPositions+"/"+point.positionCount),el("span","status-chip "+(point.completeness==="complete"?"positive":"warning"),String(point.completeness||"incomplete").replaceAll("_"," ")));table.append(row)}
}

async function loadPortfolioHistory(){
 const root=$("#portfolio-history-chart");root.replaceChildren(el("p","empty-note","Loading portfolio history…"));
 try{
  const response=await fetch("/api/portfolio-history?currency="+historyCurrency+"&limit=365",{headers:{Accept:"application/json"},cache:"no-store"}),data=await response.json();
  if(!response.ok)throw new Error(data.error||"Portfolio history could not be loaded.");
  renderPortfolioHistory(data);
 }catch(error){root.replaceChildren(el("p","form-error",error instanceof Error?error.message:"Portfolio history could not be loaded."))}
}
$$("[data-history-currency]").forEach(button=>button.addEventListener("click",()=>{historyCurrency=button.dataset.historyCurrency;$$("[data-history-currency]").forEach(item=>item.classList.toggle("active",item===button));void loadPortfolioHistory()}));
$$("[data-history-range]").forEach(button=>button.addEventListener("click",()=>{historyRange=Number(button.dataset.historyRange);$$("[data-history-range]").forEach(item=>item.classList.toggle("active",item===button));if(portfolioHistoryData)renderPortfolioHistory(portfolioHistoryData)}));
$$("[data-history-metric]").forEach(button=>button.addEventListener("click",()=>{historyMetric=button.dataset.historyMetric;$$("[data-history-metric]").forEach(item=>item.classList.toggle("active",item===button));if(portfolioHistoryData)renderPortfolioHistory(portfolioHistoryData)}));

let activityState={trades:[],cash:[],tradeCursor:null,cashCursor:null,tradeMore:true,cashMore:true,loaded:false};
function activityMatches(item){
 const type=$("#activity-type-filter").value,currency=$("#activity-currency-filter").value,query=$("#activity-search").value.trim().toLowerCase();
 if(type!=="all"&&item.kind!==type)return false;
 if(currency!=="all"&&item.currency!==currency)return false;
 if(query&&!((item.searchText||"").toLowerCase().includes(query)))return false;
 return true;
}
function renderActivityFeed(){
 const root=$("#activity-list");root.replaceChildren();
 const items=[...activityState.trades,...activityState.cash].filter(activityMatches).sort((a,b)=>String(b.ts).localeCompare(String(a.ts))||b.id-a.id);
 $("#activity-result-count").textContent=items.length+" matching entries · "+activityState.trades.length+" trades · "+activityState.cash.length+" cash movements loaded";
 if(!items.length){root.append(el("p","empty-note",activityState.loaded?"No ledger entries match these filters.":"No activity recorded yet."));}
 for(const item of items){
  const row=el("article","activity-row unified-activity-row"),main=el("div","activity-main");
  const label=item.kind==="trade"?item.side.toUpperCase():String(item.movement_type).replaceAll("_"," ").toUpperCase();
  main.append(el("strong","",item.kind==="trade"?item.ticker:label),el("span","status-chip "+(item.kind==="trade"?(item.side==="buy"?"positive":"warning"):(Number(item.amount)>=0?"positive":"warning")),label));
  if(item.kind==="cash")main.append(el("span","activity-kind-label","CASH"));
  const amount=item.kind==="trade"?item.qty*item.price:(item.amount);
  const amountNode=el("strong","activity-entry-amount",item.currency?money(amount,item.currency):number(amount,2));
  amountNode.classList.add(amount<0?"pnl-negative":"pnl-positive");
  const details=item.kind==="trade"
   ?"#"+item.id+" · "+item.side.toUpperCase()+" "+number(item.qty,4)+" × "+number(item.price,4)+(item.currency?" "+item.currency:" · currency not recorded on this legacy transaction")+" · Fee "+number(item.fee,2)+(item.currency==="USD"?" · FX MYR/USD "+(item.usd_myr_rate==null?"missing · set with /fxrate "+item.id+" 4.50":number(item.usd_myr_rate,4)):"")
   :item.currency+" · "+item.description+(item.reference_ticker?" · "+item.reference_ticker:"");
  row.append(main,amountNode,el("p","",details),el("small","",new Date(item.ts).toLocaleString("en-MY",{dateStyle:"medium",timeStyle:"short"})));root.append(row);
 }
 const more=$("#activity-load-more");more.hidden=!(activityState.tradeMore||activityState.cashMore);more.disabled=activityLoading;
 more.textContent=activityLoading?"Loading…":"Load older activity";
}
async function loadActivity(append=false){
 if(activityLoading)return;activityLoading=true;
 if(!append){activityState={trades:[],cash:[],tradeCursor:null,cashCursor:null,tradeMore:true,cashMore:true,loaded:false};$("#activity-list").replaceChildren(el("p","empty-note","Loading portfolio activity…"))}
 try{
  const requests=[];
  if(activityState.tradeMore)requests.push(fetch("/api/activity?limit=50"+(append&&activityState.tradeCursor?"&before="+activityState.tradeCursor:""),{headers:{Accept:"application/json"},cache:"no-store"}).then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.error||"Trade activity could not be loaded.");return {kind:"trade",data:d}}));
  if(activityState.cashMore)requests.push(fetch("/api/cash-movements?limit=50"+(append&&activityState.cashCursor?"&before="+activityState.cashCursor:""),{headers:{Accept:"application/json"},cache:"no-store"}).then(async r=>{const d=await r.json();if(!r.ok)throw new Error(d.error||"Cash activity could not be loaded.");return {kind:"cash",data:d}}));
  const responses=await Promise.all(requests);
  for(const result of responses){
   if(result.kind==="trade"){
    const rows=result.data.transactions||[];activityState.trades.push(...rows.map(x=>({...x,kind:"trade",searchText:x.ticker+" "+x.side})));
    activityState.tradeCursor=result.data.nextCursor;activityState.tradeMore=Boolean(result.data.nextCursor);
   }else{
    const rows=result.data.movements||[];activityState.cash.push(...rows.map(x=>({...x,kind:"cash",searchText:x.description+" "+x.movement_type+" "+(x.reference_ticker||"")})));
    activityState.cashCursor=result.data.nextCursor;activityState.cashMore=Boolean(result.data.nextCursor);
   }
  }
  activityState.loaded=true;renderActivityFeed();
 }catch(error){if(!append)$("#activity-list").replaceChildren();$("#activity-list").append(el("p","form-error",error instanceof Error?error.message:"Activity could not be loaded."))}
 finally{activityLoading=false;$("#activity-load-more").disabled=false;if(!$("#activity-list .form-error"))renderActivityFeed()}
}

let positionChartData=null,activePositionTicker=null,positionChartRange="1y",activeChartLevels=new Set(["averageCost","stopLoss","technicalStop","trailingStop","gainLockFloor","takeProfit1","takeProfit2"]);
$("#holdings-list").addEventListener("click",event=>{const button=event.target.closest("button");if(!button)return;if(button.dataset.position)void loadPosition(button.dataset.position);else if(button.dataset.aiAnalyse){const ticker=button.dataset.aiAnalyse;void (async()=>{await loadPosition(ticker);if(positionChartData)await runHoldingAnalysis(ticker)})();}else if(button.dataset.action){openAction(button.dataset.action,button.dataset.ticker);if(button.dataset.side)$("#action-fields [name=side]").value=button.dataset.side}});
$("#position-back").addEventListener("click",()=>showView("holdings"));
$("#position-accumulate").addEventListener("click",()=>{if(!positionChartData){const box=$("#opportunity-error");box.textContent="Holding details are unavailable. Refresh the position and try again.";box.hidden=false;showView("opportunities");return;}const form=$("#opportunity-form");form.elements.ticker.value=activePositionTicker;form.elements.assetType.value=positionChartData.assetType;form.elements.currency.value=positionChartData.currency;form.elements.volatilityClass.value=positionChartData.volatilityClass||"normal";$("#opportunity-sizing").value="quantity";toggleOpportunitySizing();form.elements.quantity.value="1";form.elements.spend.value="";$("#opportunities-title").textContent="Add more or protect?";showView("opportunities");void loadOpportunityCash();});
$("#position-buy").addEventListener("click",()=>{openAction("trade",activePositionTicker);$("#action-fields [name=side]").value="buy"});
$("#position-sell").addEventListener("click",()=>{openAction("trade",activePositionTicker);$("#action-fields [name=side]").value="sell"});
$("#position-edit").addEventListener("click",()=>openAction("edit",activePositionTicker));
$("#position-nav").addEventListener("click",()=>openAction("nav",activePositionTicker));
$("#position-delete").addEventListener("click",async()=>{
 if(!activePositionTicker)return;
 const ticker=activePositionTicker;
 if(!window.confirm("Delete "+ticker+"?\n\nOnly an empty draft with no linked transaction, cash or monitoring history can be deleted. Active holdings and historical records are protected."))return;
 const button=$("#position-delete");button.disabled=true;button.textContent="Deleting…";
 try{
  const response=await fetch("/api/positions/"+encodeURIComponent(ticker),{method:"DELETE",headers:{"Content-Type":"application/json",Accept:"application/json","Idempotency-Key":crypto.randomUUID()},body:JSON.stringify({confirmation:"DELETE HOLDING"}),cache:"no-store"});
  const result=await response.json();
  if(!response.ok)throw new Error(result.message||result.error||"Holding could not be deleted.");
  notify(result.message||"Holding deleted.");activePositionTicker=null;positionChartData=null;showView("holdings");await loadDashboard();
 }catch(error){notify(error instanceof Error?error.message:"Holding could not be deleted safely.");}
 finally{button.disabled=false;button.textContent="Delete holding";}
});
$("#position-retry").addEventListener("click",()=>{if(activePositionTicker)void loadPosition(activePositionTicker)});
$$("[data-range]").forEach(button=>button.addEventListener("click",()=>{positionChartRange=button.dataset.range;$$("[data-range]").forEach(item=>item.classList.toggle("active",item===button));if(positionChartData)renderPriceChart()}));

async function loadPosition(ticker){
 activePositionTicker=ticker;positionChartData=null;$("#position-loading").hidden=false;$("#position-error").hidden=true;$("#position-content").hidden=true;$("#position-actions").hidden=true;
 showView("position");$$(".nav-item[data-view]").forEach(button=>button.classList.toggle("active",button.dataset.view==="holdings"));
 $("#position-title").textContent=ticker;$("#position-subtitle").textContent="Loading position details…";
 void loadPositionNews(ticker);holdingAnalysisRows=[];$("#holding-ai-results").replaceChildren(el("p","empty-note","Loading saved AI reviews…"));$("#holding-ai-panel").hidden=false;void loadHoldingAnalyses(ticker);
 try{
  const summary=dashboardData?.report.positions.find(item=>item.portfolio.ticker===ticker);
  if(!summary)throw new Error("This position is not present in the latest portfolio report. Refresh Holdings and try again.");
  const isMmf=summary.assetType==="mmf";
  const response=isMmf?null:await fetch("/api/positions/"+encodeURIComponent(ticker)+"/chart",{headers:{Accept:"application/json"},cache:"no-store"});
  const data=isMmf?null:await response.json();
  if(response&&!response.ok)throw new Error(data.message||data.error||"Position analysis could not be loaded.");
  positionChartData=data;activeChartLevels=new Set(["averageCost","stopLoss","technicalStop","trailingStop","gainLockFloor","takeProfit1","takeProfit2"]);
  $("#position-title").textContent=summary.name||ticker;
  $("#position-subtitle").textContent=ticker+" · "+summary.assetType.toUpperCase()+" · "+summary.portfolio.currency+" · "+(isMmf?"Manual NAV valuation":(data.source||"unavailable")+" · "+(data.asOf||"undated"));
  const p=summary.portfolio,currency=p.currency,format=value=>value===null||value===undefined?"N/A":money(value,currency,currency==="MYR"&&value<1?3:2);
  $("#position-management-chip").textContent=summary.management.status.replaceAll("_"," ");$("#position-management-chip").className="status-chip "+statusClass(summary.management.status);
  const accounting=$("#position-accounting");accounting.replaceChildren();
  const facts=[["Quantity",number(p.quantity,4)],["Average cost",format(p.averageCost)],["Cost basis",format(p.costBasis)],["Latest value",format(p.marketValue)],["Unrealised P/L",p.unrealizedPnl===null?"N/A":signedMoney(p.unrealizedPnl,currency)],["Return",p.unrealizedReturnPct===null?"N/A":(p.unrealizedReturnPct>0?"+":"")+number(p.unrealizedReturnPct,2)+"%"],["Portfolio weight",p.weightPct===null?"N/A":number(p.weightPct,2)+"%"],["Realised P/L",p.realizedHistoryComplete?signedMoney(p.realizedPnl??0,currency):"History incomplete"]];
  for(const [label,value] of facts){const cell=el("div","position-accounting-cell");cell.append(el("span","",label),el("strong","",value));accounting.append(cell)}
  $("#position-actions").hidden=false;$("#position-nav").hidden=!isMmf;$("#position-accumulate").hidden=isMmf;$("#position-buy").hidden=isMmf;$("#position-sell").hidden=false;$("#position-sell").textContent=isMmf?"Sell / Redeem":"Sell";
  $("#mmf-detail-panel").hidden=!isMmf;$("#equity-analysis-content").hidden=isMmf;$("#holding-ai-panel").hidden=isMmf;$("#decision-panel").hidden=isMmf;if(!isMmf)renderDecisionPanel(summary);
  if(isMmf){
   $("#mmf-detail-note").textContent=summary.management.title+". "+summary.management.action+" Money-market fund valuation uses the recorded manual NAV. There is no Yahoo equity candle chart or technical TP/SL overlay. Update NAV to record a new valuation.";
   $("#position-advice-title").textContent=summary.management.title;$("#position-advice").textContent=summary.management.action;
   $("#position-indicators").replaceChildren(el("p","empty-note","Technical indicators are not applicable to manual MMF NAV."));
   $("#position-history").replaceChildren(el("p","empty-note","No equity-style TP/SL monitoring history applies to this fund."));
  }else{
   $("#chart-title").textContent=ticker+" price and TP/SL levels";$("#chart-asof").textContent="Daily close · "+(data.asOf||"undated");
   $("#position-advice-title").textContent=data.management?.title||"Management view";$("#position-advice").textContent=data.management?.action||"No management note available.";
   renderPositionLevels(data,p);renderIndicators(data);renderEvidenceImprovement(data);renderPositionHistory(data);renderPriceChart();
  }
  await loadPositionTransactions(ticker);
  $("#position-loading").hidden=true;$("#position-content").hidden=false;
 }catch(error){
  $("#position-loading").hidden=true;$("#position-error").hidden=false;
  $("#position-error-message").textContent=error instanceof Error?error.message:"Please try again.";
 }
}
async function loadPositionTransactions(ticker){
 const root=$("#position-transactions");root.replaceChildren(el("p","empty-note","Loading transactions…"));
 try{
  const response=await fetch("/api/activity?ticker="+encodeURIComponent(ticker)+"&limit=100",{headers:{Accept:"application/json"},cache:"no-store"}),data=await response.json();
  if(!response.ok)throw new Error(data.message||data.error||"Position activity could not be loaded.");
  root.replaceChildren();const rows=data.transactions||[];
  if(!rows.length){root.append(el("p","empty-note","No buy or sell transactions recorded for this position."));return}
  const positionCurrency=dashboardData?.report.positions.find(item=>item.portfolio.ticker===ticker)?.portfolio.currency||"USD";for(const item of rows){const row=el("article","activity-row"),main=el("div","activity-main"),currency=item.currency||positionCurrency;main.append(el("strong","",item.ticker),el("span","status-chip "+(item.side==="buy"?"positive":"warning"),item.side.toUpperCase()));row.append(main,el("strong","",money(item.qty*item.price,currency)),el("p","", "#"+item.id+" · "+number(item.qty,4)+" units × "+money(item.price,currency)+" · Fee "+number(item.fee,2)+(currency==="USD"?" · FX MYR/USD "+(item.usd_myr_rate==null?"missing · set with /fxrate "+item.id+" 4.50":number(item.usd_myr_rate,4)):"")),el("small","",new Date(item.ts).toLocaleString("en-MY",{dateStyle:"medium",timeStyle:"short"})));root.append(row)}
 }catch(error){root.replaceChildren(el("p","form-error",error instanceof Error?error.message:"Position activity could not be loaded."))}
}

function svgNode(tag,attributes={},text){
 const node=document.createElementNS("http://www.w3.org/2000/svg",tag);
 for(const [key,value] of Object.entries(attributes))node.setAttribute(key,String(value));
 if(text!==undefined)node.textContent=text;
 return node;
}
function renderPriceChart(){
 const data=positionChartData;if(!data)return;
 const limits={ "1m":21,"3m":63,"6m":126,"1y":260 },all=data.candles||[],candles=all.slice(-limits[positionChartRange]);
 const root=$("#price-chart");root.replaceChildren();
 if(!candles.length){root.append(el("p","empty-note","No dated daily price observations are available for this position."));$("#selected-candle").textContent="";return}
 const width=900,height=330,left=24,right=770,top=24,bottom=270,levels=data.levels||{};
 const levelDefs=[
  ["averageCost","Average cost","level-average"],["technicalStop","Technical stop","level-technical"],["stopLoss","Effective stop-loss","level-stop"],["trailingStop","Trailing stop","level-trailing"],["gainLockFloor","Gain-lock floor","level-gainlock"],["takeProfit1","Take profit 1","level-target"],["takeProfit2","Take profit 2","level-target2"]
 ];
 const visible=levelDefs.filter(([key])=>activeChartLevels.has(key)&&Number.isFinite(levels[key]));
 const values=candles.flatMap(c=>[c.high,c.low,c.close]).concat(visible.map(([key])=>levels[key]));
 let min=Math.min(...values),max=Math.max(...values);if(min===max){min*=.99;max*=1.01}const pad=(max-min)*.08;min-=pad;max+=pad;
 const x=index=>left+(candles.length<=1?0:index/(candles.length-1))*(right-left);
 const y=value=>bottom-((value-min)/(max-min))*(bottom-top);
 const svg=svgNode("svg",{viewBox:"0 0 900 330",class:"chart-svg",role:"slider",tabindex:"0","aria-label":data.ticker+" daily closing price history. Use left and right arrow keys to inspect dates.","aria-valuemin":"0","aria-valuemax":String(candles.length-1),"aria-valuenow":String(candles.length-1),"aria-valuetext":candles[candles.length-1].date+" close "+number(candles[candles.length-1].close,2)});
 for(let i=0;i<=4;i++){const val=min+(max-min)*i/4,yy=y(val);svg.append(svgNode("line",{x1:left,y1:yy,x2:right,y2:yy,class:"chart-gridline"}));svg.append(svgNode("text",{x:left,y:yy-5,class:"chart-axis-label"},number(val,data.currency==="MYR"&&max<1?3:2)))}
 const path=candles.map((c,i)=>(i?"L":"M")+x(i).toFixed(2)+" "+y(c.close).toFixed(2)).join(" ");
 const defs=svgNode("defs"),gradient=svgNode("linearGradient",{id:"position-area-gradient",x1:"0",x2:"0",y1:"0",y2:"1"});gradient.append(svgNode("stop",{offset:"0%","stop-color":"#69d8d0","stop-opacity":".24"}),svgNode("stop",{offset:"100%","stop-color":"#69d8d0","stop-opacity":"0"}));defs.append(gradient);svg.append(defs);candles.forEach((c,i)=>svg.append(svgNode("line",{x1:x(i),x2:x(i),y1:y(c.high),y2:y(c.low),class:"chart-session-range"})));const areaPath=path+" L"+x(candles.length-1)+" "+bottom+" L"+x(0)+" "+bottom+" Z";svg.append(svgNode("path",{d:areaPath,class:"chart-area-fill"}),svgNode("path",{d:path,class:"chart-price-line"}));
 for(const [key,label,className] of visible){
  const yy=y(levels[key]);svg.append(svgNode("line",{x1:left,y1:yy,x2:right,y2:yy,class:"chart-level "+className}));
  svg.append(svgNode("text",{x:right+9,y:yy+4,class:"chart-level-label "+className},label+" "+number(levels[key],data.currency==="MYR"&&levels[key]<1?3:2)));
 }
 const latestIndex=candles.length-1,selected=svgNode("circle",{cx:x(latestIndex),cy:y(candles[latestIndex].close),r:5,class:"chart-selected-dot"});
 svg.append(selected);
 const firstDate=candles[0].date,lastDate=candles[candles.length-1].date;
 svg.append(svgNode("text",{x:left,y:310,class:"chart-axis-label"},firstDate));
 svg.append(svgNode("text",{x:right,y:310,class:"chart-axis-label","text-anchor":"end"},lastDate));
 svg.addEventListener("pointerdown",event=>{
  const rect=svg.getBoundingClientRect(),plotLeft=rect.left+rect.width*left/900,plotWidth=rect.width*(right-left)/900,ratio=Math.max(0,Math.min(1,(event.clientX-plotLeft)/plotWidth));
  const index=Math.round(ratio*(candles.length-1)),candle=candles[index];
  selected.setAttribute("cx",x(index));selected.setAttribute("cy",y(candle.close));svg.setAttribute("aria-valuenow",String(index));svg.setAttribute("aria-valuetext",candle.date+" close "+number(candle.close,2));
  showSelectedCandle(candle,data.currency);
 });
 svg.addEventListener("keydown",event=>{if(!["ArrowLeft","ArrowRight","Home","End"].includes(event.key))return;event.preventDefault();const current=Number(svg.getAttribute("aria-valuenow")||candles.length-1),next=event.key==="Home"?0:event.key==="End"?candles.length-1:Math.max(0,Math.min(candles.length-1,current+(event.key==="ArrowLeft"?-1:1))),candle=candles[next];selected.setAttribute("cx",x(next));selected.setAttribute("cy",y(candle.close));svg.setAttribute("aria-valuenow",String(next));svg.setAttribute("aria-valuetext",candle.date+" close "+number(candle.close,2));showSelectedCandle(candle,data.currency)});
 root.append(svg);
 showSelectedCandle(candles[candles.length-1],data.currency);
 renderChartLegend(levelDefs);
 const table=el("div","chart-data-table");
 const latestRows=candles.slice(-5).reverse();
 const tableEl=document.createElement("table"),thead=document.createElement("thead"),tbody=document.createElement("tbody"),head=document.createElement("tr");
 for(const label of ["Date","High","Low","Close"])head.append(el("th","",label));thead.append(head);
 for(const candle of latestRows){const tr=document.createElement("tr");for(const value of [candle.date,number(candle.high,2),number(candle.low,2),number(candle.close,2)])tr.append(el("td","",value));tbody.append(tr)}
 tableEl.append(thead,tbody);table.append(tableEl);root.append(table);
}
function showSelectedCandle(candle,currency){
 const root=$("#selected-candle");root.replaceChildren();
 root.append(el("strong","",candle.date),el("span","", "High "+money(candle.high,currency)),el("span","", "Low "+money(candle.low,currency)),el("span","", "Close "+money(candle.close,currency)));
}
function renderChartLegend(defs){
 const root=$("#chart-legend");root.replaceChildren();
 for(const [key,label,className] of defs){
  const button=el("button","legend-toggle "+(activeChartLevels.has(key)?"active":""));
  button.type="button";button.dataset.level=key;button.append(el("span","legend-dot "+className),document.createTextNode(label));
  button.addEventListener("click",()=>{if(activeChartLevels.has(key))activeChartLevels.delete(key);else activeChartLevels.add(key);renderPriceChart()});
  root.append(button);
 }
}
function renderPositionLevels(data,portfolio){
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
function renderIndicators(data){
 const root=$("#position-indicators");root.replaceChildren();const i=data.indicators||{};
 const items=[["RSI 14",i.rsi14],["ATR 14",i.atr14],["ATR %",i.atrPct],["Signal",i.signal?.label||"Insufficient data"]];
 for(const [label,value] of items){const cell=el("div","indicator-cell");cell.append(el("span","",label),el("strong","",value===null||value===undefined?"N/A":typeof value==="number"?number(value,2):String(value)));root.append(cell)}
}

function renderEvidenceImprovement(data){
 const root=$("#evidence-improvement");if(!root)return;root.replaceChildren();
 const evidence=data.evidence;
 if(!evidence||!Array.isArray(evidence.dimensions)){root.append(el("p","empty-note","Evidence breakdown is unavailable for this review."));return}
 const head=el("div","evidence-plan-summary"),score=el("strong","evidence-plan-score",String(evidence.score)+"/100"),confidence=el("span","status-chip "+(evidence.confidence==="high"?"positive":evidence.confidence==="moderate"?"warning":"danger"),String(evidence.confidence||"low").toUpperCase());
 head.append(score,confidence,el("span","muted","Evidence quality, not probability of profit"));root.append(head);
 const list=el("div","evidence-dimension-list");
 for(const item of evidence.dimensions){
  const row=el("article","evidence-dimension"),top=el("div","evidence-dimension-top");
  top.append(el("strong","",item.label),el("span","evidence-points",item.status==="pending"?"Pending data":item.points+"/"+item.maxPoints));
  if(item.status==="provisional")top.append(el("span","status-chip warning","Provisional"));
  else if(item.status==="adverse")top.append(el("span","status-chip danger","Adverse"));
  else if(item.status==="pending")top.append(el("span","status-chip neutral","Unassessed"));
  const track=el("div","evidence-meter"),fill=el("span","evidence-meter-fill");
  fill.style.width=Math.max(0,Math.min(100,item.maxPoints>0?item.points/item.maxPoints*100:0))+"%";
  track.append(fill);
  row.append(top,track,el("p","evidence-dimension-detail",item.detail));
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

function renderPositionHistory(data){
 const root=$("#position-history");root.replaceChildren();const history=(data.history||[]).slice(-5).reverse();
 if(!history.length){root.append(el("p","empty-note","No dated monitoring snapshots have been recorded for this position yet."));return}
 root.append(el("p","muted","Last five dated reviews · evidence score measures data quality, not probability of profit."));
 for(const item of history){const row=el("div","history-row"),top=el("div","history-row-top");top.append(el("strong","",item.as_of_date),chip(item.status));if(item.evidence_confidence){const confidence=el("span","evidence-history-confidence",String(item.evidence_score??"N/A")+"/100 · "+item.evidence_confidence.toUpperCase());confidence.setAttribute("aria-label","Evidence confidence "+item.evidence_confidence+", score "+(item.evidence_score??"not available")+" out of 100, not a probability of profit");top.append(confidence)}else top.append(el("span","muted","Evidence not recorded"));
  const details=el("span","", "Close "+(item.close_price===null?"N/A":money(item.close_price,data.currency))+" · Stop "+(item.stop_loss===null?"N/A":money(item.stop_loss,data.currency))+" · TP1 "+(item.take_profit1===null?"N/A":money(item.take_profit1,data.currency))+" · TP2 "+(item.take_profit2===null?"N/A":money(item.take_profit2,data.currency)));row.append(top,details);root.append(row)}
}

/* ---------- News (headline discovery, never changes calculated levels) ---------- */
let newsLoading=false;
function relativeAge(iso){if(!iso)return"undated";const ms=Date.now()-Date.parse(iso);if(!Number.isFinite(ms)||ms<0)return"undated";const h=Math.floor(ms/3600000);if(h<1)return"under 1h ago";if(h<48)return h+"h ago";return Math.floor(h/24)+"d ago"}
function safeHttps(url){try{const parsed=new URL(url);return parsed.protocol==="https:"?parsed.toString():null}catch{return null}}
function renderNewsInto(root,news,{limit=3,onRetry}={}){
 root.replaceChildren();
 if(!news||!Array.isArray(news.positions)||!news.positions.length){root.append(el("p","empty-note","No held equities or ETFs to look up headlines for."));return}
 const cov=news.coverage||{requested:news.positions.length,successful:0};
 root.append(el("p","muted news-coverage","Headlines loaded for "+cov.successful+" of "+cov.requested+" holding"+(cov.requested===1?"":"s")+". Open the publisher before acting; headlines do not change stops or targets."));
 for(const position of news.positions){
  const block=el("article","news-block"),head=el("div","news-head");
  head.append(el("strong","",position.ticker),el("span","muted",position.name&&position.name!==position.ticker?position.name:""));
  if(position.newsStatus==="unavailable"){head.append(el("span","status-chip danger","Unavailable"));block.append(head);block.append(el("p","news-empty","News providers did not respond for this ticker. This is not evidence of no news."));if(onRetry){const retry=el("button","secondary-button news-retry","Retry");retry.type="button";retry.addEventListener("click",()=>onRetry(position.ticker));block.append(retry)}root.append(block);continue}
  if(position.retrievalError)head.append(el("span","status-chip warning","Cached"));
  block.append(head);
  if(position.retrievalError)block.append(el("p","news-empty",position.retrievalError));
  if(!position.articles.length){block.append(el("p","news-empty","No recent headlines found (not evidence of no material news)."));root.append(block);continue}
  const list=el("ul","news-list");
  for(const article of position.articles.slice(0,limit)){
   const item=el("li","news-item"),href=safeHttps(article.url);
   if(href){const link=el("a","news-link",article.title);link.href=href;link.target="_blank";link.rel="noopener noreferrer";item.append(link)}else item.append(el("span","news-link",article.title));
   const meta=el("div","news-meta");meta.append(el("span","muted",article.publisher+" · "+relativeAge(article.publishedAt)));
   if(article.materiality==="high")meta.append(el("span","status-chip warning","Verify first"));
   if(article.headlineTone==="potentially_negative")meta.append(el("span","status-chip danger","Negative wording"));else if(article.headlineTone==="potentially_positive")meta.append(el("span","status-chip positive","Positive wording"));
   item.append(meta);list.append(item);
  }
  block.append(list);root.append(block);
 }
}
async function fetchNews(ticker,forceRefresh=false){
 const params=new URLSearchParams();if(ticker)params.set("ticker",ticker);if(forceRefresh)params.set("refresh","1");
 const response=await fetch("/api/news"+(params.toString()?"?"+params.toString():""),{headers:{Accept:"application/json"},cache:"no-store"});
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(data.message||"Headlines could not be loaded right now.");
 return data.news;
}
async function loadNews(forceRefresh=false){
 if(newsLoading)return;newsLoading=true;
 const root=$("#news-content"),button=$("#news-refresh");button.disabled=true;
 root.replaceChildren(el("p","empty-note","Loading headlines…"));
 try{renderNewsInto(root,await fetchNews(null,forceRefresh),{limit:3,onRetry:()=>void loadNews(true)})}
 catch(error){root.replaceChildren();root.append(el("p","empty-note",(error instanceof Error?error.message:"Headlines could not be loaded.")+" Your portfolio data is unaffected."));const retry=el("button","secondary-button news-retry","Try again");retry.type="button";retry.addEventListener("click",()=>void loadNews());root.append(retry)}
 finally{newsLoading=false;button.disabled=false}
}
async function loadPositionNews(ticker,forceRefresh=false){
 const root=$("#position-news"),button=$("#position-news-refresh");button.disabled=true;
 root.replaceChildren(el("p","empty-note","Loading headlines…"));
 try{renderNewsInto(root,await fetchNews(ticker,forceRefresh),{limit:6,onRetry:()=>void loadPositionNews(ticker,true)})}
 catch(error){root.replaceChildren(el("p","empty-note",(error instanceof Error?error.message:"Headlines could not be loaded.")+" Your position data is unaffected."))}
 finally{button.disabled=false}
}
$("#news-refresh").addEventListener("click",()=>void loadNews(true));
$("#position-news-refresh").addEventListener("click",()=>{if(activePositionTicker)void loadPositionNews(activePositionTicker,true)});

let holdingAnalysisLoading=false,holdingAnalysisRows=[];
function renderHoldingAnalyses(){
 const root=$("#holding-ai-results");root.replaceChildren();
 if(!holdingAnalysisRows.length){root.append(el("p","empty-note","No saved AI analysis for this holding yet. Select Analyse with AI to create the first saved review."));$("#holding-ai-updated").textContent="No saved analysis yet.";$("#holding-ai-run").textContent="Analyse with AI";return}
 const latest=holdingAnalysisRows[0];$("#holding-ai-updated").textContent="Last saved "+new Date(latest.createdAt).toLocaleString("en-MY")+" · "+(latest.model||"Gemini");
 $("#holding-ai-run").textContent="Refresh AI analysis";
 holdingAnalysisRows.forEach((record,index)=>{
  const card=el("article","holding-analysis-record"),details=document.createElement("details");details.open=index===0;
  const summary=document.createElement("summary");summary.append(el("strong","",index===0?"Latest saved review":"Previous review"),el("span","muted",new Date(record.createdAt).toLocaleString("en-MY")+" · "+(record.model||"Gemini")));details.append(summary);
  const content=el("div","holding-analysis-copy");content.append(renderMarkdown(record.text||"No analysis text was saved."));
  const snapshot=record.newsSnapshot||{},positions=Array.isArray(snapshot.positions)?snapshot.positions:[],position=positions[0],articles=Array.isArray(position?.articles)?position.articles:[];
  const news=el("section","holding-ai-sources"),heading=el("div","holding-ai-sources-heading");
  heading.append(el("strong","","Saved source headlines"),el("span","muted",snapshot.retrievedAt?"Retrieved "+new Date(snapshot.retrievedAt).toLocaleString("en-MY"):"Retrieval time unavailable"));news.append(heading);
  if(position?.retrievalError)news.append(el("p","news-empty",position.retrievalError));
  if(position?.newsStatus==="unavailable")news.append(el("p","news-empty","News retrieval unavailable. This is not evidence that no news exists."));
  else if(!articles.length)news.append(el("p","news-empty","No usable headlines were saved for this run. This is not evidence that no material news exists."));
  else{
   const list=el("ul","news-list");
   articles.forEach(article=>{
    const item=el("li","news-item"),href=safeHttps(article.url);
    if(href){const link=el("a","news-link",article.title);link.href=href;link.target="_blank";link.rel="noopener noreferrer";item.append(link)}else item.append(el("span","news-link",article.title));
    const meta=el("div","news-meta");meta.append(el("span","muted",(article.publisher||"Unknown publisher")+" · "+(article.publishedAt?new Date(article.publishedAt).toLocaleString("en-MY"):"undated")+" · "+(article.source||"RSS")));
    if(article.materiality==="high")meta.append(el("span","status-chip warning","Verify first"));item.append(meta);list.append(item);
   });news.append(list);
  }
  if(snapshot.coverage?.partialTickers?.length)news.append(el("p","form-warning","Partial provider coverage: Google News was in cooldown for this result."));
  content.append(news);details.append(content);card.append(details);root.append(card);
 });
}
async function loadHoldingAnalyses(ticker){
 const root=$("#holding-ai-results");root.replaceChildren(el("p","empty-note","Loading saved AI reviews…"));
 try{
  const response=await fetch("/api/positions/"+encodeURIComponent(ticker)+"/analyses",{headers:{Accept:"application/json"},cache:"no-store"}),data=await response.json();
  if(!response.ok)throw new Error(data.message||data.error||"Saved analyses could not be loaded.");
  if(activePositionTicker!==ticker)return;
  holdingAnalysisRows=Array.isArray(data.analyses)?data.analyses:[];renderHoldingAnalyses();
 }catch(error){root.replaceChildren(el("p","news-empty",error instanceof Error?error.message:"Saved analyses could not be loaded."))}
}
async function runHoldingAnalysis(ticker){
 if(holdingAnalysisLoading||!ticker)return;
 holdingAnalysisLoading=true;const button=$("#holding-ai-run"),old=button.textContent;button.disabled=true;button.textContent="Analysing…";
 $("#holding-ai-results").replaceChildren(el("p","empty-note","Refreshing headlines and preparing a saved AI review. This may take a little while."));
 try{
  const response=await fetch("/api/positions/"+encodeURIComponent(ticker)+"/analyse",{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({refreshNews:true}),cache:"no-store"});
  const data=await response.json();if(!response.ok)throw new Error(data.message||data.error||"AI analysis could not be generated.");
  if(activePositionTicker!==ticker)return;
  holdingAnalysisRows=[data.analysis,...holdingAnalysisRows.filter(item=>item.id!==data.analysis.id)];renderHoldingAnalyses();notify("AI review and source headlines saved for "+ticker+".");
 }catch(error){$("#holding-ai-results").replaceChildren(el("p","form-error",error instanceof Error?error.message:"AI analysis could not be generated. Your previous saved reviews remain available."));}
 finally{holdingAnalysisLoading=false;button.disabled=false;button.textContent=holdingAnalysisRows.length?"Refresh AI analysis":old;}
}
$("#holding-ai-run").addEventListener("click",()=>{if(activePositionTicker)void runHoldingAnalysis(activePositionTicker)});
$("#holding-ai-reload").addEventListener("click",()=>{if(activePositionTicker)void loadHoldingAnalyses(activePositionTicker)});


async function loadDashboard(showNotice=false){
 if(refreshing)return;refreshing=true;
 $("#dashboard-error").hidden=true;
 if(!dashboardData)$("#dashboard-loading").hidden=false;
 $("#refresh-button").disabled=true;
 try{
  const response=await fetch("/api/dashboard",{headers:{Accept:"application/json"},cache:"no-store"});
  const data=await response.json();
  if(!response.ok){const error=new Error(data.message||data.error||(response.status===401||response.status===403?"Access required":"Dashboard request failed"));error.status=response.status;throw error;}
  if(!data.report||!Array.isArray(data.report.positions)||!Array.isArray(data.report.currencies))throw new Error("The dashboard response was incomplete.");
  dashboardData=data;
  renderDashboard(data);
  $("#dashboard-loading").hidden=true;$("#dashboard-content").hidden=false;
  if(showNotice)notify("Portfolio refreshed.");
  void loadNews();
 }catch(error){
  $("#dashboard-loading").hidden=true;$("#dashboard-content").hidden=true;
  $("#dashboard-error").hidden=false;
  const status=error?.status;
  $("#dashboard-error").querySelector("strong").textContent=status===401||status===403?"Access required":"Could not load portfolio";
  $("#dashboard-error-message").textContent=status===401||status===403?"Your secure session may have expired. Sign in through Cloudflare Access, then retry.":error instanceof Error?error.message:"Please try again.";
 }finally{refreshing=false;$("#refresh-button").disabled=false}
}

function appendInline(parent,text){
 const tick=String.fromCharCode(96);
 const re=new RegExp("(\\[[^\\]]+\\]\\(https:\\/\\/[^)\\s]+\\)|\\*\\*[^*]+\\*\\*|"+tick+"[^"+tick+"]+"+tick+"|\\*[^*]+\\*)","g");let at=0;
 for(const match of text.matchAll(re)){
  if(match.index>at)parent.append(document.createTextNode(text.slice(at,match.index)));
  const raw=match[0];let node;
  if(raw.startsWith("[")){
   const parsed=raw.match(/^\[([^\]]+)\]\((https:\/\/[^)\s]+)\)$/);
   if(parsed){try{const url=new URL(parsed[2]);if(url.protocol==="https:"){node=document.createElement("a");node.href=url.toString();node.target="_blank";node.rel="noopener noreferrer";node.textContent=parsed[1]}}catch{}}
   if(!node)node=document.createTextNode(raw);
  }else if(raw.startsWith("**")){node=document.createElement("strong");node.textContent=raw.slice(2,-2)}
  else if(raw.startsWith(tick)){node=document.createElement("code");node.textContent=raw.slice(1,-1)}
  else{node=document.createElement("em");node.textContent=raw.slice(1,-1)}
  parent.append(node);at=match.index+raw.length;
 }
 if(at<text.length)parent.append(document.createTextNode(text.slice(at)));
}
function renderTable(lines){const wrap=el("div","table-scroll"),table=document.createElement("table"),head=document.createElement("thead"),body=document.createElement("tbody");const cells=line=>line.trim().replace(/^\||\|$/g,"").split("|").map(x=>x.trim());const hr=document.createElement("tr");for(const value of cells(lines[0]))hr.append(el("th","",value));head.append(hr);for(const line of lines.slice(2)){const tr=document.createElement("tr");for(const value of cells(line)){const td=document.createElement("td");appendInline(td,value);tr.append(td)}body.append(tr)}table.append(head,body);wrap.append(table);return wrap}
function renderMarkdown(content){const fragment=document.createDocumentFragment(),lines=String(content).replace(/\r/g,"").split("\n");for(let i=0;i<lines.length;){const line=lines[i],trim=line.trim();if(!trim){i++;continue}if(trim.startsWith(":::details ")){const details=document.createElement("details"),summary=el("summary","",trim.slice(11)),body=document.createElement("div"),inner=[];i++;while(i<lines.length&&lines[i].trim()!==":::")inner.push(lines[i++]);if(i<lines.length)i++;body.append(renderMarkdown(inner.join("\n")));details.append(summary,body);fragment.append(details);continue}if(line.includes("|")&&i+1<lines.length&&/^\s*\|?\s*:?-{3,}/.test(lines[i+1])){const group=[line];i+=2;while(i<lines.length&&lines[i].includes("|"))group.push(lines[i++]);fragment.append(renderTable(group));continue}if(/^#{1,4}\s/.test(trim)){const level=Math.min(4,trim.match(/^#+/)[0].length),h=document.createElement("h"+level);appendInline(h,trim.replace(/^#{1,4}\s*/,""));fragment.append(h);i++;continue}if(/^[-*]\s/.test(trim)){const list=document.createElement("ul");while(i<lines.length&&/^\s*[-*]\s/.test(lines[i])){const li=document.createElement("li");appendInline(li,lines[i++].replace(/^\s*[-*]\s/,""));list.append(li)}fragment.append(list);continue}if(/^\d+\.\s/.test(trim)){const list=document.createElement("ol");while(i<lines.length&&/^\s*\d+\.\s/.test(lines[i])){const li=document.createElement("li");appendInline(li,lines[i++].replace(/^\s*\d+\.\s/,""));list.append(li)}fragment.append(list);continue}const p=document.createElement("p");appendInline(p,trim);fragment.append(p);i++}return fragment}
async function copyReply(content,button){const original=button.textContent;try{if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(String(content))}else{const helper=el("textarea","");helper.value=String(content);helper.setAttribute("readonly","");helper.style.position="fixed";helper.style.opacity="0";document.body.append(helper);helper.select();const copied=document.execCommand("copy");helper.remove();if(!copied)throw new Error("Clipboard unavailable")}button.textContent="Copied";notify("Assistant reply copied.");window.setTimeout(()=>{button.textContent=original},1800)}catch{notify("Could not copy this reply. Please select the text and copy it manually.")}}
function addMessage(role,content){const article=el("article","message "+role),avatar=el("div","message-avatar",role==="user"?"Y":"S"),body=el("div","message-body"),bubble=el("div","message-bubble");avatar.setAttribute("aria-hidden","true");bubble.append(renderMarkdown(content));body.append(bubble);if(role==="assistant"){const actions=el("div","message-actions"),copy=el("button","message-copy","Copy all");copy.type="button";copy.setAttribute("aria-label","Copy entire assistant reply");copy.addEventListener("click",()=>void copyReply(content,copy));actions.append(copy);body.append(actions)}article.append(avatar,body);messages.append(article);messages.scrollTop=messages.scrollHeight}
function showTyping(){const article=el("article","message assistant typing-message"),avatar=el("div","message-avatar","S"),bubble=el("div","message-bubble typing-bubble");article.id="typing-indicator";bubble.setAttribute("role","status");bubble.setAttribute("aria-label","Preparing portfolio response");for(let i=0;i<3;i++)bubble.append(el("span",""));article.append(avatar,bubble);messages.append(article);messages.scrollTop=messages.scrollHeight}
function hideTyping(){$("#typing-indicator")?.remove()}
async function loadHistory(){try{const response=await fetch("/api/history?session_id="+encodeURIComponent(sessionId()),{cache:"no-store"});if(!response.ok)return;const data=await response.json();if(!Array.isArray(data.messages)||!data.messages.length)return;messages.replaceChildren();for(const message of data.messages)if(["user","assistant"].includes(message.role)&&typeof message.content==="string")addMessage(message.role,message.content)}catch{/* Session history is best effort. */}}
async function sendMessage(message){if(!message||send.disabled)return;addMessage("user",message);input.value="";input.style.height="auto";send.disabled=true;send.querySelector("span").textContent="Sending";showTyping();try{const response=await fetch("/api/chat",{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({message,session_id:sessionId()})});const data=await response.json();hideTyping();if(!response.ok){notify(data.message||data.error||"Message could not be sent.");return}addMessage("assistant",data.reply)}catch{hideTyping();notify("Connection problem. Check your connection and try again.")}finally{send.disabled=false;send.querySelector("span").textContent="Send";input.focus()}}
form.addEventListener("submit",event=>{event.preventDefault();void sendMessage(input.value.trim())});
input.addEventListener("input",()=>{input.style.height="auto";input.style.height=Math.min(input.scrollHeight,130)+"px"});
input.addEventListener("keydown",event=>{if(event.key==="Enter"&&!event.shiftKey){event.preventDefault();form.requestSubmit()}});
$$("[data-prompt]").forEach(button=>button.addEventListener("click",()=>{input.value=button.dataset.prompt;input.style.height="auto";input.style.height=Math.min(input.scrollHeight,130)+"px";input.focus();input.setSelectionRange(input.value.length,input.value.length);input.scrollIntoView({behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"auto":"smooth",block:"nearest"})}));
loadHoldingPrefs();
void loadDashboard();
void loadHistory();

let pendingImportRows=[],importIdempotencyKey=null;
$("#download-template").addEventListener("click",()=>{
 const blob=new Blob(["ticker,name,asset_type,currency,yahoo_symbol,vol_class\nNVDA,NVIDIA,equity,USD,NVDA,normal\n"],{type:"text/csv;charset=utf-8"});
 const url=URL.createObjectURL(blob),link=document.createElement("a");
 link.href=url;link.download="sembang-position-template.csv";link.click();URL.revokeObjectURL(url);
});
$("#export-backup").addEventListener("click",()=>{window.location.assign("/api/export")});

let pendingRestoreBackup=null,restoreIdempotencyKey=null;
const restoreButton=$("#confirm-restore"),restoreInput=$("#restore-confirmation");
function renderRestorePreview(data){
 const root=$("#restore-preview");root.replaceChildren();root.hidden=false;
 root.append(el("p","", "Backup created: "+(data.exportedAt||"date not provided")));
 const names={holdings:"Holdings",transactions:"Trades",cashMovements:"Cash movements",dividends:"Dividend ledger",settings:"Settings",monitoringHistory:"Position monitoring history",trailingState:"Trailing-stop state",portfolioValueHistory:"Portfolio value history"};
 const list=el("div","import-preview-list");
 for(const [key,label] of Object.entries(names)){
  const row=el("div","import-preview-row");
  row.append(el("strong","",label),el("span","",(data.counts?.[key]??0)+" in backup · "+(data.current?.[({holdings:"holdings",transactions:"transactions",cashMovements:"cash_movements",dividends:"dividends",settings:"settings",monitoringHistory:"position_monitoring_history",trailingState:"position_trailing_state",portfolioValueHistory:"portfolio_value_history"})[key]]??0)+" currently"));
  list.append(row);
 }
 root.append(list,el("p","form-error","WARNING: Restoring replaces the current portfolio records shown above. Chat history and audit records are not replaced."));
 $("#restore-confirm-label").hidden=false;restoreButton.hidden=false;restoreButton.disabled=true;
}
$("#restore-file").addEventListener("change",async event=>{
 const file=event.target.files?.[0];pendingRestoreBackup=null;restoreIdempotencyKey=null;restoreButton.hidden=true;$("#restore-confirm-label").hidden=true;$("#restore-preview").hidden=true;restoreInput.value="";
 if(!file)return;
 if(file.size>5000000){notify("Backup file must be smaller than 5 MB.");event.target.value="";return}
 try{
  const backup=JSON.parse(await file.text());
  const response=await fetch("/api/restore/preview",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({backup}),cache:"no-store"});
  const data=await response.json();
  if(!response.ok||!data.valid)throw new Error((data.errors||[]).join(" ")||data.message||"This backup cannot be restored.");
  pendingRestoreBackup=backup;renderRestorePreview(data);
 }catch(error){$("#restore-preview").hidden=false;$("#restore-preview").replaceChildren(el("p","form-error",error instanceof Error?error.message:"Could not read this backup file."));}
});
restoreInput.addEventListener("input",()=>{
 restoreButton.disabled=!pendingRestoreBackup||restoreInput.value.trim().toUpperCase()!=="RESTORE PORTFOLIO";
});
restoreButton.addEventListener("click",async()=>{
 if(!pendingRestoreBackup||restoreInput.value.trim().toUpperCase()!=="RESTORE PORTFOLIO")return;
 restoreButton.disabled=true;restoreButton.textContent="Restoring…";if(!restoreIdempotencyKey)restoreIdempotencyKey=crypto.randomUUID();
 try{
  const response=await fetch("/api/restore/confirm",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json","Idempotency-Key":restoreIdempotencyKey},body:JSON.stringify({backup:pendingRestoreBackup,confirmation:"RESTORE PORTFOLIO"}),cache:"no-store"});
  const data=await response.json();
  if(!response.ok)throw new Error(data.message||data.error||"Restore failed.");
  pendingRestoreBackup=null;restoreIdempotencyKey=null;notify("Portfolio restored. Reloading your workspace.");window.location.reload();
 }catch(error){notify(error instanceof Error?error.message:"Restore failed. Check the dashboard before retrying.");restoreButton.disabled=false;restoreButton.textContent="Restore portfolio";}
});

function parseCsv(text){
 const rows=[];let row=[],value="",quoted=false;
 for(let i=0;i<text.length;i++){
  const char=text[i];
  if(quoted){if(char==='"'&&text[i+1]==='"'){value+='"';i++}else if(char==='"')quoted=false;else value+=char}
  else if(char==='"'&&value==="")quoted=true;
  else if(char===","){row.push(value);value=""}
  else if(char==="\n"){row.push(value.replace(/\r$/,""));if(row.some(cell=>cell.trim()!==""))rows.push(row);row=[];value=""}
  else value+=char;
 }
 if(quoted)throw new Error("The CSV contains an unclosed quoted field.");
 if(value!==""||row.length){row.push(value.replace(/\r$/,""));if(row.some(cell=>cell.trim()!==""))rows.push(row)}
 if(!rows.length)throw new Error("The CSV file is empty.");
 const headers=rows.shift().map(item=>item.trim().toLowerCase());
 const expected=["ticker","name","asset_type","currency","yahoo_symbol","vol_class"];
 if(expected.some(key=>!headers.includes(key)))throw new Error("CSV headers must include: "+expected.join(", ")+".");
 return rows.map(cells=>{
  const item={};headers.forEach((key,index)=>item[key]=String(cells[index]??"").trim());
  return{ticker:item.ticker,name:item.name,assetType:item.asset_type,currency:item.currency,yahooSymbol:item.yahoo_symbol||"",volClass:item.vol_class||"normal"};
 });
}
function showImportPreview(data){
 const root=$("#import-preview");root.replaceChildren();root.hidden=false;
 const summary=el("p","",data.valid?data.createdCount+" new position draft(s) ready to import.":"Import needs attention.");
 root.append(summary);
 if(data.conflicts?.length)root.append(el("p","form-error","Already exist and will not be overwritten: "+data.conflicts.join(", ")));
 for(const error of data.errors||[])root.append(el("p","form-error",error));
 if(data.rows?.length){
  const list=el("div","import-preview-list");
  for(const row of data.rows){const item=el("div","import-preview-row");item.append(el("strong","",row.ticker),el("span","",row.name+" · "+row.assetType.toUpperCase()+" · "+row.currency+" · zero quantity"));list.append(item)}
  root.append(list);
 }
 $("#confirm-import").hidden=!data.valid;$("#confirm-import").disabled=!data.valid||!data.createdCount;
}
$("#import-file").addEventListener("change",async event=>{
 const file=event.target.files?.[0];pendingImportRows=[];importIdempotencyKey=null;$("#confirm-import").hidden=true;$("#import-preview").hidden=true;
 if(!file)return;
 if(file.size>256000){notify("CSV must be smaller than 256 KB.");event.target.value="";return}
 try{
  const positions=parseCsv(await file.text());
  const response=await fetch("/api/import/preview",{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({positions}),cache:"no-store"});
  const data=await response.json();
  if(!response.ok&& !Array.isArray(data.errors))throw new Error(data.message||data.error||"Import preview failed.");
  pendingImportRows=data.rows||positions;
  showImportPreview(data);
 }catch(error){$("#import-preview").hidden=false;$("#import-preview").replaceChildren(el("p","form-error",error instanceof Error?error.message:"Could not read the CSV file."));}
});
$("#confirm-import").addEventListener("click",async()=>{
 if(!pendingImportRows.length)return;
 const button=$("#confirm-import");button.disabled=true;button.textContent="Importing…";if(!importIdempotencyKey)importIdempotencyKey=crypto.randomUUID();
 try{
  const response=await fetch("/api/import/confirm",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json","Idempotency-Key":importIdempotencyKey},body:JSON.stringify({positions:pendingImportRows}),cache:"no-store"});
  const data=await response.json();
  if(!response.ok)throw new Error(data.message||data.error||"Import could not be completed.");
  pendingImportRows=[];importIdempotencyKey=null;$("#import-file").value="";$("#import-preview").replaceChildren(el("p","status-chip positive",data.message));button.hidden=true;notify("Import completed.");await loadDashboard();
 }catch(error){notify(error instanceof Error?error.message:"Import failed. Refresh Holdings before retrying.");button.disabled=false;button.textContent="Confirm import";}
});


let loserMarkets=[];
function loserCurrency(market){return market.market==="US"?"USD":"MYR"}
function loserBudget(market){return Number($(market.market==="US"?"#losers-us-budget":"#losers-my-budget").value)}
const LOSER_SNAPSHOT_KEY="sembang-losers-snapshot-v2";
function persistLoserSnapshot(){
 try{
  const snapshot={version:2,savedAt:new Date().toISOString(),markets:loserMarkets.map(market=>({...market,candidates:(market.candidates||[]).map(({_row,...candidate})=>candidate)}))};
  localStorage.setItem(LOSER_SNAPSHOT_KEY,JSON.stringify(snapshot));
 }catch(error){console.warn("Could not persist daily losers snapshot",error)}
}
function restoreLoserSnapshot(){
 try{
  const raw=localStorage.getItem(LOSER_SNAPSHOT_KEY);if(!raw)return false;
  const saved=JSON.parse(raw);if(saved.version!==2||!Array.isArray(saved.markets)||!saved.markets.length)return false;
  loserMarkets=saved.markets;
  for(const market of loserMarkets){if(Number.isFinite(Number(market.analysisBudget))&&Number(market.analysisBudget)>0)$(market.market==="US"?"#losers-us-budget":"#losers-my-budget").value=String(market.analysisBudget)}
  renderLoserMarkets(loserMarkets);
  const savedAt=saved.savedAt?new Date(saved.savedAt).toLocaleString("en-MY"):"previous session";
  $("#losers-status").textContent="Showing saved US and Bursa lists and analysis from "+savedAt+". Nothing was fetched or recalculated. Use a market's Refresh analysis or Fetch latest lists when you want an update.";
  return true;
 }catch(error){console.warn("Could not restore daily losers snapshot",error);return false}
}
function renderSavedLoserResult(cell,result,market){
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
function renderLoserMarkets(markets){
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
function renderLoserBasketPlan(data){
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
async function submitLoserBasket(){
 const button=$("#losers-basket-plan"),root=$("#losers-basket-result");
 const totalBudget=Number($("#losers-basket-budget").value);
 const budgetCurrency=$("#losers-basket-currency").value;
 const maxNames=Number($("#losers-basket-max-names").value);
 const tickers=loserMarkets.flatMap(market=>(market.candidates||[])
  .filter(candidate=>candidate.losersV2?.plan?.losersVerdict==="candidate_stabilising")
  .map(candidate=>({market:market.market,ticker:candidate.ticker})));
 if(!Number.isFinite(totalBudget)||totalBudget<=0||!Number.isInteger(maxNames)||maxNames<1||maxNames>10){
  if(root)root.textContent="Enter a positive budget and a maximum of 1 to 10 names.";return;
 }
 if(!tickers.length){if(root)root.textContent="No V2 candidate_stabilising names are currently available.";return}
 button.disabled=true;button.textContent="Planning…";
 try{
  const response=await fetch("/api/opportunities/losers/plan",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({totalBudget,budgetCurrency,maxNames,tickers}),cache:"no-store"});
  const data=await response.json();
  if(!response.ok)throw new Error(data.message||data.error||"Basket planning is unavailable.");
  renderLoserBasketPlan(data);
 }catch(error){if(root)root.textContent=error instanceof Error?error.message:"Basket planning is unavailable."}
 finally{button.disabled=false;button.textContent="Plan basket"}
}
function renderLoserEvaluation(data){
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
async function loadLoserEvaluation(){
 const button=$("#losers-evaluation-load"),root=$("#losers-evaluation-result");
 button.disabled=true;button.textContent="Loading…";
 try{
  const response=await fetch("/api/opportunities/losers/evaluation",{headers:{"Accept":"application/json"},cache:"no-store"});
  const data=await response.json();
  if(!response.ok)throw new Error(data.message||data.error||"Live evaluation unavailable.");
  renderLoserEvaluation(data);
 }catch(error){if(root)root.textContent=error instanceof Error?error.message:"Live evaluation unavailable."}
 finally{button.disabled=false;button.textContent="Load evaluation"}
}
function showLoserFailure(cell,label,message){cell.replaceChildren(el("span","status-chip warning",label),el("small","loser-detail",message));cell.title=message}
async function analyseLoserMarket(market,button=null){
 const status=$("#losers-status"),marketStatus=$("#losers-results .loser-market[data-market='"+market.market+"'] .loser-market-status");
 const candidates=market.candidates||[],budget=loserBudget(market),ccy=loserCurrency(market);
 if(!Number.isFinite(budget)||budget<=0){status.textContent="Enter a positive "+ccy+" budget before refreshing this market.";return}
 market.analysisBudget=budget;
 if(button){button.disabled=true;button.textContent="Analysing…"}
 if(marketStatus)marketStatus.textContent="Refreshing legacy v1 results for the existing "+candidates.length+" tickers…";
 let done=0,failed=0;
 for(let offset=0;offset<candidates.length;offset+=2){
  await Promise.all(candidates.slice(offset,offset+2).map(async candidate=>{
   const cell=candidate._row?.querySelector(".loser-analysis");if(!cell)return;
   if(candidate.liquidityStatus!=="liquid"){
    const insufficient=candidate.liquidityStatus==="insufficient_data";
    const reason=Array.isArray(candidate.liquidityReasons)&&candidate.liquidityReasons.length?(market.market==="MY"?"Bursa hard filters not met: ":"US hard filters not met: ")+candidate.liquidityReasons.join("; ")+".":candidate.symbolResolutionError|| (insufficient?"Required Yahoo historical data is unavailable.":"Liquidity hard filters not met. Review the market data before proceeding.");
    candidate.analysisResult={status:"blocked",label:"Watchlist only",message:reason};renderSavedLoserResult(cell,candidate.analysisResult,market);done++;persistLoserSnapshot();return;
   }
   if(candidate.symbolResolutionError||!candidate.yahooSymbol){
    candidate.analysisResult={status:"failure",label:"Symbol unavailable",message:candidate.symbolResolutionError||"No verified Yahoo Finance symbol was resolved."};
    renderSavedLoserResult(cell,candidate.analysisResult,market);failed++;done++;persistLoserSnapshot();return;
   }
   cell.textContent="Analysing…";
   const payload={ticker:candidate.ticker,yahooSymbol:candidate.yahooSymbol,assetType:"equity",currency:ccy,volatilityClass:"auto",quantity:null,spend:budget};
   try{
    const response=await fetch("/api/opportunities/analyse",{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(payload),cache:"no-store"});
    const analysis=await response.json();if(!response.ok)throw new Error(analysis.message||analysis.error||"Analysis unavailable");
    const a=analysis.analysis,b=analysis.bracket;
    candidate.analysisResult={status:"success",verdict:a.verdict,quantity:a.estimatedQuantity,stopLoss:b.stopLoss,takeProfit1:b.takeProfit1,fee:analysis.feeEstimate?analysis.feeEstimate.totalKnownFees:null,reasons:a.reasons||[],analysedAt:new Date().toISOString()};
    renderSavedLoserResult(cell,candidate.analysisResult,market);persistLoserSnapshot();
   }catch(error){candidate.analysisResult={status:"failure",label:"Unavailable",message:error.message||"Analysis failed",analysedAt:new Date().toISOString()};renderSavedLoserResult(cell,candidate.analysisResult,market);failed++;persistLoserSnapshot()}
   done++;
  }));
  if(marketStatus)marketStatus.textContent="Legacy v1 analysis "+done+"/"+candidates.length+" completed · "+failed+" unavailable.";
 }
 market.analysisAt=new Date().toISOString();persistLoserSnapshot();
 const counts={potential:0,wait:0,avoid:0,other:0,watchlist:0};
 for(const candidate of candidates){const result=candidate.analysisResult;if(result?.status==="blocked"){counts.watchlist++;continue}if(result?.status!=="success")continue;if(result.verdict==="potential_setup")counts.potential++;else if(result.verdict==="wait_for_better_entry")counts.wait++;else if(result.verdict==="avoid_adding_risk")counts.avoid++;else counts.other++}
 const breakdown="Legacy v1: "+counts.potential+" potential setup · "+counts.wait+" wait for entry · "+counts.avoid+" avoid adding risk · "+counts.other+" other/incomplete · "+counts.watchlist+" watchlist-only (liquidity) · "+failed+" unavailable.";
 if(marketStatus)marketStatus.textContent="Completed "+done+"/"+candidates.length+" analyses. "+breakdown+" Saved on this device until you refresh.";
 if(marketStatus)marketStatus.title=breakdown;
 status.textContent=market.market+" analysis refreshed for "+candidates.length+" tickers. "+breakdown+" No new shortlist or AI selection was requested.";
 if(button){button.disabled=false;button.textContent="Refresh analysis"}
}
async function refreshLoserList(market){
 const button=$(market==="US"?"#losers-us-refresh":"#losers-my-refresh"),status=$("#losers-status");
 const budget=Number($(market==="US"?"#losers-us-budget":"#losers-my-budget").value);
 if(!Number.isFinite(budget)||budget<=0){status.textContent="Enter a positive "+(market==="US"?"USD":"MYR")+" budget before refreshing.";return}
 button.disabled=true;button.textContent=market==="US"?"Refreshing US…":"Refreshing Bursa…";
 status.textContent="Fetching the latest "+(market==="US"?"US":"Bursa")+" list only…";
 try{
  const response=await fetch("/api/opportunities/losers?market="+market+"&refresh=1",{headers:{Accept:"application/json"},cache:"no-store"}),data=await response.json();
  if(!response.ok)throw new Error(data.message||data.error||"List refresh failed.");
  const updated=(data.markets||[]).find(item=>item.market===market);
  if(!updated)throw new Error("No "+market+" result returned.");
  loserMarkets=[...loserMarkets.filter(item=>item.market!==market),updated].sort((x,y)=>x.market==="US"?-1:1);
  persistLoserSnapshot();renderLoserMarkets(loserMarkets);
  if(updated.error||!updated.candidates?.length){status.textContent=updated.error||"No eligible "+market+" decliners returned.";return}
  status.textContent=market+" list loaded. Running legacy v1 analysis…";
  await analyseLoserMarket(updated);
  status.textContent=market+" list refreshed. The other market list was not changed.";
 }catch(error){status.textContent=error.message||"List refresh failed."}
 finally{button.disabled=false;button.textContent=market==="US"?"Refresh US list":"Refresh Bursa list"}
}
async function runLoserBaselineBatch(){
 const button=$("#losers-run-baseline"),status=$("#losers-status");
 button.disabled=true;button.textContent="Running batch…";
 status.textContent="Validating up to 2 queued decliners against their original provider sessions. Existing liquidity and data-budget gates remain active…";
 try{
  const response=await fetch("/api/opportunities/losers/run-research",{method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json"},body:JSON.stringify({maxCandidates:2}),cache:"no-store"});
  const data=await response.json();
  if(!response.ok)throw new Error(data.message||data.error||"Manual baseline research could not run.");
  let queueText="";
  try{const queueResponse=await fetch("/api/opportunities/losers/queue-status",{headers:{Accept:"application/json"},cache:"no-store"});const queue=await queueResponse.json();if(queueResponse.ok&&queue.status==="ready")queueText=" Queue now: "+queue.queue.pending+" pending, "+queue.queue.processed+" processed, "+queue.queue.rejected+" rejected.";}catch{/* the run summary remains useful without a queue refresh */}
  status.textContent="Baseline batch complete. "+data.baselineQueueProcessed+" validated into the in-pool baseline · "+data.baselineQueueRejected+" rejected by hard filters · "+data.baselineQueueDeferred+" deferred. Yahoo symbols used: "+data.yahooSymbolsUsed+"/12."+queueText+" No portfolio data was changed.";
 }catch(error){status.textContent=error instanceof Error?error.message:"Manual baseline research failed."}
 finally{button.disabled=false;button.textContent="Run baseline batch (2)"}
}
function toggleOpportunitySizing(){const budget=$("#opportunity-sizing").value==="spend";$("#opportunity-quantity-field").hidden=budget;$("#opportunity-spend-field").hidden=!budget;$("#opportunity-form [name=quantity]").required=!budget;$("#opportunity-form [name=spend]").required=budget}
async function loadOpportunityCash(){
 const root=$("#opportunity-cash");root.replaceChildren(el("p","empty-note","Loading cash ledger…"));
 try{const response=await fetch("/api/cash-movements",{headers:{Accept:"application/json"},cache:"no-store"});const data=await response.json();if(!response.ok)throw new Error(data.message||data.error||"Cash balances unavailable");root.replaceChildren();for(const currency of ["USD","MYR"]){const amount=Number(data.balances?.find(row=>row.currency===currency)?.balance??0),card=el("article","cash-balance-card");card.append(el("span","",currency+" wallet"),el("strong","",money(amount,currency)));if(amount<0)card.append(el("small","","Negative cash balance"));root.append(card)}const combined=el("article","cash-balance-card");combined.append(el("span","","Combined buying power (MYR)"),el("strong","",data.combinedMyr===null?"Unverified":money(data.combinedMyr,"MYR")));combined.append(el("small","",data.usdMyrRate===null?"Fresh FX quote unavailable":"USD/MYR "+number(data.usdMyrRate,4)+" · "+data.fxAsOf));root.append(combined)}catch(error){root.replaceChildren(el("p","empty-note",error.message||"Cash balances unavailable"))}
}
function renderOpportunityWallets(cash){
 const root=$("#opportunity-cash");root.replaceChildren();
 for(const currency of ["USD","MYR"]){const amount=Number(cash.wallets?.[currency]??0),card=el("article","cash-balance-card");card.append(el("span","",currency+" wallet"),el("strong","",money(amount,currency)));root.append(card)}
 const card=el("article","cash-balance-card");card.append(el("span","","Combined buying power (MYR)"),el("strong","",cash.combinedMyr===null?"Unverified":money(cash.combinedMyr,"MYR")));
 if(cash.usdMyrRate!==null)card.append(el("small","","USD/MYR "+number(cash.usdMyrRate,4)+" · "+cash.fxAsOf));else card.append(el("small","","Fresh FX quote unavailable; foreign wallet not included"));
 root.append(card);
}
async function submitOpportunity(){
 const form=$("#opportunity-form"),button=$("#opportunity-submit"),data=new FormData(form),budget=$("#opportunity-sizing").value==="spend";
 const payload={ticker:String(data.get("ticker")||"").trim().toUpperCase(),assetType:data.get("assetType"),currency:data.get("currency"),volatilityClass:data.get("volatilityClass"),quantity:budget?null:Number(data.get("quantity")),spend:budget?Number(data.get("spend")):null};
 $("#opportunity-error").hidden=true;$("#opportunity-result").hidden=true;button.disabled=true;button.textContent="Analysing…";
 try{const response=await fetch("/api/opportunities/analyse",{method:"POST",headers:{"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify(payload),cache:"no-store"});const result=await response.json();if(!response.ok)throw new Error(result.message||result.error||"Opportunity analysis failed");renderOpportunity(result);renderOpportunityWallets(result.cash);}catch(error){const box=$("#opportunity-error");box.textContent=error.message||"Could not analyse this ticker. Check the symbol and try again.";box.hidden=false;}finally{button.disabled=false;button.textContent="Analyse opportunity"}
}
function renderOpportunity(data){
 const root=$("#opportunity-result"),a=data.analysis,b=data.bracket,currency=data.currency,fmt=v=>v===null||v===undefined?"N/A":money(v,currency,currency==="MYR"&&v<1?3:2);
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

/* ---------- Boot-time routing and freshness ---------- */
restoreLoserSnapshot();
if(location.hash&&location.hash!=="#overview")routeFromLocation();
document.addEventListener("visibilitychange",()=>{
 // Re-check data when the tab/app returns to the foreground after 10+ minutes.
 if(document.visibilityState!=="visible"||!dashboardData)return;
 const generated=Date.parse(dashboardData.generatedAt||dashboardData.report?.generatedAt||"");
 if(Number.isFinite(generated)&&Date.now()-generated>10*60*1000)void loadDashboard(false);
});
