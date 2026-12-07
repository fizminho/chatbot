import { routeCall, type RouteContext } from "./types";
import { requireAccess } from "../middleware";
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
