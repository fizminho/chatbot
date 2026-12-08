import {describe,it,expect,vi} from "vitest";
import worker from "../src/index";
import {getYahooDailyData} from "../src/data/yahoo";
import {resolveBursaYahooSymbol} from "../src/data/yahoo-symbol";
import type {D1Database,D1PreparedStatement,Env} from "../src/types";

const candles=Array.from({length:45},(_,index)=>{
 const close=80+index*.8;
 return {timestamp:Math.floor(Date.now()/1000)-(44-index)*86400,high:close+2,low:close-2,close};
});
vi.mock("../src/auth",()=>({isAccessConfigured:()=>true,authenticateAccess:vi.fn(async()=>({subject:"owner"}))}));
vi.mock("../src/data/fx",()=>({
 getUsdMyrRate:vi.fn(async()=>({symbol:"MYR=X",rate:4.4,asOf:new Date().toISOString().slice(0,10),source:"cache",fetchedAt:new Date().toISOString()})),
}));
vi.mock("../src/data/yahoo",()=>({
 getYahooDailyData:vi.fn(async(symbol:string)=>({symbol,currency:symbol.endsWith(".KL")?"MYR":"USD",exchangeTimezone:"Asia/Kuala_Lumpur",regularMarketPrice:null,regularMarketTime:null,candles,source:"cache",fetchedAt:new Date().toISOString(),splits:[]})),
 yahooCandleDate:(timestamp:number,zone:string|null)=>new Intl.DateTimeFormat("en-CA",{timeZone:zone||"UTC",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(timestamp*1000)),
}));
vi.mock("../src/data/yahoo-symbol",()=>({resolveBursaYahooSymbol:vi.fn(async()=> "5183.KL")}));
function database(){
 let writes=0;
 const db={prepare(sql:string){
  const statement:D1PreparedStatement={
   bind(){return statement;},
   async first<T=Record<string,unknown>>(){return null as T|null;},
   async all<T=Record<string,unknown>>(){
    if(sql.includes("FROM holdings"))return {results:[] as T[]};
    if(sql.includes("FROM cash_movements"))return {results:[{currency:"USD",amount:1000}] as T[]};
    if(sql.includes("FROM settings"))return {results:[] as T[]};
    return {results:[] as T[]};
   },
   async run(){writes++;return {success:true,meta:{changes:1}};},
  };return statement;
 },async batch(){writes++;return []}};
 return {db:db as unknown as D1Database,writes:()=>writes};
}
describe("POST /api/opportunities/analyse",()=>{
 it("returns daily-close bracket, portfolio fit and cash impact without writing data",async()=>{
  const state=database();
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/analyse",{method:"POST",headers:{"Origin":"https://sembang.example","Content-Type":"application/json"},body:JSON.stringify({ticker:"TEST",yahooSymbol:"TEST",assetType:"equity",currency:"USD",volatilityClass:"normal",quantity:2,spend:null,fee:1})}),{DB:state.db,ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud"} as Env);
  expect(response.status).toBe(200);
  const body=await response.json() as {latestClose:number;cash:{available:number;portfolioValueMyr:number|null;concentrationBasis:string};analysis:{estimatedSpend:number;cashAfter:number|null;projectedWeightPct:number|null};bracket:{stopLoss:number|null};freshness:{status:string};analysis:{verdict:string};researchArtifact:{kind:string;schemaVersion:string;nextAction:{action:string};newsAssessment:{status:string}}};
  expect(body.latestClose).toBeGreaterThan(0);
  expect(body.cash.available).toBe(1000);
  expect(body.cash.portfolioValueMyr).toBe(4400);
  expect(body.cash.concentrationBasis).toBe("combined_usd_myr_myr");
  expect(body.analysis.estimatedSpend).toBeGreaterThan(0);
  expect(body.analysis.cashAfter).toBeLessThan(1000);
  expect(body.bracket.stopLoss).not.toBeNull();
  expect(body.freshness.status).toBe("fresh");
  expect(body.researchArtifact).toMatchObject({kind:"opportunity",schemaVersion:"research_v1",nextAction:{action:body.analysis.verdict},newsAssessment:{status:"not_assessed"}});
  expect(state.writes()).toBe(0);
 });
 it("computes volatility class server-side when auto is requested",async()=>{
  const state=database();
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/analyse",{method:"POST",headers:{"Origin":"https://sembang.example","Content-Type":"application/json"},body:JSON.stringify({ticker:"TEST",yahooSymbol:"TEST",assetType:"equity",currency:"USD",volatilityClass:"auto",quantity:2,spend:null,fee:1})}),{DB:state.db,ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud"} as Env);
  expect(response.status).toBe(200);
  const body=await response.json() as {volatilityClass:string;volatilityClassShadow:string;volatilityClassSource:string;volatilityClassMode:string;volatilityAtrPct:number|null};
  expect(body.volatilityClass).toBe("normal");
  expect(body.volatilityClassShadow).toBe("normal");
  expect(body.volatilityClassSource).toBe("auto_atr_pct");
  expect(body.volatilityClassMode).toBe("on");
  expect(body.volatilityAtrPct).not.toBeNull();
  expect(state.writes()).toBe(0);
 });
 it("applies the computed volatility class when auto is requested",async()=>{
  const state=database();
  const highVolCandles=Array.from({length:45},(_,index)=>{
   const close=80+index*.8;
   return {timestamp:Math.floor(Date.now()/1000)-(44-index)*86400,high:close+10,low:close-10,close};
  });
  vi.mocked(getYahooDailyData).mockResolvedValueOnce({
   symbol:"TEST",currency:"USD",exchangeTimezone:"UTC",exchangeName:null,fullExchangeName:null,
   regularMarketPrice:null,regularMarketTime:null,candles:highVolCandles,source:"cache",
   fetchedAt:new Date().toISOString(),splits:[]
  });
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/analyse",{method:"POST",headers:{"Origin":"https://sembang.example","Content-Type":"application/json"},body:JSON.stringify({ticker:"TEST",yahooSymbol:"TEST",assetType:"equity",currency:"USD",volatilityClass:"auto",quantity:2,spend:null,fee:1})}),{DB:state.db,ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud",LOSERS_AUTO_VOLATILITY:"on"} as Env);
  expect(response.status).toBe(200);
  const body=await response.json() as {volatilityClass:string;volatilityClassShadow:string|null;volatilityClassSource:string;volatilityClassMode:string};
  expect(body.volatilityClass).toBe("high");
  expect(body.volatilityClassShadow).toBe("high");
  expect(body.volatilityClassSource).toBe("auto_atr_pct");
  expect(body.volatilityClassMode).toBe("on");
  expect(state.writes()).toBe(0);
 });
 it("automatically replaces the guessed PCHEM.KL symbol with the resolved Bursa code",async()=>{
  const state=database();
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/analyse",{method:"POST",headers:{"Origin":"https://sembang.example","Content-Type":"application/json"},body:JSON.stringify({ticker:"PCHEM",assetType:"equity",currency:"MYR",volatilityClass:"normal",quantity:2,spend:null,fee:1})}),{DB:state.db,ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud"} as Env);
  expect(response.status).toBe(200);
  expect(resolveBursaYahooSymbol).toHaveBeenCalledWith("PCHEM","PCHEM",undefined);
  expect(getYahooDailyData).toHaveBeenCalledWith("5183.KL",undefined);
  expect(await response.json()).toMatchObject({ticker:"PCHEM",yahooSymbol:"5183.KL"});
  expect(state.writes()).toBe(0);
 });
 it("rejects a request without exactly one sizing method",async()=>{
  const state=database();
  const response=await worker.fetch(new Request("https://sembang.example/api/opportunities/analyse",{method:"POST",headers:{"Origin":"https://sembang.example","Content-Type":"application/json"},body:JSON.stringify({ticker:"TEST",yahooSymbol:"TEST",assetType:"equity",currency:"USD",volatilityClass:"normal",quantity:1,spend:100,fee:0})}),{DB:state.db,ACCESS_TEAM_DOMAIN:"team.example",ACCESS_AUD:"aud"} as Env);
  expect(response.status).toBe(400);
  expect(state.writes()).toBe(0);
 });
});
