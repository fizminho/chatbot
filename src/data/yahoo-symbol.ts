import type { KVNamespace } from "../types";

interface YahooSearchQuote {
  symbol?: string;
  quoteType?: string;
  shortname?: string;
  longname?: string;
  exchange?: string;
}
interface YahooSearchPayload { quotes?: YahooSearchQuote[] }

const BURSA_TICKER_NAMES:Record<string,string>={PCHEM:"PETRONAS Chemicals Group Berhad"};

function normaliseName(value:string):string {
  return value.toLowerCase().replace(/&/g," and ").replace(/[^a-z0-9]+/g," ").trim()
    .split(/\s+/).filter(token=>token&&!["berhad","bhd","corporation","corp","holdings","holding","group","company","limited","ltd","the"].includes(token)).join(" ");
}
function scoreMatch(ticker:string,name:string,quote:YahooSearchQuote):number {
  const symbol=(quote.symbol??"").toUpperCase();
  if(symbol===ticker+".KL")return 120;
  const tickerName=normaliseName(ticker),candidateName=normaliseName(name);
  const resultName=normaliseName([quote.shortname,quote.longname].filter(Boolean).join(" "));
  if(tickerName.length>=3&&resultName.includes(tickerName))return 110;
  if(candidateName&&resultName===candidateName)return 120;
  if(candidateName&&(resultName.includes(candidateName)||candidateName.includes(resultName)))return 100;
  const expected=new Set(candidateName.split(" ").filter(token=>token.length>2));
  const actual=new Set(resultName.split(" ").filter(token=>token.length>2));
  if(!expected.size||!actual.size)return 0;
  const overlap=[...expected].filter(token=>actual.has(token)).length;
  const ratio=overlap/expected.size;
  return ratio>=0.75?80+ratio*10:ratio>=0.5?60+ratio*10:0;
}

export async function resolveBursaYahooSymbol(
  ticker:string,
  name:string,
  cache?:KVNamespace,
  fetcher:typeof fetch=fetch,
):Promise<string|null> {
  const key=ticker.trim().toUpperCase();
  if(!/^[A-Z0-9]{1,12}$/.test(key))return null;
  if(/^\d{4,6}$/.test(key))return key+".KL";
  const cacheKey="market:yahoo:symbol:v1:"+key;
  if(cache){
    const cached=await cache.get(cacheKey);
    if(cached&&/^\d{4,6}\.KL$/.test(cached))return cached;
  }
  const suppliedName=name.trim();
  const aliasName=BURSA_TICKER_NAMES[key];
  const searchName=!suppliedName||normaliseName(suppliedName)===normaliseName(key)?aliasName??suppliedName:suppliedName;
  const queries=[searchName,key].filter((value,index,array)=>value&&array.indexOf(value)===index);
  let best:{symbol:string;score:number}|null=null;
  for(const query of queries){
    const url=new URL("https://query1.finance.yahoo.com/v1/finance/search");
    url.searchParams.set("q",query);
    url.searchParams.set("quotesCount","20");
    url.searchParams.set("newsCount","0");
    url.searchParams.set("listsCount","0");
    url.searchParams.set("enableFuzzyQuery","true");
    const response=await fetcher(url.toString(),{
      headers:{"Accept":"application/json","User-Agent":"Mozilla/5.0 SembangPortfolio/1.0"},
      signal:AbortSignal.timeout(8000),
    });
    if(!response.ok)continue;
    const payload=await response.json() as YahooSearchPayload;
    const bursaQuotes=(payload.quotes??[]).filter(quote=>/^\d{4,6}\.KL$/i.test(quote.symbol??"")&&quote.quoteType==="EQUITY");
    for(const quote of bursaQuotes){
      const symbol=(quote.symbol??"").toUpperCase();
      const score=scoreMatch(key,searchName,quote)||(query===key&&searchName===key&&bursaQuotes.length===1?70:0);
      if(!best||score>best.score)best={symbol,score};
    }
    if(best&&best.score>=100)break;
  }
  if(!best||best.score<65)return null;
  if(cache)await cache.put(cacheKey,best.symbol,{expirationTtl:60*60*24*30});
  return best.symbol;
}
