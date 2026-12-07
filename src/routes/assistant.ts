import { routeCall, type RouteContext } from "./types";
import { requireAccess, rateLimit } from "../middleware";
import { json } from "../http";
import { readChatContext, writeChatContext } from "../chat-cache";
import { isSameOriginRequest, isValidSessionId, parseChatPayload } from "../validation";
import { executeCommand } from "../portfolio";
import { CommandInputError, parseCommand } from "../commands";
import { generateRoutedPortfolioAdvice } from "../ai/router";
import { PROMPT_VERSION } from "../ai/prompt";
import { formatDecisionV2AttentionSummary, formatDecisionV2Panel } from "../calc/decision/format";
import { buildReportPositionScenarioContext } from "../calc/position-scenarios";
import { buildNewsAwarePortfolioDecision } from "../calc/news-assessment";
import { loadDecisionNews } from "../news/decision-context";
import type { PortfolioNewsContext } from "../news/context";
import { getUsdMyrRate } from "../data/fx";
import { calculateCombinedMyrDisplay } from "../calc/fx";
import { loadPortfolioNews } from "../news/context";
import { classifyPortfolioNewsWithIlmu } from "../news/llm-classifier";
import type { ComputedReport } from "../calc/report";
import type { Env } from "../types";
export async function dispatchAssistantRoutes(context: RouteContext): Promise<Response | null> {
 const {request}=context, path=new URL(request.url).pathname, method=request.method;
 if(method==="POST"&&path==="/api/chat")return routeCall(context,"chat");
 if(method==="GET"&&path==="/api/history")return routeCall(context,"history");
 if(method==="GET"&&path==="/api/dashboard")return routeCall(context,"dashboard");
 if(method==="GET"&&path==="/api/news")return routeCall(context,"newsEndpoint");
 const match=path.match(/^\/api\/positions\/([^/]+)\/(analyses|analyse)$/);
 if(match){let ticker:string;try{ticker=decodeURIComponent(match[1]);}catch{return context.json({error:"invalid_ticker"},400);}
  if(method==="GET"&&match[2]==="analyses")return routeCall(context,"holdingAnalyses",ticker);
  if(method==="POST"&&match[2]==="analyse")return routeCall(context,"createHoldingAnalysis",ticker);
  return context.json({error:"method_not_allowed"},405);
 }
 return null;
}


export async function historyEndpoint(request: Request, env: Env): Promise<Response> {
  const user = await requireAccess(request, env);
  if (user instanceof Response) return user;
  const id = new URL(request.url).searchParams.get("session_id");
  if (!id || !isValidSessionId(id)) return json({ error: "invalid_session_id" }, 400);
  return json({ messages: await readChatContext(env.CACHE, user.subject, id) });
}

export async function newsEndpoint(request: Request, env: Env): Promise<Response> {
  const user = await requireAccess(request, env);
  if (user instanceof Response) return user;
  if (!env.DB) return json({ error: "database_not_configured" }, 503);
  const wanted = new URL(request.url).searchParams.get("ticker");
  if (wanted !== null && !/^[A-Za-z0-9.^_-]{1,24}$/.test(wanted)) return json({ error: "invalid_ticker" }, 400);
  const result: { report: ComputedReport | null } = { report: null };
  try {
    await executeCommand(env.DB, { kind: "report" }, env.CACHE, async report => { result.report = report; return ""; });
    if (!result.report) return json({ error: "news_unavailable" }, 500);
    const base = result.report;
    const scoped = wanted ? { ...base, positions: base.positions.filter(position => position.portfolio.ticker.toUpperCase() === wanted.toUpperCase()) } : base;
    const forceRefresh = new URL(request.url).searchParams.get("refresh") === "1";
    const keywordNews = await loadPortfolioNews(scoped, env.CACHE, fetch, new Date(), forceRefresh);
    const news = await classifyPortfolioNewsWithIlmu(keywordNews, scoped, env, env.DB, fetch);
    return json({ generatedAt: new Date().toISOString(), news });
  } catch (error) {
    console.error("Portfolio news request failed", { reason: error instanceof Error ? error.message : "unknown" });
    return json({ error: "news_unavailable", message: "Headlines could not be loaded right now. Your portfolio data is unaffected." }, 502);
  }
}


