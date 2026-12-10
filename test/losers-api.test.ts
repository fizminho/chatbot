import {describe,it,expect,vi} from "vitest";
import worker from "../src/index";
import {getDailyLosers} from "../src/data/movers";
import {getYahooDailyData} from "../src/data/yahoo";
import {expectedCompletedSessionDate} from "../src/calc/losers/scheduled";
import {malaysiaDate} from "../src/time";
import type {Env} from "../src/types";

vi.mock("../src/auth",()=>({isAccessConfigured:()=>true,authenticateAccess:vi.fn(async()=>({subject:"owner"}))}));
vi.mock("../src/data/movers",async()=>{
 const actual=await vi.importActual<typeof import("../src/data/movers")>("../src/data/movers");
 return {...actual,getDailyLosers:vi.fn()};


});
vi.mock("../src/data/yahoo",()=>({
 getYahooDailyData:vi.fn(async(symbol:string)=>({
  symbol,currency:"MYR",exchangeTimezone:"Asia/Kuala_Lumpur",exchangeName:"KLS",fullExchangeName:"Kuala Lumpur",
  regularMarketPrice:null,regularMarketTime:null,
  candles:Array.from({length:20},(_,i)=>({timestamp:Math.floor(Date.now()/1000)-(19-i)*86400,date:"2026-12-"+String(i+1).padStart(2,"0"),high:1.02,low:0.98,close:1,volume:400000})),
  source:"cache",fetchedAt:new Date().toISOString(),splits:[]
 })),
 yahooCandleDate:()=>"2026-12-04"
}));
vi.mock("../src/data/yahoo-symbol",()=>({resolveBursaYahooSymbol:vi.fn(async()=> "TEST.KL")}));
vi.mock("../src/data/fx",async()=>{
 const actual=await vi.importActual<typeof import("../src/data/fx")>("../src/data/fx");
 return {...actual,getUsdMyrRate:vi.fn(async()=>({rate:4.4,asOf:new Date().toISOString().slice(0,10)}))};
});

function fakeD1(){
 const batches:Array<Array<{sql:string;values:unknown[]}>>=[];
 const db={
  prepare(sql:string){
   const row={sql,values:[] as unknown[]};
   const statement={
    bind(...values:unknown[]){row.values=values;return statement;},
    async first<T=Record<string,unknown>>(){return null as T|null;},
    async all<T=Record<string,unknown>>(){return {results:[] as T[]};},
    async run(){return {success:true,meta:{changes:1}};},
   };
   Object.assign(statement,{__row:row});
   return statement;
  },
  async batch(statements:Array<unknown>){
   batches.push(statements.map(statement=>(statement as {__row:{sql:string;values:unknown[]}}).__row));
   return statements.map(()=>({success:true,meta:{changes:1}}));
  },
 };
 return {db:db as unknown as NonNullable<Env["DB"]>,batches};
}

const source=(price:number,asOf="2026-12-04T08:00:00Z",tradingStatus:"suspended"|"halted"|"active"|"active_by_recent_volume"|"unknown"="active_by_recent_volume")=>({
 market:"MY" as const,source:"Oanor Bursa Malaysia Screener",fetchedAt:new Date().toISOString(),asOf,
 candidates:[{ticker:"TEST",yahooSymbol:"TEST.KL",name:"Test Berhad",price,changePercent:-5,volume:500000,tradedValue:price*500000,market:"MY" as const,tradingStatus}]
});


const usSource=(candidates:Array<{ticker:string;price:number;volume:number;tradedValue:number;providerAsOf?:string|null}>)=>({
 market:"US" as const,source:"Yahoo Finance Day Losers",fetchedAt:new Date().toISOString(),asOf:"2026-12-04T12:00:00Z",
 candidates:candidates.map(candidate=>({...candidate,providerAsOf:Object.prototype.hasOwnProperty.call(candidate,"providerAsOf")?candidate.providerAsOf:"2026-12-04T12:00:00Z",yahooSymbol:candidate.ticker,name:candidate.ticker,changePercent:-5,market:"US" as const}))
});

