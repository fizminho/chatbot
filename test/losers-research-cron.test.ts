import {describe,expect,it,vi} from "vitest";
import {runLoserResearchBackfill} from "../src/jobs/losers";
import type {Env} from "../src/types";

function tradingCandles(latestDate:string,my:boolean){
 const dates:string[]=[];
 const cursor=new Date("2026-07-01T00:00:00Z");
 const end=new Date(latestDate+"T00:00:00Z");
 while(cursor<=end){
  const day=cursor.getUTCDay();
  if(day!==0&&day!==6)dates.push(cursor.toISOString().slice(0,10));
  cursor.setUTCDate(cursor.getUTCDate()+1);
 }
 return dates.map((date,index)=>{
  const close=30+index*.08;
  return {date,timestamp:Math.floor(Date.parse(date+(my?"T09:00:00Z":"T21:00:00Z"))/1000),open:close,high:close+1,low:close-1,close,volume:500000};
 });
}
function daily(symbol:string){
 const my=symbol.endsWith(".KL")||symbol==="^KLSE";
 const latestDate=my?"2026-12-04":"2026-12-03";
 return {symbol,currency:my?"MYR":"USD",exchangeTimezone:my?"Asia/Kuala_Lumpur":"America/New_York",
  exchangeName:my?"KLS":"NMS",fullExchangeName:my?"Kuala Lumpur":"NasdaqGS",regularMarketPrice:null,
  regularMarketTime:null,candles:tradingCandles(latestDate,my),source:"cache",fetchedAt:new Date().toISOString(),splits:[]};
}
function researchDb(watchlistRows:unknown[],pendingRows:unknown[]){
 const batches:unknown[][]=[];
 const queries:string[]=[];
 const db={
  prepare(sql:string){
   queries.push(sql);
   const statement={
    bind(){return statement;},
    async first<T=Record<string,unknown>>(){return null as T|null;},
    async all<T=Record<string,unknown>>(){
     const rows=sql.includes("FROM loser_watchlist w")?watchlistRows:sql.includes("FROM loser_candidate_journal j")?pendingRows:[];
     return {results:rows as T[]};
    },
    async run(){return {success:true,meta:{changes:1}};},
   };
   return statement;
  },
  async batch(statements:unknown[]){batches.push(statements);return statements.map(()=>({success:true,meta:{changes:1}}));},
 };
 return {db:db as unknown as NonNullable<Env["DB"]>,batches,queries};
}
describe("Daily Losers scheduled watchlist and outcome backfill",()=>{
 it("expires a watchlist item after ten observed Bursa sessions, not ten weekdays",async()=>{
  const watchlist=[{
   market:"MY",ticker:"1155",added_date:"2026-11-20",expires_date:"2026-12-20",
   trigger_level:32,trigger_text:"Close above structural trigger",last_verdict:"watch_trigger_pending",
   updated_at:"2026-12-03T00:00:00Z",yahoo_symbol:"1155.KL",
  }];
  const state=researchDb(watchlist,[]);
  const cache={
   async get(key:string){return key.startsWith("market:yahoo:daily:v5:")?JSON.stringify(daily(key.slice("market:yahoo:daily:v5:".length))):null;},
   async put(){},
  };
  const result=await runLoserResearchBackfill({DB:state.db,CACHE:cache,LOSERS_PIPELINE_V2:"on"} as unknown as Env,Date.parse("2026-12-04T09:30:00Z"));
  expect(result).toMatchObject({status:"complete",watchlistReevaluated:0});
  expect(state.queries.some(sql=>sql.includes("UPDATE loser_watchlist SET expires_date=?,last_verdict='expired'"))).toBe(true);
 });
 it("keeps the combined Yahoo work within twelve symbols while re-evaluating watchlist and outcomes",async()=>{
  const watchlist=[
   ["US","AAA","AAA"],["US","BBB","BBB"],["US","CCC","CCC"],
   ["MY","1155","1155.KL"],["MY","0280","0280.KL"],["MY","0480","0480.KL"],
  ].map(([market,ticker,symbol])=>({market,ticker,added_date:"2026-11-27",expires_date:"2026-12-11",trigger_level:32,trigger_text:"Close above structural trigger",last_verdict:"watch_trigger_pending",updated_at:"2026-12-03T00:00:00Z",yahoo_symbol:symbol}));
  const outcomes=[
   ["US","AAA","AAA"],["US","BBB","BBB"],["US","CCC","CCC"],["US","DDD","DDD"],["US","EEE","EEE"],
   ["MY","1155","1155.KL"],["MY","0280","0280.KL"],["MY","0480","0480.KL"],["MY","0820","0820.KL"],["MY","0050","0050.KL"],
  ].map(([market,ticker,symbol],index)=>({id:"j"+index,market,ticker,yahoo_symbol:symbol,as_of_date:"2026-11-03",close:33,stop:30}));
  const state=researchDb(watchlist,outcomes);
  const cache={
   async get(key:string){return key.startsWith("market:yahoo:daily:v5:")?JSON.stringify(daily(key.slice("market:yahoo:daily:v5:".length))):null;},
   async put(){},
  };
  const fetchSpy=vi.spyOn(globalThis,"fetch").mockRejectedValue(new Error("network should not be used for cached history"));
  const result=await runLoserResearchBackfill({DB:state.db,CACHE:cache,LOSERS_PIPELINE_V2:"on"} as unknown as Env,Date.parse("2026-12-04T09:30:00Z"));
  expect(result).toMatchObject({status:"complete",asOfDate:"2026-12-04",yahooSymbolsUsed:0,tickerGroupsProcessed:10,watchlistReevaluated:6,outcomeRowsUpserted:40,watchlistDeferred:0,outcomeTickersDeferred:0});
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(state.batches.some(batch=>batch.length===40)).toBe(true);
  expect(state.batches.some(batch=>batch.length===6)).toBe(true);
  expect(state.batches.filter(batch=>batch.length===1)).toHaveLength(6);
  fetchSpy.mockRestore();
 });
});
