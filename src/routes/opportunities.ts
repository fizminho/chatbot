import { routeCall, type RouteContext } from "./types";
import { requireAccess } from "../middleware";
import { isSameOriginRequest } from "../validation";
import { getYahooDailyData, yahooCandleDate } from "../data/yahoo";
import { resolveBursaYahooSymbol } from "../data/yahoo-symbol";
import { calculateIndicators } from "../calc/indicators";
import { classifyVolatility } from "../calc/volatility";
import { calculateBracket } from "../calc/brackets";
import { analyseOpportunity } from "../calc/opportunity";
import { assessMarketFreshness } from "../calc/freshness";
import { estimateMoomooMyBuyFees } from "../calc/fees";
import { getUsdMyrRate } from "../data/fx";
import { calculateCombinedBuyingPower } from "../calc/fx";
import { calculateAutomaticExitPolicy, calculateExitPlan } from "../calc/exit-plan";
import { advisePosition } from "../calc/management";
import { adviseAccumulation } from "../calc/accumulation";
import { comparePositionScenarios } from "../calc/position-scenarios";
import { json } from "../http";
import { getUsdMyrRate } from "../data/fx";
import { calculateCombinedBuyingPower } from "../calc/fx";
import { estimateMoomooMyBuyFees, estimateMoomooMySellFees } from "../calc/fees";
import { summariseLoserBaselineRejections } from "../calc/losers/queue-diagnostics";
import { buildLoserEvaluation } from "../calc/losers/evaluation";
import { isSameOriginRequest } from "../validation";
import type { Env } from "../types";
export async function dispatchOpportunityRoutes(context: RouteContext): Promise<Response | null> {
 const {request}=context, path=new URL(request.url).pathname, method=request.method;
 if(method==="GET"&&path==="/api/opportunities/losers")return routeCall(context,"opportunityLosers");
 if(method==="POST"&&path==="/api/opportunities/losers/plan")return routeCall(context,"planLosersBasketEndpoint");
 if(method==="GET"&&path==="/api/opportunities/losers/queue-status")return routeCall(context,"loserBaselineQueueStatus");
 if(method==="POST"&&path==="/api/opportunities/losers/run-research")return routeCall(context,"runLoserBaselineResearchNow");
 if(method==="GET"&&path==="/api/opportunities/losers/evaluation")return routeCall(context,"losersEvaluation");
 if(method==="POST"&&path==="/api/opportunities/analyse")return routeCall(context,"opportunityAnalysis");
 if(method==="POST"&&path==="/api/fees/estimate")return routeCall(context,"estimateTradeFees");
 return null;
}


export async function estimateTradeFeesEndpoint(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 if(!env.DB)return json({error:"database_not_configured"},503);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 if(!body||typeof body!=="object"||Array.isArray(body))return json({error:"invalid_request"},400);
 const p=body as Record<string,unknown>,ticker=typeof p.ticker==="string"?p.ticker.trim().toUpperCase():"";
 const side=p.side,quantity=Number(p.quantity),price=Number(p.price);
 if(!/^[A-Z0-9.^_-]{1,24}$/.test(ticker)||!["buy","sell"].includes(String(side))||!Number.isFinite(quantity)||quantity<=0||!Number.isFinite(price)||price<=0)return json({error:"invalid_fee_request"},400);
 try{
  const holding=await env.DB.prepare("SELECT currency,asset_type FROM holdings WHERE ticker=?").bind(ticker).first<{currency:"USD"|"MYR";asset_type:string}>();
  if(!holding)return json({error:"holding_not_found",message:"Add this ticker to Holdings before recording a transaction."},404);
  const fx=await getUsdMyrRate(env.CACHE).catch(()=>null);
  const estimate=holding.asset_type==="mmf"?null:side==="buy"
   ?estimateMoomooMyBuyFees({market:holding.currency==="USD"?"US":"MY",instrument:holding.asset_type==="etf"?"etf":"equity",quantity,price,usdMyr:fx?.rate??null})
   :estimateMoomooMySellFees({market:holding.currency==="USD"?"US":"MY",instrument:holding.asset_type==="etf"?"etf":"equity",quantity,price,usdMyr:fx?.rate??null});
  const rows=await env.DB.prepare("SELECT currency,COALESCE(SUM(amount),0) AS balance FROM cash_movements GROUP BY currency").all<{currency:"USD"|"MYR";balance:number}>();
  const wallets:{USD:number;MYR:number}={USD:0,MYR:0};for(const row of rows.results??[])wallets[row.currency]=Number(row.balance)||0;
  const combinedPower=calculateCombinedBuyingPower(wallets,fx?.rate??null,holding.currency);
  const combinedMyr=combinedPower?.combinedMyr??null;
  const buyingPower=combinedPower?.available??null;
  return json({ticker,side,currency:holding.currency,estimate,wallets,combinedMyr,buyingPower,usdMyrRate:fx?.rate??null,fxAsOf:fx?.asOf??null,buyingPowerCurrency:holding.currency});
 }catch{return json({error:"fee_estimate_unavailable",message:"Fee or wallet estimate could not be calculated. Enter the actual broker fee manually."},502)}
}

