import { routeCall, type RouteContext } from "./types";
import { requireAccess } from "../middleware";
import { getDailyLosers, calculateLiquidityMetrics, BURSA_LIQUIDITY_RULES, US_LIQUIDITY_RULES, hasPositiveTodayVolume } from "../data/movers";
import { resolveBursaYahooSymbol } from "../data/yahoo-symbol";
import { selectTradedValueShortlist } from "../ai/shortlist";
import { loadLoserAssessments, saveLoserAssessments, resolveLoserResultTtlMs, providerSessionDate as loserProviderSessionDate, loserProviderSnapshotFingerprint, type StoredLoserAssessment } from "../calc/losers/assessment-store";
import { buildLosersAssessment } from "../calc/losers/assessment";
import { classifyDropCause } from "../calc/losers/drop-cause";
import { assessLoserTrendAndStabilisation } from "../calc/losers/stabilisation";
import { upsertLoserJournal, upsertLoserWatchlist, markLoserWatchlistTriggered, listActiveLoserWatchlist, getPreviousLoserRegimeInput, listPendingLoserOutcomes, listActiveLoserWatchlistWithSymbols, upsertLoserOutcomes, enqueueLoserBaselineCandidates, listPendingLoserBaselineQueue, markLoserBaselineQueue, normalizeLoserBaselineBatchSize, resolveLoserBatchCeiling } from "../calc/losers/journal";
import { loadLoserNews } from "../news/losers";
import { getBursaEquityTickToPriceRatioPct } from "../calc/ticks";
import { evaluateDataFreshness } from "../calc/data-freshness";
import { isSameOriginRequest } from "../validation";
import { getUsdMyrRate } from "../data/fx";
import { planLosersBasket } from "../calc/losers/basket";
import { countObservedTradingSessionsSinceDrop, expectedCompletedSessionDate } from "../calc/losers/scheduled";
import { malaysiaDate } from "../time";
import { getYahooDailyData, yahooCandleDate } from "../data/yahoo";

import { calculateIndicators } from "../calc/indicators";
import { classifyVolatility } from "../calc/volatility";
import { calculateBracket } from "../calc/brackets";
import { analyseOpportunity } from "../calc/opportunity";
import { assessMarketFreshness } from "../calc/freshness";
import { estimateMoomooMyBuyFees, estimateMoomooMySellFees } from "../calc/fees";
import { calculateCombinedBuyingPower } from "../calc/fx";
import { calculateAutomaticExitPolicy, calculateExitPlan } from "../calc/exit-plan";
import { advisePosition } from "../calc/management";
import { adviseAccumulation } from "../calc/accumulation";
import { comparePositionScenarios } from "../calc/position-scenarios";
import { json } from "../http";
import { summariseLoserBaselineRejections } from "../calc/losers/queue-diagnostics";
import { buildLoserEvaluation } from "../calc/losers/evaluation";
import { assessPositionEvidence } from "../calc/evidence";
import { buildOpportunityResearchArtifact } from "../calc/research-artifact";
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
  if(!table)return json({status:"migration_required",workerVersion:env.APP_VERSION??"unversioned",checkedAt:new Date().toISOString(),migration:"0015_loser_baseline_retry_cooldown.sql",queue:{tableExists:false,total:0,pending:0,processed:0,rejected:0},markets:{},note:"The baseline validation queue table is not present. Apply migration 0015."},503);
  const checkedAt=new Date().toISOString();
  const counts=await env.DB.prepare(`SELECT COUNT(*) AS total,
   COALESCE(SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END),0) AS pending,
   COALESCE(SUM(CASE WHEN status='pending' AND attempts<5 AND (next_attempt_at IS NULL OR next_attempt_at<=?) THEN 1 ELSE 0 END),0) AS eligible_pending,
   COALESCE(SUM(CASE WHEN status='processed' THEN 1 ELSE 0 END),0) AS processed,
   COALESCE(SUM(CASE WHEN status='rejected' THEN 1 ELSE 0 END),0) AS rejected,
   COALESCE(SUM(CASE WHEN status='pending' AND attempts>=5 THEN 1 ELSE 0 END),0) AS exhausted_pending,
   COALESCE(MAX(attempts),0) AS max_attempts,
   MIN(CASE WHEN status='pending' THEN created_at END) AS oldest_pending_at,
   MIN(CASE WHEN status='pending' AND next_attempt_at>? THEN next_attempt_at END) AS next_retry_at
   FROM loser_baseline_queue`).bind(checkedAt,checkedAt).first<Record<string,number|string|null>>();
  if(!counts)throw new Error("Queue aggregate returned no result.");
  const marketRows=await env.DB.prepare(`WITH latest AS (
    SELECT market,MAX(provider_session_date) AS session_date FROM loser_baseline_queue GROUP BY market
   ), older AS (
    SELECT q.market,COUNT(*) AS olderPending
    FROM loser_baseline_queue q JOIN latest l ON l.market=q.market
    WHERE q.provider_session_date<l.session_date AND q.status='pending'
    GROUP BY q.market
   )
   SELECT q.market,q.provider_session_date AS sessionDate,COUNT(*) AS total,
    SUM(CASE WHEN q.status='processed' THEN 1 ELSE 0 END) AS processed,
    SUM(CASE WHEN q.status='rejected' THEN 1 ELSE 0 END) AS rejected,
    SUM(CASE WHEN q.status='pending' AND q.attempts<5 AND (q.next_attempt_at IS NULL OR q.next_attempt_at<=?) THEN 1 ELSE 0 END) AS ready,
    SUM(CASE WHEN q.status='pending' AND (q.attempts>=5 OR q.next_attempt_at>?) THEN 1 ELSE 0 END) AS deferred,
    SUM(CASE WHEN q.status='pending' THEN 1 ELSE 0 END) AS pending,
    COALESCE(MAX(o.olderPending),0) AS olderPending,
    (SELECT COUNT(*) FROM loser_baseline_queue allq WHERE allq.market=q.market AND allq.status='pending') AS totalPending,
    MAX(q.updated_at) AS lastQueueChangeAt
   FROM loser_baseline_queue q JOIN latest l ON l.market=q.market AND l.session_date=q.provider_session_date
   LEFT JOIN older o ON o.market=q.market
   GROUP BY q.market,q.provider_session_date`).bind(checkedAt,checkedAt).all<{market:"US"|"MY";sessionDate:string;total:number;processed:number;rejected:number;ready:number;deferred:number;pending:number;olderPending:number;totalPending:number;lastQueueChangeAt:string|null}>();
  const heartbeatRow=await env.DB.prepare("SELECT value FROM settings WHERE key='loser_queue_heartbeat'").first<{value:string}>();
  let heartbeat:Record<string,unknown>|null=null;
  try{if(heartbeatRow?.value)heartbeat=JSON.parse(heartbeatRow.value) as Record<string,unknown>}catch{/* malformed heartbeat is shown as unavailable */}
  const rejectedRows=await env.DB.prepare("SELECT market,attempts,last_error FROM loser_baseline_queue WHERE status='rejected'").all<{market:"US"|"MY";attempts:number;last_error:string|null}>();
  const rejectionDiagnostics=summariseLoserBaselineRejections(rejectedRows.results??[]);
  const markets:Record<string,unknown>={};
  for(const row of marketRows.results??[])markets[row.market]={sessionDate:row.sessionDate,total:Number(row.total)||0,processed:Number(row.processed)||0,rejected:Number(row.rejected)||0,ready:Number(row.ready)||0,deferred:Number(row.deferred)||0,pending:Number(row.pending)||0,olderPending:Number(row.olderPending)||0,totalPending:Number(row.totalPending)||0,lastQueueChangeAt:row.lastQueueChangeAt??null};
  return json({status:"ready",workerVersion:env.APP_VERSION??"unversioned",checkedAt,mode:"on",policyVersion:"losers_v2.0",measurementOnly:true,
   queue:{tableExists:true,total:Number(counts.total)||0,pending:Number(counts.pending)||0,eligiblePending:Number(counts.eligible_pending)||0,processed:Number(counts.processed)||0,rejected:Number(counts.rejected)||0,exhaustedPending:Number(counts.exhausted_pending)||0,maxAttempts:Number(counts.max_attempts)||0,oldestPendingAt:counts.oldest_pending_at??null,nextRetryAt:counts.next_retry_at??null},
   markets,heartbeat,rejectionDiagnostics,
   processing:{maxCandidatesPerScheduledRun:2,manualBatchMax:resolveLoserBatchCeiling(env.LOSERS_QUEUE_BATCH_MAX),cron:"* * * * *",retryLimit:5,missingCandleCooldownHours:24,providerRetryCooldownHours:6},
   note:"Per-market progress is scoped to each market's latest provider session. Ready and deferred counts are separated; deferred rows are waiting for their retry time."});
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
  const opportunityEvidence=assessPositionEvidence({
   barsAvailable:indicators.barsAvailable??0,atr:indicators.adaptive.atr??indicators.atr14,currentPrice:latest.close,
   stopLoss:bracket.stopLoss,takeProfit1:bracket.takeProfit1,takeProfit2:bracket.takeProfit2,
   signal:indicators.signal.label,trendSignal:indicators.adaptive.trend?.label??indicators.signal.label,
   trendBasis:indicators.adaptive.trend?.status??(indicators.signal.label?"standard":"pending"),
   rsi:indicators.adaptive.rsi??indicators.rsi14,freshness:freshness.status,bracketStatus:bracket.status,
   bracketNote:bracket.note,assessedAt:new Date().toISOString(),source:market.source,asOf,assetType,
  });
  const opportunityLabels:Record<string,string>={
   potential_setup:"Potential setup (research only)",wait_for_better_entry:"Wait for better entry",
   hold_manage_existing:"Manage existing position",avoid_adding_risk:"Avoid adding risk",insufficient_data:"Insufficient data",
  };
  const opportunityResearchArtifact=buildOpportunityResearchArtifact({
   ticker,currency,source:market.source,asOf,freshness:freshness.status,evidence:opportunityEvidence,
   regime:"Not assessed by this endpoint",
   thesisReason:"Standalone opportunity review using the current technical, cash and portfolio-fit checks. No instrument strategy tag or formal market-regime assessment is configured here.",
   supportingEvidence:[
    {key:"legacy_signal",text:"Legacy technical signal is "+indicators.signal.label+"; display-only."},
    ...(indicators.rsi14!==null?[{key:"rsi14",text:"RSI(14) is "+indicators.rsi14.toFixed(2)+"."}]:[]),
    ...(volatilityAtrPct!==null?[{key:"atr_pct",text:"ATR is "+volatilityAtrPct.toFixed(2)+"% of price."}]:[]),
    ...(bracket.riskReward1!==null?[{key:"reward_risk",text:"TP1 reward/risk is "+bracket.riskReward1.toFixed(2)+"R using the current legacy bracket method."}]:[]),
   ],
   counterEvidence:[
    ...analysis.reasons,
    "Recent news was not assessed by this opportunity endpoint; news risk remains unassessed.",
    "The instrument event calendar was not assessed by this endpoint; scheduled-event risk remains unassessed.",
    ...(freshness.status!=="fresh"?["Market data is "+freshness.status+"; the entry reference is not current."]:[]),
    ...(!cashComplete?["Combined USD/MYR buying power is unavailable; native-wallet fallback is not a portfolio-wide conclusion."]:[]),
    ...(portfolioValueMyr===null?["Combined MYR portfolio valuation is incomplete; projected concentration is not confirmed."]:[]),
    ...(existingManagement?.status==="stop_breached"?["The existing holding has a breached stop reference."]:[]),
   ],
   invalidationLevel:bracket.stopLoss,
   invalidationBasis:bracket.note+" This is a calculated reference, not a broker order or guaranteed protection.",
   action:analysis.verdict,actionLabel:opportunityLabels[analysis.verdict]??analysis.verdict.replaceAll("_"," "),
   reviewAt:"next fresh daily close",
   triggers:[{condition:analysis.verdict==="wait_for_better_entry"?"Reassess after a fresh close and improved entry-quality evidence.":"Reassess after updated daily market data and portfolio evidence.",level:null}],
  });
  return json({ticker,name:existing?.name??ticker,assetType,currency,yahooSymbol,volatilityClass,volatilityClassShadow,volatilityClassSource,volatilityClassMode:requestedVolatilityClass==="auto"?autoVolatilityMode:"manual",volatilityAtrPct,source:market.source,asOf,exchangeTimezone:market.exchangeTimezone,freshness,latestClose:latest.close,indicators,bracket,analysis,researchArtifact:opportunityResearchArtifact,feeEstimate,proposedExitPlan,existingBracket,existingEffectiveStop,existingManagement,accumulation,decisionScenarios,cash:{currency,available:cash,portfolioValueMyr,combinedPortfolioValueMyr:portfolioValueMyr,valuationComplete,concentrationBasis:"combined_usd_myr_myr"},existingPosition:existing?{ticker:existing.ticker,name:existing.name,quantity:existing.qty,averageCost:existing.avg_cost,marketValue:existing.qty*latest.close}:null,candles:candles.slice(-120).map(c=>({date:yahooCandleDate(c.timestamp,market.exchangeTimezone),high:c.high,low:c.low,close:c.close})),generatedAt:new Date().toISOString()});
 }catch(error){console.error("Opportunity analysis failed",{ticker,yahooSymbol,reason:error instanceof Error?error.message:"unknown"});return json({error:"opportunity_analysis_unavailable",message:error instanceof Error?error.message:"Market data or portfolio cash could not be loaded."},502);}
}


