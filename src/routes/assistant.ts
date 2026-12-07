import { routeCall, type RouteContext } from "./types";
import { requireAccess } from "../middleware";
import { json } from "../http";
import { readChatContext } from "../chat-cache";
import { isValidSessionId } from "../validation";
import { executeCommand } from "../portfolio";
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
