export interface MarketLoser {
  ticker: string;
  yahooSymbol: string;
  name: string;
  price: number;
  changePercent: number;
  volume: number | null;
  market: "US" | "MY";
}
export interface LoserMarketResult {
  market: "US" | "MY";
  source: string;
  fetchedAt: string;
  asOf: string | null;
  candidates: MarketLoser[];
  error?: string;
}
interface YahooScreenerPayload {
  finance?: { result?: Array<{ quotes?: Array<Record<string, unknown>> }> };
}
interface OanorPayload {
  success?: boolean;
  data?: { results?: Array<Record<string, unknown>> };
  meta?: { timestamp?: string };
}
const finite=(value:unknown):number|null=>{const n=typeof value==="number"?value:Number(value);return Number.isFinite(n)?n:null;};
export async function getDailyLosers(
  market:"US"|"MY",
  oanorApiKey:string|undefined,
  fetcher:typeof fetch=fetch,
):Promise<LoserMarketResult>{
 const fetchedAt=new Date().toISOString();
 if(market==="US"){
  const response=await fetcher("https://query1.finance.yahoo.com/v1/finance/screener/predefined/saved?count=100&scrIds=day_losers",{headers:{"Accept":"application/json","User-Agent":"Mozilla/5.0 SembangPortfolio/1.0"},signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw new Error("Yahoo Finance screener returned HTTP "+response.status+".");
  const payload=await response.json() as YahooScreenerPayload;
  const quotes=payload.finance?.result?.[0]?.quotes??[];
  const candidates:MarketLoser[]=[];
  for(const quote of quotes){
   const ticker=String(quote.symbol??"").trim().toUpperCase();
   const price=finite(quote.regularMarketPrice),changePercent=finite(quote.regularMarketChangePercent);
   if(!/^[A-Z]{1,5}$/.test(ticker)||quote.quoteType!=="EQUITY"||price===null||price<=0||changePercent===null||changePercent>=0)continue;
   candidates.push({ticker,yahooSymbol:ticker,name:String(quote.shortName??quote.longName??ticker),price,changePercent,volume:finite(quote.regularMarketVolume),market:"US"});
   if(candidates.length===10)break;
  }
  if(!candidates.length)throw new Error("Yahoo Finance returned no eligible US ordinary shares.");
  return {market,source:"Yahoo Finance Day Losers",fetchedAt,asOf:null,candidates};
 }
 if(!oanorApiKey)throw new Error("Bursa shortlist needs the free Oanor API key. Add OANOR_API_KEY as a Cloudflare Worker secret.");
 const url="https://api.oanor.com/klse-api/v1/screener?by=losers&limit=100";
 const response=await fetcher(url,{headers:{"Accept":"application/json","x-oanor-key":oanorApiKey},signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw new Error("Oanor Bursa screener returned HTTP "+response.status+".");
 const payload=await response.json() as OanorPayload;
 if(payload.success===false)throw new Error("Oanor Bursa screener reported an unsuccessful response.");
 const rows=payload.data?.results??[];
 const candidates:MarketLoser[]=[];
 for(const row of rows){
  const ticker=String(row.ticker??"").trim().toUpperCase();
  const price=finite(row.price),changePercent=finite(row.change_percent);
  if(!/^[A-Z0-9]{1,12}$/.test(ticker)||price===null||price<=0||changePercent===null||changePercent>=0)continue;
  candidates.push({ticker,yahooSymbol:ticker+".KL",name:String(row.company??ticker),price,changePercent,volume:finite(row.volume),market:"MY"});
  if(candidates.length===10)break;
 }
 if(!candidates.length)throw new Error("Oanor returned no eligible Bursa ordinary shares.");
 return {market,source:"Oanor Bursa Malaysia Screener",fetchedAt,asOf:payload.meta?.timestamp??null,candidates};
}