export async function loserBaselineQueueStatusEndpoint(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({status:"unavailable",error:"database_not_configured",workerVersion:env.APP_VERSION??"unversioned"},503);
 try{
  const table=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='loser_baseline_queue'").first<{name:string}>();
  if(!table)return json({status:"migration_required",workerVersion:env.APP_VERSION??"unversioned",checkedAt:new Date().toISOString(),
   migration:"0015_loser_baseline_retry_cooldown.sql",queue:{tableExists:false,total:0,pending:0,processed:0,rejected:0,exhaustedPending:0,maxAttempts:0,oldestPendingAt:null},
   note:"The baseline validation queue table is not present in this D1 database. Apply migration 0015 before the queue can operate."},503);
  const columns=await env.DB.prepare("PRAGMA table_info(loser_baseline_queue)").all<{name:string}>();
  const present=new Set((columns.results??[]).map(column=>column.name));
  const required=["id","market","ticker","provider_session_date","status","attempts","created_at","updated_at","last_error","next_attempt_at"];
  const missingColumns=required.filter(column=>!present.has(column));
  if(missingColumns.length)return json({status:"schema_incomplete",workerVersion:env.APP_VERSION??"unversioned",checkedAt:new Date().toISOString(),
   migration:"0015_loser_baseline_retry_cooldown.sql",queue:{tableExists:true,missingColumns}},503);
  const checkedAt=new Date().toISOString();
  const counts=await env.DB.prepare(`SELECT COUNT(*) AS total,
   COALESCE(SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END),0) AS pending,
   COALESCE(SUM(CASE WHEN status='pending' AND (next_attempt_at IS NULL OR next_attempt_at<=?) THEN 1 ELSE 0 END),0) AS eligible_pending,
   COALESCE(SUM(CASE WHEN status='processed' THEN 1 ELSE 0 END),0) AS processed,
   COALESCE(SUM(CASE WHEN status='rejected' THEN 1 ELSE 0 END),0) AS rejected,
   COALESCE(SUM(CASE WHEN status='pending' AND attempts>=5 THEN 1 ELSE 0 END),0) AS exhausted_pending,
   COALESCE(MAX(attempts),0) AS max_attempts,
   MIN(CASE WHEN status='pending' THEN created_at END) AS oldest_pending_at,
   MIN(CASE WHEN status='pending' AND next_attempt_at>? THEN next_attempt_at END) AS next_retry_at
   FROM loser_baseline_queue`).bind(checkedAt,checkedAt).first<{total:number;pending:number;eligible_pending:number;processed:number;rejected:number;exhausted_pending:number;max_attempts:number;oldest_pending_at:string|null;next_retry_at:string|null}>();
  const rejectedRows=await env.DB.prepare("SELECT market,attempts,last_error FROM loser_baseline_queue WHERE status='rejected'").all<{market:"US"|"MY";attempts:number;last_error:string|null}>();
  const rejectionDiagnostics=summariseLoserBaselineRejections(rejectedRows.results??[]);
  if(!counts)throw new Error("Queue aggregate returned no result.");
  return json({status:"ready",workerVersion:env.APP_VERSION??"unversioned",checkedAt,
   mode:"on",policyVersion:"losers_v2.0",measurementOnly:true,migration:"0015_loser_baseline_retry_cooldown.sql",
   queue:{tableExists:true,total:Number(counts.total)||0,pending:Number(counts.pending)||0,eligiblePending:Number(counts.eligible_pending)||0,processed:Number(counts.processed)||0,
    rejected:Number(counts.rejected)||0,exhaustedPending:Number(counts.exhausted_pending)||0,maxAttempts:Number(counts.max_attempts)||0,
    oldestPendingAt:counts.oldest_pending_at??null,nextRetryAt:counts.next_retry_at??null},
   rejectionDiagnostics,
   processing:{maxCandidatesPerScheduledRun:2,cron:"30 9 * * 1-5",retryLimit:5,missingCandleCooldownHours:24,providerRetryCooldownHours:6},
   note:"Counts only. No ticker-level queue data or provider payloads are exposed."});
 }catch(error){
  console.error("Daily Losers baseline queue status unavailable",{reason:error instanceof Error?error.message:"unknown"});
  return json({status:"unavailable",error:"baseline_queue_status_unavailable",workerVersion:env.APP_VERSION??"unversioned"},503);
 }
}

