import {describe,it,expect,vi} from "vitest";
import worker from "../src/index";
import {getDailyLosers} from "../src/data/movers";
import {getYahooDailyData} from "../src/data/yahoo";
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

const source=(price:number)=>({
 market:"MY" as const,source:"Oanor Bursa Malaysia Screener",fetchedAt:new Date().toISOString(),asOf:"2026-12-04T08:00:00Z",
 candidates:[{ticker:"TEST",yahooSymbol:"TEST.KL",name:"Test Berhad",price,changePercent:-5,volume:500000,tradedValue:price*500000,market:"MY" as const}]
});


const usSource=(candidates:Array<{ticker:string;price:number;volume:number;tradedValue:number}>)=>({
 market:"US" as const,source:"Yahoo Finance Day Losers",fetchedAt:new Date().toISOString(),asOf:null,
 candidates:candidates.map(candidate=>({...candidate,yahooSymbol:candidate.ticker,name:candidate.ticker,changePercent:-5,market:"US" as const}))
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
});