export async function dashboardEndpoint(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);
 if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 const result:{report:ComputedReport|null}={report:null};
 try{
  await executeCommand(env.DB,{kind:"report"},env.CACHE,async report=>{
   result.report=report;
   return "";
  });
  if(!result.report)return json({error:"dashboard_unavailable"},500);
  const usd=result.report.currencies.find(currency=>currency.currency==="USD");
  const myr=result.report.currencies.find(currency=>currency.currency==="MYR");
  let fx:{rate:number;asOf:string;source:"yahoo"|"cache";combinedMyr:number|null}|null=null;
  if(usd&&myr){
   try{
    const rate=await getUsdMyrRate(env.CACHE);
    const combined=calculateCombinedMyrDisplay(usd.totalValue,myr.totalValue,rate.rate);
    fx={rate:rate.rate,asOf:rate.asOf,source:rate.source,combinedMyr:combined?.combinedMyr??null};
   }catch{
    fx=null;
   }
  }
  return json({generatedAt:result.report.generatedAt,report:result.report,fx});
 }catch(error){
  console.error("Portfolio dashboard request failed",{reason:error instanceof Error?error.message:"unknown"});
  return json({error:"dashboard_unavailable",message:"The portfolio dashboard could not be refreshed. Please try again."},502);
 }
}


