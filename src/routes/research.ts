import { routeCall, type RouteContext } from "./types";
import { requireAccess } from "../middleware";
import { json } from "../http";
import { isSameOriginRequest } from "../validation";
import { calculateHistoricalSimulation } from "../calc/historical-simulation";
import { calculateHistoricalTechnicalTimeline } from "../calc/historical-technical-replay";
import { calculateHistoricalSignalResearch } from "../calc/historical-signal-research";
import { aggregateHistoricalSignalResearch } from "../calc/historical-signal-universe";
import { getYahooDailyData, yahooCandleDate } from "../data/yahoo";
import type { Env } from "../types";
export async function dispatchResearchRoutes(context: RouteContext): Promise<Response | null> {
 const {request}=context, path=new URL(request.url).pathname, method=request.method;
 if(method==="POST"&&path==="/api/simulations/historical")return routeCall(context,"historicalSimulation");
 if(method==="POST"&&path==="/api/research/historical-universe")return routeCall(context,"historicalUniverseResearch");
 return null;
}


export async function historicalSimulationEndpoint(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 if(!env.CACHE)return json({error:"market_cache_unavailable"},503);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 if(!body||typeof body!=="object"||Array.isArray(body)||JSON.stringify(body).length>4000)return json({error:"invalid_request"},400);
 const p=body as Record<string,unknown>;
 const market=p.market,ticker=typeof p.ticker==="string"?p.ticker.trim().toUpperCase():"";
 const entryDate=typeof p.entryDate==="string"?p.entryDate:"",exitDate=typeof p.exitDate==="string"?p.exitDate:"";
 const quantity=p.quantity===undefined||p.quantity===""?1:Number(p.quantity);
 const yahooSymbolInput=typeof p.yahooSymbol==="string"?p.yahooSymbol.trim().toUpperCase():"";
 const validDate=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+"T00:00:00Z"))&&new Date(value+"T00:00:00Z").toISOString().slice(0,10)===value;
 if((market!=="US"&&market!=="MY")||! /^[A-Z0-9.^_-]{1,24}$/.test(ticker)||
    (yahooSymbolInput&&!/^[A-Z0-9.^=_-]{1,32}$/.test(yahooSymbolInput))||
    !validDate(entryDate)||!validDate(exitDate)||exitDate<=entryDate||
    !Number.isFinite(quantity)||quantity<=0||quantity>100000000){
  return json({error:"invalid_simulation_request",message:"Enter a valid ticker, market, entry date, later exit date and positive quantity."},400);
 }
 let yahooSymbol=yahooSymbolInput|| (market==="MY"?(/^\d{4,6}$/.test(ticker)?ticker+".KL":ticker.endsWith(".KL")?ticker:ticker+".KL"):ticker);
 try{
  const daily=await getYahooDailyData(yahooSymbol,env.CACHE);
  const expectedCurrency=market==="MY"?"MYR":"USD";
  if(daily.currency&&daily.currency!==expectedCurrency)return json({error:"market_currency_mismatch",message:"Yahoo Finance reports "+daily.currency+" for this symbol; selected market expects "+expectedCurrency+"."},422);
  const candles=daily.candles.map(candle=>({date:yahooCandleDate(candle.timestamp,daily.exchangeTimezone),open:candle.open,high:candle.high,low:candle.low,close:candle.close,volume:candle.volume}));
  const result=calculateHistoricalSimulation({ticker,market,currency:expectedCurrency,entryDate,exitDate,quantity,candles});
  if(!result)return json({error:"historical_prices_unavailable",message:"Exact completed daily candles were not found for both dates. Choose dates with a trading session inside the available Yahoo history.",availableFrom:candles[0]?.date??null,availableTo:candles[candles.length-1]?.date??null},422);
  let technicalTimeline:ReturnType<typeof calculateHistoricalTechnicalTimeline>;try{technicalTimeline=calculateHistoricalTechnicalTimeline(candles,entryDate,exitDate);}catch(error){return json({error:"historical_technical_replay_unavailable",message:error instanceof Error?error.message:"Historical technical replay is unavailable."},422);}
  const researchReplay=calculateHistoricalSignalResearch(candles,entryDate,exitDate);
  return json({...result,technicalTimeline,researchReplay,yahooSymbol,exchangeName:daily.fullExchangeName??daily.exchangeName??null,source:daily.source,historyRange:{from:candles[0]?.date??null,to:candles[candles.length-1]?.date??null},limitations:["Price-only simulation using daily Yahoo OHLC data.","Excludes broker fees, taxes, dividends and cash interest.","Technical score is partial and not a probability; missing inputs reduce coverage.","Does not reconstruct historical fundamentals, news, events, portfolio exposure or the full Sembang decision verdict.","Results remain in the instrument currency; no historical MYR/USD conversion is applied."]});
 }catch(error){
  console.warn("Historical simulation failed",error instanceof Error?error.message:"unknown error");
  return json({error:"historical_simulation_unavailable",message:"Yahoo historical prices could not be loaded for this ticker."},502);
 }
}

