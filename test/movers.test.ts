import { describe, expect, it, vi } from "vitest";
import { getDailyLosers,calculateLiquidityMetrics,normalizeBursaTradingStatus,hasPositiveTodayVolume } from "../src/data/movers";

describe("daily losers providers",()=>{
 it("requires positive current-session volume and treats missing volume as unknown",()=>{expect(hasPositiveTodayVolume(1)).toBe(true);expect(hasPositiveTodayVolume(0)).toBe(false);expect(hasPositiveTodayVolume(null)).toBe(false);expect(hasPositiveTodayVolume(undefined)).toBe(false);expect(hasPositiveTodayVolume(Number.NaN)).toBe(false);expect(hasPositiveTodayVolume(-1)).toBe(false);});

 it("normalizes explicit Bursa suspension and halt flags, with a clearly labelled volume fallback",()=>{
  expect(normalizeBursaTradingStatus({is_suspended:true},100)).toBe("suspended");
  expect(normalizeBursaTradingStatus({trading_status:"Suspended"},100)).toBe("suspended");
  expect(normalizeBursaTradingStatus({is_halted:true},100)).toBe("halted");
  expect(normalizeBursaTradingStatus({trading_status:"Circuit Breaker Halt"},100)).toBe("halted");
  expect(normalizeBursaTradingStatus({trading_status:"Active"},100)).toBe("active");
  expect(normalizeBursaTradingStatus({},100)).toBe("active_by_recent_volume");
  expect(normalizeBursaTradingStatus({},0)).toBe("unknown");
 });
 it("requires sustained Bursa liquidity across the 20-session sample",()=>{
  const liquid=Array.from({length:20},()=>({close:1,volume:400000}));
  expect(calculateLiquidityMetrics(liquid)).toMatchObject({avgDailyTradedValue20d:400000,tradingSessions20d:20,activeTradingDays20d:20,liquidityStatus:"liquid"});
  const thin=Array.from({length:20},(_,i)=>({close:1,volume:i<14?500000:0}));
  expect(calculateLiquidityMetrics(thin).liquidityStatus).toBe("illiquid");
  expect(calculateLiquidityMetrics(liquid.slice(0,19)).liquidityStatus).toBe("insufficient_data");
 });
 it("normalises the provider-ranked top ten US ordinary shares",async()=>{
  const quotes:Record<string,unknown>[]=Array.from({length:12},(_,i)=>({symbol:"STK"+String.fromCharCode(65+i),quoteType:"EQUITY",regularMarketPrice:20+i,regularMarketChangePercent:-1-i,regularMarketVolume:1000+i,regularMarketTime:i===0?Math.floor(Date.parse("2026-12-04T14:00:00Z")/1000):null,shortName:"Company "+i}));
  quotes.splice(1,0,{symbol:"ABC-WS",quoteType:"EQUITY",regularMarketPrice:1,regularMarketChangePercent:-20},{symbol:"BRK.B",quoteType:"EQUITY",regularMarketPrice:500,regularMarketChangePercent:-2,regularMarketVolume:100},{symbol:"BF-B",quoteType:"EQUITY",regularMarketPrice:60,regularMarketChangePercent:-3,regularMarketVolume:100});
  const fetcher=vi.fn(async(_input:RequestInfo|URL)=>new Response(JSON.stringify({finance:{result:[{quotes}]}}),{status:200,headers:{"Content-Type":"application/json"}}));
  const result=await getDailyLosers("US",undefined,fetcher as typeof fetch);
  expect(result.candidates).toHaveLength(14);
  expect(result.candidates[0]).toMatchObject({ticker:"STKA",yahooSymbol:"STKA",market:"US",changePercent:-1});
  expect(result.candidates.some(item=>item.ticker==="BRK.B")).toBe(true);
  expect(result.candidates.some(item=>item.ticker==="BF-B")).toBe(true);
  expect(result.candidates.some(item=>item.ticker==="ABC-WS")).toBe(false);
  expect(result.candidates[0].tradedValue).toBe(20000);
  expect(result.candidates[0].providerAsOf).toBe("2026-12-04T14:00:00.000Z");
  expect(result.candidates[1].providerAsOf).toBeNull();
  expect(result.asOf).toBe("2026-12-04T14:00:00.000Z");
  expect(fetcher).toHaveBeenCalledOnce();
 });
 it("loads only negative Bursa ordinary shares from Oanor ranked losers",async()=>{
  const fetcher=vi.fn(async(_input:RequestInfo|URL)=>new Response(JSON.stringify({success:true,data:{results:[
   {ticker:"0480",company:"Example Berhad",price:0.5,change_percent:-3.2,volume:10000},
   {ticker:"MAYBANK",company:"Maybank",price:10,change_percent:-1.2,volume:5000},
   {ticker:"SUSP",company:"Suspended Berhad",price:0.5,change_percent:-4,volume:1000,is_suspended:true},
   {ticker:"BAD-WARRANT",company:"Invalid symbol",price:0.1,change_percent:-8,volume:1000},
   {ticker:"TENAGA",company:"Tenaga",price:14,change_percent:1.1,volume:9000}
  ]},meta:{timestamp:"2026-12-03T08:00:00Z"}}),{status:200,headers:{"Content-Type":"application/json"}}));
  const result=await getDailyLosers("MY","secret",fetcher as typeof fetch);
  expect(result.candidates.map(item=>item.ticker)).toEqual(["0480","MAYBANK","SUSP"]);
  expect(result.candidates[0].yahooSymbol).toBe("0480.KL");
  expect(result.candidates[0].providerAsOf).toBe("2026-12-03T08:00:00Z");
  expect(result.candidates[0].tradingStatus).toBe("active_by_recent_volume");
  expect(result.candidates[2].tradingStatus).toBe("suspended");
  expect(result.asOf).toBe("2026-12-03T08:00:00Z");
  expect(String(fetcher.mock.calls[0][0])).toContain("by=losers&limit=100");
 });
 it("fails clearly when the Bursa provider key is not configured",async()=>{
  await expect(getDailyLosers("MY",undefined,vi.fn() as typeof fetch)).rejects.toThrow(/OANOR_API_KEY/);
 });
 it("rejects provider HTTP failures",async()=>{
  await expect(getDailyLosers("US",undefined,vi.fn(async()=>new Response("",{status:503})) as typeof fetch)).rejects.toThrow(/HTTP 503/);
 });
});