export async function chatEndpoint(request:Request,env:Env):Promise<Response>{if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);const user=await requireAccess(request,env);if(user instanceof Response)return user;if(!env.DB)return json({error:"database_not_configured"},503);const limited=await rateLimit(env,user.subject);if(limited)return limited;let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}const payload=parseChatPayload(body);if(!payload)return json({error:"invalid_request",message:"Message must contain 1 to 4000 characters and session_id must be a UUID."},400);const sessionId=payload.session_id??crypto.randomUUID(),ts=new Date().toISOString();const conversationHistory=await readChatContext(env.CACHE,user.subject,sessionId);let reply:string;let replySource="commands";try{if(payload.message.startsWith("/")){const command=parseCommand(payload.message);reply=await executeCommand(env.DB,command,env.CACHE,undefined,command.kind==="report"?{newsLoader:report=>loadDecisionNews(report,env)}:{});}else if(!env.GEMINI_API_KEY&&!env.ILMU_API_KEY){replySource="configuration";reply="AI commentary is not configured yet. Add ILMU_API_KEY or GEMINI_API_KEY as a Cloudflare Worker secret to enable portfolio questions. You can still use /report and the other commands.";}else {replySource="gemini";let loadedNewsContext:PortfolioNewsContext|null=null;reply=await executeCommand(env.DB,{kind:"report"},env.CACHE,async(report,fallback)=>{const newsContext=loadedNewsContext??await loadDecisionNews(report,env);const fxRate=await getUsdMyrRate(env.CACHE).catch(()=>null);const newsDecision=buildNewsAwarePortfolioDecision(report,newsContext,fxRate?{rate:fxRate.rate,asOf:fxRate.asOf}:null);
const overlayByTicker=new Map(newsDecision.positions.map(position=>[position.ticker,position.decision]));
const overlayUpdates=report.positions.filter(position=>position.asOf&&overlayByTicker.has(position.portfolio.ticker)).map(position=>env.DB!.prepare("UPDATE decision_journal SET news_decision=? WHERE ticker=? AND as_of_date=? AND policy_version='decision_v1'").bind(overlayByTicker.get(position.portfolio.ticker)??null,position.portfolio.ticker,position.asOf));
if(overlayUpdates.length)await env.DB!.batch(overlayUpdates);
const positionScenarios=buildReportPositionScenarioContext(report,fxRate?.rate??null);const result=await generateRoutedPortfolioAdvice(payload.message,report,env,env.DB!,fetch,{newsContext,newsDecision,positionScenarios,conversationHistory:conversationHistory.map(item=>({role:item.role,content:item.content}))});if(result.ok&&result.text){replySource=result.provider??"gemini";const attentionSummary=formatDecisionV2AttentionSummary(report),decisionPanel=formatDecisionV2Panel(report);return [attentionSummary,result.text,decisionPanel].filter(Boolean).join("\n\n");}replySource="report_fallback";const retry=result.retryAfterMs?" Provider retry window: about "+Math.ceil(result.retryAfterMs/60000)+" minute(s).":"";const decisionLines=newsDecision.positions.map(position=>"\n"+position.ticker+": "+position.decision.toUpperCase()+" | "+position.newsImpact+" | "+position.technicalStatus+" | LEVELS "+position.levelConfidence.toUpperCase()+" ("+position.levelBasis.barsAvailable+" bars) | WEIGHT "+(position.concentration.weightPct===null?"N/A":position.concentration.weightPct.toFixed(1)+"% "+position.concentration.basis)+" | SL "+(position.sl??"N/A")+" | TP1 "+(position.tp1??"N/A")+" | TP2 "+(position.tp2??"N/A")+"\n"+position.reasons.map(reason=>"- "+reason).join("\n")).join("\n");const fmt=(value:number|null|undefined,decimals=2)=>value===null||value===undefined||!Number.isFinite(value)?"N/A":Number(value.toFixed(decimals)).toString();const scenarioLines=positionScenarios.map(position=>"\n"+position.ticker+" ("+position.currency+") scenarios; weight basis: "+position.weightBasis.replace(/_/g," ")+". "+(position.limitation??"")+(position.scenarios.length?"\n"+position.scenarios.map(scenario=>scenario.action+": qty "+fmt(scenario.quantity,4)+", avg cost "+fmt(scenario.averageCost,4)+", value "+fmt(scenario.positionValue)+", sleeve weight "+fmt(scenario.positionWeightPct)+"%, cash after gross proceeds "+fmt(scenario.cashAfter)+", estimated sell fees "+fmt(scenario.estimatedSellFees?.totalKnownFees??null)+" "+(scenario.estimatedSellFees?.currency??"")+" ("+(scenario.estimatedSellFees?.completeness??"not applicable")+"), net trim proceeds "+fmt(scenario.netTrimProceeds)+" "+(scenario.estimatedSellFees?.currency??"")+", cash after net fees "+fmt(scenario.cashAfterNetOfFees)+", gross loss at stop "+fmt(scenario.grossLossAtStop)+", gain at stop "+fmt(scenario.gainAtStop)+", net P/L at stop "+fmt(scenario.netPnlAtStop)+", price-to-stop exposure "+fmt(scenario.priceToStopExposure)+". "+scenario.note).join("\n"):"") ).join("\n");const newsLines=newsContext.positions.map(position=>"\n"+position.ticker+": "+(position.newsStatus==="unavailable"?"News retrieval unavailable: "+(position.retrievalError??"provider error")+".":position.newsStatus==="no_recent_articles"?"No recent headlines found (not evidence of no material news).":position.articles.slice(0,3).map(article=>"- "+article.title+" ("+(article.publishedAt??"undated")+", "+article.publisher+") "+article.url).join("\n"))).join("\n");return fallback+"\n\nDeterministic news-aware assessment:"+decisionLines+"\n\nRead-only position scenario comparison (no trade instruction):"+scenarioLines+"\nBUY_MORE is not assessed without a user-supplied purchase size; REDUCE_25 is illustrative; show gross proceeds separately from estimated net proceeds after Moomoo MY fees. If a fee estimate is partial, do not claim net proceeds or net cash-after values.\n\nNews headlines (unverified discovery; open sources before acting):"+newsLines+"\n\nAI commentary is unavailable ("+(result.reason??"unknown error")+", "+(result.attemptedModels?.length??0)+" model(s) attempted, HTTP "+(result.providerStatus??"unknown")+(result.providerMessage?": "+result.providerMessage:"")+".)"+retry+" The deterministic report is shown instead.";},{newsLoader:async report=>{loadedNewsContext=await loadDecisionNews(report,env);return loadedNewsContext;}})} }catch(error){reply=error instanceof CommandInputError?error.message:"The command could not be completed. Check the input and try again."}try{await writeChatContext(env.CACHE,user.subject,sessionId,[...conversationHistory,{role:"user",content:payload.message,ts},{role:"assistant",content:reply,ts:new Date().toISOString()}])}catch(error){console.warn("Ephemeral chat context cache write failed",{reason:error instanceof Error?error.message:"unknown"})}return json({reply,session_id:sessionId,meta:{source:replySource,as_of:ts}})}