export async function planLosersBasketEndpoint(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 if(!env.DB)return json({error:"database_not_configured"},503);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 if(!body||typeof body!=="object"||JSON.stringify(body).length>8000)return json({error:"invalid_request"},400);
 const p=body as Record<string,unknown>;
 const totalBudget=Number(p.totalBudget),budgetCurrency=p.budgetCurrency;
 const maxNames=p.maxNames===undefined?3:Number(p.maxNames);
 const perNameCapPct=p.perNameCapPct===undefined?25:Number(p.perNameCapPct);
 const tickers=Array.isArray(p.tickers)?p.tickers:[];
 if(!Number.isFinite(totalBudget)||totalBudget<=0||totalBudget>100000000||
    (budgetCurrency!=="USD"&&budgetCurrency!=="MYR")||
    !Number.isInteger(maxNames)||maxNames<1||maxNames>10||
    !Number.isFinite(perNameCapPct)||perNameCapPct<=0||perNameCapPct>100||
    tickers.length<1||tickers.length>20||
    !tickers.every(item=>!!item&&typeof item==="object"&&
      ((item as Record<string,unknown>).market==="US"||(item as Record<string,unknown>).market==="MY")&&
      typeof (item as Record<string,unknown>).ticker==="string"&&
      /^[A-Z0-9.^_-]{1,24}$/.test(((item as Record<string,unknown>).ticker as string).trim().toUpperCase()))){
  return json({error:"invalid_basket_request"},400);
 }
 const selected=[...new Map(tickers.map(item=>{
  const row=item as {market:"US"|"MY";ticker:string};return [row.market+":"+row.ticker.trim().toUpperCase(),{market:row.market,ticker:row.ticker.trim().toUpperCase()}] as const;
 })).values()];
 try{
  const asOfDate=malaysiaDate(Date.now());
  const expectedByMarket=new Map<"US"|"MY",string|null>();
  for(const market of ["US","MY"] as const)expectedByMarket.set(market,expectedCompletedSessionDate(market,asOfDate));
  const conditions=selected.map(()=>"(market=? AND ticker=? AND as_of_date=?)").join(" OR ");
  const binds:unknown[]=[];
  for(const row of selected){
   const expected=expectedByMarket.get(row.market);
   if(!expected)return json({error:"market_session_unavailable"},422);
   binds.push(row.market,row.ticker,expected);
  }
  const journal=await env.DB.prepare("SELECT market,ticker,yahoo_symbol,as_of_date,losers_verdict,drop_cause,stabilisation_count,close,stop,tp1,features_json FROM loser_candidate_journal WHERE ("+conditions+") AND losers_verdict='candidate_stabilising' AND in_pool=1")
   .bind(...binds).all<{market:"US"|"MY";ticker:string;yahoo_symbol:string;as_of_date:string;losers_verdict:string;drop_cause:string|null;stabilisation_count:number|null;close:number;stop:number|null;tp1:number|null;features_json:string}>();
  const journalByKey=new Map((journal.results??[]).map(row=>[row.market+":"+row.ticker,row]));
  const configRows=await env.DB.prepare("SELECT ticker,lot_size,sector FROM instrument_config").all<{ticker:string;lot_size:number|null;sector:string|null}>();
  const configByTicker=new Map((configRows.results??[]).map(row=>[row.ticker.toUpperCase(),row]));
  const holdings=await env.DB.prepare(`SELECT h.ticker,h.currency,h.qty,h.asset_type,h.manual_price,
    m.as_of_date,m.close_price,m.stop_loss,t.trailing_stop,t.trailing_stop_v2
    FROM holdings h LEFT JOIN position_monitoring_history m ON m.ticker=h.ticker
     AND m.as_of_date=(SELECT MAX(m2.as_of_date) FROM position_monitoring_history m2 WHERE m2.ticker=h.ticker)
    LEFT JOIN position_trailing_state t ON t.ticker=h.ticker
    ORDER BY h.ticker`)
   .all<{ticker:string;currency:"USD"|"MYR";qty:number;asset_type:string;manual_price:number|null;as_of_date:string|null;close_price:number|null;stop_loss:number|null;trailing_stop:number|null;trailing_stop_v2:number|null}>();
  const cashRows=await env.DB.prepare("SELECT currency,COALESCE(SUM(amount),0) AS amount FROM cash_movements GROUP BY currency")
   .all<{currency:"USD"|"MYR";amount:number}>();
  const cashByCurrency:{USD:number;MYR:number}={USD:0,MYR:0};
  for(const row of cashRows.results??[])cashByCurrency[row.currency]=Number(row.amount);
  if(!Number.isFinite(cashByCurrency.USD)||cashByCurrency.USD<0||!Number.isFinite(cashByCurrency.MYR)||cashByCurrency.MYR<0){
   return json({error:"cash_valuation_incomplete",message:"Native cash wallets must be complete and non-negative before basket sizing."},422);
  }
  const fx=await getUsdMyrRate(env.CACHE).catch(()=>null);
  if(!fx?.rate||!fx.asOf){
   return json({error:"fx_unavailable",message:"A fresh validated USD/MYR rate is required for combined basket limits."},422);
  }
  const latestExpectedByMarket=new Map<"US"|"MY",string|null>([
   ["US",expectedCompletedSessionDate("US",asOfDate)],["MY",expectedCompletedSessionDate("MY",asOfDate)],
  ]);
  const existingByTicker=new Map<string,number>();
  let combinedNavMyr=0,currentStopExposureMyr=0;
  const portfolioDates:string[]=[];
  for(const holding of holdings.results??[]){
   if(!Number.isFinite(holding.qty)||holding.qty<0)return json({error:"portfolio_valuation_incomplete"},422);
   if(holding.qty===0)continue;
   let price:number|null=null;
   if(holding.asset_type==="mmf"){
    price=holding.manual_price;
   }else{
    const market=holding.currency==="MYR"?"MY":"US";
    const effectiveStop=Math.max(holding.stop_loss??0,holding.trailing_stop??0,holding.trailing_stop_v2??0);
    if(!holding.as_of_date||holding.as_of_date!==latestExpectedByMarket.get(market)||!Number.isFinite(holding.close_price)||holding.close_price===null||
       !Number.isFinite(effectiveStop)||effectiveStop<=0){
     return json({error:"portfolio_valuation_incomplete",message:"Fresh dated close and effective stop evidence are required for every existing equity before basket sizing."},422);
    }
    price=holding.close_price;
    if(price<=effectiveStop)return json({error:"existing_stop_breach",message:"An existing holding is at or below its effective trailing stop. Review that position before adding basket risk."},422);
    const exposure=(price-effectiveStop)*holding.qty*(holding.currency==="USD"?fx.rate:1);
    currentStopExposureMyr+=exposure;
    portfolioDates.push(holding.as_of_date);
   }
   if(price===null||!Number.isFinite(price)||price<=0)return json({error:"portfolio_valuation_incomplete",message:"A positive current valuation is required for every existing holding."},422);
   const marketValue=holding.qty*price;
   const marketValueMyr=marketValue*(holding.currency==="USD"?fx.rate:1);
   combinedNavMyr+=marketValueMyr;
   existingByTicker.set(holding.ticker,marketValueMyr);
  }
  combinedNavMyr+=cashByCurrency.MYR+cashByCurrency.USD*fx.rate;
  if(!Number.isFinite(combinedNavMyr)||combinedNavMyr<=0)return json({error:"portfolio_valuation_incomplete",message:"Combined portfolio NAV must be positive and fully valued."},422);
  const portfolioAsOf=portfolioDates.sort().at(-1)??asOfDate;
  const candidates:Parameters<typeof planLosersBasket>[0]["candidates"]=[];
  const missing:string[]=[];
  for(const selectedRow of selected){
   const row=journalByKey.get(selectedRow.market+":"+selectedRow.ticker);
   if(!row){missing.push(selectedRow.market+":"+selectedRow.ticker);continue;}
   if(row.stop===null||row.tp1===null||!Number.isFinite(row.stop)||!Number.isFinite(row.tp1)||row.stop<=0||row.stop>=row.close||row.tp1<=row.close){
    missing.push(selectedRow.market+":"+selectedRow.ticker);continue;
   }
   let features:Record<string,unknown>={};
   try{const parsed=JSON.parse(row.features_json);if(parsed&&typeof parsed==="object"&&!Array.isArray(parsed))features=parsed as Record<string,unknown>;}catch{/* invalid journal features are excluded */}
   const config=configByTicker.get(row.ticker);
   const currency=selectedRow.market==="US"?"USD" as const:"MYR" as const;
   const lotSize=config?.lot_size??(currency==="MYR"?100:1);
   const sector=typeof config?.sector==="string"&&config.sector.trim()?config.sector.trim().toLowerCase():"unknown";
   const triggerResult=await env.DB.prepare("SELECT trigger_level FROM loser_watchlist WHERE market=? AND ticker=?").bind(row.market,row.ticker).first<{trigger_level:number|null}>();
   const trigger=triggerResult?.trigger_level;
   if(typeof trigger!=="number"||!Number.isFinite(trigger)||trigger<=row.stop||trigger>=row.tp1){
    missing.push(selectedRow.market+":"+selectedRow.ticker);continue;
   }
   const riskReward=(row.tp1-trigger)/(trigger-row.stop);
   const relativeStrength=typeof features.relativeStrength60==="number"&&Number.isFinite(features.relativeStrength60)?features.relativeStrength60:0;
   const highVol=features.highVol===true||features.regime==="TREND_DOWN"||row.drop_cause==="capitulation";
   const confidenceFactor=typeof features.volatilitySizeFactor==="number"&&features.volatilitySizeFactor>0&&features.volatilitySizeFactor<=1
    ?features.volatilitySizeFactor:highVol?0.5:1;
   const stabilisation=Number.isInteger(row.stabilisation_count)?row.stabilisation_count??0:0;
   const researchScore=stabilisation*20+Math.min(5,Math.max(0,riskReward))*10+Math.max(-10,Math.min(10,relativeStrength))*2-(highVol?5:0);
   candidates.push({
    ticker:row.ticker,verdict:row.losers_verdict,researchScore,currency,price:row.close,stopLoss:row.stop,
    lotSize,cluster:sector,confidenceFactor,existingValueMyr:existingByTicker.get(row.ticker)??0,
   });
  }
  if(!candidates.length)return json({error:"no_current_candidates",message:"No selected name has a current-session candidate verdict with complete trigger, stop and target evidence.",excludedTickers:missing},422);
  const plan=planLosersBasket({
   candidates,totalBudget,budgetCurrency,cashByCurrency,combinedNavMyr,
   usdMyrRate:fx.rate,fxAsOf:fx.asOf,currentStopExposureMyr,maxNames,perNameCapPct,
  });
  return json({asOfDate,portfolioAsOf,fxAsOf:fx.asOf,selectedCount:selected.length,
   eligibleCount:candidates.length,excludedForMissingEvidence:missing,plan},plan.status==="ready"?200:422);
 }catch(error){
  console.error("Daily Losers basket planning failed",error instanceof Error?error.message:"unknown error");
  return json({error:"basket_planning_unavailable"},502);
 }
}


