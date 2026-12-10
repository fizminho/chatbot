
import { requireAccess } from "../middleware";
import { auditedMutation } from "../mutations";
import { executeCommand } from "../portfolio";
import { CommandInputError } from "../commands";
import { resolveBursaYahooSymbol } from "../data/yahoo-symbol";
import { getYahooDailyData, yahooCandleDate } from "../data/yahoo";
import { calculateIndicators } from "../calc/indicators";
import type { ComputedReport } from "../calc/report";
import { isSameOriginRequest } from "../validation";
import { json } from "../http";
import { getUsdMyrRate } from "../data/fx";
import { calculateCombinedBuyingPower } from "../calc/fx";
import { enrichPortfolioValueHistory } from "../calc/portfolio-history";
import { calculateTimeWeightedReturnV2, calculateXirrFromSnapshotsV2 } from "../calc/accounting-v2";

import type { Env } from "../types";
import type { Context, Hono } from "hono";
import type { ApiRouteHandlers } from "./types";

type WorkerContext = Context<{ Bindings: Env }>;
type PortfolioRouteName = keyof ApiRouteHandlers;

function portfolioCall(context: WorkerContext, handlers: ApiRouteHandlers, name: PortfolioRouteName, ticker = ""): Promise<Response> {
 return handlers[name](context.req.raw, context.env, ticker);
}
function rawTicker(context: WorkerContext, pattern: RegExp): string | Response {
 const match = new URL(context.req.url).pathname.match(pattern);
 if (!match) return json({ error: "invalid_ticker" }, 400);
 try { return decodeURIComponent(match[1]); }
 catch { return json({ error: "invalid_ticker" }, 400); }
}

/** Register portfolio endpoints directly with Hono while reusing existing endpoint handlers. */
export function registerPortfolioRoutes(app: Hono<{ Bindings: Env }>, handlers: ApiRouteHandlers): void {
 app.get("/api/export", c => portfolioCall(c, handlers, "exportBackup"));
 app.post("/api/restore/preview", c => portfolioCall(c, handlers, "restorePreview"));
 app.post("/api/restore/confirm", c => portfolioCall(c, handlers, "restoreConfirm"));
 app.post("/api/import/preview", c => portfolioCall(c, handlers, "previewImport"));
 app.post("/api/import/confirm", c => portfolioCall(c, handlers, "confirmImport"));
 app.get("/api/activity", c => portfolioCall(c, handlers, "activity"));
 app.get("/api/cash-movements", c => portfolioCall(c, handlers, "cashMovements"));
 app.post("/api/cash-movements", c => portfolioCall(c, handlers, "createCashMovement"));
 app.get("/api/portfolio-history", c => portfolioCall(c, handlers, "portfolioHistory"));
 app.post("/api/positions", c => portfolioCall(c, handlers, "createPosition"));

 app.post("/api/positions/:ticker/trades", c => {
  const ticker = rawTicker(c, new RegExp("^/api/positions/([^/]+)/trades$"));
  return ticker instanceof Response ? ticker : portfolioCall(c, handlers, "tradePosition", ticker);
 });
 app.put("/api/positions/:ticker/nav", c => {
  const ticker = rawTicker(c, new RegExp("^/api/positions/([^/]+)/nav$"));
  return ticker instanceof Response ? ticker : portfolioCall(c, handlers, "updatePositionNav", ticker);
 });
 app.delete("/api/positions/:ticker", c => {
  const ticker = rawTicker(c, new RegExp("^/api/positions/([^/]+)$"));
  return ticker instanceof Response ? ticker : portfolioCall(c, handlers, "deletePosition", ticker);
 });
 app.patch("/api/positions/:ticker", c => {
  const ticker = rawTicker(c, new RegExp("^/api/positions/([^/]+)$"));
  return ticker instanceof Response ? ticker : portfolioCall(c, handlers, "updatePositionMetadata", ticker);
 });
 app.get("/api/positions/:ticker/chart", c => {
  const ticker = rawTicker(c, new RegExp("^/api/positions/([^/]+)/chart$"));
  return ticker instanceof Response ? ticker : portfolioCall(c, handlers, "positionChart", ticker);
 });
}

import type { D1Database, D1PreparedStatement } from "../types";



export async function activityEndpoint(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 const url=new URL(request.url),rawLimit=Number(url.searchParams.get("limit")??"50"),limit=Number.isInteger(rawLimit)?Math.max(1,Math.min(100,rawLimit)):50;
 const tickerRaw=url.searchParams.get("ticker"),ticker=tickerRaw?.trim().toUpperCase()??null;if(ticker!==null&&!/^[A-Z0-9.^_-]{1,24}$/.test(ticker))return json({error:"invalid_ticker"},400);
 const beforeRaw=url.searchParams.get("before"),before=beforeRaw===null?null:Number(beforeRaw);if(before!==null&&(!Number.isInteger(before)||before<=0))return json({error:"invalid_cursor"},400);
 try{const conditions:string[]=[],values:unknown[]=[];if(ticker){conditions.push("ticker=?");values.push(ticker)}if(before!==null){conditions.push("id<?");values.push(before)}values.push(limit);const sql="SELECT id,ticker,side,qty,price,fee,ts,currency,usd_myr_rate FROM transactions "+(conditions.length?"WHERE "+conditions.join(" AND ")+" ":"")+"ORDER BY id DESC LIMIT ?";const result=await env.DB.prepare(sql).bind(...values).all<{id:number;ticker:string;side:"buy"|"sell";qty:number;price:number;fee:number;ts:string;currency:"USD"|"MYR"|null;usd_myr_rate:number|null}>();const transactions=result.results??[];return json({transactions,nextCursor:transactions.length===limit?transactions[transactions.length-1].id:null})}catch{return json({error:"activity_unavailable"},500)}
}

export async function cashMovementsEndpoint(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 const url=new URL(request.url),rawLimit=Number(url.searchParams.get("limit")??"50"),limit=Number.isInteger(rawLimit)?Math.max(1,Math.min(100,rawLimit)):50;
 const beforeRaw=url.searchParams.get("before"),before=beforeRaw===null?null:Number(beforeRaw);
 if(before!==null&&(!Number.isInteger(before)||before<=0))return json({error:"invalid_cursor"},400);
 try{
  const result=before===null
   ?await env.DB.prepare("SELECT id,currency,movement_type,amount,description,reference_ticker,ts FROM cash_movements ORDER BY id DESC LIMIT ?").bind(limit).all()
   :await env.DB.prepare("SELECT id,currency,movement_type,amount,description,reference_ticker,ts FROM cash_movements WHERE id<? ORDER BY id DESC LIMIT ?").bind(before,limit).all();
  const rows=result.results??[];
  const balances=await env.DB.prepare("SELECT currency,COALESCE(SUM(amount),0) AS balance FROM cash_movements GROUP BY currency").all<{currency:"USD"|"MYR";balance:number}>();
  const wallets:{USD:number;MYR:number}={USD:0,MYR:0};for(const row of balances.results??[])wallets[row.currency]=Number(row.balance)||0;
  const fx=await getUsdMyrRate(env.CACHE).catch(()=>null),combinedPower=calculateCombinedBuyingPower(wallets,fx?.rate??null,"MYR");
  return json({movements:rows,balances:balances.results??[],wallets,combinedMyr:combinedPower?.combinedMyr??null,usdMyrRate:fx?.rate??null,fxAsOf:fx?.asOf??null,nextCursor:rows.length===limit?Number((rows[rows.length-1] as {id:number}).id):null});
 }catch{return json({error:"cash_ledger_unavailable"},500)}
}