describe("GET /api/opportunities/losers Bursa tick hard gate",()=>{
 it("keeps a counter watchlist-only when one tick exceeds 1.5% of price",async()=>{
  vi.mocked(getDailyLosers).mockResolvedValueOnce(source(0.33));
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/losers?market=MY"),{ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud"} as Env);
  expect(response.status).toBe(200);
  const body=await response.json() as {markets:Array<{candidates:Array<{liquidityStatus:string;tickToPriceRatioPct:number;tickRatioStatus:string;liquidityReasons:string[]}>}>};
  const candidate=body.markets[0].candidates[0];
  expect(candidate.liquidityStatus).toBe("illiquid");
  expect(candidate.tickToPriceRatioPct).toBeCloseTo(1.5151515);
  expect(candidate.tickRatioStatus).toBe("fail");
  expect(candidate.liquidityReasons).toContain("tick-to-price ratio exceeds 1.5%");
 });

 it("passes the tick gate when the official tick is at most 1.5% of price",async()=>{
  vi.mocked(getDailyLosers).mockResolvedValueOnce(source(0.34));
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/losers?market=MY"),{ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud"} as Env);
  expect(response.status).toBe(200);
  const body=await response.json() as {markets:Array<{candidates:Array<{liquidityStatus:string;tickToPriceRatioPct:number;tickRatioStatus:string;liquidityReasons:string[]}>}>};
  const candidate=body.markets[0].candidates[0];
  expect(candidate.liquidityStatus).toBe("liquid");
  expect(candidate.tickToPriceRatioPct).toBeCloseTo(1.4705882);
  expect(candidate.tickRatioStatus).toBe("pass");
  expect(candidate.liquidityReasons).toEqual([]);
 });

 it("passes a US counter only when price, 60-bar history and 20-session liquidity pass",async()=>{
  const dailyCandles=Array.from({length:60},(_,i)=>({timestamp:Math.floor(Date.now()/1000)-(59-i)*86400,high:10.5,low:9.5,close:10,volume:500000}));
  vi.mocked(getDailyLosers).mockResolvedValueOnce(usSource([{ticker:"GOOD",price:10,volume:500000,tradedValue:5000000}]));
  vi.mocked(getYahooDailyData).mockResolvedValueOnce({symbol:"GOOD",currency:"USD",exchangeTimezone:"America/New_York",exchangeName:"NMS",fullExchangeName:"NasdaqGS",regularMarketPrice:null,regularMarketTime:null,candles:dailyCandles,source:"cache",fetchedAt:new Date().toISOString(),splits:[]});
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/losers?market=US"),{ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud"} as Env);
  expect(response.status).toBe(200);
  const body=await response.json() as {markets:Array<{candidates:Array<{liquidityStatus:string;avgDailyTradedValue20d:number;tradingSessions20d:number;activeTradingDays20d:number;liquidityReasons:string[]}>}>};
  const candidate=body.markets[0].candidates[0];
  expect(candidate.liquidityStatus).toBe("liquid");
  expect(candidate.avgDailyTradedValue20d).toBe(5000000);
  expect(candidate.tradingSessions20d).toBe(20);
  expect(candidate.activeTradingDays20d).toBe(20);
  expect(candidate.liquidityReasons).toEqual([]);
 });

 it("blocks US counters below USD5 even when turnover history passes",async()=>{
  const dailyCandles=Array.from({length:60},(_,i)=>({timestamp:Math.floor(Date.now()/1000)-(59-i)*86400,high:10.5,low:9.5,close:10,volume:500000}));
  vi.mocked(getDailyLosers).mockResolvedValueOnce(usSource([{ticker:"LOW",price:4.99,volume:2000000,tradedValue:9980000}]));
  vi.mocked(getYahooDailyData).mockResolvedValueOnce({symbol:"LOW",currency:"USD",exchangeTimezone:"America/New_York",exchangeName:"NMS",fullExchangeName:"NasdaqGS",regularMarketPrice:null,regularMarketTime:null,candles:dailyCandles,source:"cache",fetchedAt:new Date().toISOString(),splits:[]});
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/losers?market=US"),{ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud"} as Env);
  expect(response.status).toBe(200);
  const body=await response.json() as {markets:Array<{candidates:Array<{liquidityStatus:string;liquidityReasons:string[]}>}>};
  expect(body.markets[0].candidates[0].liquidityStatus).toBe("illiquid");
  expect(body.markets[0].candidates[0].liquidityReasons).toContain("price below USD5");
 });

 it("limits fresh Yahoo history to 12 symbols per request and defers the rest",async()=>{
  const candidates=Array.from({length:20},(_,i)=>({ticker:"US"+String(i).padStart(2,"0"),price:10,volume:500000,tradedValue:5000000}));
  vi.mocked(getDailyLosers).mockResolvedValueOnce(usSource(candidates));
  vi.mocked(getYahooDailyData).mockClear();
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/losers?market=US"),{ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud"} as Env);
  expect(response.status).toBe(200);
  const body=await response.json() as {markets:Array<{historyBudget:{limit:number;used:number;deferred:number};candidates:Array<{historyStatus:string}>}>};
  expect(vi.mocked(getYahooDailyData)).toHaveBeenCalledTimes(12);
  expect(body.markets[0].historyBudget).toMatchObject({limit:12,used:12,deferred:8});
  expect(body.markets[0].candidates.filter(candidate=>candidate.historyStatus==="deferred_by_budget")).toHaveLength(8);
 });


 it("queues the full provider universe while analysing cached hard-filter passers",async()=>{
  const dailyCandles=Array.from({length:60},(_,i)=>({
   timestamp:Math.floor(Date.parse("2026-12-04T12:00:00Z")/1000)-(59-i)*86400,
   date:new Date(Date.UTC(2026,0,1+i)).toISOString().slice(0,10),
   high:11+i*.01,low:9+i*.01,close:10+i*.01,volume:500000,
  }));
  const daily=(symbol:string)=>({symbol,currency:"USD" as const,exchangeTimezone:"America/New_York",exchangeName:"NMS",fullExchangeName:"NasdaqGS",regularMarketPrice:null,regularMarketTime:null,candles:dailyCandles,source:"cache" as const,fetchedAt:new Date().toISOString(),splits:[]});
  const candidates=Array.from({length:20},(_,i)=>({ticker:"POOL"+String(i).padStart(2,"0"),price:10,volume:500000,tradedValue:5000000,providerAsOf:"2026-12-04T23:00:00Z"}));
  candidates.push({ticker:"BASELINE",price:10,volume:500000,tradedValue:4000000,providerAsOf:"2026-12-04T23:00:00Z"});
  vi.mocked(getDailyLosers).mockResolvedValueOnce(usSource(candidates));
  vi.mocked(getYahooDailyData).mockImplementation(async(symbol:string)=>daily(symbol));
  const cache={
   async get(key:string){if(key==="market:yahoo:daily:v5:^GSPC"||key==="market:yahoo:daily:v5:BASELINE")return JSON.stringify(daily(key.split(":").pop()!));return null;},
   async put(){},
  };
  const state=fakeD1();
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/losers?market=US"),{ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud",LOSERS_PIPELINE_V2:"on",DB:state.db,CACHE:cache} as unknown as Env);
  expect(response.status).toBe(200);
  const body=await response.json() as {markets:Array<{journal:{rowsUpserted:number;baselineRows:number};historyBudget:{used:number;deferred:number}} >};
  expect(body.markets[0].journal.baselineRows).toBe(0);
  expect(body.markets[0].journal.rowsUpserted).toBe(13);
  expect(body.markets[0].historyBudget).toMatchObject({used:12,deferred:8});
  expect(vi.mocked(getYahooDailyData)).toHaveBeenCalledTimes(14); // benchmark, twelve network symbols and one cached provider candidate
  expect(state.batches.find(batch=>batch[0]?.sql.includes("INSERT INTO loser_candidate_journal"))).toHaveLength(13);
  expect(state.batches.find(batch=>batch[0]?.sql.includes("loser_baseline_queue"))).toHaveLength(21);
 });

 it("writes hard-filter-passing candidates to the D1 journal",async()=>{
  const dailyCandles=Array.from({length:60},(_,i)=>({
   timestamp:Math.floor(Date.parse("2026-12-04T12:00:00Z")/1000)-(59-i)*86400,
   date:new Date(Date.UTC(2026,0,1+i)).toISOString().slice(0,10),
   high:11+i*.01,low:9+i*.01,close:10+i*.01,volume:500000,
  }));
  vi.mocked(getDailyLosers).mockResolvedValueOnce(usSource([{ticker:"JOURNAL",price:10,volume:500000,tradedValue:5000000}]));
  const daily=(symbol:string)=>({symbol,currency:"USD" as const,exchangeTimezone:"America/New_York",exchangeName:"NMS",fullExchangeName:"NasdaqGS",regularMarketPrice:null,regularMarketTime:null,candles:dailyCandles,source:"cache" as const,fetchedAt:new Date().toISOString(),splits:[]});
  vi.mocked(getYahooDailyData).mockResolvedValueOnce(daily("^GSPC")).mockResolvedValueOnce(daily("JOURNAL"));
  const state=fakeD1();
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/losers?market=US"),{ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud",LOSERS_PIPELINE_V2:"on",DB:state.db} as Env);
  expect(response.status).toBe(200);
  const body=await response.json() as {markets:Array<{journal:{status:string;rowsUpserted:number;baselineRows:number};watchlist:{status:string;active:unknown[]}} >};
  expect(body.markets[0].journal).toMatchObject({status:"saved",rowsUpserted:1,baselineRows:0});
  expect(body.markets[0].watchlist.status).toBe("saved");
  expect(state.batches).toHaveLength(3);
  expect(state.batches.some(batch=>batch[0].sql.includes("loser_candidate_journal"))).toBe(true);
  expect(state.batches.some(batch=>batch[0].sql.includes("loser_baseline_queue"))).toBe(true);
 });

 it("includes the benchmark inside the 12-symbol budget",async()=>{
  const dailyCandles=Array.from({length:60},(_,i)=>({
   timestamp:Math.floor(Date.parse("2026-12-04T12:00:00Z")/1000)-(59-i)*86400,
   date:new Date(Date.UTC(2026,0,1+i)).toISOString().slice(0,10),
   high:11+i*.01,low:9+i*.01,close:10+i*.01,volume:500000,
  }));
  vi.mocked(getDailyLosers).mockResolvedValueOnce(usSource([{ticker:"SHADOW",price:10,volume:500000,tradedValue:5000000}]));
  const daily=(symbol:string)=>({symbol,currency:"USD" as const,exchangeTimezone:"America/New_York",exchangeName:"NMS",fullExchangeName:"NasdaqGS",regularMarketPrice:null,regularMarketTime:null,candles:dailyCandles,source:"cache" as const,fetchedAt:new Date().toISOString(),splits:[]});
  vi.mocked(getYahooDailyData).mockResolvedValueOnce(daily("^GSPC")).mockResolvedValueOnce(daily("SHADOW"));
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/losers?market=US"),{ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud",LOSERS_PIPELINE_V2:"on"} as Env);
  expect(response.status).toBe(200);
  const body=await response.json() as {markets:Array<{losersV2Enabled:boolean;benchmark:{symbol:string;status:string};historyBudget:{limit:number;used:number;deferred:number};candidates:Array<{losersV2:{status:string;drop:{benchmarkAvailable:boolean}}|null}>}>};
  const market=body.markets[0];
  expect(market.losersV2Enabled).toBe(true);
  expect(market.benchmark).toMatchObject({symbol:"^GSPC",status:"refreshed"});
  expect(market.historyBudget).toMatchObject({limit:12,used:2,deferred:0});
  expect(market.candidates[0].losersV2?.status).toBe("ready");
  expect(vi.mocked(getYahooDailyData)).toHaveBeenCalledTimes(2);
 });

 it("serves live loser evaluation without requiring browser-provided metrics",async()=>{
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/losers/evaluation"),{
   ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud",DB:fakeD1().db,
  } as Env);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({status:"available",rowsRead:0,buckets:[],minimumSample:30});
 });

 it("builds a shared basket from server journal and read-only portfolio evidence",async()=>{
  const queries:string[]=[];
  const candidateRow={market:"US",ticker:"TEST",yahoo_symbol:"TEST",as_of_date:expectedCompletedSessionDate("US",malaysiaDate(Date.now()))!,losers_verdict:"candidate_stabilising",drop_cause:"market_wide",stabilisation_count:2,close:10,stop:9,tp1:15,features_json:"{}"};
  const db={
   prepare(sql:string){
    queries.push(sql);
    const statement={
     bind(){return statement;},
     async first<T=Record<string,unknown>>(){return (sql.includes("FROM loser_watchlist")?{trigger_level:9.5}:null) as T|null;},
     async all<T=Record<string,unknown>>(){
      let rows:unknown[]=[];
      if(sql.includes("FROM loser_candidate_journal"))rows=[candidateRow];
      else if(sql.includes("FROM instrument_config"))rows=[{ticker:"TEST",lot_size:1,sector:"technology"}];
      else if(sql.includes("FROM holdings h"))rows=[];
      else if(sql.includes("FROM cash_movements"))rows=[{currency:"USD",amount:1000},{currency:"MYR",amount:0}];
      return {results:rows as T[]};
     },
     async run(){return {success:true,meta:{changes:0}};},
    };
    return statement;
   },
  };
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/losers/plan",{
   method:"POST",headers:{"Origin":"https://sembang.example","Content-Type":"application/json"},
   body:JSON.stringify({totalBudget:1000,budgetCurrency:"MYR",tickers:[{market:"US",ticker:"TEST"}]}),
  }),{ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud",DB:db as unknown as NonNullable<Env["DB"]>} as Env);
  const responseBody=await response.clone().json();
  expect(response.status,JSON.stringify(responseBody)).toBe(200);
  const body=await response.json() as {plan:{status:string;allocations:Array<{ticker:string;quantity:number}>}};
  expect(body.plan.status).toBe("ready");
  expect(body.plan.allocations[0]).toMatchObject({ticker:"TEST",quantity:5});
  expect(queries.some(sql=>sql.includes("DELETE FROM settings")||sql.includes("INSERT INTO decision_journal"))).toBe(false);
 });

 it("validates the shared basket request before reading portfolio or market data",async()=>{
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/losers/plan",{
   method:"POST",headers:{"Origin":"https://sembang.example","Content-Type":"application/json"},
   body:JSON.stringify({totalBudget:0,budgetCurrency:"MYR",tickers:[{market:"MY",ticker:"1155"}]}),
  }),{ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud",DB:fakeD1().db} as Env);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({error:"invalid_basket_request"});
 });
 it("rejects cross-origin shared basket requests",async()=>{
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/losers/plan",{
   method:"POST",headers:{"Origin":"https://attacker.example","Content-Type":"application/json"},
   body:JSON.stringify({totalBudget:1000,budgetCurrency:"MYR",tickers:[{market:"MY",ticker:"1155"}]}),
  }),{ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud",DB:fakeD1().db} as Env);
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({error:"invalid_origin"});
 });

 it("requires at least 60 daily bars even when the 20-session liquidity test passes",async()=>{
  const dailyCandles=Array.from({length:45},(_,i)=>({timestamp:Math.floor(Date.now()/1000)-(44-i)*86400,high:10.5,low:9.5,close:10,volume:500000}));
  vi.mocked(getDailyLosers).mockResolvedValueOnce(usSource([{ticker:"SHORT",price:10,volume:500000,tradedValue:5000000}]));
  vi.mocked(getYahooDailyData).mockResolvedValueOnce({symbol:"SHORT",currency:"USD",exchangeTimezone:"America/New_York",exchangeName:"NMS",fullExchangeName:"NasdaqGS",regularMarketPrice:null,regularMarketTime:null,candles:dailyCandles,source:"cache",fetchedAt:new Date().toISOString(),splits:[]});
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/losers?market=US"),{ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud"} as Env);
  expect(response.status).toBe(200);
  const body=await response.json() as {markets:Array<{candidates:Array<{liquidityStatus:string;liquidityReasons:string[]}>}>};
  expect(body.markets[0].candidates[0].liquidityStatus).toBe("insufficient_data");
  expect(body.markets[0].candidates[0].liquidityReasons).toContain("fewer than 60 daily bars available");
 });


 it("blocks US candidates when provider and Yahoo data are more than two sessions apart",async()=>{
  const dailyCandles=Array.from({length:60},(_,i)=>({timestamp:Math.floor(Date.now()/1000)-(59-i)*86400,high:10.5,low:9.5,close:10,volume:500000}));
  vi.mocked(getDailyLosers).mockResolvedValueOnce(usSource([{ticker:"STALE",price:10,volume:500000,tradedValue:5000000,providerAsOf:"2026-11-25T12:00:00Z"}]));
  vi.mocked(getYahooDailyData).mockResolvedValueOnce({symbol:"STALE",currency:"USD",exchangeTimezone:"America/New_York",exchangeName:"NMS",fullExchangeName:"NasdaqGS",regularMarketPrice:null,regularMarketTime:null,candles:dailyCandles,source:"cache",fetchedAt:new Date().toISOString(),splits:[]});
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/losers?market=US"),{ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud"} as Env);
  expect(response.status).toBe(200);
  const body=await response.json() as {markets:Array<{candidates:Array<{liquidityStatus:string;dataFreshnessStatus:string;dataSkewSessions:number;liquidityReasons:string[]}>}>};
  const candidate=body.markets[0].candidates[0];
  expect(candidate.liquidityStatus).toBe("insufficient_data");
  expect(candidate.dataFreshnessStatus).toBe("stale");
  expect(candidate.dataSkewSessions).toBe(7);
  expect(candidate.liquidityReasons).toContain("Yahoo session date 2026-12-04 does not match provider session date 2026-11-25");
 });


 it("does not borrow another quote's timestamp when a US quote timestamp is missing",async()=>{
  const dailyCandles=Array.from({length:60},(_,i)=>({timestamp:Math.floor(Date.now()/1000)-(59-i)*86400,high:10.5,low:9.5,close:10,volume:500000}));
  vi.mocked(getDailyLosers).mockResolvedValueOnce(usSource([{ticker:"NO_TIME",price:10,volume:500000,tradedValue:5000000,providerAsOf:null}]));
  vi.mocked(getYahooDailyData).mockResolvedValueOnce({symbol:"NO_TIME",currency:"USD",exchangeTimezone:"America/New_York",exchangeName:"NMS",fullExchangeName:"NasdaqGS",regularMarketPrice:null,regularMarketTime:null,candles:dailyCandles,source:"cache",fetchedAt:new Date().toISOString(),splits:[]});
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/losers?market=US"),{ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud"} as Env);
  expect(response.status).toBe(200);
  const body=await response.json() as {markets:Array<{candidates:Array<{liquidityStatus:string;dataFreshnessStatus:string;liquidityReasons:string[]}>}>};
  const candidate=body.markets[0].candidates[0];
  expect(candidate.liquidityStatus).toBe("insufficient_data");
  expect(candidate.dataFreshnessStatus).toBe("unavailable");
  expect(candidate.liquidityReasons).toContain("Provider timestamp or latest Yahoo session date unavailable");
 });


 it("blocks Bursa candidates when Oanor and Yahoo sessions are more than two apart",async()=>{
  vi.mocked(getDailyLosers).mockResolvedValueOnce(source(0.34,"2026-11-25T08:00:00Z"));
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/losers?market=MY"),{ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud"} as Env);
  expect(response.status).toBe(200);
  const body=await response.json() as {markets:Array<{candidates:Array<{liquidityStatus:string;dataFreshnessStatus:string;dataSkewSessions:number;liquidityReasons:string[]}>}>};
  const candidate=body.markets[0].candidates[0];
  expect(candidate.liquidityStatus).toBe("insufficient_data");
  expect(candidate.dataFreshnessStatus).toBe("stale");
  expect(candidate.dataSkewSessions).toBe(7);
  expect(candidate.liquidityReasons).toContain("Yahoo session date 2026-12-04 does not match provider session date 2026-11-25");
 });


 it("blocks a Bursa counter explicitly marked suspended by the provider",async()=>{
  vi.mocked(getDailyLosers).mockResolvedValueOnce(source(0.34,"2026-12-04T08:00:00Z","suspended"));
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/losers?market=MY"),{ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud"} as Env);
  expect(response.status).toBe(200);
  const body=await response.json() as {markets:Array<{candidates:Array<{liquidityStatus:string;suspensionStatus:string;liquidityReasons:string[]}>}>};
  const candidate=body.markets[0].candidates[0];
  expect(candidate.liquidityStatus).toBe("illiquid");
  expect(candidate.suspensionStatus).toBe("suspended");
  expect(candidate.liquidityReasons).toContain("security is explicitly marked suspended by provider");
 });

 it("fails closed when Bursa trading status is unknown",async()=>{
  vi.mocked(getDailyLosers).mockResolvedValueOnce(source(0.34,"2026-12-04T08:00:00Z","unknown"));
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/losers?market=MY"),{ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud"} as Env);
  expect(response.status).toBe(200);
  const body=await response.json() as {markets:Array<{candidates:Array<{liquidityStatus:string;suspensionStatus:string;liquidityReasons:string[]}>}>};
  const candidate=body.markets[0].candidates[0];
  expect(candidate.liquidityStatus).toBe("insufficient_data");
  expect(candidate.suspensionStatus).toBe("unknown");
  expect(candidate.liquidityReasons).toContain("provider did not report trading status and no positive current-volume evidence is available");
 });

 it("does not journal a provider decliner when Yahoo and provider sessions are skewed",async()=>{
  const dailyCandles=Array.from({length:60},(_,i)=>({timestamp:Math.floor(Date.parse("2026-12-04T12:00:00Z")/1000)-(59-i)*86400,date:new Date(Date.UTC(2026,0,1+i)).toISOString().slice(0,10),high:11+i*.01,low:9+i*.01,close:10+i*.01,volume:500000}));
  const daily=(symbol:string)=>({symbol,currency:"USD" as const,exchangeTimezone:"America/New_York",exchangeName:"NMS",fullExchangeName:"NasdaqGS",regularMarketPrice:null,regularMarketTime:null,candles:dailyCandles,source:"cache" as const,fetchedAt:new Date().toISOString(),splits:[]});
  vi.mocked(getDailyLosers).mockResolvedValueOnce(usSource([{ticker:"SKEWED",price:10,volume:500000,tradedValue:5000000,providerAsOf:"2026-11-25T12:00:00Z"}]));
  vi.mocked(getYahooDailyData).mockResolvedValueOnce(daily("^GSPC")).mockResolvedValueOnce(daily("SKEWED"));
  const state=fakeD1();
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/losers?market=US"),{ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud",LOSERS_PIPELINE_V2:"on",DB:state.db} as Env);
  expect(response.status).toBe(200);
  const body=await response.json() as {markets:Array<{candidates:Array<{ticker:string;liquidityStatus:string;dataFreshnessStatus:string;losersV2:{plan:{losersVerdict:string}}|null}>;journal:{rowsUpserted:number}} >};
  const candidate=body.markets[0].candidates.find(item=>item.ticker==="SKEWED")!;
  expect(candidate).toMatchObject({liquidityStatus:"insufficient_data",dataFreshnessStatus:"stale",losersV2:{plan:{losersVerdict:"blocked_liquidity"}}});
  expect(body.markets[0].journal.rowsUpserted).toBe(0);
  expect(state.batches.some(batch=>batch.some(row=>row.sql.includes("INSERT INTO loser_candidate_journal")))).toBe(false);
 });
});