export async function losersEvaluationEndpoint(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 try{
  const result=await env.DB.prepare(`SELECT j.market,j.losers_verdict,j.drop_cause,j.close,j.stop,j.features_json,
    o.horizon_days,o.fwd_excess_vs_benchmark_pct,o.mae_pct,o.stop_hit
    FROM loser_outcome o JOIN loser_candidate_journal j ON j.id=o.journal_id
    WHERE j.in_pool=1 AND o.horizon_days IN (5,10,20)
    ORDER BY j.as_of_date DESC,j.market,j.ticker,o.horizon_days LIMIT 20000`)
   .all<{market:"US"|"MY";losers_verdict:string;drop_cause:string|null;close:number;stop:number|null;features_json:string;horizon_days:5|10|20;fwd_excess_vs_benchmark_pct:number|null;mae_pct:number|null;stop_hit:number|null}>();
  const rows=(result.results??[]).map(row=>{
   let baselineOnly=false;
   try{const features=JSON.parse(row.features_json) as {baselineOnly?:unknown};baselineOnly=features?.baselineOnly===true;}catch{/* malformed metadata is not treated as baseline-only */}
   return {
    market:row.market,verdict:row.losers_verdict,dropCause:row.drop_cause,horizonDays:row.horizon_days,
    excessPct:row.fwd_excess_vs_benchmark_pct,maePct:row.mae_pct,baselineOnly,
    maeVsStopPct:row.stop!==null&&row.close>0&&row.mae_pct!==null?row.mae_pct-(row.stop/row.close-1)*100:null,
    stopHit:row.stop_hit===null?null:row.stop_hit===1,
   };
  });
  const buckets=buildLoserEvaluation(rows);
  return json({status:"available",rowsRead:rows.length,buckets,minimumSample:30,
   note:"Live journal outcomes only. Baseline-only in_pool rows contribute to the market/horizon benchmark cohort but are excluded from verdict buckets. The cohort includes shortlisted passers and other provider decliners with validated cached history; unvalidated uncached names are not counted. Buckets below 30 benchmark-complete observations expose no performance metrics. This is not an offline backtest or survivorship-adjusted result."});
 }catch(error){
  console.error("Daily Losers evaluation unavailable",error instanceof Error?error.message:"unknown error");
  return json({error:"losers_evaluation_unavailable"},502);
 }
}