export async function portfolioHistoryEndpoint(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 const url=new URL(request.url),currency=url.searchParams.get("currency");
 if(currency!=="USD"&&currency!=="MYR")return json({error:"invalid_currency"},400);
 const rawLimit=Number(url.searchParams.get("limit")??"180"),limit=Number.isInteger(rawLimit)?Math.max(2,Math.min(365,rawLimit)):180;
 const asOfDate=new Date().toISOString().slice(0,10);
 try{
  const result=await env.DB.prepare("SELECT snapshot_date,recorded_at,total_value,invested_value,cash_balance,net_external_flow,position_count,priced_positions,unpriced_positions,completeness FROM portfolio_value_history WHERE currency=? AND snapshot_date<=? ORDER BY snapshot_date DESC LIMIT ?").bind(currency,asOfDate,limit).all<{
   snapshot_date:string;recorded_at:string;total_value:number|null;invested_value:number;cash_balance:number;net_external_flow:number;position_count:number;priced_positions:number;unpriced_positions:number;completeness:"complete"|"incomplete"|"manual_data";
  }>();
  const snapshots=(result.results??[]).reverse().map(row=>({
   snapshotDate:row.snapshot_date,recordedAt:row.recorded_at,totalValue:row.total_value,investedValue:row.invested_value,
   cashBalance:row.cash_balance,netExternalFlow:row.net_external_flow,positionCount:row.position_count,
   pricedPositions:row.priced_positions,unpricedPositions:row.unpriced_positions,completeness:row.completeness,
  }));
  const enriched=enrichPortfolioValueHistory(snapshots.map(row=>({snapshotDate:row.snapshotDate,totalValue:row.totalValue,netExternalFlow:row.netExternalFlow,completeness:row.completeness})));
  const points=snapshots.map((row,index)=>({...row,cumulativeExternalFlow:enriched[index].cumulativeExternalFlow,changeExcludingExternalFlows:enriched[index].changeExcludingExternalFlows}));
  const baseline=points.find(point=>point.changeExcludingExternalFlows!==null);
  let externalFlows:{date:string;amount:number;timestamp:string}[]=[];
  if(snapshots.length>=2){
   const first=snapshots[0],last=snapshots[snapshots.length-1];
   const flowResult=await env.DB.prepare("SELECT substr(ts,1,10) AS date,ts AS timestamp,amount FROM cash_movements WHERE currency=? AND movement_type IN ('opening_balance','deposit','withdrawal','adjustment') AND ts>? AND ts<=? ORDER BY ts").bind(currency,first.recordedAt,last.recordedAt).all<{date:string;timestamp:string;amount:number}>();
   externalFlows=flowResult.results??[];
  }
  const returnSnapshots=snapshots.map(row=>({snapshotDate:row.snapshotDate,recordedAt:row.recordedAt,totalValue:row.totalValue,netExternalFlow:row.netExternalFlow,completeness:row.completeness}));
  const performance={
   twr:calculateTimeWeightedReturnV2(returnSnapshots,asOfDate),
   xirr:calculateXirrFromSnapshotsV2(returnSnapshots,externalFlows,asOfDate),
  };
  return json({currency,points,baselineDate:baseline?.snapshotDate??null,summary:points.length?{
   latestValue:points[points.length-1].totalValue,
   latestDate:points[points.length-1].snapshotDate,
   netExternalFlowSinceBaseline:points[points.length-1].cumulativeExternalFlow,
   changeExcludingExternalFlows:points[points.length-1].changeExcludingExternalFlows,
   completeness:points[points.length-1].completeness,
  }:null,performance});
 }catch{return json({error:"portfolio_history_unavailable"},500)}
}


export async function createCashMovementEndpoint(request:Request,env:Env):Promise<Response>{
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 if(!body||typeof body!=="object"||Array.isArray(body))return json({error:"invalid_request"},400);
 const input=body as Record<string,unknown>,currency=input.currency,type=input.type;
 const description=typeof input.description==="string"?input.description.trim():"";
 const amount=Number(input.amount);
 if(!["USD","MYR"].includes(String(currency))||!["deposit","withdrawal","dividend","interest","fee","adjustment"].includes(String(type))||!Number.isFinite(amount)||amount===0||description.length<1||description.length>120)return json({error:"invalid_cash_movement",message:"Choose a currency and movement type, enter a non-zero amount and a description up to 120 characters."},400);
 if(type!=="adjustment"&&amount<0)return json({error:"invalid_cash_amount",message:"Enter a positive amount. The movement type determines whether cash increases or decreases."},400);
 const signedAmount=type==="withdrawal"||type==="fee"?-amount:amount;
 const ticker=typeof input.ticker==="string"?input.ticker.trim().toUpperCase():"";
 const grossAmount=input.grossAmount===undefined||input.grossAmount===null||input.grossAmount===""?amount:Number(input.grossAmount);
 const taxAmount=input.taxAmount===undefined||input.taxAmount===null||input.taxAmount===""?0:Number(input.taxAmount);
 const shares=input.shares===undefined||input.shares===null||input.shares===""?null:Number(input.shares);
 const perShare=input.perShare===undefined||input.perShare===null||input.perShare===""?null:Number(input.perShare);
 const exDate=typeof input.exDate==="string"&&input.exDate?input.exDate:null;
 const payDate=typeof input.payDate==="string"&&input.payDate?input.payDate:new Date().toISOString().slice(0,10);
 const validIsoDate=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+"T00:00:00Z"))&&new Date(value+"T00:00:00Z").toISOString().slice(0,10)===value;
 if(type==="dividend"&&ticker){
  if(!/^[A-Z0-9.^_-]{1,24}$/.test(ticker)||!Number.isFinite(grossAmount)||grossAmount<0||!Number.isFinite(taxAmount)||taxAmount<0||Math.abs(grossAmount-taxAmount-amount)>0.02||
     (shares!==null&&(!Number.isFinite(shares)||shares<=0))||(perShare!==null&&(!Number.isFinite(perShare)||perShare<=0))||
     (exDate!==null&&!validIsoDate(exDate))||!validIsoDate(payDate)||payDate>new Date().toISOString().slice(0,10)){
   return json({error:"invalid_dividend",message:"For a dividend, provide a valid ticker, net amount, gross amount less tax equal to the net amount, and a pay date no later than today."},400);
  }
 }
 const referenceTicker=type==="dividend"&&ticker?ticker:null;
 const payload={currency,type,amount:signedAmount,description,referenceTicker,...(type==="dividend"?{grossAmount,taxAmount,shares,perShare,exDate,payDate}:{})};
 return auditedMutation(request,env,user.subject,"cash.movement",referenceTicker,payload,async()=>{
  try{
   const ts=new Date().toISOString();
   if(type==="dividend"&&referenceTicker){
    await env.DB!.batch([
     env.DB!.prepare("INSERT INTO cash_movements(currency,movement_type,amount,description,reference_ticker,ts,actor) VALUES(?,?,?,?,?,?,?)").bind(currency,type,signedAmount,description,referenceTicker,ts,user.subject),
     env.DB!.prepare("INSERT INTO dividends(ticker,currency,gross_amount,tax_amount,net_amount,shares,per_share,ex_date,pay_date,ts,actor) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(ticker,currency,grossAmount,taxAmount,amount,shares,perShare,exDate,payDate,ts,user.subject),
    ]);
   }else{
    await env.DB!.prepare("INSERT INTO cash_movements(currency,movement_type,amount,description,reference_ticker,ts,actor) VALUES(?,?,?,?,?,?,?)").bind(currency,type,signedAmount,description,null,ts,user.subject).run();
   }
   return json({message:"Cash movement recorded.",currency,amount:signedAmount,...(referenceTicker?{ticker:referenceTicker,netDividend:amount,payDate}:{})},201);
  }catch{return json({error:"cash_movement_failed",message:"The cash movement could not be recorded."},500)}
 });
}


