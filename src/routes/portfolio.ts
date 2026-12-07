import { routeCall, type RouteContext } from "./types";
import { requireAccess } from "../middleware";
import { auditedMutation } from "../mutations";
import { json } from "../http";
import { getUsdMyrRate } from "../data/fx";
import { calculateCombinedBuyingPower } from "../calc/fx";
import { enrichPortfolioValueHistory } from "../calc/portfolio-history";
import { calculateTimeWeightedReturnV2, calculateXirrFromSnapshotsV2 } from "../calc/accounting-v2";
import { isSameOriginRequest } from "../validation";
import type { Env } from "../types";
export async function dispatchPortfolioRoutes(context: RouteContext): Promise<Response | null> {
 const {request}=context, path=new URL(request.url).pathname, method=request.method;
 if(method==="GET"&&path==="/api/export")return routeCall(context,"exportBackup");
 if(method==="POST"&&path==="/api/restore/preview")return routeCall(context,"restorePreview");
 if(method==="POST"&&path==="/api/restore/confirm")return routeCall(context,"restoreConfirm");
 if(method==="POST"&&path==="/api/import/preview")return routeCall(context,"previewImport");
 if(method==="POST"&&path==="/api/import/confirm")return routeCall(context,"confirmImport");
 if(method==="GET"&&path==="/api/activity")return routeCall(context,"activity");
 if(method==="GET"&&path==="/api/cash-movements")return routeCall(context,"cashMovements");
 if(method==="POST"&&path==="/api/cash-movements")return routeCall(context,"createCashMovement");
 if(method==="GET"&&path==="/api/portfolio-history")return routeCall(context,"portfolioHistory");
 if(method==="POST"&&path==="/api/positions")return routeCall(context,"createPosition");
 const dynamic = method==="POST" ? path.match(/^\/api\/positions\/([^/]+)\/trades$/) : null;
 if(dynamic){try{return routeCall(context,"tradePosition",decodeURIComponent(dynamic[1]));}catch{return context.json({error:"invalid_ticker"},400);}}
 const nav = method==="PUT" ? path.match(/^\/api\/positions\/([^/]+)\/nav$/) : null;
 if(nav){try{return routeCall(context,"updatePositionNav",decodeURIComponent(nav[1]));}catch{return context.json({error:"invalid_ticker"},400);}}
 const remove = method==="DELETE" ? path.match(/^\/api\/positions\/([^/]+)$/) : null;
 if(remove){try{return routeCall(context,"deletePosition",decodeURIComponent(remove[1]));}catch{return context.json({error:"invalid_ticker"},400);}}
 const metadata = method==="PATCH" ? path.match(/^\/api\/positions\/([^/]+)$/) : null;
 if(metadata){try{return routeCall(context,"updatePositionMetadata",decodeURIComponent(metadata[1]));}catch{return context.json({error:"invalid_ticker"},400);}}
 const chart = method==="GET" ? path.match(/^\/api\/positions\/([^/]+)\/chart$/) : null;
 if(chart){try{return routeCall(context,"positionChart",decodeURIComponent(chart[1]));}catch{return context.json({error:"invalid_ticker"},400);}}
 return null;
}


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