export async function opportunityAnalysisEndpoint(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 if(!env.DB)return json({error:"database_not_configured"},503);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 if(!body||typeof body!=="object"||JSON.stringify(body).length>10000)return json({error:"invalid_request"},400);
 const p=body as Record<string,unknown>;
 const ticker=typeof p.ticker==="string"?p.ticker.trim().toUpperCase():"";
 let yahooSymbol=typeof p.yahooSymbol==="string"?p.yahooSymbol.trim().toUpperCase():"";
 const suppliedName=typeof p.name==="string"?p.name.trim():"";
 const assetType=p.assetType as "equity"|"etf",currency=p.currency as "USD"|"MYR",requestedVolatilityClass=p.volatilityClass as "low"|"normal"|"high"|"auto";
 const quantity=p.quantity===null||p.quantity===undefined||p.quantity===""?null:Number(p.quantity);
 const spend=p.spend===null||p.spend===undefined||p.spend===""?null:Number(p.spend);
 const manualFee=p.fee===undefined||p.fee===""?null:Number(p.fee);
 if(Number(request.headers.get("content-length")??"0")>10000)return json({error:"request_too_large"},413);
 if(!/^[A-Z0-9.^_-]{1,24}$/.test(ticker)||(yahooSymbol!==""&&!/^[A-Z0-9.^=_-]{1,32}$/.test(yahooSymbol)))return json({error:"invalid_ticker_or_symbol"},400);
 if(!["equity","etf"].includes(String(assetType))||!["USD","MYR"].includes(String(currency))||!["low","normal","high","auto"].includes(String(requestedVolatilityClass)))return json({error:"invalid_instrument_settings"},400);
 if((quantity===null)===(spend===null)||[quantity,spend,manualFee].some(v=>v!==null&&(!Number.isFinite(v)||v<0))||(quantity!==null&&quantity<=0)||(spend!==null&&spend<=0))return json({error:"provide_positive_quantity_or_spend_and_valid_fee"},400);
 try{
  const holdingsResult=await env.DB.prepare("SELECT ticker,name,yahoo_symbol,asset_type,currency,qty,avg_cost,manual_price,vol_class FROM holdings ORDER BY ticker").all<{ticker:string;name:string;yahoo_symbol:string|null;asset_type:string;currency:"USD"|"MYR";qty:number;avg_cost:number;manual_price:number|null;vol_class:"low"|"normal"|"high"}>();
   const holdings=holdingsResult.results??[];
   const existing=holdings.find(h=>h.ticker===ticker)??null;
   const guessedBursaSymbol=!yahooSymbol||yahooSymbol===ticker||yahooSymbol===ticker+".KL";
   if(currency==="MYR"&&guessedBursaSymbol){
    const companyName=suppliedName||existing?.name||ticker;
    const resolved=await resolveBursaYahooSymbol(ticker,companyName,env.CACHE);
    if(!resolved)return json({error:"yahoo_symbol_unresolved",message:"Yahoo Finance could not confidently match "+ticker+" ("+companyName+") to a Bursa-listed instrument. No market analysis was run."},422);
    yahooSymbol=resolved;
    if(existing&&existing.yahoo_symbol!==resolved)await env.DB.prepare("UPDATE holdings SET yahoo_symbol=?,updated_at=? WHERE ticker=?").bind(resolved,new Date().toISOString(),ticker).run();
   }else if(!yahooSymbol)yahooSymbol=ticker;
   const market=await getYahooDailyData(yahooSymbol,env.CACHE);
  const latest=market.candles[market.candles.length-1];if(!latest)return json({error:"market_data_unavailable"},502);
  if(market.currency&&market.currency!==currency)return json({error:"currency_mismatch",message:"Yahoo Finance reports "+market.currency+" for this symbol; selected currency is "+currency+"."},422);
  const asOf=yahooCandleDate(latest.timestamp,market.exchangeTimezone);
  const freshness=assessMarketFreshness(asOf,market.exchangeTimezone,new Date());
  const candles=market.candles,indicators=calculateIndicators(candles);
  const volatilityAtr=indicators.adaptive.atr??indicators.atr14;
  const volatilityAtrPct=volatilityAtr!==null&&latest.close>0?volatilityAtr/latest.close*100:null;
  const autoVolatilityMode=env.LOSERS_AUTO_VOLATILITY==="off"?"off":"on";
  const automaticVolatilityClass=requestedVolatilityClass==="auto"&&autoVolatilityMode==="on"?classifyVolatility(volatilityAtrPct,null):null;
  const volatilityClass=requestedVolatilityClass==="auto"?(automaticVolatilityClass??"normal"):requestedVolatilityClass;
  // volatilityClassShadow is retained as a compatibility alias of the computed class (no longer a shadow value).
  const volatilityClassShadow=automaticVolatilityClass;
  const volatilityClassSource=requestedVolatilityClass!=="auto"?"manual":autoVolatilityMode==="off"?"auto_disabled":automaticVolatilityClass===null?"auto_fallback_insufficient_data":"auto_atr_pct";
  const high52Week=candles.length>=200?Math.max(...candles.map(c=>c.high)):null;
  const settings=await env.DB.prepare("SELECT key,value FROM settings WHERE key IN ('max_loss_pct','rr_min')").all<{key:string;value:string}>();
  const config=new Map((settings.results??[]).map(row=>[row.key,Number(row.value)]));
  const maxLossPct=config.get("max_loss_pct"),minimumRewardRisk=config.get("rr_min");
  const bracket=calculateBracket({assetType,currency,last:latest.close,averageCost:latest.close,volatilityClass,atr14:indicators.atr14,swingLow20:indicators.swing20.low,bollingerUpper20:indicators.bollinger20.upper,sma30:indicators.sma[30],high52Week,maxLossPct:maxLossPct!==undefined&&Number.isFinite(maxLossPct)?maxLossPct:20,minimumRewardRisk:minimumRewardRisk!==undefined&&Number.isFinite(minimumRewardRisk)?minimumRewardRisk:1.5,adaptive:{...indicators.adaptive,barsAvailable:indicators.barsAvailable}});
    if(existing&&(existing.currency!==currency||existing.asset_type!==assetType))return json({error:"existing_position_mismatch",message:"This ticker already exists with a different currency or asset type. Review Holdings first."},422);
  const cashRows=await env.DB.prepare("SELECT currency,SUM(amount) AS amount FROM cash_movements GROUP BY currency").all<{currency:"USD"|"MYR";amount:number}>();
  const cashByCurrency:Record<"USD"|"MYR",number>={USD:0,MYR:0};for(const row of cashRows.results??[])cashByCurrency[row.currency]=Number(row.amount)||0;
  const fx=await getUsdMyrRate(env.CACHE).catch(()=>null);
  const combinedPower=calculateCombinedBuyingPower(cashByCurrency,fx?.rate??null,currency);
  const cashComplete=combinedPower!==null;
  const combinedMyr=combinedPower?.combinedMyr??null;
  const cash=combinedPower?.available??cashByCurrency[currency];
  let usdMarketValue=0,myrMarketValue=0,valuationComplete=true;
  for(const marketCurrency of ["USD","MYR"] as const){
   const marketHoldings=holdings.filter(h=>h.currency===marketCurrency&&h.qty>0);
   if(marketHoldings.length>12)valuationComplete=false;
   await Promise.all(marketHoldings.slice(0,12).map(async h=>{
    let price=h.manual_price;
    if(h.ticker===ticker)price=latest.close;
    else if(h.asset_type!=="mmf"&&h.yahoo_symbol){try{const data=await getYahooDailyData(h.yahoo_symbol,env.CACHE);const latestHoldingCandle=data.candles.at(-1);price=latestHoldingCandle?.close??null;if(!latestHoldingCandle||assessMarketFreshness(yahooCandleDate(latestHoldingCandle.timestamp,data.exchangeTimezone),data.exchangeTimezone,new Date()).status!=="fresh")valuationComplete=false;}catch{price=null;}}
    else if(h.asset_type!=="mmf"&&!h.yahoo_symbol)valuationComplete=false;
    if(price===null||!Number.isFinite(price)){valuationComplete=false;return;}
    if(marketCurrency==="USD")usdMarketValue+=h.qty*price;else myrMarketValue+=h.qty*price;
   }));
  }
  const portfolioValueMyr=valuationComplete&&fx?.rate!==undefined
   ?myrMarketValue+usdMarketValue*fx.rate+cashByCurrency.MYR+cashByCurrency.USD*fx.rate:null;
  let scenarioQuantity=quantity??(spend!==null?spend/latest.close:null);
  const automaticExitPolicy=scenarioQuantity!==null?calculateAutomaticExitPolicy({ticker,assetType,currency,quantity:scenarioQuantity,volatilityClass,confidence:indicators.adaptive.confidence,maturityStage:indicators.adaptive.maturityStage,riskReward1:bracket.riskReward1,riskReward2:bracket.riskReward2}):null;
  let feeEstimate=scenarioQuantity!==null?estimateMoomooMyBuyFees({market:currency==="USD"?"US":"MY",instrument:assetType==="etf"?"etf":"equity",quantity:scenarioQuantity,price:latest.close,usdMyr:fx?.rate??null}):null;
  let fee=manualFee??feeEstimate?.totalKnownFees??0;
  if(quantity===null&&spend!==null){
   for(let iteration=0;iteration<4;iteration++){
    scenarioQuantity=Math.max(0,(spend-fee)/latest.close);
    if(automaticExitPolicy?.lotSize&&automaticExitPolicy.lotSize>0)scenarioQuantity=Math.floor((scenarioQuantity+1e-10)/automaticExitPolicy.lotSize)*automaticExitPolicy.lotSize;
    if(scenarioQuantity<=0){feeEstimate=null;break;}
    feeEstimate=estimateMoomooMyBuyFees({market:currency==="USD"?"US":"MY",instrument:assetType==="etf"?"etf":"equity",quantity:scenarioQuantity,price:latest.close,usdMyr:fx?.rate??null});
    const nextFee=manualFee??feeEstimate.totalKnownFees;
    if(Math.abs(nextFee-fee)<1e-8){fee=nextFee;break;}
    fee=nextFee;
   }
  }
  const input={currency,entry:latest.close,quantity,spend,fee,lotSize:automaticExitPolicy?.lotSize??null,cash,cashComplete,existingQuantity:existing?.qty??0,existingAverageCost:existing?.avg_cost??0,existingMarketValue:existing?existing.qty*latest.close:0,portfolioValueMyr,usdMyrRate:fx?.rate??null,bracket,freshnessStatus:(freshness.status==="fresh"?"fresh":freshness.status==="stale"?"stale":"unknown") as "fresh"|"stale"|"unknown"};
  const analysis=analyseOpportunity(input);
  const finalScenarioQuantity=analysis.projectedQuantity??analysis.estimatedQuantity;
  const finalExitPolicy=finalScenarioQuantity!==null?calculateAutomaticExitPolicy({ticker,assetType,currency,quantity:finalScenarioQuantity,volatilityClass,confidence:indicators.adaptive.confidence,maturityStage:indicators.adaptive.maturityStage,riskReward1:bracket.riskReward1,riskReward2:bracket.riskReward2}):null;
  const proposedExitPlan=finalScenarioQuantity!==null&&finalScenarioQuantity>0?calculateExitPlan({quantity:finalScenarioQuantity,policy:finalExitPolicy,policySource:finalExitPolicy?"automatic":undefined,tp1Price:bracket.takeProfit1,tp2Price:bracket.takeProfit2,stopPrice:bracket.stopLoss}):null;
  if(indicators.signal.label==="Negative")analysis.reasons.push("The technical rule-count signal is Negative; review the thesis before adding exposure.");
  if(indicators.rsi14!==null&&indicators.rsi14>=70)analysis.reasons.push("RSI(14) is at or above 70; momentum is elevated and a pullback is possible.");
  const existingBracket=existing?calculateBracket({assetType:existing.asset_type as "equity"|"etf"|"mmf",currency:existing.currency,last:latest.close,averageCost:existing.avg_cost,volatilityClass:existing.vol_class,atr14:indicators.atr14,swingLow20:indicators.swing20.low,bollingerUpper20:indicators.bollinger20.upper,sma30:indicators.sma[30],high52Week,adaptive:{...indicators.adaptive,barsAvailable:indicators.barsAvailable}}):null;
  const existingTrailing=existing?await env.DB.prepare("SELECT trailing_stop FROM position_trailing_state WHERE ticker=?").bind(ticker).first<{trailing_stop:number|null}>():null;
  const existingEffectiveStop=existingBracket?.stopLoss===null||existingBracket?.stopLoss===undefined?existingTrailing?.trailing_stop??null:Math.max(existingBracket.stopLoss,existingTrailing?.trailing_stop??existingBracket.stopLoss);
  const existingManagement=existing&&existingBracket?advisePosition({assetType:existing.asset_type as "equity"|"etf"|"mmf",quantity:existing.qty,averageCost:existing.avg_cost,last:latest.close,atr14:indicators.adaptive.atr??indicators.atr14,stopLoss:existingEffectiveStop,takeProfit1:existingBracket.takeProfit1,takeProfit2:existingBracket.takeProfit2,stopAboveCost:existingEffectiveStop!==null&&existingEffectiveStop>existing.avg_cost,bracketStatus:existingBracket.status,signal:indicators.signal.label,rsi14:indicators.adaptive.rsi??indicators.rsi14,analysisMode:indicators.adaptive.mode,confidence:indicators.adaptive.confidence,barsAvailable:indicators.barsAvailable,atrPeriod:indicators.adaptive.atrPeriod,rsiPeriod:indicators.adaptive.rsiPeriod,swingPeriod:indicators.adaptive.swingPeriod}):null;
  if(existingManagement?.status==="stop_breached"){analysis.verdict="avoid_adding_risk";analysis.reasons.push("The existing position has breached its current stop reference. Review the existing risk before considering any additional purchase.");}
  else if(existingManagement&&analysis.verdict==="potential_setup"){analysis.verdict="hold_manage_existing";analysis.reasons.push("This ticker is already held. Review the current position-management status before adding more exposure.");}
  const accumulation=existing&&existingBracket&&existingManagement?adviseAccumulation({freshness:freshness.status==="fresh"?"fresh":freshness.status==="stale"?"stale":"unknown",assetType:existing.asset_type as "equity"|"etf"|"mmf",currentPrice:latest.close,stopLoss:existingEffectiveStop,takeProfit1:existingBracket.takeProfit1,rewardRisk1:existingBracket.riskReward1,signal:indicators.signal.label,rsi14:indicators.adaptive.rsi??indicators.rsi14,managementStatus:existingManagement.status,cashAfter:analysis.cashAfter,projectedWeightPct:analysis.projectedWeightPct,projectedQuantity:analysis.projectedQuantity,projectedAverageCost:analysis.projectedAverageCost,fee}):null;
  const decisionScenarios=existing?comparePositionScenarios({currency,currentQuantity:existing.qty,averageCost:existing.avg_cost,currentPrice:latest.close,stopLoss:existingEffectiveStop,proposedAddQuantity:analysis.estimatedQuantity,purchaseFee:fee,cashAvailable:cash,cashAfterProposedAdd:analysis.cashAfter,currencyPortfolioValue:null,combinedPortfolioValueMyr:portfolioValueMyr,usdMyr:fx?.rate??null}):null;
  return json({ticker,name:existing?.name??ticker,assetType,currency,yahooSymbol,volatilityClass,volatilityClassShadow,volatilityClassSource,volatilityClassMode:requestedVolatilityClass==="auto"?autoVolatilityMode:"manual",volatilityAtrPct,source:market.source,asOf,exchangeTimezone:market.exchangeTimezone,freshness,latestClose:latest.close,indicators,bracket,analysis,feeEstimate,proposedExitPlan,existingBracket,existingEffectiveStop,existingManagement,accumulation,decisionScenarios,cash:{currency,available:cash,portfolioValueMyr,combinedPortfolioValueMyr:portfolioValueMyr,valuationComplete,concentrationBasis:"combined_usd_myr_myr"},existingPosition:existing?{ticker:existing.ticker,name:existing.name,quantity:existing.qty,averageCost:existing.avg_cost,marketValue:existing.qty*latest.close}:null,candles:candles.slice(-120).map(c=>({date:yahooCandleDate(c.timestamp,market.exchangeTimezone),high:c.high,low:c.low,close:c.close})),generatedAt:new Date().toISOString()});
 }catch(error){console.error("Opportunity analysis failed",{ticker,yahooSymbol,reason:error instanceof Error?error.message:"unknown"});return json({error:"opportunity_analysis_unavailable",message:error instanceof Error?error.message:"Market data or portfolio cash could not be loaded."},502);}
}