export async function createPositionEndpoint(request:Request,env:Env):Promise<Response>{
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 if(!body||typeof body!=="object"||Array.isArray(body))return json({error:"invalid_request"},400);
 const input=body as Record<string,unknown>;
 const ticker=typeof input.ticker==="string"?input.ticker.trim().toUpperCase():"";
 const name=typeof input.name==="string"?input.name.trim():"";
 const assetType=input.assetType,currency=input.currency;
 if(!/^[A-Z0-9.^_-]{1,24}$/.test(ticker)||!name||name.length>120||!["equity","etf","mmf"].includes(String(assetType))||!["USD","MYR"].includes(String(currency)))return json({error:"invalid_request",message:"Enter a valid ticker, name, asset type and currency."},400);
 let yahooSymbol:string|null=null;
 if(assetType!=="mmf"){
  const supplied=typeof input.yahooSymbol==="string"&&input.yahooSymbol.trim()?input.yahooSymbol.trim().toUpperCase():null;
  if(supplied){if(!/^[A-Z0-9.^=_-]{1,32}$/.test(supplied))return json({error:"invalid_yahoo_symbol"},400);yahooSymbol=supplied.replace(/\.BMS$/,".KL")}
  else if(currency==="MYR"){
   try{yahooSymbol=await resolveBursaYahooSymbol(ticker,name,env.CACHE)}catch(error){console.error("Bursa Yahoo symbol lookup failed",{ticker,reason:error instanceof Error?error.message:"unknown"})}
   if(!yahooSymbol)return json({error:"yahoo_symbol_unresolved",message:"Yahoo Finance could not confidently match this Bursa ticker to a company. Check the instrument name and try again."},422);
  }else yahooSymbol=ticker;
 }
 return auditedMutation(request,env,user.subject,"position.create",ticker,input,async()=>{try{const message=await executeCommand(env.DB!,{kind:"newpos",ticker,yahooSymbol,assetType:assetType as "equity"|"etf"|"mmf",currency:currency as "USD"|"MYR",name},env.CACHE);return json({message,ticker},201)}catch(error){return json({error:"position_create_failed",message:error instanceof CommandInputError?error.message:"The position could not be created."},400)}})
}

export async function tradePositionEndpoint(request:Request,env:Env,ticker:string):Promise<Response>{
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 const normalized=ticker.toUpperCase();if(!/^[A-Z0-9.^_-]{1,24}$/.test(normalized))return json({error:"invalid_ticker"},400);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 if(!body||typeof body!=="object"||Array.isArray(body))return json({error:"invalid_request"},400);
 const input=body as Record<string,unknown>,side=input.side,qty=Number(input.quantity),price=Number(input.price),fee=Number(input.fee??0);
 if(!["buy","sell"].includes(String(side))||!Number.isFinite(qty)||qty<=0||!Number.isFinite(price)||price<=0||!Number.isFinite(fee)||fee<0)return json({error:"invalid_trade",message:"Enter a valid buy/sell action, positive quantity and price, and a non-negative fee."},400);
 return auditedMutation(request,env,user.subject,"position.trade",normalized,input,async()=>{try{const kind=side==="buy"?"add":"sell";const message=await executeCommand(env.DB!,{kind,ticker:normalized,qty,price,fee},env.CACHE);return json({message,ticker:normalized,side},201)}catch(error){return json({error:"trade_failed",message:error instanceof CommandInputError?error.message:"The transaction could not be recorded."},400)}})
}

export async function updatePositionNavEndpoint(request:Request,env:Env,ticker:string):Promise<Response>{
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 const price=body&&typeof body==="object"&&!Array.isArray(body)?Number((body as Record<string,unknown>).price):NaN;
 if(!Number.isFinite(price)||price<=0)return json({error:"invalid_nav"},400);
 const normalized=ticker.toUpperCase();if(!/^[A-Z0-9.^_-]{1,24}$/.test(normalized))return json({error:"invalid_ticker"},400);return auditedMutation(request,env,user.subject,"position.nav",normalized,{price},async()=>{try{return json({message:await executeCommand(env.DB!,{kind:"nav",ticker:normalized,price},env.CACHE),ticker:normalized})}catch(error){return json({error:"nav_update_failed",message:error instanceof CommandInputError?error.message:"The NAV could not be updated."},400)}})
}

export async function deletePositionEndpoint(request:Request,env:Env,ticker:string):Promise<Response>{
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 const normalized=ticker.toUpperCase();if(!/^[A-Z0-9.^_-]{1,24}$/.test(normalized))return json({error:"invalid_ticker"},400);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 if(!body||typeof body!=="object"||Array.isArray(body)||(body as Record<string,unknown>).confirmation!=="DELETE HOLDING")return json({error:"confirmation_required",message:"Confirm deletion of this empty holding draft."},400);
 return auditedMutation(request,env,user.subject,"position.delete",normalized,{confirmation:"DELETE HOLDING"},async()=>{
  try{
   const holding=await env.DB!.prepare("SELECT qty FROM holdings WHERE ticker=?").bind(normalized).first<{qty:number}>();
   if(!holding)return json({error:"position_not_found",message:"This holding no longer exists. Refresh Holdings."},404);
   if(Number(holding.qty)!==0)return json({error:"position_not_empty",message:"This holding has a non-zero quantity. Record a sell transaction to close it; deletion is blocked to protect your portfolio accounting."},409);
   const [trades,cash,monitoring,trailing]=await Promise.all([
    env.DB!.prepare("SELECT COUNT(*) AS count FROM transactions WHERE ticker=?").bind(normalized).first<{count:number}>(),
    env.DB!.prepare("SELECT COUNT(*) AS count FROM cash_movements WHERE reference_ticker=?").bind(normalized).first<{count:number}>(),
    env.DB!.prepare("SELECT COUNT(*) AS count FROM position_monitoring_history WHERE ticker=?").bind(normalized).first<{count:number}>(),
    env.DB!.prepare("SELECT COUNT(*) AS count FROM position_trailing_state WHERE ticker=?").bind(normalized).first<{count:number}>()
   ]);
   if((trades?.count??0)>0||(cash?.count??0)>0||(monitoring?.count??0)>0||(trailing?.count??0)>0)return json({error:"position_has_history",message:"This holding has linked transaction, cash or monitoring history. It cannot be deleted without damaging your portfolio records. Keep it in the portfolio history."},409);
   const result=await env.DB!.prepare("DELETE FROM holdings WHERE ticker=? AND qty=0").bind(normalized).run();
   if((result.meta?.changes??0)!==1)return json({error:"position_not_deleted",message:"The holding changed before deletion. Refresh Holdings and try again."},409);
   return json({deleted:true,ticker:normalized,message:"Empty holding draft deleted. Portfolio transactions and cash history were not changed."});
  }catch(error){console.error("Position deletion failed",{ticker:normalized,reason:error instanceof Error?error.message:"unknown"});return json({error:"position_delete_failed",message:"The holding could not be deleted safely. Refresh Holdings and try again."},500)}
 });
}

