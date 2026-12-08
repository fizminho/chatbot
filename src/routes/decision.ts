import { routeCall, type RouteContext } from "./types";
import { requireAccess } from "../middleware";
import { isSameOriginRequest } from "../validation";
import { json } from "../http";
import { executeCommand } from "../portfolio";
import { runDecisionOutcomeBackfill, getDecisionOutcomeReadiness, getDecisionOutcomeEvaluation, listDecisionQualityRows } from "../calc/decision/journal";
import { getDecisionPerformanceBreakdown } from "../calc/decision/performance";
import { buildDecisionQualityReport } from "../calc/decision/quality";
import { listDecisionMonitoringTriggers, markDecisionMonitoringTriggersSeen } from "../calc/decision/triggers";
import type { ComputedReport } from "../calc/report";
import type { Env } from "../types";
export async function dispatchDecisionRoutes(context: RouteContext): Promise<Response | null> {
 const {request}=context, path=new URL(request.url).pathname, method=request.method;
 if(method==="GET"&&path==="/api/diagnostics")return routeCall(context,"releaseReadiness");
 if(method==="GET"&&path==="/api/decision-outcomes/readiness")return routeCall(context,"decisionOutcomesReadiness");
 if(method==="GET"&&path==="/api/decision-outcomes/evaluation")return routeCall(context,"decisionOutcomesEvaluation");
 if(method==="POST"&&path==="/api/decision-outcomes/backfill")return routeCall(context,"runDecisionOutcomesBackfillNow");
 if(method==="GET"&&path==="/api/decision-triggers")return routeCall(context,"decisionTriggers");
 if(method==="POST"&&path==="/api/decision-triggers/ack")return routeCall(context,"acknowledgeDecisionTriggers");
 return null;
}


const REQUIRED_SCHEMA:{table:string;columns:string[]}[]=[
 {table:"holdings",columns:["ticker","qty","avg_cost","currency"]},
 {table:"transactions",columns:["id","ticker","side","qty","price","fee","ts","currency","usd_myr_rate"]},
 {table:"settings",columns:["key","value"]},
 {table:"chat_messages",columns:["session_id","role","content","ts"]},
 {table:"position_monitoring_history",columns:["ticker","as_of_date","recorded_at","close_price","status","evidence_score","evidence_confidence","evidence_json","levels_authority"]},
 {table:"position_trailing_state",columns:["ticker","quantity","average_cost","highest_close","high_watermark_date","trailing_stop","updated_at"]},
 {table:"portfolio_mutations",columns:["actor","idempotency_key","request_hash","operation","request_json","status","created_at"]},
 {table:"cash_movements",columns:["id","currency","movement_type","amount","description","reference_ticker","ts","actor"]},
 {table:"dividends",columns:["id","ticker","currency","gross_amount","tax_amount","net_amount","shares","per_share","ex_date","pay_date","ts","actor"]},
 {table:"portfolio_value_history",columns:["currency","snapshot_date","recorded_at","total_value","net_external_flow","completeness"]},
 {table:"holding_ai_analyses",columns:["id","ticker","created_at","model","prompt_version","news_snapshot_json","analysis_text","created_by"]},
 {table:"decision_journal",columns:["id","ticker","as_of_date","policy_version","action","news_decision","close","features_json","created_at"]},
 {table:"decision_outcome",columns:["journal_id","horizon_days","stop_regret_10","resolved_at"]},
 {table:"instrument_config",columns:["ticker","asset_type","sellable","lot_size","fractional","strategy","updated_at"]},
 {table:"loser_candidate_journal",columns:["id","market","ticker","yahoo_symbol","as_of_date","policy_version","losers_verdict","drop_cause","close","features_json","in_pool","created_at"]},
 {table:"loser_watchlist",columns:["market","ticker","added_date","expires_date","trigger_level","trigger_text","last_verdict","updated_at"]},
 {table:"loser_outcome",columns:["journal_id","horizon_days","fwd_return_pct","fwd_excess_vs_benchmark_pct","mae_pct","mfe_pct","stop_hit","resolved_at"]},
 {table:"decision_monitoring_triggers",columns:["id","ticker","trigger_key","condition","level","status","first_seen_at","last_evaluated_at","last_transition_at","decision_journal_id","seen_at","expires_at"]},
];

export async function releaseReadinessEndpoint(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 const deployment=env.CF_VERSION_METADATA?{versionId:env.CF_VERSION_METADATA.id,versionTag:env.CF_VERSION_METADATA.tag,createdAt:env.CF_VERSION_METADATA.timestamp}:null;
 if(!env.DB)return json({status:"unavailable",error:"database_not_configured",workerVersion:env.APP_VERSION??"unversioned",deployment},503);
 try{
  const tablesResult=await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table'").all<{name:string}>();
  const available=new Set((tablesResult.results??[]).map(row=>row.name));
  const checks=await Promise.all(REQUIRED_SCHEMA.map(async expected=>{
   if(!available.has(expected.table))return {table:expected.table,ready:false,missingTable:true,missingColumns:expected.columns};
   const columns=await env.DB!.prepare("PRAGMA table_info("+expected.table+")").all<{name:string}>();
   const present=new Set((columns.results??[]).map(column=>column.name));
   const missingColumns=expected.columns.filter(column=>!present.has(column));
   return {table:expected.table,ready:missingColumns.length===0,missingTable:false,missingColumns};
  }));
  const ready=checks.every(check=>check.ready);
  return json({status:ready?"ready":"incomplete",workerVersion:env.APP_VERSION??"unversioned",deployment,checkedAt:new Date().toISOString(),database:{ready,tables:checks}});
 }catch{
  return json({status:"unavailable",error:"schema_check_failed",workerVersion:env.APP_VERSION??"unversioned",deployment},503);
 }
}

