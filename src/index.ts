import {authenticateAccess,isAccessConfigured} from "./auth";
import {executeCommand} from "./portfolio";
import type {ComputedReport} from "./calc/report";
import {getUsdMyrRate} from "./data/fx";
import {calculateCombinedMyrDisplay} from "./calc/fx";
import {getYahooDailyData,yahooCandleDate} from "./data/yahoo";
import {calculateIndicators} from "./calc/indicators";
import {calculateBracket} from "./calc/brackets";
import {advisePosition} from "./calc/management";
import {generatePortfolioAdvice} from "./ai/gemini";
import {CommandInputError,parseCommand} from "./commands";
import {getRecentMessages,saveMessage} from "./db";
import {isSameOriginRequest,isValidSessionId,parseChatPayload} from "./validation";
import type {Env} from "./types";
const RATE_LIMIT_PER_HOUR=30;
interface ScheduledControllerLike { scheduledTime:number; cron:string }
interface ExecutionContextLike { waitUntil(promise:Promise<unknown>):void }

export async function runDailyPortfolioSnapshot(env:Env,scheduledTime:number):Promise<void>{
 if(!env.DB)throw new Error("Daily portfolio snapshot skipped: D1 binding is unavailable.");
 // Reuse the exact deterministic report pipeline. This records dated Yahoo candles,
 // advances valid trailing-stop state and upserts one row per ticker/candle date.
 // No chat message, Gemini request or order action is performed by this path.
 await executeCommand(env.DB,{kind:"report"},env.CACHE);
 console.info("Daily portfolio monitoring snapshot completed",{scheduledAt:new Date(scheduledTime).toISOString()});
}
function json(data:unknown,status=200):Response{return new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}})}
function secureAsset(response:Response):Response{const h=new Headers(response.headers);h.set("X-Content-Type-Options","nosniff");h.set("Referrer-Policy","strict-origin-when-cross-origin");h.set("Permissions-Policy","camera=(), microphone=(), geolocation=()");h.set("X-Frame-Options","DENY");if(h.get("Content-Type")?.includes("text/html"))h.set("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");return new Response(response.body,{status:response.status,statusText:response.statusText,headers:h})}
async function requireAccess(request:Request,env:Env):Promise<{subject:string}|Response>{if(!isAccessConfigured(env))return json({error:"authentication_not_configured"},503);const user=await authenticateAccess(request,env);return user??json({error:"unauthorized"},401)}
async function rateLimit(env:Env,subject:string):Promise<Response|null>{if(!env.CACHE)return json({error:"rate_limit_storage_not_configured"},503);const bucket=Math.floor(Date.now()/3600000),key=`rate:${subject}:${bucket}`,count=Number(await env.CACHE.get(key)??"0");if(!Number.isFinite(count)||count>=RATE_LIMIT_PER_HOUR)return json({error:"rate_limit_exceeded"},429);await env.CACHE.put(key,String(count+1),{expirationTtl:3600});return null}
async function chat(request:Request,env:Env):Promise<Response>{if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);const user=await requireAccess(request,env);if(user instanceof Response)return user;if(!env.DB)return json({error:"database_not_configured"},503);const limited=await rateLimit(env,user.subject);if(limited)return limited;let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}const payload=parseChatPayload(body);if(!payload)return json({error:"invalid_request",message:"Message must contain 1 to 4000 characters and session_id must be a UUID."},400);const sessionId=payload.session_id??crypto.randomUUID(),ts=new Date().toISOString();let reply:string;let replySource="commands";try{if(payload.message.startsWith("/"))reply=await executeCommand(env.DB,parseCommand(payload.message),env.CACHE);else if(!env.GEMINI_API_KEY){replySource="configuration";reply="Gemini is not configured yet. Add GEMINI_API_KEY as a Cloudflare Worker secret to enable portfolio questions. You can still use /report and the other commands.";}else {replySource="gemini";reply=await executeCommand(env.DB,{kind:"report"},env.CACHE,async(report,fallback)=>{const result=await generatePortfolioAdvice(payload.message,report,env.GEMINI_API_KEY,fetch,{primaryModel:env.GEMINI_MODEL,fallbackModels:env.GEMINI_MODEL_FALLBACKS});if(result.ok&&result.text)return result.text;replySource="report_fallback";const retry=result.retryAfterMs?" Provider retry window: about "+Math.ceil(result.retryAfterMs/60000)+" minute(s).":"";return fallback+"\n\nGemini commentary is unavailable ("+(result.reason??"unknown error")+", "+(result.attemptedModels?.length??0)+" free model(s) attempted)."+retry+" The deterministic report is shown instead.";})} }catch(error){reply=error instanceof CommandInputError?error.message:"The command could not be completed. Check the input and try again."}try{await saveMessage(env.DB,sessionId,"user",payload.message,ts);await saveMessage(env.DB,sessionId,"assistant",reply,new Date().toISOString())}catch{return json({error:"message_persistence_failed"},500)}return json({reply,session_id:sessionId,meta:{source:replySource,as_of:ts}})}