interface StoredHoldingAnalysis {
 id:string;ticker:string;created_at:string;provider:string;model:string;prompt_version:string|null;report_generated_at:string;
 news_retrieved_at:string;news_snapshot_json:string;decision_json:string|null;analysis_text:string;
}
function parseStoredJson<T>(value:string|null|undefined,fallback:T):T{
 if(!value)return fallback;
 try{return JSON.parse(value) as T}catch{return fallback}
}
export async function holdingAnalysesEndpoint(request:Request,env:Env,ticker:string):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 const normalized=ticker.toUpperCase();if(!/^[A-Z0-9.^_-]{1,24}$/.test(normalized))return json({error:"invalid_ticker"},400);
 try{
  const holding=await env.DB.prepare("SELECT ticker FROM holdings WHERE ticker=?").bind(normalized).first<{ticker:string}>();
  if(!holding)return json({error:"position_not_found"},404);
  const rows=await env.DB.prepare("SELECT id,ticker,created_at,provider,model,prompt_version,report_generated_at,news_retrieved_at,news_snapshot_json,decision_json,analysis_text FROM holding_ai_analyses WHERE ticker=? ORDER BY created_at DESC LIMIT 12").bind(normalized).all<StoredHoldingAnalysis>();
  const analyses=(rows.results??[]).map(row=>({
   id:row.id,ticker:row.ticker,createdAt:row.created_at,provider:row.provider,model:row.model,promptVersion:row.prompt_version??null,
   reportGeneratedAt:row.report_generated_at,newsRetrievedAt:row.news_retrieved_at,
   newsSnapshot:parseStoredJson(row.news_snapshot_json,null),
   decision:parseStoredJson(row.decision_json,null),text:row.analysis_text,
  }));
  return json({ticker:normalized,analyses});
 }catch(error){
  console.error("Saved holding analyses could not be loaded",{ticker:normalized,reason:error instanceof Error?error.message:"unknown"});
  return json({error:"holding_analysis_history_unavailable"},503);
 }
}
export async function createHoldingAnalysisEndpoint(request:Request,env:Env,ticker:string):Promise<Response>{
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 if(!env.GEMINI_API_KEY&&!env.ILMU_API_KEY)return json({error:"ai_not_configured",message:"AI analysis is not configured. Existing portfolio and news views remain available."},503);
 const limited=await rateLimit(env,user.subject);if(limited)return limited;
 const normalized=ticker.toUpperCase();if(!/^[A-Z0-9.^_-]{1,24}$/.test(normalized))return json({error:"invalid_ticker"},400);
 try{
  const holding=await env.DB.prepare("SELECT ticker,name,asset_type,qty FROM holdings WHERE ticker=?").bind(normalized).first<{ticker:string;name:string;asset_type:string;qty:number}>();
  if(!holding)return json({error:"position_not_found"},404);
  if(holding.asset_type==="mmf")return json({error:"analysis_not_applicable",message:"AI technical holding analysis is available for equity and ETF positions, not manual NAV funds."},422);
  if(!(Number(holding.qty)>0))return json({error:"empty_position",message:"Add a holding quantity before generating its AI analysis."},422);
  const reportResult:{report:ComputedReport|null}={report:null};
  await executeCommand(env.DB,{kind:"report"},env.CACHE,async report=>{reportResult.report=report;return "";});
  if(!reportResult.report)return json({error:"position_report_unavailable"},502);
  const report=reportResult.report;
  const position=report.positions.find(item=>item.portfolio.ticker.toUpperCase()===normalized);
  if(!position)return json({error:"position_report_unavailable"},502);
  const scopedReport={...report,positions:[position]} as ComputedReport;
  const keywordNewsContext=await loadPortfolioNews(scopedReport,env.CACHE,fetch,new Date(),true);const newsContext=await classifyPortfolioNewsWithIlmu(keywordNewsContext,scopedReport,env,env.DB!,fetch);
  const fxRate=await getUsdMyrRate(env.CACHE).catch(()=>null);
  const newsDecision=buildNewsAwarePortfolioDecision(scopedReport,newsContext,fxRate?{rate:fxRate.rate,asOf:fxRate.asOf}:null);
  const positionScenarios=buildReportPositionScenarioContext(scopedReport);
  const question="Create a standalone saved AI review for "+normalized+" only. Use these sections in this order: Executive view; AI-compiled news brief; News evidence and uncertainty; Technical and TP/SL comparison; Position risk and management; What to monitor next. Summarise related headlines by event and date, separate company-specific news from sector or macro context, remove duplicate stories, explain potential relevance without inventing financial impact, and include publisher, publication date and source URL for every material item. Explicitly state when news coverage is partial, unavailable, stale or empty. Compare the news with this holding's current price, average cost, technical indicators, market freshness, SL, TP1, TP2 and trailing stop. The deterministic decision overlay is authoritative. This is an explanation, not an order or a new buy/sell instruction. Do not change any calculated level, quantity or portfolio value. Keep the review focused on this one holding.";
  const generated=await generateRoutedPortfolioAdvice(question,scopedReport,env,env.DB,fetch,{
   newsContext,newsDecision,positionScenarios,
  });
  if(!generated.ok||!generated.text){
   const retry=generated.retryAfterMs?Math.ceil(generated.retryAfterMs/60000):null;
   return json({error:"ai_analysis_unavailable",reason:generated.reason??"unknown",retryAfterMinutes:retry,message:generated.reason==="quota_exhausted"?"The free AI quota is currently unavailable. Your saved analyses and source headlines are unchanged.":"AI analysis could not be generated right now. Your saved results are unchanged."},503);
  }
  const id=crypto.randomUUID(),createdAt=new Date().toISOString(),provider=generated.provider??"gemini",model=generated.model??(provider==="ilmu"?"ilmu-v3.1":env.GEMINI_MODEL??"gemini-3.8-flash");
  const snapshot={provider:newsContext.provider,retrievedAt:newsContext.retrievedAt,coverage:newsContext.coverage,positions:newsContext.positions,limitations:newsContext.limitations};
  const decision=newsDecision.positions.find(item=>item.ticker===normalized)??null;
  await env.DB.prepare("INSERT INTO holding_ai_analyses(id,ticker,created_at,provider,model,prompt_version,report_generated_at,news_retrieved_at,news_snapshot_json,decision_json,analysis_text,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)")
   .bind(id,normalized,createdAt,provider,model,PROMPT_VERSION,report.generatedAt,newsContext.retrievedAt,JSON.stringify(snapshot),JSON.stringify(decision),generated.text,user.subject).run();
  return json({analysis:{id,ticker:normalized,createdAt,provider,model,promptVersion:PROMPT_VERSION,reportGeneratedAt:report.generatedAt,newsRetrievedAt:newsContext.retrievedAt,newsSnapshot:snapshot,decision,text:generated.text}},201);
 }catch(error){
  console.error("Holding AI analysis failed",{ticker:normalized,reason:error instanceof Error?error.message:"unknown"});
  return json({error:"holding_analysis_failed",message:"The holding analysis could not be completed or saved. Existing saved results are unchanged."},502);
 }
}


