export interface LiquidityMetrics { avgDailyTradedValue20d:number|null; tradingSessions20d:number; activeTradingDays20d:number; liquidityStatus:"liquid"|"illiquid"|"insufficient_data" }
export const BURSA_LIQUIDITY_RULES={averageDailyTradedValue20d:300000,todayTradedValue:100000,minimumActiveDays:15,lookbackSessions:20,maxTickToPriceRatioPct:1.5} as const;
export const US_LIQUIDITY_RULES={averageDailyTradedValue20d:5000000,minimumActiveDays:15,lookbackSessions:20,minimumPrice:5,minimumCandles:60} as const;
export function hasPositiveTodayVolume(volume:number|null|undefined):boolean { return typeof volume==="number"&&Number.isFinite(volume)&&volume>0; }
export function calculateLiquidityMetrics(candles:Array<{close:number;volume?:number}>):LiquidityMetrics { const sample=candles.slice(-BURSA_LIQUIDITY_RULES.lookbackSessions); const active=sample.filter(c=>Number.isFinite(c.close)&&c.close>0&&typeof c.volume==="number"&&Number.isFinite(c.volume)&&c.volume>0).length; const average=sample.length?sample.reduce((sum,c)=>sum+(Number.isFinite(c.close)&&c.close>0&&typeof c.volume==="number"&&Number.isFinite(c.volume)&&c.volume>0?c.close*c.volume:0),0)/sample.length:null; return {avgDailyTradedValue20d:average,tradingSessions20d:sample.length,activeTradingDays20d:active,liquidityStatus:sample.length<BURSA_LIQUIDITY_RULES.lookbackSessions?"insufficient_data":average!==null&&average>=BURSA_LIQUIDITY_RULES.averageDailyTradedValue20d&&active>=BURSA_LIQUIDITY_RULES.minimumActiveDays?"liquid":"illiquid"}; }

export type BursaTradingStatus = "suspended" | "halted" | "active" | "active_by_recent_volume" | "unknown";
const trueFlag=(value:unknown):boolean=>value===true||value===1||(typeof value==="string"&&value.trim().toLowerCase()==="true");
const falseFlag=(value:unknown):boolean=>value===false||value===0||(typeof value==="string"&&value.trim().toLowerCase()==="false");
export function normalizeBursaTradingStatus(row:Record<string,unknown>,volume:number|null):BursaTradingStatus {
 const status=String(row.trading_status??row.tradingStatus??row.market_status??row.marketStatus??row.suspension_status??row.suspensionStatus??row.status??"").trim().toLowerCase().replace(/[_-]+/g," ");
 if(trueFlag(row.is_suspended)||trueFlag(row.suspended)||/^(suspend|suspended|trading suspend|trading suspended|circuit breaker suspension)$/.test(status))return "suspended";
 if(trueFlag(row.is_halted)||trueFlag(row.halted)||/^(halt|halted|trading halt|trading halted|circuit breaker halt)$/.test(status))return "halted";
 if(status==="active"||status==="normal"||status==="trading")return "active";
 if(falseFlag(row.is_suspended)||falseFlag(row.suspended))return "active";
 if(volume!==null&&Number.isFinite(volume)&&volume>0)return "active_by_recent_volume";
 return "unknown";
}