export async function opportunityLosersEndpoint(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 const params=new URL(request.url).searchParams,requestedMarket=params.get("market"),refreshMode=params.get("refresh"),refreshAssessments=refreshMode==="assessments",forceRefresh=refreshMode==="1"||refreshMode==="full"||refreshAssessments,fullRecompute=refreshMode==="full";
 if(requestedMarket!==null&&requestedMarket!=="US"&&requestedMarket!=="MY")return json({error:"invalid_market"},400);
 const markets=requestedMarket?([requestedMarket] as const):(["US","MY"] as const);
 const yahooBudgetPerMarket=markets.length===2?6:12;
 const pipelineEnabled=env.LOSERS_PIPELINE_V2==="on";
 const results=await Promise.all(markets.map(async market=>{
  const cacheKey="market:traded-value-shortlist:"+(pipelineEnabled?"v10":"v8")+":"+market;
  if(!forceRefresh&&env.CACHE){const cached=await env.CACHE.get(cacheKey);if(cached){try{const parsed=JSON.parse(cached) as {fetchedAt:string};if(Date.now()-Date.parse(parsed.fetchedAt)<30*60*1000)return JSON.parse(cached) as any;}catch{/* refresh malformed cache */}}}
  try{
   let source:Awaited<ReturnType<typeof getDailyLosers>>;
   if(refreshAssessments){
    const savedSource=env.CACHE?await env.CACHE.get("market:provider-losers:v1:"+market):null;
    if(!savedSource)throw new Error("Saved provider snapshot is unavailable. Refresh this market list to fetch a new provider session.");
    const parsed=JSON.parse(savedSource) as Awaited<ReturnType<typeof getDailyLosers>>;
    const age=Date.now()-Date.parse(parsed.fetchedAt);
    if(parsed.market!==market||!Array.isArray(parsed.candidates)||!Number.isFinite(age)||age>24*60*60*1000)
     throw new Error("Saved provider snapshot is invalid or older than 24 hours. Refresh this market list to fetch a new provider session.");
    source=parsed;
   }else{
    source=await getDailyLosers(market,env.OANOR_API_KEY);
    if(env.CACHE)await env.CACHE.put("market:provider-losers:v1:"+market,JSON.stringify(source),{expirationTtl:86400});
   }

   const selection=await selectTradedValueShortlist(source.candidates,market,{geminiApiKey:env.GEMINI_API_KEY,geminiModel:env.GEMINI_MODEL,geminiFallbacks:env.GEMINI_MODEL_FALLBACKS,ilmuApiKey:env.ILMU_API_KEY});
   if(pipelineEnabled&&env.DB){
    const providerSessionDate=(value:string|null|undefined):string|null=>{
     if(!value)return null;
     if(/^\d{4}-\d{2}-\d{2}$/.test(value))return value;
     const parsed=new Date(value);if(!Number.isFinite(parsed.getTime()))return null;
     const parts=new Intl.DateTimeFormat("en-CA",{timeZone:market==="US"?"America/New_York":"Asia/Kuala_Lumpur",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(parsed);
     const values=new Map(parts.map(part=>[part.type,part.value]));
     return values.get("year")+"-"+values.get("month")+"-"+values.get("day");
    };
    const queueRows=source.candidates.flatMap(candidate=>{
     const providerAsOf=candidate.providerAsOf??source.asOf??null,sessionDate=providerSessionDate(providerAsOf);
     if(!providerAsOf||!sessionDate)return [];
     const yahooSymbol=market==="US"?candidate.ticker:/^\d{4,6}$/.test(candidate.ticker)?candidate.ticker+".KL":candidate.yahooSymbol;
     return [{market,ticker:candidate.ticker,yahooSymbol,name:candidate.name,providerAsOf,providerSessionDate:sessionDate,
      providerPrice:candidate.price,providerChangePct:candidate.changePercent,providerVolume:candidate.volume,
      providerTradedValue:candidate.tradedValue,tradingStatus:candidate.tradingStatus??null}];
    });
    try{await enqueueLoserBaselineCandidates(env.DB,queueRows);}catch(error){console.warn("Daily Losers baseline queue enqueue failed",error instanceof Error?error.message:"unknown error");}
   }
   let marketYahooSymbolsUsed=0,marketYahooSymbolsDeferred=0;
   const benchmarkSymbol=market==="US"?"^GSPC":"^KLSE";
   let benchmarkDaily:Awaited<ReturnType<typeof getYahooDailyData>>|null=null;
   let benchmarkStatus:"disabled"|"cache"|"refreshed"|"insufficient_history"|"unavailable"|"deferred_by_budget"=pipelineEnabled?"unavailable":"disabled";
   if(pipelineEnabled){
    let benchmarkHasCache=false;
    if(env.CACHE){
     const cachedBenchmark=await env.CACHE.get("market:yahoo:daily:v5:"+benchmarkSymbol);
     if(cachedBenchmark){try{const parsed=JSON.parse(cachedBenchmark) as {symbol?:string;candles?:unknown};benchmarkHasCache=parsed.symbol===benchmarkSymbol&&Array.isArray(parsed.candles)&&parsed.candles.length>0;}catch{/* refresh malformed benchmark cache */}}
    }
    if(benchmarkHasCache||marketYahooSymbolsUsed<yahooBudgetPerMarket){
     if(!benchmarkHasCache)marketYahooSymbolsUsed++;
     try{
      benchmarkDaily=await getYahooDailyData(benchmarkSymbol,env.CACHE);
      benchmarkStatus=benchmarkDaily.candles.length>=60?(benchmarkHasCache?"cache":"refreshed"):"insufficient_history";
     }catch{benchmarkStatus="unavailable";}
    }else benchmarkStatus="deferred_by_budget";
   }
   const benchmarkCandles=benchmarkDaily?.candles??null;
   const assessmentInputs=new Map<string,Parameters<typeof buildLosersAssessment>[0]>();
   const selected=selection.tickers.map(ticker=>source.candidates.find(candidate=>candidate.ticker===ticker)).filter((candidate):candidate is NonNullable<typeof candidate>=>!!candidate);
   // Saved assessments (D1) let a refresh render the whole universe without Yahoo calls or recomputation.
   const wantedSessions=new Map<string,string>();
   const providerFingerprints=new Map<string,string>();
   for(const candidate of selected){
    const sessionDate=loserProviderSessionDate(market,candidate.providerAsOf??source.asOf??null);
    if(sessionDate)wantedSessions.set(candidate.ticker,sessionDate);
    providerFingerprints.set(candidate.ticker,loserProviderSnapshotFingerprint(candidate));
   }
   let savedAssessments=new Map<string,StoredLoserAssessment>();
   if(pipelineEnabled&&env.DB&&!fullRecompute){
    try{savedAssessments=await loadLoserAssessments(env.DB,market,wantedSessions,resolveLoserResultTtlMs(env),providerFingerprints);}
    catch(error){console.warn("Daily Losers saved assessments unavailable",error instanceof Error?error.message:"unknown error");}
   }
   const candidates=await Promise.all(selected.map(async candidate=>{
    const saved=savedAssessments.get(candidate.ticker);
    if(saved)return {...saved.payload,ticker:candidate.ticker,name:candidate.name,price:candidate.price,changePercent:candidate.changePercent,volume:candidate.volume,tradedValue:candidate.tradedValue,providerAsOf:candidate.providerAsOf??source.asOf??null,tradingStatus:candidate.tradingStatus??saved.payload.tradingStatus,assessmentSource:"saved" as const,assessmentSavedAt:saved.savedAt} as any;
    let yahooSymbol=candidate.yahooSymbol;
    let needsSymbolResolution=false;
    if(market==="MY"){
     if(/^\d{4,6}$/.test(candidate.ticker))yahooSymbol=candidate.ticker+".KL";
     else{
      const cachedSymbol=env.CACHE?await env.CACHE.get("market:yahoo:symbol:v1:"+candidate.ticker):null;
      if(cachedSymbol&&/^\d{4,6}\.KL$/.test(cachedSymbol))yahooSymbol=cachedSymbol;
      else needsSymbolResolution=true;
     }
    }
    let hasDailyCache=false;
    if(env.CACHE&&!needsSymbolResolution){
     const cachedDaily=await env.CACHE.get("market:yahoo:daily:v5:"+yahooSymbol);
     if(cachedDaily){try{const parsed=JSON.parse(cachedDaily) as {symbol?:string;candles?:unknown};hasDailyCache=parsed.symbol===yahooSymbol&&Array.isArray(parsed.candles)&&parsed.candles.length>0;}catch{/* refresh malformed cache */}}
    }
    const needsYahooNetwork=needsSymbolResolution||!hasDailyCache;
    if(needsYahooNetwork&&marketYahooSymbolsUsed>=yahooBudgetPerMarket){
     marketYahooSymbolsDeferred++;
     const suspensionStatus=market==="MY"?(candidate.tradingStatus??"unknown"):"not_applicable";
     const suspensionBlocked=suspensionStatus==="suspended"||suspensionStatus==="halted";
     const suspensionUnknown=market==="MY"&&suspensionStatus==="unknown";
     const tickToPriceRatioPct=market==="MY"?getBursaEquityTickToPriceRatioPct(candidate.price):null;
     const tickRatioStatus=market!=="MY"?"not_applicable":tickToPriceRatioPct===null?"unavailable":tickToPriceRatioPct<=BURSA_LIQUIDITY_RULES.maxTickToPriceRatioPct?"pass":"fail";
     const deferredReasons=[
      ...(market==="MY"&&(candidate.tradedValue===null||candidate.tradedValue<BURSA_LIQUIDITY_RULES.todayTradedValue)?["today traded value below RM100,000"]:[]),
      ...(candidate.volume===0?["zero trading volume today"]:candidate.volume===null?["today volume unavailable"]:[]),
      ...(market==="MY"&&tickToPriceRatioPct===null?["Bursa tick-to-price ratio unavailable"]:market==="MY"&&tickToPriceRatioPct!==null&&tickToPriceRatioPct>BURSA_LIQUIDITY_RULES.maxTickToPriceRatioPct?["tick-to-price ratio exceeds 1.5%"]:[]),
      ...(market==="MY"&&suspensionBlocked?["security is explicitly marked "+suspensionStatus+" by provider"]:[]),
      ...(market==="MY"&&suspensionUnknown?["provider did not report trading status and no positive current-volume evidence is available"]:[])
     ];
     const immediateFailure=(market==="MY"&&((candidate.tradedValue!==null&&candidate.tradedValue<BURSA_LIQUIDITY_RULES.todayTradedValue)||(tickToPriceRatioPct!==null&&tickToPriceRatioPct>BURSA_LIQUIDITY_RULES.maxTickToPriceRatioPct)||suspensionBlocked))||candidate.volume===0;
     return {...candidate,yahooSymbol,providerAsOf:candidate.providerAsOf??(market==="MY"?source.asOf:null),suspensionStatus,avgDailyTradedValue20d:null,tradingSessions20d:0,activeTradingDays20d:0,liquidityStatus:immediateFailure?"illiquid" as const:"insufficient_data" as const,tickToPriceRatioPct,tickRatioStatus,liquidityReasons:[...deferredReasons,"Yahoo history deferred by the per-market request budget; refresh this market to continue"],historyStatus:"deferred_by_budget" as const,dataFreshnessStatus:"unavailable" as const,dataSkewSessions:null,dataProviderSessionDate:null,dataYahooSessionDate:null,liquidityDataAsOf:null,losersV2:null};
    }
    if(needsYahooNetwork)marketYahooSymbolsUsed++;
    if(needsSymbolResolution){
     try{
      const resolved=await resolveBursaYahooSymbol(candidate.ticker,candidate.name,env.CACHE);
      if(!resolved)return {...candidate,yahooSymbol:"",providerAsOf:candidate.providerAsOf??(market==="MY"?source.asOf:null),suspensionStatus:market==="MY"?(candidate.tradingStatus??"unknown"):"not_applicable",symbolResolutionError:"Yahoo Finance symbol could not be matched to this Bursa company.",avgDailyTradedValue20d:null,tradingSessions20d:0,activeTradingDays20d:0,liquidityStatus:"insufficient_data" as const,liquidityReasons:["Yahoo Finance symbol could not be matched"],historyStatus:"symbol_unresolved" as const,dataFreshnessStatus:"unavailable" as const,dataSkewSessions:null,dataProviderSessionDate:null,dataYahooSessionDate:null,losersV2:null};
      yahooSymbol=resolved;
     }catch(error){return {...candidate,yahooSymbol:"",providerAsOf:candidate.providerAsOf??(market==="MY"?source.asOf:null),suspensionStatus:market==="MY"?(candidate.tradingStatus??"unknown"):"not_applicable",symbolResolutionError:error instanceof Error?error.message:"Yahoo Finance symbol lookup failed.",avgDailyTradedValue20d:null,tradingSessions20d:0,activeTradingDays20d:0,liquidityStatus:"insufficient_data" as const,liquidityReasons:["Yahoo Finance symbol lookup failed"],historyStatus:"symbol_unresolved" as const,dataFreshnessStatus:"unavailable" as const,dataSkewSessions:null,losersV2:null};}
    }
    try{
     const daily=await getYahooDailyData(yahooSymbol,env.CACHE);
     const liquidity=calculateLiquidityMetrics(daily.candles);
     const liquidityDataAsOf=daily.candles.length?yahooCandleDate(daily.candles[daily.candles.length-1].timestamp,daily.exchangeTimezone):null;
     const providerAsOf=candidate.providerAsOf??(market==="MY"?source.asOf:null);
     const freshness=evaluateDataFreshness(providerAsOf,liquidityDataAsOf,daily.exchangeTimezone);
     const freshnessReasons=freshness.status==="stale"?["Yahoo session date "+freshness.latestSessionDate+" does not match provider session date "+freshness.providerSessionDate]:freshness.status==="unavailable"?["Provider timestamp or latest Yahoo session date unavailable"]:[];
     const suspensionStatus=market==="MY"?(candidate.tradingStatus??"unknown"):"not_applicable";
     const suspensionBlocked=suspensionStatus==="suspended"||suspensionStatus==="halted";
     const suspensionUnknown=market==="MY"&&suspensionStatus==="unknown";
     const tickToPriceRatioPct=market==="MY"?getBursaEquityTickToPriceRatioPct(candidate.price):null;
     const tickRatioStatus=market!=="MY"?"not_applicable":tickToPriceRatioPct===null?"unavailable":tickToPriceRatioPct<=BURSA_LIQUIDITY_RULES.maxTickToPriceRatioPct?"pass":"fail";
     const liquidityReasons=market==="MY"?[
      ...(liquidity.tradingSessions20d<BURSA_LIQUIDITY_RULES.lookbackSessions?["fewer than 20 Yahoo trading sessions available"]:[]),
      ...(liquidity.avgDailyTradedValue20d===null?["20-session average traded value unavailable"]:liquidity.avgDailyTradedValue20d<BURSA_LIQUIDITY_RULES.averageDailyTradedValue20d?["20-session average traded value below RM300,000"]:[]),
      ...(liquidity.activeTradingDays20d<BURSA_LIQUIDITY_RULES.minimumActiveDays?["fewer than 15 active sessions in the last 20"]:[]),
      ...(candidate.tradedValue===null?["today traded value unavailable"]:candidate.tradedValue<BURSA_LIQUIDITY_RULES.todayTradedValue?["today traded value below RM100,000"]:[]),
      ...(tickToPriceRatioPct===null?["Bursa tick-to-price ratio unavailable"]:tickToPriceRatioPct>BURSA_LIQUIDITY_RULES.maxTickToPriceRatioPct?["tick-to-price ratio exceeds 1.5%"]:[]),
      ...(candidate.volume===0?["zero trading volume today"]:candidate.volume===null?["today volume unavailable"]:[]),
      ...(suspensionBlocked?["security is explicitly marked "+suspensionStatus+" by provider"]:[]),
      ...(suspensionUnknown?["provider did not report trading status and no positive current-volume evidence is available"]:[]),
      ...freshnessReasons
     ]:[
      ...(candidate.price<US_LIQUIDITY_RULES.minimumPrice?["price below USD5"]:[]),
      ...(daily.candles.length<US_LIQUIDITY_RULES.minimumCandles?["fewer than 60 daily bars available"]:[]),
      ...(liquidity.tradingSessions20d<US_LIQUIDITY_RULES.lookbackSessions?["fewer than 20 Yahoo trading sessions available"]:[]),
      ...(liquidity.avgDailyTradedValue20d===null?["20-session average traded value unavailable"]:liquidity.avgDailyTradedValue20d<US_LIQUIDITY_RULES.averageDailyTradedValue20d?["20-session average daily traded value below USD5,000,000"]:[]),
      ...(liquidity.activeTradingDays20d<US_LIQUIDITY_RULES.minimumActiveDays?["fewer than 15 active sessions in the last 20"]:[]),
      ...(candidate.volume===0?["zero trading volume today"]:candidate.volume===null?["today volume unavailable"]:[]),
      ...freshnessReasons
     ];
     const hardLiquidityFailure=market==="MY"&&(liquidity.liquidityStatus==="illiquid"||(candidate.tradedValue!==null&&candidate.tradedValue<BURSA_LIQUIDITY_RULES.todayTradedValue)||candidate.volume===0||(tickToPriceRatioPct!==null&&tickToPriceRatioPct>BURSA_LIQUIDITY_RULES.maxTickToPriceRatioPct)||suspensionBlocked);
     const usHardFailure=market==="US"&&(candidate.price<US_LIQUIDITY_RULES.minimumPrice||candidate.volume===0||(liquidity.tradingSessions20d>=US_LIQUIDITY_RULES.lookbackSessions&&liquidity.activeTradingDays20d<US_LIQUIDITY_RULES.minimumActiveDays)||(liquidity.avgDailyTradedValue20d!==null&&liquidity.avgDailyTradedValue20d<US_LIQUIDITY_RULES.averageDailyTradedValue20d));
     const usInsufficient=market==="US"&&(daily.candles.length<US_LIQUIDITY_RULES.minimumCandles||liquidity.tradingSessions20d<US_LIQUIDITY_RULES.lookbackSessions||liquidity.avgDailyTradedValue20d===null||!hasPositiveTodayVolume(candidate.volume)||freshness.status!=="pass");
     const liquidityStatus=market==="MY"?(hardLiquidityFailure?"illiquid":freshness.status!=="pass"||tickToPriceRatioPct===null||suspensionUnknown||candidate.tradedValue===null||!hasPositiveTodayVolume(candidate.volume)?"insufficient_data":liquidity.liquidityStatus):usHardFailure?"illiquid":usInsufficient?"insufficient_data":"liquid";
     const previousRegimeInput=pipelineEnabled&&env.DB&&freshness.latestSessionDate
      ?await getPreviousLoserRegimeInput(env.DB,market,candidate.ticker,freshness.latestSessionDate).catch(()=>null)
      :null;
     const assessmentInput:Parameters<typeof buildLosersAssessment>[0]={market,candles:daily.candles,benchmarkCandles,exchangeName:daily.exchangeName??null,fullExchangeName:daily.fullExchangeName??null,liquidityPassed:liquidityStatus==="liquid",materialNegativeNews:null,sessionsSinceDrop:freshness.providerSessionDate?countObservedTradingSessionsSinceDrop(daily.candles.map(candle=>yahooCandleDate(candle.timestamp,daily.exchangeTimezone)),freshness.providerSessionDate,expectedCompletedSessionDate(market,malaysiaDate(Date.now()))):0,previousRegimeInput};
     if(pipelineEnabled)assessmentInputs.set(candidate.ticker,assessmentInput);
     const losersV2=pipelineEnabled?buildLosersAssessment(assessmentInput):null;
     return {...candidate,yahooSymbol,providerAsOf,suspensionStatus,...liquidity,liquidityStatus,tickToPriceRatioPct,tickRatioStatus,liquidityReasons,historyStatus:"loaded" as const,dataFreshnessStatus:freshness.status,dataSkewSessions:freshness.sessionSkew,dataProviderSessionDate:freshness.providerSessionDate,dataYahooSessionDate:freshness.latestSessionDate,liquidityDataAsOf,losersV2};
    }catch(error){
     return {...candidate,yahooSymbol,providerAsOf:candidate.providerAsOf??(market==="MY"?source.asOf:null),suspensionStatus:market==="MY"?(candidate.tradingStatus??"unknown"):"not_applicable",avgDailyTradedValue20d:null,tradingSessions20d:0,activeTradingDays20d:0,liquidityStatus:"insufficient_data" as const,liquidityReasons:["Yahoo daily volume history unavailable"],historyStatus:"error" as const,dataFreshnessStatus:"unavailable" as const,dataSkewSessions:null,liquidityError:error instanceof Error?error.message:"Yahoo daily volume history unavailable.",losersV2:null};
    }
   }));
   let newsBatch:Awaited<ReturnType<typeof loadLoserNews>>|null=null;
   if(pipelineEnabled){
    const newsCandidates=candidates.filter(candidate=>(candidate as {assessmentSource?:string}).assessmentSource!=="saved"&&candidate.liquidityStatus==="liquid"&&candidate.losersV2&&["gap_event","capitulation","drift_selloff"].includes(candidate.losersV2.drop.dropCause));
    try{
     newsBatch=await loadLoserNews(newsCandidates.map(candidate=>({
      ticker:candidate.ticker,name:candidate.name??candidate.ticker,market,
      dropCause:candidate.losersV2!.drop.dropCause,residualZ:candidate.losersV2!.drop.residualZ,
     })),env.CACHE);
    }catch{newsBatch=null;}
   }
   const newsByTicker=new Map<string,NonNullable<typeof newsBatch>["assessments"][number]>();
   for(const item of newsBatch?.assessments??[])newsByTicker.set(item.ticker,item);
   const enrichedCandidates=candidates.map(candidate=>{
    const assessmentInput=assessmentInputs.get(candidate.ticker);
    if(!pipelineEnabled||!assessmentInput||!candidate.losersV2)return candidate;
    const cause=candidate.losersV2.drop.dropCause;
    const news=newsByTicker.get(candidate.ticker);
    const materialNegativeNews=cause==="market_wide"?false:news?.materialNegative??null;
    const assessment=buildLosersAssessment({
     ...assessmentInput,materialNegativeNews,
     earningsEvent:news?.earningsRelated??false,
     unexplainedGap:news?.unexplainedGap??false,
    });
    return {...candidate,losersV2:{
     ...assessment,
     news:news?{
      status:news.status,materialNegative:news.materialNegative,earningsRelated:news.earningsRelated,
      unexplainedGap:news.unexplainedGap,requiredWaitSessions:news.requiredWaitSessions,
      articles:news.articles.slice(0,3).map(article=>({title:article.title,source:article.source,freshness:article.freshness})),
     }:{status:cause==="market_wide"?"not_required":"not_checked",materialNegative:null,earningsRelated:false,unexplainedGap:false,requiredWaitSessions:0,articles:[]},
    }};
   });
   if(pipelineEnabled&&env.DB){
    const toSave=enrichedCandidates.flatMap(candidate=>{
     const sessionDate=wantedSessions.get(candidate.ticker);
     if(!sessionDate||!assessmentInputs.has(candidate.ticker)||candidate.historyStatus!=="loaded"||candidate.liquidityStatus!=="liquid"||!candidate.losersV2)return [];
     return [{market,ticker:candidate.ticker,sessionDate,providerFingerprint:loserProviderSnapshotFingerprint(candidate),payload:candidate as unknown as Record<string,unknown>}];
    });
    try{await saveLoserAssessments(env.DB,toSave);}catch(error){console.warn("Daily Losers assessment save failed",error instanceof Error?error.message:"unknown error");}
   }
   let journalRowsUpserted=0,baselineJournalRows=0,journalWriteStatus=pipelineEnabled?"database_not_configured":"disabled";
   let watchlistRowsUpserted=0,watchlistWriteStatus=pipelineEnabled?"database_not_configured":"disabled";
   let activeWatchlist:Awaited<ReturnType<typeof listActiveLoserWatchlist>>=[];
   if(pipelineEnabled&&env.DB){
    const journalRows:Parameters<typeof upsertLoserJournal>[1]=[];
    const journalKeys=new Set<string>();
    for(const candidate of enrichedCandidates){
     const v2=candidate.losersV2;
     const assessmentInput=assessmentInputs.get(candidate.ticker);
     if(candidate.liquidityStatus!=="liquid"||!v2||!candidate.yahooSymbol||!candidate.dataYahooSessionDate||!assessmentInput)continue;
     const latest=assessmentInput.candles[assessmentInput.candles.length-1];
     if(!latest||!Number.isFinite(latest.close)||latest.close<=0)continue;
     journalRows.push({
      market,ticker:candidate.ticker,yahooSymbol:candidate.yahooSymbol,asOfDate:candidate.dataYahooSessionDate,
      losersVerdict:v2.plan.losersVerdict,dropCause:v2.drop.dropCause,retDay:v2.drop.retDay,
      gapPct:v2.drop.gapPct,relVolume:v2.drop.relVolume,residualZ:v2.drop.residualZ,
      stabilisationCount:v2.trend.stabilisationCount,trendContext:v2.trend.trendContext,
      close:latest.close,stop:v2.plan.stopLoss,tp1:v2.plan.target,atr:v2.trend.atr14,
      features:{shortlisted:true,fullUniverseAssessment:true,hardFiltersPassed:true,source:"provider_ranked_decliner",liquidityStatus:candidate.liquidityStatus,
       benchmarkStatus:benchmarkStatus,benchmarkAvailable:v2.drop.benchmarkAvailable,regime:v2.regime,regimeEvidence:v2.regimeEvidence,
       regimeCandidate:v2.regimeCandidate,relativeStrength60:v2.relativeStrength60,highVol:v2.highVol,volatilitySizeFactor:v2.plan.volatilitySizeFactor,
       newsStatus:(v2 as typeof v2 & {news?:{status?:string}}).news?.status??"not_checked",
       planReasons:v2.plan.reasons},
     });
     journalKeys.add(candidate.ticker);
    }
    if(env.CACHE){
     const selectedTickers=new Set(selected.map(candidate=>candidate.ticker));
     for(const candidate of source.candidates.filter(candidate=>!selectedTickers.has(candidate.ticker))){
      if(selectedTickers.has(candidate.ticker)||journalKeys.has(candidate.ticker))continue;
      const rawCandidate=candidate as typeof candidate & {yahooSymbol?:string};
      const yahooSymbol=market==="US"?candidate.ticker:rawCandidate.yahooSymbol??(candidate.ticker.endsWith(".KL")?candidate.ticker:/^\d{4,6}$/.test(candidate.ticker)?candidate.ticker+".KL":null);
      if(!yahooSymbol)continue;
      const cached=await env.CACHE.get("market:yahoo:daily:v5:"+yahooSymbol);
      if(!cached)continue;
      let daily:Awaited<ReturnType<typeof getYahooDailyData>>;
      try{daily=JSON.parse(cached) as Awaited<ReturnType<typeof getYahooDailyData>>;}catch{continue;}
      if(daily.symbol!==yahooSymbol||!Array.isArray(daily.candles)||daily.candles.length<60)continue;
      const latest=daily.candles[daily.candles.length-1];
      if(!latest||!Number.isFinite(latest.close)||latest.close<=0)continue;
      const liquidity=calculateLiquidityMetrics(daily.candles);
      const providerAsOf=candidate.providerAsOf??(market==="MY"?source.asOf:null);
      const yahooAsOf=yahooCandleDate(latest.timestamp,daily.exchangeTimezone);
      const freshness=evaluateDataFreshness(providerAsOf,yahooAsOf,daily.exchangeTimezone);
      const tickToPriceRatioPct=market==="MY"?getBursaEquityTickToPriceRatioPct(candidate.price):null;
      const suspensionStatus=market==="MY"?(candidate.tradingStatus??"unknown"):"not_applicable";
      const suspensionBlocked=suspensionStatus==="suspended"||suspensionStatus==="halted";
      const suspensionUnknown=market==="MY"&&suspensionStatus==="unknown";
      const hardPass=market==="US"
       ?candidate.price>=US_LIQUIDITY_RULES.minimumPrice&&hasPositiveTodayVolume(candidate.volume)&&daily.candles.length>=US_LIQUIDITY_RULES.minimumCandles&&liquidity.tradingSessions20d>=US_LIQUIDITY_RULES.lookbackSessions&&liquidity.activeTradingDays20d>=US_LIQUIDITY_RULES.minimumActiveDays&&liquidity.avgDailyTradedValue20d!==null&&liquidity.avgDailyTradedValue20d>=US_LIQUIDITY_RULES.averageDailyTradedValue20d&&freshness.status==="pass"
       :hasPositiveTodayVolume(candidate.volume)&&liquidity.liquidityStatus==="liquid"&&freshness.status==="pass"&&
        (candidate.tradedValue??0)>=BURSA_LIQUIDITY_RULES.todayTradedValue&&
        tickToPriceRatioPct!==null&&tickToPriceRatioPct<=BURSA_LIQUIDITY_RULES.maxTickToPriceRatioPct&&
        !suspensionBlocked&&!suspensionUnknown;
      if(!hardPass||!freshness.latestSessionDate)continue;
      const drop=classifyDropCause(daily.candles,benchmarkCandles);
      const trend=assessLoserTrendAndStabilisation(daily.candles,drop.dropCause);
      journalRows.push({
       market,ticker:candidate.ticker,yahooSymbol,asOfDate:freshness.latestSessionDate,
       losersVerdict:"watch_only",dropCause:drop.dropCause,retDay:drop.retDay,gapPct:drop.gapPct,
       relVolume:drop.relVolume,residualZ:drop.residualZ,stabilisationCount:trend.stabilisationCount,
       trendContext:trend.trendContext,close:latest.close,stop:null,tp1:null,atr:trend.atr14,
       features:{shortlisted:false,baselineOnly:true,hardFiltersPassed:true,source:"provider_ranked_decliner",
        poolScope:"all-provider-decliners-with-valid-cached-history",avgDailyTradedValue20d:liquidity.avgDailyTradedValue20d,
        tradingSessions20d:liquidity.tradingSessions20d,activeTradingDays20d:liquidity.activeTradingDays20d,
        dataFreshnessStatus:freshness.status,benchmarkAvailable:drop.benchmarkAvailable},
      });
      journalKeys.add(candidate.ticker);
     }
    }
    baselineJournalRows=journalRows.filter(row=>(row.features as Record<string,unknown>).baselineOnly===true).length;
    try{journalRowsUpserted=await upsertLoserJournal(env.DB,journalRows);journalWriteStatus="saved";}
    catch(error){journalWriteStatus="unavailable";console.warn("Daily Losers journal write failed",error instanceof Error?error.message:"unknown error");}
    const watchlistItems=enrichedCandidates.flatMap(candidate=>{
     if(candidate.liquidityStatus!=="liquid"||!candidate.losersV2||candidate.losersV2.plan.losersVerdict!=="watch_trigger_pending"||candidate.losersV2.plan.trigger===null||!("dataYahooSessionDate" in candidate)||typeof candidate.dataYahooSessionDate!=="string")return [];
     return [{market,ticker:candidate.ticker,addedDate:candidate.dataYahooSessionDate,triggerLevel:candidate.losersV2.plan.trigger,
      triggerText:candidate.losersV2.plan.triggerText,lastVerdict:candidate.losersV2.plan.losersVerdict}];
    });
    try{
     watchlistRowsUpserted=await upsertLoserWatchlist(env.DB,watchlistItems);
     for(const candidate of enrichedCandidates)if(candidate.losersV2?.plan.losersVerdict==="candidate_stabilising")await markLoserWatchlistTriggered(env.DB,market,candidate.ticker);
     activeWatchlist=await listActiveLoserWatchlist(env.DB,malaysiaDate(Date.now()),market);
     watchlistWriteStatus="saved";
    }catch(error){watchlistWriteStatus="unavailable";console.warn("Daily Losers watchlist write failed",error instanceof Error?error.message:"unknown error");}
   }
   const benchmarkAsOf=benchmarkDaily?.candles.length?yahooCandleDate(benchmarkDaily.candles[benchmarkDaily.candles.length-1].timestamp,benchmarkDaily.exchangeTimezone):null;
   const potentialSetups=pipelineEnabled?enrichedCandidates.filter(candidate=>candidate.losersV2?.plan?.losersVerdict==="candidate_stabilising"):enrichedCandidates;
   const assessedCount=enrichedCandidates.filter(candidate=>candidate.historyStatus==="loaded"&&candidate.losersV2!==null).length;
   let pendingQueueCount=0;
   if(pipelineEnabled&&env.DB){
    try{const count=await env.DB.prepare("SELECT COUNT(*) AS count FROM loser_baseline_queue WHERE market=? AND status='pending' AND attempts<5").bind(market).first<{count:number}>();pendingQueueCount=Number(count?.count)||0;}catch{/* queue status remains unavailable */}
   }
   return {...source,candidates:enrichedCandidates,losersV2Enabled:pipelineEnabled,losersV2Authoritative:pipelineEnabled,journal:{status:journalWriteStatus,rowsUpserted:journalRowsUpserted,baselineRows:baselineJournalRows},watchlist:{status:watchlistWriteStatus,active:activeWatchlist,upserted:watchlistRowsUpserted},
    benchmark:pipelineEnabled?{symbol:benchmarkSymbol,status:benchmarkStatus,asOf:benchmarkAsOf}:null,
    newsBudget:newsBatch?{requested:newsBatch.requested,checked:newsBatch.checked,skippedMarketWide:newsBatch.skippedMarketWide,providerCallsPerTickerMax:newsBatch.providerCallsPerTickerMax}:null,
    historyBudget:{limit:yahooBudgetPerMarket,used:marketYahooSymbolsUsed,deferred:marketYahooSymbolsDeferred,scope:"per-request"},
    selection:{method:selection.provider??"deterministic_traded_value",provider:selection.provider??null,model:selection.model??null,reason:selection.reason??"All eligible candidates ordered by traded value (close × volume).",poolSize:selection.candidateCount,eligibleCount:selection.eligibleCount,selectedCount:selected.length},
    processing:{providerCandidates:source.candidates.length,eligibleCandidates:selection.eligibleCount??0,assessedCandidates:assessedCount,potentialSetups:potentialSetups.length,pendingCandidates:pendingQueueCount}};
   }catch(error){return {market,source:market==="US"?"Yahoo Finance Day Losers":"Oanor Bursa Malaysia Screener",fetchedAt:new Date().toISOString(),asOf:null,candidates:[],error:error instanceof Error?error.message:"Provider unavailable"};}
 }));
 const payload={fetchedAt:new Date().toISOString(),selectionBasis:"Deterministic highest traded value among eligible declining ordinary shares (close × volume).",markets:results};
 if(env.CACHE)for(const result of results)if(!result.error&&(!pipelineEnabled||!env.DB||("journal" in result&&result.journal.status==="saved"&&result.watchlist.status==="saved")))await env.CACHE.put("market:traded-value-shortlist:"+(pipelineEnabled?"v10":"v8")+":"+result.market,JSON.stringify(result),{expirationTtl:1800});return json(payload);
}


type BaselineBackfillRunner = (env: Env, now: number, options: { baselineQueueOnly: true; baselineQueueBatchSize: number; baselineQueueMarket?: "US" | "MY" | null }) => Promise<{ status: string }>;

export function createRunLoserBaselineResearchHandler(runBackfill: BaselineBackfillRunner) {
 return async function runLoserBaselineResearchNow(request: Request, env: Env): Promise<Response> {
  
   if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
   const user=await requireAccess(request,env);if(user instanceof Response)return user;
   if(!env.DB)return json({error:"database_not_configured"},503);
   if(env.LOSERS_PIPELINE_V2!=="on")return json({error:"research_mode_disabled",message:"Daily Losers v2 research is disabled."},409);
   try{
    const table=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='loser_baseline_queue'").first<{name:string}>();
    if(!table)return json({error:"baseline_queue_migration_required",migration:"0014_loser_baseline_queue.sql"},503);
    const columns=await env.DB.prepare("PRAGMA table_info(loser_baseline_queue)").all<{name:string}>();
    const present=new Set((columns.results??[]).map(column=>column.name));
    const required=["id","market","ticker","yahoo_symbol","provider_session_date","provider_price","status","attempts"];
    const missing=required.filter(column=>!present.has(column));
    if(missing.length)return json({error:"baseline_queue_schema_incomplete",missingColumns:missing},503);
   }catch(error){
    console.error("Manual Daily Losers queue preflight failed",error instanceof Error?error.message:"unknown error");
    return json({error:"baseline_queue_unavailable"},503);
   }
   let body:unknown={};try{const raw=await request.text();if(raw.length>1000)return json({error:"invalid_request"},400);if(raw.trim())body=JSON.parse(raw);}catch{return json({error:"invalid_json"},400)}
   if(!body||typeof body!=="object"||Array.isArray(body))return json({error:"invalid_request"},400);
   const requested=(body as Record<string,unknown>).maxCandidates;
   const requestedMarket=(body as Record<string,unknown>).market;
   const ceiling=resolveLoserBatchCeiling(env.LOSERS_QUEUE_BATCH_MAX);
   if(requestedMarket!==undefined&&requestedMarket!==null&&requestedMarket!=="US"&&requestedMarket!=="MY")return json({error:"invalid_market"},400);
   const batchSize=normalizeLoserBaselineBatchSize(requested===undefined?ceiling:Number(requested),ceiling);
   if(requested!==undefined&&(!Number.isInteger(Number(requested))||Number(requested)<1||Number(requested)>ceiling))return json({error:"invalid_batch_size",message:"maxCandidates must be an integer from 1 to "+ceiling+" while Worker CPU limits are enforced."},400);
   const market=requestedMarket==="US"||requestedMarket==="MY"?requestedMarket:null;
   try{
    const result=await runBackfill(env,Date.now(),{baselineQueueOnly:true,baselineQueueBatchSize:batchSize,baselineQueueMarket:market});
    if(result.status!=="complete")return json({status:result.status,error:"baseline_research_not_completed",mode:"on",policyVersion:"losers_v2.0",measurementOnly:true,result},503);
    let queueRemaining:number|null=null;
    try{
     const nowIso=new Date().toISOString();
     const count=await env.DB.prepare("SELECT COUNT(*) AS count FROM loser_baseline_queue WHERE status='pending' AND attempts<5 AND (next_attempt_at IS NULL OR next_attempt_at<=?)"+(market?" AND market=?":"")).bind(...(market?[nowIso,market]:[nowIso])).first<{count:number}>();
     queueRemaining=Number(count?.count)||0;
    }catch{/* the run summary remains useful without a remaining count */}
    return json({...result,status:"complete",mode:"on",policyVersion:"losers_v2.0",measurementOnly:true,requestedBatchSize:batchSize,batchCeiling:ceiling,queueRemaining,
     note:"Manual full-universe assessment batch. Existing original-session checks, hard liquidity gates, benchmark alignment, news checks, Yahoo symbol budget and retry limit remain enforced. No holdings, cash or trades are changed."});
   }catch(error){
    console.error("Manual Daily Losers baseline research failed",error instanceof Error?error.message:"unknown error");
    return json({status:"error",error:"baseline_research_failed",mode:"on",policyVersion:"losers_v2.0",measurementOnly:true},502);
   }
  
 }
}
