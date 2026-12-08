import {describe,expect,it,vi} from "vitest";
import {selectTradedValueShortlist} from "../src/ai/shortlist";
import type {MarketLoser} from "../src/data/movers";

const candidates:MarketLoser[]=Array.from({length:12},(_,i)=>({
 ticker:"T"+i,yahooSymbol:"T"+i,name:"Company "+i,price:10+i,
 changePercent:-1-i,volume:100-i,tradedValue:(10+i)*100,market:"US"
}));

describe("deterministic full-universe decliner selection",()=>{
 it("sorts eligible decliners by traded value with stable ticker tie-breaking",async()=>{
  const pool=[...candidates,{...candidates[0],ticker:"TIE",tradedValue:candidates[0].tradedValue}];
  const result=await selectTradedValueShortlist(pool,"US");
  expect(result.tickers[0]).toBe("T11");
  expect(result.tickers.slice(-2)).toEqual(["T0","TIE"].sort());
  expect(result.reason).toMatch(/Full eligible decliner universe/);
  expect(result.candidateCount).toBe(13);
  expect(result.eligibleCount).toBe(13);
 });
  it("deduplicates repeated provider rows before ranking",async()=>{
  const pool=[
   ...candidates,
   {...candidates[0],ticker:" t0 ",price:9,volume:100,tradedValue:900},
  ];
  const result=await selectTradedValueShortlist(pool,"US");
  expect(result.tickers.filter(ticker=>ticker==="T0")).toHaveLength(1);
  expect(result.tickers[0]).toBe("T11");
  expect(result.candidateCount).toBe(13);
  expect(result.eligibleCount).toBe(12);
 });
 it("returns every eligible candidate without a top-20 cap",async()=>{
  const pool:MarketLoser[]=Array.from({length:25},(_,i)=>({
   ...candidates[i%candidates.length],ticker:"L"+String(i).padStart(2,"0"),tradedValue:1000-i
  }));
  const result=await selectTradedValueShortlist(pool,"MY");
  expect(result.tickers).toHaveLength(25);
  expect(result.tickers[0]).toBe("L00");
 });
 it("excludes non-decliners and incomplete or invalid traded-value evidence",async()=>{
  const result=await selectTradedValueShortlist([
   {...candidates[0],changePercent:1},
   {...candidates[1],tradedValue:null},
   {...candidates[2],volume:0},
   {...candidates[3],price:0},
   {...candidates[4],tradedValue:Number.NaN},
   {...candidates[5],changePercent:Number.NaN},
  ],"US");
  expect(result.tickers).toEqual([]);
  expect(result.eligibleCount).toBe(0);
 });
 it("does not call Gemini or ILMU even when provider credentials are supplied",async()=>{
  const fetcher=vi.fn();
  const result=await selectTradedValueShortlist(candidates,"MY",{
   geminiApiKey:"test",geminiModel:"test-model",ilmuApiKey:"test"
  },fetcher as typeof fetch);
  expect(result.tickers[0]).toBe("T11");
  expect(fetcher).not.toHaveBeenCalled();
 });
});