export interface MarketLoser {
  ticker: string; yahooSymbol: string; name: string; price: number; changePercent: number;
  volume: number | null; tradedValue: number | null; market: "US" | "MY"; providerAsOf?:string|null; tradingStatus?:"suspended"|"halted"|"active"|"active_by_recent_volume"|"unknown";
}
export interface LoserMarketResult { market:"US"|"MY"; source:string; fetchedAt:string; asOf:string|null; candidates:MarketLoser[]; error?:string }
interface YahooScreenerPayload { finance?:{result?:Array<{quotes?:Array<Record<string,unknown>>}>} }
interface OanorPayload { success?:boolean; data?:{results?:Array<Record<string,unknown>>}; meta?:{timestamp?:string} }
const finite=(value:unknown):number|null=>{if(value===null||value===undefined||(typeof value==="string"&&value.trim()===""))return null;const n=typeof value==="number"?value:Number(value);return Number.isFinite(n)?n:null;};
export async function getDailyLosers(market:"US"|"MY",oanorApiKey:string|undefined,fetcher:typeof fetch=fetch):Promise<LoserMarketResult>{
 const fetchedAt=new Date().toISOString();
 if(market==="US"){
  const response=await fetcher("https://query1.finance.yahoo.com/v1/finance/screener/predefined/saved?count=100&scrIds=day_losers",{headers:{"Accept":"application/json","User-Agent":"Mozilla/5.0 SembangPortfolio/1.0"},signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw new Error("Yahoo Finance screener returned HTTP "+response.status+".");
  const payload=await response.json() as YahooScreenerPayload,candidates:MarketLoser[]=[];
  for(const quote of payload.finance?.result?.[0]?.quotes??[]){
   const ticker=String(quote.symbol??"").trim().toUpperCase(),price=finite(quote.regularMarketPrice),changePercent=finite(quote.regularMarketChangePercent),volume=finite(quote.regularMarketVolume),regularMarketTime=finite(quote.regularMarketTime),providerAsOf=regularMarketTime===null?null:new Date(regularMarketTime*1000).toISOString();
   if(!/^[A-Z][A-Z0-9]{0,5}(?:[.-][A-Z0-9]{1,3})?$/.test(ticker)||/(?:[-.]WS|[-.]WT|[-.]W|[-.]U|[-.]UN)$/.test(ticker)||quote.quoteType!=="EQUITY"||price===null||price<=0||changePercent===null||changePercent>=0)continue;
   candidates.push({ticker,yahooSymbol:ticker,name:String(quote.shortName??quote.longName??ticker),price,changePercent,volume,tradedValue:volume===null?null:price*volume,market:"US",providerAsOf});
  }
  if(!candidates.length)throw new Error("Yahoo Finance returned no eligible US ordinary shares.");
  const asOf=candidates.map(candidate=>candidate.providerAsOf).filter((value):value is string=>!!value).sort().at(-1)??null;
  return {market,source:"Yahoo Finance Day Losers",fetchedAt,asOf,candidates};
 }
 if(!oanorApiKey)throw new Error("Bursa shortlist needs the free Oanor API key. Add OANOR_API_KEY as a Cloudflare Worker secret.");
 const response=await fetcher("https://api.oanor.com/klse-api/v1/screener?by=losers&limit=100",{headers:{"Accept":"application/json","x-oanor-key":oanorApiKey},signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw new Error("Oanor Bursa screener returned HTTP "+response.status+".");
 const payload=await response.json() as OanorPayload;if(payload.success===false)throw new Error("Oanor Bursa screener reported an unsuccessful response.");
 const candidates:MarketLoser[]=[];
 for(const row of payload.data?.results??[]){
  const ticker=String(row.ticker??"").trim().toUpperCase(),price=finite(row.price),changePercent=finite(row.change_percent),volume=finite(row.volume),instrument=String(row.instrument_type??row.security_type??row.type??"").toLowerCase(),providerAsOf=String(row.updated_at??row.updatedAt??row.as_of??row.asOf??payload.meta?.timestamp??"")||null,tradingStatus=normalizeBursaTradingStatus(row,volume);
  if(!/^[A-Z0-9]{1,12}$/.test(ticker)||price===null||price<=0||changePercent===null||changePercent>=0||/warrant|structured|etf|bond|loan stock/.test(instrument))continue;
  candidates.push({ticker,yahooSymbol:ticker+".KL",name:String(row.company??ticker),price,changePercent,volume,tradedValue:volume===null?null:price*volume,market:"MY",providerAsOf,tradingStatus});
 }
 if(!candidates.length)throw new Error("Oanor returned no eligible Bursa declining ordinary shares.");
 return {market,source:"Oanor Bursa Malaysia Screener",fetchedAt,asOf:payload.meta?.timestamp??null,candidates};
}