export async function updatePositionMetadataEndpoint(request:Request,env:Env,ticker:string):Promise<Response>{
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 const normalized=ticker.toUpperCase();if(!/^[A-Z0-9.^_-]{1,24}$/.test(normalized))return json({error:"invalid_ticker"},400);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 if(!body||typeof body!=="object"||Array.isArray(body))return json({error:"invalid_request"},400);
 const input=body as Record<string,unknown>,sets:string[]=[],values:unknown[]=[];
 if(input.name!==undefined){if(typeof input.name!=="string"||!input.name.trim()||input.name.trim().length>120)return json({error:"invalid_name"},400);sets.push("name=?");values.push(input.name.trim())}
 if(input.yahooSymbol!==undefined){if(input.yahooSymbol!==null&&(typeof input.yahooSymbol!=="string"||! /^[A-Z0-9.^=_-]{1,32}$/i.test(input.yahooSymbol.trim())))return json({error:"invalid_yahoo_symbol"},400);sets.push("yahoo_symbol=?");values.push(typeof input.yahooSymbol==="string"?input.yahooSymbol.trim().toUpperCase().replace(/\.BMS$/,".KL"):null)}
 if(input.volClass!==undefined){if(!["low","normal","high"].includes(String(input.volClass)))return json({error:"invalid_volatility_class"},400);sets.push("vol_class=?");values.push(input.volClass)}
 if(!sets.length)return json({error:"no_changes"},400);
 return auditedMutation(request,env,user.subject,"position.update",normalized,input,async()=>{try{const updateValues=[...values,new Date().toISOString(),normalized];const result=await env.DB!.prepare("UPDATE holdings SET "+sets.join(",")+",updated_at=? WHERE ticker=?").bind(...updateValues).run();if((result.meta?.changes??0)!==1)return json({error:"position_not_found"},404);return json({message:"Position details updated.",ticker:normalized})}catch{return json({error:"position_update_failed"},500)}})
}