async function dashboard(request:Request,env:Env):Promise<Response>{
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

async function positionChart(request:Request,env:Env,ticker:string):Promise<Response>{
 const user=await requireAccess(request,env);
 if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 const normalized=ticker.toUpperCase();
 if(!/^[A-Z0-9.^_-]{1,24}$/.test(normalized))return json({error:"invalid_ticker"},400);
 try{
  const holding=await env.DB.prepare("SELECT ticker,name,yahoo_symbol,asset_type,currency,qty,avg_cost,vol_class FROM holdings WHERE ticker=?").bind(normalized).first<{ticker:string;name:string;yahoo_symbol:string|null;asset_type:string;currency:"USD"|"MYR";qty:number;avg_cost:number;vol_class:"low"|"normal"|"high"}>();
  if(!holding)return json({error:"position_not_found"},404);
  if(holding.asset_type==="mmf")return json({error:"chart_not_applicable",message:"Money-market funds use NAV history and do not have an equity price chart."},422);
  if(!holding.yahoo_symbol)return json({error:"market_symbol_unavailable"},422);
  const reportResult:{report:ComputedReport|null}={report:null};
  await executeCommand(env.DB,{kind:"report"},env.CACHE,async report=>{reportResult.report=report;return "";});
  const position=reportResult.report?.positions.find(item=>item.portfolio.ticker===normalized);
  if(!position)return json({error:"position_report_unavailable"},502);
  const market=await getYahooDailyData(holding.yahoo_symbol,env.CACHE);
  const candles=market.candles.map(candle=>({
   date:yahooCandleDate(candle.timestamp,market.exchangeTimezone),
   timestamp:candle.timestamp,
   high:candle.high,
   low:candle.low,
   close:candle.close,
  }));
  const latest=market.candles[market.candles.length-1];
  const indicators=calculateIndicators(market.candles);
  const high52Week=market.candles.length>=200?Math.max(...market.candles.map(candle=>candle.high)):null;
  const calculated=calculateBracket({
   assetType:holding.asset_type as "equity"|"etf"|"mmf",currency:holding.currency,
   last:latest?.close??null,averageCost:holding.avg_cost,volatilityClass:holding.vol_class,
   atr14:indicators.atr14,swingLow20:indicators.swing20.low,bollingerUpper20:indicators.bollinger20.upper,
   sma30:indicators.sma[30],high52Week,
  });
  const trailingState=await env.DB.prepare("SELECT trailing_stop FROM position_trailing_state WHERE ticker=?").bind(normalized).first<{trailing_stop:number|null}>();
  const effectiveStop=calculated.stopLoss===null?trailingState?.trailing_stop??null:
   trailingState?.trailing_stop===null||trailingState?.trailing_stop===undefined?calculated.stopLoss:
   Math.max(calculated.stopLoss,trailingState.trailing_stop);
  const history=await env.DB.prepare("SELECT as_of_date,close_price,status,stop_loss,take_profit1,take_profit2,gain_lock_floor FROM position_monitoring_history WHERE ticker=? ORDER BY as_of_date DESC LIMIT 60").bind(normalized).all<{as_of_date:string;close_price:number|null;status:string;stop_loss:number|null;take_profit1:number|null;take_profit2:number|null;gain_lock_floor:number|null}>();
  return json({
   ticker:holding.ticker,
   name:holding.name,
   assetType:holding.asset_type,
   currency:holding.currency,
   source:market.source,
   asOf:candles[candles.length-1]?.date??null,
   exchangeTimezone:market.exchangeTimezone,
   candles,
   levels:{
    averageCost:position.portfolio.averageCost,
    latestClose:position.portfolio.marketPrice,
    stopLoss:effectiveStop,
    technicalStop:calculated.stopLoss,
    takeProfit1:calculated.takeProfit1,
    takeProfit2:calculated.takeProfit2,
    trailingStop:trailingState?.trailing_stop??null,
    gainLockFloor:calculated.profitLockLevel,
    support:calculated.support,
    resistance:calculated.resistance,
   },
   indicators,
   management:advisePosition({assetType:holding.asset_type as "equity"|"etf"|"mmf",quantity:holding.qty,averageCost:holding.avg_cost,last:latest?.close??null,atr14:indicators.atr14,stopLoss:effectiveStop,takeProfit1:calculated.takeProfit1,takeProfit2:calculated.takeProfit2,stopAboveCost:effectiveStop!==null&&effectiveStop>holding.avg_cost,bracketStatus:calculated.status,signal:indicators.signal.label,rsi14:indicators.rsi14}),
   trailing:position.trailing??null,
   history:(history.results??[]).reverse(),
   generatedAt:reportResult.report?.generatedAt??new Date().toISOString(),
  });
 }catch(error){
  console.error("Position chart request failed",{ticker:normalized,reason:error instanceof Error?error.message:"unknown"});
  return json({error:"position_chart_unavailable",message:"Price history or position analysis could not be loaded."},502);
 }
}
async function history(request:Request,env:Env):Promise<Response>{const user=await requireAccess(request,env);if(user instanceof Response)return user;if(!env.DB)return json({error:"database_not_configured"},503);const id=new URL(request.url).searchParams.get("session_id");if(!id||!isValidSessionId(id))return json({error:"invalid_session_id"},400);try{return json({messages:await getRecentMessages(env.DB,id)})}catch{return json({error:"history_unavailable"},500)}}
export default{async fetch(request:Request,env:Env):Promise<Response>{const u=new URL(request.url);if(request.method==="GET"&&u.pathname==="/health")return json({status:"ok",version:env.APP_VERSION??"dev"});if(request.method==="POST"&&u.pathname==="/api/chat")return chat(request,env);if(request.method==="GET"&&u.pathname==="/api/history")return history(request,env);if(request.method==="GET"&&u.pathname==="/api/dashboard")return dashboard(request,env);const chartMatch=request.method==="GET"?u.pathname.match(/^\/api\/positions\/([^/]+)\/chart$/):null;if(chartMatch){let ticker:string;try{ticker=decodeURIComponent(chartMatch[1])}catch{return json({error:"invalid_ticker"},400)}return positionChart(request,env,ticker);}if(u.pathname.startsWith("/api/"))return json({error:"not_found"},404);if(request.method==="GET"||request.method==="HEAD")return secureAsset(await env.ASSETS.fetch(request));return json({error:"method_not_allowed"},405)},scheduled(controller:ScheduledControllerLike,env:Env,ctx:ExecutionContextLike):void{ctx.waitUntil(runDailyPortfolioSnapshot(env,controller.scheduledTime));}};