export async function historicalUniverseResearchEndpoint(request:Request,env:Env):Promise<Response>{
 const user=await requireAccess(request,env);if(user instanceof Response)return user;
 if(!isSameOriginRequest(request))return json({error:"invalid_origin"},403);
 if(!env.CACHE)return json({error:"market_cache_unavailable"},503);
 let body:unknown;try{body=await request.json()}catch{return json({error:"invalid_json"},400)}
 if(!body||typeof body!=="object"||Array.isArray(body)||JSON.stringify(body).length>4000)return json({error:"invalid_request"},400);
 const p=body as Record<string,unknown>,market=p.market;
 const fromDate=typeof p.fromDate==="string"?p.fromDate:"",toDate=typeof p.toDate==="string"?p.toDate:"";
 const validDate=(value:string)=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+"T00:00:00Z"))&&new Date(value+"T00:00:00Z").toISOString().slice(0,10)===value;
 if((market!=="US"&&market!=="MY")||!validDate(fromDate)||!validDate(toDate)||toDate<fromDate||!Array.isArray(p.tickers))
  return json({error:"invalid_research_request",message:"Choose a market, valid date range and a list of ticker symbols."},400);
 const rawTickers=p.tickers;
 if(rawTickers.length<1||rawTickers.length>8||rawTickers.some(value=>typeof value!=="string"))
  return json({error:"invalid_ticker_count",message:"Enter between 1 and 8 ticker symbols per research run."},400);
 const tickers=[...new Set((rawTickers as string[]).map(value=>value.trim().toUpperCase()).filter(Boolean))];
 if(!tickers.length||tickers.some(ticker=>!/^[A-Z0-9.^_-]{1,24}$/.test(ticker)))
  return json({error:"invalid_tickers",message:"Use comma, space or newline separated ticker symbols without unsupported characters."},400);
 const expectedCurrency=market==="MY"?"MYR":"USD";
 const successful:Array<{ticker:string;yahooSymbol:string;source:"yahoo"|"cache";historyFrom:string|null;historyTo:string|null;research:ReturnType<typeof calculateHistoricalSignalResearch>}>= [];
 const failed:Array<{ticker:string;yahooSymbol:string;error:string}>=[];
 for(let offset=0;offset<tickers.length;offset+=4){
  const batch=tickers.slice(offset,offset+4);
  const loaded:Array<
   {ticker:string;yahooSymbol:string;source:"yahoo"|"cache";historyFrom:string|null;historyTo:string|null;research:ReturnType<typeof calculateHistoricalSignalResearch>} |
   {ticker:string;yahooSymbol:string;error:string}
  >=await Promise.all(batch.map(async ticker=>{
   const yahooSymbol=market==="MY"?(ticker.endsWith(".KL")?ticker:/^\d{4,6}$/.test(ticker)?ticker+".KL":ticker+".KL"):ticker;
   try{
    const daily=await getYahooDailyData(yahooSymbol,env.CACHE);
    if(daily.currency&&daily.currency!==expectedCurrency)throw new Error("Currency mismatch");
    const candles=daily.candles.map(candle=>({date:yahooCandleDate(candle.timestamp,daily.exchangeTimezone),open:candle.open,high:candle.high,low:candle.low,close:candle.close,volume:candle.volume}));
    const research=calculateHistoricalSignalResearch(candles,fromDate,toDate,5);
    return {ticker,yahooSymbol,source:daily.source,historyFrom:candles[0]?.date??null,historyTo:candles[candles.length-1]?.date??null,research};
   }catch(error){
    return {ticker,yahooSymbol,error:error instanceof Error&&error.message==="Currency mismatch"?"Yahoo Finance currency does not match the selected market.":"Historical Yahoo data or replay is unavailable."};
   }
  }));
  for(const item of loaded){
   if("research" in item)successful.push(item);
   else failed.push(item);
  }
 }
 const result=aggregateHistoricalSignalResearch({fromDate,toDate,tickers:successful,failed});
 return json({...result,samplingIntervalSessions:5,maxTickersPerRun:8});
}