type ImportPosition={ticker:string;name:string;assetType:"equity"|"etf"|"mmf";currency:"USD"|"MYR";yahooSymbol:string|null;volClass:"low"|"normal"|"high"};
function parseImportPositions(value:unknown):{rows:ImportPosition[];errors:string[]}{
 const errors:string[]=[];
 if(!Array.isArray(value)||value.length<1||value.length>50)return{rows:[],errors:["Upload between 1 and 50 position rows."]};
 const rows:ImportPosition[]=[],seen=new Set<string>();
 value.forEach((raw,index)=>{
  const row=raw&&typeof raw==="object"&&!Array.isArray(raw)?raw as Record<string,unknown>:{};
  const ticker=typeof row.ticker==="string"?row.ticker.trim().toUpperCase():"";
  const name=typeof row.name==="string"?row.name.trim():"";
  const assetType=row.assetType,currency=row.currency,volClass=row.volClass??"normal";
  const yahooRaw=typeof row.yahooSymbol==="string"?row.yahooSymbol.trim().toUpperCase():"";
  const prefix="Row "+(index+1)+": ";
  if(!/^[A-Z0-9.^_-]{1,24}$/.test(ticker)){errors.push(prefix+"invalid ticker.");return}
  if(seen.has(ticker)){errors.push(prefix+"duplicate ticker "+ticker+" in this file.");return}seen.add(ticker);
  if(!name||name.length>120){errors.push(prefix+"enter an instrument name up to 120 characters.");return}
  if(!["equity","etf","mmf"].includes(String(assetType))||!["USD","MYR"].includes(String(currency))||!["low","normal","high"].includes(String(volClass))){errors.push(prefix+"invalid asset type, currency or volatility class.");return}
  if(yahooRaw&&!/^[A-Z0-9.^=_-]{1,32}$/.test(yahooRaw)){errors.push(prefix+"invalid Yahoo symbol.");return}
  if(assetType!=="mmf"&&!yahooRaw&&!ticker){errors.push(prefix+"Yahoo symbol is required for this instrument.");return}
  rows.push({ticker,name,assetType:assetType as ImportPosition["assetType"],currency:currency as ImportPosition["currency"],yahooSymbol:assetType==="mmf"?null:(yahooRaw||ticker).replace(/\.BMS$/,".KL"),volClass:volClass as ImportPosition["volClass"]});
 });
 return{rows,errors};
}
async function resolveImportedYahooSymbols(rows:ImportPosition[],cache:Env["CACHE"]):Promise<{rows:ImportPosition[];errors:string[]}>{
 const resolvedRows=[...rows],errors:string[]=[];
 const pending=rows.map((row,index)=>({row,index})).filter(({row})=>row.assetType!=="mmf"&&row.currency==="MYR"&&(!row.yahooSymbol||row.yahooSymbol===row.ticker||row.yahooSymbol===row.ticker+".KL"));
 for(let offset=0;offset<pending.length;offset+=3){
  await Promise.all(pending.slice(offset,offset+3).map(async({row,index})=>{
   try{
    const symbol=await resolveBursaYahooSymbol(row.ticker,row.name,cache);
    if(symbol)resolvedRows[index]={...row,yahooSymbol:symbol};
    else errors.push("Ticker "+row.ticker+": Yahoo Finance could not confidently match the Bursa company name.");
   }catch(error){errors.push("Ticker "+row.ticker+": "+(error instanceof Error?error.message:"Yahoo Finance lookup failed."))}
  }));
 }
 for(let i=0;i<resolvedRows.length;i++){
  const row=resolvedRows[i];
  if(row.assetType!=="mmf"&&row.currency!=="MYR"&&!row.yahooSymbol)resolvedRows[i]={...row,yahooSymbol:row.ticker};
 }
 return{rows:resolvedRows,errors};
}
export async function previewImportEndpoint(request:Request,env:Env):Promise<Response>{
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 const parsed=parseImportPositions(body&&typeof body==="object"&&!Array.isArray(body)?(body as Record<string,unknown>).positions:undefined);
  if(!parsed.errors.length){const resolved=await resolveImportedYahooSymbols(parsed.rows,env.CACHE);parsed.rows=resolved.rows;parsed.errors.push(...resolved.errors);}
 if(parsed.errors.length)return json({valid:false,errors:parsed.errors,rows:parsed.rows},400);
 const placeholders=parsed.rows.map(()=>"?").join(",");
 const existing=await env.DB.prepare("SELECT ticker FROM holdings WHERE ticker IN ("+placeholders+")").bind(...parsed.rows.map(row=>row.ticker)).all<{ticker:string}>();
 const conflicts=(existing.results??[]).map(row=>row.ticker);
 return json({valid:conflicts.length===0,rows:parsed.rows,conflicts,createdCount:parsed.rows.length-conflicts.length,errors:conflicts.length?["Existing tickers are never overwritten: "+conflicts.join(", ")+". Remove them from the file or resolve them manually."]:[]});
}
export async function confirmImportEndpoint(request:Request,env:Env):Promise<Response>{
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 const parsed=parseImportPositions(body&&typeof body==="object"&&!Array.isArray(body)?(body as Record<string,unknown>).positions:undefined);
  if(!parsed.errors.length){const resolved=await resolveImportedYahooSymbols(parsed.rows,env.CACHE);parsed.rows=resolved.rows;parsed.errors.push(...resolved.errors);}
 if(parsed.errors.length)return json({error:"invalid_import",errors:parsed.errors},400);
 const placeholders=parsed.rows.map(()=>"?").join(",");
 const existing=await env.DB.prepare("SELECT ticker FROM holdings WHERE ticker IN ("+placeholders+")").bind(...parsed.rows.map(row=>row.ticker)).all<{ticker:string}>();
 if((existing.results??[]).length)return json({error:"import_conflict",message:"One or more tickers already exist. Nothing was imported. Refresh the preview."},409);
 return auditedMutation(request,env,user.subject,"portfolio.import_positions",null,{positions:parsed.rows},async()=>{
  try{
   const now=new Date().toISOString();
   const statements=parsed.rows.map(row=>env.DB!.prepare("INSERT INTO holdings (ticker,yahoo_symbol,name,asset_type,currency,qty,avg_cost,manual_price,vol_class,updated_at) VALUES (?,?,?,?,?,0,0,NULL,?,?)").bind(row.ticker,row.yahooSymbol,row.name,row.assetType,row.currency,row.volClass,now));
   await env.DB!.batch(statements);
   return json({imported:parsed.rows.length,tickers:parsed.rows.map(row=>row.ticker),message:parsed.rows.length+" zero-quantity position draft(s) imported. Record purchases from Holdings to establish the transaction ledger."},201);
  }catch{return json({error:"import_failed",message:"The import could not be completed. Refresh Holdings before retrying."},500)}
 });
}
export async function exportBackupEndpoint(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 try{
  const [holdings,transactions,cashMovements,dividends,settings,monitoring,trailing,history]=await Promise.all([
   env.DB.prepare("SELECT ticker,yahoo_symbol,name,asset_type,currency,qty,avg_cost,manual_price,vol_class,updated_at FROM holdings ORDER BY ticker").all(),
   env.DB.prepare("SELECT id,ticker,side,qty,price,fee,ts,currency,usd_myr_rate FROM transactions ORDER BY id").all(),
   env.DB.prepare("SELECT id,currency,movement_type,amount,description,reference_ticker,ts,actor FROM cash_movements ORDER BY id").all(),
   env.DB.prepare("SELECT id,ticker,currency,gross_amount,tax_amount,net_amount,shares,per_share,ex_date,pay_date,ts,actor FROM dividends ORDER BY id").all(),
   env.DB.prepare("SELECT key,value FROM settings WHERE key IN ('base_currency','max_loss_pct','rr_min') ORDER BY key").all(),
   env.DB.prepare("SELECT ticker,as_of_date,recorded_at,close_price,status,stop_loss,take_profit1,take_profit2,gain_lock_floor,atr14,rsi14,signal,stop_distance_atr,evidence_score,evidence_confidence,evidence_json FROM position_monitoring_history ORDER BY ticker,as_of_date").all(),
   env.DB.prepare("SELECT ticker,quantity,average_cost,highest_close,high_watermark_date,trailing_stop,last_close,last_candle_date,atr_multiplier,updated_at FROM position_trailing_state ORDER BY ticker").all(),
   env.DB.prepare("SELECT currency,snapshot_date,recorded_at,total_value,invested_value,cash_balance,net_external_flow,position_count,priced_positions,unpriced_positions,completeness FROM portfolio_value_history ORDER BY currency,snapshot_date").all(),
  ]);
  const backup={format:"sembang-portfolio-backup",schemaVersion:1,exportedAt:new Date().toISOString(),notice:"Contains portfolio financial records. Store securely. Does not include chat history, authentication credentials, API keys or mutation audit records.",data:{holdings:holdings.results??[],transactions:transactions.results??[],cashMovements:cashMovements.results??[],dividends:dividends.results??[],settings:settings.results??[],monitoringHistory:monitoring.results??[],trailingState:trailing.results??[],portfolioValueHistory:history.results??[]}};
  const body=JSON.stringify(backup);
  if(body.length>5_000_000||Object.values(backup.data).some(rows=>rows.length>750))return json({error:"backup_too_large",message:"This portfolio exceeds the current portable restore limits. Export a data report and contact support before attempting a full restore."},413);
  return new Response(body,{headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff","Content-Disposition":"attachment; filename=\"sembang-portfolio-backup.json\""}});
 }catch{return json({error:"backup_export_failed",message:"The portfolio backup could not be generated."},500)}
}