export async function decisionTriggersEndpoint(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({status:"unavailable",error:"database_not_configured"},503);
 try{
  const result=await listDecisionMonitoringTriggers(env.DB);
  return json({
   status:"available",checkedAt:new Date().toISOString(),
   triggeredSinceLastLook:result.active.filter(row=>row.seen_at===null),
   active:result.active,recent:result.recent,
   note:"Triggers are deterministic review conditions, not trade orders. Stale or missing market data is marked unable_to_evaluate and does not resolve an existing trigger.",
  });
 }catch{
  return json({status:"unavailable",error:"decision_triggers_unavailable"},503);
 }
}

export async function acknowledgeDecisionTriggersEndpoint(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 if(!env.DB)return json({status:"unavailable",error:"database_not_configured"},503);
 try{
  const seenAt=new Date().toISOString();
  const acknowledged=await markDecisionMonitoringTriggersSeen(env.DB,seenAt);
  return json({status:"available",acknowledged,seenAt});
 }catch{
  return json({status:"unavailable",error:"decision_triggers_acknowledgement_failed"},503);
 }
}

export async function runDecisionOutcomesBackfillNowEndpoint(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB||!env.CACHE)return json({status:"unavailable",error:"database_or_cache_not_configured",workerVersion:env.APP_VERSION??"unversioned"},503);
 const scheduledTime=Date.now();
 try{
  // Refresh the same deterministic report/cache path used by the weekday cron first.
  // This gives the backfill fresh cached Yahoo candles without adding a separate fetch path.
  const captured:{report:ComputedReport|null}={report:null};
  await executeCommand(env.DB,{kind:"report"},env.CACHE,async computed=>{captured.report=computed;return "";});
  if(!captured.report)return json({status:"unavailable",error:"portfolio_report_unavailable",workerVersion:env.APP_VERSION??"unversioned"},502);
  const summary=await runDecisionOutcomeBackfill(env.DB,env.CACHE,scheduledTime);
  console.info("Manual Decision Engine outcome backfill completed",summary);
  return json({status:summary.status==="error"?"error":"complete",workerVersion:env.APP_VERSION??"unversioned",
   triggeredAt:new Date(scheduledTime).toISOString(),mode:"on",policyVersion:"decision_v2.0",measurementOnly:true,
   reportRefreshed:true,backfill:summary,
   note:"This is a measurement-only refresh. The backfill uses cached Yahoo daily candles populated by the normal report refresh; horizons without complete future trading bars remain pending."},
   summary.status==="error"?502:200);
 }catch(error){
  console.error("Manual Decision Engine outcome backfill failed",error instanceof Error?error.message:"unknown error");
  return json({status:"error",error:"decision_outcome_backfill_failed",workerVersion:env.APP_VERSION??"unversioned"},502);
 }
}

export async function decisionOutcomesReadinessEndpoint(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB||!env.CACHE)return json({status:"unavailable",error:"database_or_cache_not_configured",workerVersion:env.APP_VERSION??"unversioned"},503);
 const result=await getDecisionOutcomeReadiness(env.DB,env.CACHE,Date.now());
 return json({ ...result, workerVersion:env.APP_VERSION??"unversioned", mode:"on", policyVersion:"decision_v2.0", measurementOnly:true },result.status==="available"?200:503);
}

export async function decisionOutcomesEvaluationEndpoint(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({status:"unavailable",error:"database_not_configured"},503);
 try{
  const horizonParam=Number(new URL(request.url).searchParams.get("horizon")??"20");
  const horizon=horizonParam===5||horizonParam===60?horizonParam:20;
  const [result,performance,qualityRows]=await Promise.all([
   getDecisionOutcomeEvaluation(env.DB),getDecisionPerformanceBreakdown(env.DB),listDecisionQualityRows(env.DB,horizon),
  ]);
  return json({status:"available",workerVersion:env.APP_VERSION??"unversioned",
   checkedAt:new Date().toISOString(),mode:"on",policyVersion:"decision_v2.0",measurementOnly:true,...result,performance,quality:buildDecisionQualityReport(qualityRows,horizon),
   aggregateScope:"horizons is the legacy all-policy aggregate; use byPolicyVersion for comparisons.",
   note:"Descriptive journal observations only. Paired actions compare v1 labels with v2 legacy-mapped labels. Flip rates compare consecutive user-facing labels per ticker. These are observations, not predictive performance claims."});
 }catch(error){
  console.error("Decision outcome evaluation unavailable",error instanceof Error?error.message:"unknown error");
  return json({status:"unavailable",error:"decision_outcome_evaluation_failed",workerVersion:env.APP_VERSION??"unversioned"},503);
 }
}