type BackupRecord=Record<string,unknown>;
type BackupData={holdings:BackupRecord[];transactions:BackupRecord[];cashMovements:BackupRecord[];dividends:BackupRecord[];settings:BackupRecord[];monitoringHistory:BackupRecord[];trailingState:BackupRecord[];portfolioValueHistory:BackupRecord[]};
const BACKUP_ARRAYS=["holdings","transactions","cashMovements","dividends","settings","monitoringHistory","trailingState","portfolioValueHistory"] as const;
const RESTORE_CONFIRMATION="RESTORE PORTFOLIO";
function isRecord(value:unknown):value is BackupRecord{return !!value&&typeof value==="object"&&!Array.isArray(value)}
function finite(value:unknown,nullable=false):boolean{return(nullable&&value===null)||(typeof value==="number"&&Number.isFinite(value))}
function validIsoDateString(value:unknown):value is string{if(typeof value!=="string"||! /^\d{4}-\d{2}-\d{2}$/.test(value))return false;const parsed=new Date(value+"T00:00:00Z");return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value}
function validId(value:unknown):boolean{return typeof value==="number"&&Number.isSafeInteger(value)&&value>0}
function parseBackup(value:unknown):{backup:BackupData|null;errors:string[];counts:Record<string,number>}{
 const errors:string[]=[],counts:Record<string,number>={};
 if(!isRecord(value)||value.format!=="sembang-portfolio-backup"||value.schemaVersion!==1||!isRecord(value.data))return{backup:null,errors:["This is not a supported Sembang portfolio backup (schema version 1)."],counts};
 const data=value.data as BackupRecord,parsed={} as BackupData;
 for(const key of BACKUP_ARRAYS){
  const rows=data[key]??(key==="dividends"?[]:undefined);
  if(!Array.isArray(rows)){errors.push(key+" must be an array.");counts[key]=0;continue}
  if(rows.length>750){errors.push(key+" exceeds the 750-record restore limit.");counts[key]=rows.length;continue}
  if(rows.some(row=>!isRecord(row))){errors.push(key+" contains an invalid record.");counts[key]=rows.length;continue}
  let normalizedRows=rows;
  if(key==="monitoringHistory")normalizedRows=rows.map(row=>({...row,evidence_score:row.evidence_score??null,evidence_confidence:row.evidence_confidence??null,evidence_json:row.evidence_json??null}));
  else if(key==="transactions")normalizedRows=rows.map(row=>({...row,currency:row.currency??null,usd_myr_rate:row.usd_myr_rate??null}));
  else if(key==="cashMovements")normalizedRows=rows.map(row=>({...row,reference_ticker:row.reference_ticker??null}));
  parsed[key]=normalizedRows as BackupRecord[];counts[key]=rows.length;
 }
 if(errors.length)return{backup:null,errors,counts};
 const tickers=new Set<string>();
 for(const [i,row] of parsed.holdings.entries()){
  const t=row.ticker;
  if(typeof t!=="string"||!/^[A-Z0-9.^_-]{1,24}$/.test(t)||tickers.has(t))errors.push("Holdings row "+(i+1)+" has an invalid or duplicate ticker.");
  else tickers.add(t);
  if(typeof row.name!=="string"||!row.name.trim()||row.name.length>120)errors.push("Holding "+String(t)+" has an invalid name.");
  if(row.yahoo_symbol!==null&&typeof row.yahoo_symbol!=="string")errors.push("Holding "+String(t)+" has an invalid Yahoo symbol.");
  if(!["equity","etf","mmf"].includes(String(row.asset_type))||!["USD","MYR"].includes(String(row.currency))||!["low","normal","high"].includes(String(row.vol_class)))errors.push("Holding "+String(t)+" has invalid asset metadata.");
  if(!finite(row.qty)||Number(row.qty)<0||!finite(row.avg_cost)||Number(row.avg_cost)<0||!finite(row.manual_price,true)||(row.manual_price!==null&&Number(row.manual_price)<=0)||typeof row.updated_at!=="string")errors.push("Holding "+String(t)+" has invalid quantity, cost, manual price or date.");
 }
 const transactionIds=new Set<number>();
 for(const [i,row] of parsed.transactions.entries()){
  if(!validId(row.id)||transactionIds.has(Number(row.id)))errors.push("Transaction row "+(i+1)+" has an invalid or duplicate ID.");else transactionIds.add(Number(row.id));
  if(typeof row.ticker!=="string"||!/^[A-Z0-9.^_-]{1,24}$/.test(row.ticker)||!["buy","sell"].includes(String(row.side))||!finite(row.qty)||Number(row.qty)<=0||!finite(row.price)||Number(row.price)<0||!finite(row.fee)||Number(row.fee)<0||typeof row.ts!=="string"||!(row.currency===null||row.currency==="USD"||row.currency==="MYR")||!(row.usd_myr_rate===null||row.usd_myr_rate===undefined||(finite(row.usd_myr_rate)&&Number(row.usd_myr_rate)>0)))errors.push("Transaction row "+(i+1)+" has invalid fields.");
 }
 const cashIds=new Set<number>();
 for(const [i,row] of parsed.cashMovements.entries()){
  if(!validId(row.id)||cashIds.has(Number(row.id)))errors.push("Cash movement row "+(i+1)+" has an invalid or duplicate ID.");else cashIds.add(Number(row.id));
  if(!["USD","MYR"].includes(String(row.currency))||!["opening_balance","deposit","withdrawal","dividend","interest","fee","adjustment","trade_buy","trade_sell"].includes(String(row.movement_type))||!finite(row.amount)||typeof row.description!=="string"||row.description.length>240||!(row.reference_ticker===null||typeof row.reference_ticker==="string")||typeof row.ts!=="string"||!(row.actor===null||typeof row.actor==="string"))errors.push("Cash movement row "+(i+1)+" has invalid fields.");
 }
 const dividendIds=new Set<number>();
 for(const [i,row] of parsed.dividends.entries()){
  if(!validId(row.id)||dividendIds.has(Number(row.id)))errors.push("Dividend row "+(i+1)+" has an invalid or duplicate ID.");else dividendIds.add(Number(row.id));
  if(typeof row.ticker!=="string"||!/^[A-Z0-9.^_-]{1,24}$/.test(row.ticker)||!["USD","MYR"].includes(String(row.currency))||
     !finite(row.gross_amount)||Number(row.gross_amount)<0||!finite(row.tax_amount)||Number(row.tax_amount)<0||
     !finite(row.net_amount)||Number(row.net_amount)<0||Math.abs(Number(row.gross_amount)-Number(row.tax_amount)-Number(row.net_amount))>0.02||
     !(row.shares===null||row.shares===undefined||(finite(row.shares)&&Number(row.shares)>0))||
     !(row.per_share===null||row.per_share===undefined||(finite(row.per_share)&&Number(row.per_share)>0))||
     !(row.ex_date===null||row.ex_date===undefined||validIsoDateString(row.ex_date))||!validIsoDateString(row.pay_date)||typeof row.ts!=="string"||
     !(row.actor===null||row.actor===undefined||typeof row.actor==="string"))errors.push("Dividend row "+(i+1)+" has invalid fields.");
 }
 const settingKeys=new Set<string>();
 for(const [i,row] of parsed.settings.entries()){
  if(typeof row.key!=="string"||!["base_currency","max_loss_pct","rr_min"].includes(row.key)||settingKeys.has(String(row.key))||typeof row.value!=="string")errors.push("Setting row "+(i+1)+" is invalid or unsupported.");
  else settingKeys.add(row.key);
  if(row.key==="base_currency"&&!["USD","MYR"].includes(String(row.value)))errors.push("Base currency setting is invalid.");
  if(row.key==="max_loss_pct"&&(!Number.isFinite(Number(row.value))||Number(row.value)<=0||Number(row.value)>100))errors.push("Maximum loss setting is invalid.");
  if(row.key==="rr_min"&&(!Number.isFinite(Number(row.value))||Number(row.value)<=0||Number(row.value)>20))errors.push("Minimum reward/risk setting is invalid.");
 }
 for(const key of ["base_currency","max_loss_pct","rr_min"])if(!settingKeys.has(key))errors.push("Backup is missing the "+key+" setting.");
 for(const [i,row] of parsed.monitoringHistory.entries()){
  if(typeof row.ticker!=="string"||!tickers.has(row.ticker)||typeof row.as_of_date!=="string"||typeof row.recorded_at!=="string"||typeof row.status!=="string"||!finite(row.close_price,true)||!finite(row.stop_loss,true)||!finite(row.take_profit1,true)||!finite(row.take_profit2,true)||!finite(row.gain_lock_floor,true)||!finite(row.atr14,true)||!finite(row.rsi14,true)||!(row.signal===null||typeof row.signal==="string")||!finite(row.stop_distance_atr,true)||!(row.evidence_score===undefined||finite(row.evidence_score,true))||!(row.evidence_confidence===undefined||row.evidence_confidence===null||["high","moderate","low"].includes(String(row.evidence_confidence)))||!(row.evidence_json===undefined||row.evidence_json===null||typeof row.evidence_json==="string"))errors.push("Monitoring history row "+(i+1)+" is invalid or references a missing holding.");
 }
 const trailingTickers=new Set<string>();
 for(const [i,row] of parsed.trailingState.entries()){
  if(typeof row.ticker!=="string"||!tickers.has(row.ticker)||trailingTickers.has(String(row.ticker))||!finite(row.quantity)||Number(row.quantity)<0||!finite(row.average_cost)||Number(row.average_cost)<0||!finite(row.highest_close)||Number(row.highest_close)<=0||typeof row.high_watermark_date!=="string"||!finite(row.trailing_stop,true)||!finite(row.last_close)||Number(row.last_close)<=0||typeof row.last_candle_date!=="string"||!finite(row.atr_multiplier)||Number(row.atr_multiplier)<=0||typeof row.updated_at!=="string")errors.push("Trailing state row "+(i+1)+" is invalid or references a missing holding.");
  trailingTickers.add(String(row.ticker));
 }
 const historyKeys=new Set<string>();
 for(const [i,row] of parsed.portfolioValueHistory.entries()){
  const key=String(row.currency)+":"+String(row.snapshot_date);
  if(!["USD","MYR"].includes(String(row.currency))||typeof row.snapshot_date!=="string"||historyKeys.has(key)||typeof row.recorded_at!=="string"||!finite(row.total_value,true)||!finite(row.invested_value)||!finite(row.cash_balance)||!finite(row.net_external_flow)||!Number.isSafeInteger(Number(row.position_count))||Number(row.position_count)<0||!Number.isSafeInteger(Number(row.priced_positions))||Number(row.priced_positions)<0||!Number.isSafeInteger(Number(row.unpriced_positions))||Number(row.unpriced_positions)<0||!["complete","incomplete","manual_data"].includes(String(row.completeness)))errors.push("Portfolio history row "+(i+1)+" is invalid or duplicated.");
  historyKeys.add(key);
 }
 return{backup:errors.length?null:parsed,errors,counts};
}
export async function restorePreviewEndpoint(request:Request,env:Env):Promise<Response>{
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 let body:unknown;try{const raw=await request.text();if(new TextEncoder().encode(raw).byteLength>5_000_000)return json({error:"backup_too_large",message:"Backup files must be smaller than 5 MB."},413);body=JSON.parse(raw)}catch{return json({error:"invalid_json"},400)}
 const parsed=parseBackup(isRecord(body)?body.backup:undefined);
 if(parsed.errors.length)return json({valid:false,errors:parsed.errors,counts:parsed.counts},400);
 try{
  const current:Record<string,number>={};
  const tables=["holdings","transactions","cash_movements","dividends","settings","position_monitoring_history","position_trailing_state","portfolio_value_history"];
  for(const table of tables){const result=await env.DB.prepare("SELECT COUNT(*) AS count FROM "+table).first<{count:number}>();current[table]=result?.count??0}
  return json({valid:true,counts:parsed.counts,current,exportedAt:isRecord(body)&&typeof body.exportedAt==="string"?body.exportedAt:null,confirmation:RESTORE_CONFIRMATION,warning:"This replaces all current holdings, trades, cash movements, dividend records, settings and portfolio history. Chat history and audit records are retained."});
 }catch{return json({error:"restore_preview_unavailable"},500)}
}
function multiInsert(db:D1Database,table:string,columns:string[],rows:BackupRecord[]):D1PreparedStatement[]{
 const statements:D1PreparedStatement[]=[];
 for(let offset=0;offset<rows.length;offset+=6){
  const chunk=rows.slice(offset,offset+6),tuple="("+columns.map(()=>"?").join(",")+")";
  const sql="INSERT INTO "+table+" ("+columns.join(",")+") VALUES "+chunk.map(()=>tuple).join(",");
  const values:unknown[]=[];
  for(const row of chunk)for(const column of columns)values.push(row[column]);
  statements.push(db.prepare(sql).bind(...values));
 }
 return statements;
}
export async function restoreConfirmEndpoint(request:Request,env:Env):Promise<Response>{
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 let raw:string,body:unknown;try{raw=await request.text();if(new TextEncoder().encode(raw).byteLength>5_000_000)return json({error:"backup_too_large",message:"Backup files must be smaller than 5 MB."},413);body=JSON.parse(raw)}catch{return json({error:"invalid_json"},400)}
 if(!isRecord(body)||body.confirmation!==RESTORE_CONFIRMATION)return json({error:"confirmation_required",message:"Type RESTORE PORTFOLIO to confirm replacement of the current portfolio."},400);
 const parsed=parseBackup(body.backup);
 if(parsed.errors.length||!parsed.backup)return json({error:"invalid_backup",errors:parsed.errors},400);
 const backup=parsed.backup,digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(raw));
 const backupHash=Array.from(new Uint8Array(digest)).map(value=>value.toString(16).padStart(2,"0")).join("");
 const counts=parsed.counts;
 return auditedMutation(request,env,user.subject,"portfolio.restore",null,{backupSha256:backupHash,counts},async()=>{
  try{
   const statements:D1PreparedStatement[]=[
    env.DB!.prepare("DELETE FROM portfolio_value_history"),
    env.DB!.prepare("DELETE FROM position_monitoring_history"),
    env.DB!.prepare("DELETE FROM position_trailing_state"),
    env.DB!.prepare("DELETE FROM dividends"),
    env.DB!.prepare("DELETE FROM cash_movements"),
    env.DB!.prepare("DELETE FROM transactions"),
    env.DB!.prepare("DELETE FROM holdings"),
    env.DB!.prepare("DELETE FROM settings WHERE key NOT IN ('cash_usd','cash_myr')"),
   ];
   statements.push(...multiInsert(env.DB!,"holdings",["ticker","yahoo_symbol","name","asset_type","currency","qty","avg_cost","manual_price","vol_class","updated_at"],backup.holdings));
   statements.push(...multiInsert(env.DB!,"transactions",["id","ticker","side","qty","price","fee","ts","currency","usd_myr_rate"],backup.transactions));
   statements.push(...multiInsert(env.DB!,"cash_movements",["id","currency","movement_type","amount","description","reference_ticker","ts","actor"],backup.cashMovements));
   statements.push(...multiInsert(env.DB!,"dividends",["id","ticker","currency","gross_amount","tax_amount","net_amount","shares","per_share","ex_date","pay_date","ts","actor"],backup.dividends));
   statements.push(...multiInsert(env.DB!,"settings",["key","value"],backup.settings));
   statements.push(...multiInsert(env.DB!,"position_monitoring_history",["ticker","as_of_date","recorded_at","close_price","status","stop_loss","take_profit1","take_profit2","gain_lock_floor","atr14","rsi14","signal","stop_distance_atr","evidence_score","evidence_confidence","evidence_json"],backup.monitoringHistory));
   statements.push(...multiInsert(env.DB!,"position_trailing_state",["ticker","quantity","average_cost","highest_close","high_watermark_date","trailing_stop","last_close","last_candle_date","atr_multiplier","updated_at"],backup.trailingState));
   statements.push(...multiInsert(env.DB!,"portfolio_value_history",["currency","snapshot_date","recorded_at","total_value","invested_value","cash_balance","net_external_flow","position_count","priced_positions","unpriced_positions","completeness"],backup.portfolioValueHistory));
   if(statements.length>1000)throw new Error("Restore exceeds the atomic statement limit.");
   await env.DB!.batch(statements);
   return json({restored:true,counts,message:"Portfolio restored from backup. Holdings, activity, cash, dividends and performance history have been replaced. Chat history and audit records were retained."});
  }catch(error){
   console.error("Portfolio restore failed",{reason:error instanceof Error?error.message:"unknown"});
   return json({error:"restore_failed",message:"Restore failed. The database batch is atomic, so the previous portfolio remains intact. Check the current dashboard before retrying."},500);
  }
 });
}













export async function positionChartEndpoint(request:Request,env:Env,ticker:string):Promise<Response>{
 const user=await requireAccess(request,env);
 if(user instanceof Response)return user;
 if(!env.DB)return json({error:"database_not_configured"},503);
 const normalized=ticker.toUpperCase();
 if(!/^[A-Z0-9.^_-]{1,24}$/.test(normalized))return json({error:"invalid_ticker"},400);
 try{
  const holding=await env.DB.prepare("SELECT ticker,name,yahoo_symbol,asset_type,currency,qty,avg_cost,vol_class FROM holdings WHERE ticker=?").bind(normalized).first<{ticker:string;name:string;yahoo_symbol:string|null;asset_type:string;currency:"USD"|"MYR";qty:number;avg_cost:number;vol_class:"low"|"normal"|"high"}>();
  if(!holding)return json({error:"position_not_found"},404);
  if(holding.asset_type==="mmf")return json({error:"chart_not_applicable",message:"Money-market funds use NAV history and do not have an equity price chart."},422);
  let yahooSymbol=holding.yahoo_symbol??"";
  if(holding.currency==="MYR"&&(!yahooSymbol||yahooSymbol===normalized||yahooSymbol===normalized+".KL")){
   const resolved=await resolveBursaYahooSymbol(normalized,holding.name,env.CACHE);
   if(!resolved)return json({error:"market_symbol_unavailable",message:"Yahoo Finance could not confidently match this Bursa holding. No chart data was loaded."},422);
   yahooSymbol=resolved;
   await env.DB.prepare("UPDATE holdings SET yahoo_symbol=?,updated_at=? WHERE ticker=?").bind(resolved,new Date().toISOString(),normalized).run();
  }
  if(!yahooSymbol)return json({error:"market_symbol_unavailable"},422);
  const reportResult:{report:ComputedReport|null}={report:null};
  await executeCommand(env.DB,{kind:"report"},env.CACHE,async report=>{reportResult.report=report;return "";});
  const position=reportResult.report?.positions.find(item=>item.portfolio.ticker===normalized);
  if(!position)return json({error:"position_report_unavailable"},502);
  const market=await getYahooDailyData(yahooSymbol,env.CACHE);
  const candles=market.candles.map(candle=>({
   date:yahooCandleDate(candle.timestamp,market.exchangeTimezone),
   timestamp:candle.timestamp,
   high:candle.high,
   low:candle.low,
   close:candle.close,
  }));
  const latest=market.candles[market.candles.length-1];
  const indicators=calculateIndicators(market.candles);
  // Reuse the dashboard's adaptive bracket and management result. Recalculating
  // here with only standard indicators would silently hide IPO provisional levels.
  const calculated=position.bracket;
  const trailingState=await env.DB.prepare("SELECT trailing_stop FROM position_trailing_state WHERE ticker=?").bind(normalized).first<{trailing_stop:number|null}>();
  const ipoDiscoveryWithoutBracket=calculated.analysisMode==="ipo_early_stage"&&calculated.barsAvailable<5;
  const effectiveStop=ipoDiscoveryWithoutBracket?null:calculated.stopLoss===null?trailingState?.trailing_stop??null:
   trailingState?.trailing_stop===null||trailingState?.trailing_stop===undefined?calculated.stopLoss:
   Math.max(calculated.stopLoss,trailingState.trailing_stop);
  const history=await env.DB.prepare("SELECT as_of_date,close_price,status,stop_loss,take_profit1,take_profit2,gain_lock_floor,evidence_score,evidence_confidence,evidence_json FROM position_monitoring_history WHERE ticker=? ORDER BY as_of_date DESC LIMIT 60").bind(normalized).all<{as_of_date:string;close_price:number|null;status:string;stop_loss:number|null;take_profit1:number|null;take_profit2:number|null;gain_lock_floor:number|null;evidence_score:number|null;evidence_confidence:"high"|"moderate"|"low"|null;evidence_json:string|null}>();
  return json({
   ticker:holding.ticker,
   name:holding.name,
   yahooSymbol,
   volatilityClass:holding.vol_class,
   assetType:holding.asset_type,
   currency:holding.currency,
   source:market.source,
   asOf:candles[candles.length-1]?.date??null,
   exchangeTimezone:market.exchangeTimezone,
   candles,
   levels:{
    averageCost:holding.avg_cost,
    latestClose:latest?.close??null,
    stopLoss:effectiveStop,
    technicalStop:calculated.stopLoss,
    takeProfit1:calculated.takeProfit1,
    takeProfit2:calculated.takeProfit2,
    trailingStop:ipoDiscoveryWithoutBracket?null:trailingState?.trailing_stop??null,
    gainLockFloor:calculated.profitLockLevel,
    support:calculated.support,
    resistance:calculated.resistance,
    targetMethod:calculated.targetMethod,
    takeProfit1Method:calculated.takeProfit1Method,
    takeProfit1Reference:calculated.takeProfit1Reference,
    takeProfit2Method:calculated.takeProfit2Method,
    takeProfit2Reference:calculated.takeProfit2Reference,
    analysisMode:calculated.analysisMode,
    maturityStage:calculated.maturityStage,
    confidence:calculated.confidence,
    barsAvailable:calculated.barsAvailable,
    atrPeriod:calculated.atrPeriod,
    swingPeriod:calculated.swingPeriod,
    anchoredVwap:calculated.anchoredVwap,
    listingDayHigh:calculated.listingDayHigh,
    listingDayLow:calculated.listingDayLow,
   },
   indicators:position.indicators??indicators,
   evidence:position.evidence,
   management:position.management,
   exitPlan:position.exitPlan??null,
   trailing:position.trailing??null,
   history:(history.results??[]).reverse(),
   generatedAt:reportResult.report?.generatedAt??new Date().toISOString(),
  });
 }catch(error){
  console.error("Position chart request failed",{ticker:normalized,reason:error instanceof Error?error.message:"unknown"});
  return json({error:"position_chart_unavailable",message:"Price history or position analysis could not be loaded."},502);
 }
}


interface OpportunityRequest {ticker:string;yahooSymbol:string;assetType:"equity"|"etf";currency:"USD"|"MYR";volatilityClass:"low"|"normal"|"high";quantity:number|null;spend:number|null;fee:number}
