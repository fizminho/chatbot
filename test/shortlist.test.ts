import {describe,expect,it,vi} from "vitest";
import {selectTradedValueShortlist} from "../src/ai/shortlist";
import type {MarketLoser} from "../src/data/movers";
const candidates:MarketLoser[]=Array.from({length:12},(_,i)=>({ticker:"T"+i,yahooSymbol:"T"+i,name:"Company "+i,price:10+i,changePercent:-1-i,volume:100-i,tradedValue:(10+i)*100,market:"US"}));
describe("AI traded-value shortlist",()=>{
 it("accepts only unique tickers from the supplied candidate pool",async()=>{
  const fetcher=vi.fn(async()=>new Response(JSON.stringify({output_text:JSON.stringify({tickers:["T4","FAKE","T2","T4"]})}),{status:200}));
  const result=await selectTradedValueShortlist(candidates,"US",{geminiApiKey:"test"},fetcher as typeof fetch);
  expect(result.provider).toBe("gemini");expect(result.tickers).toEqual(["T4","T2"]);expect(fetcher).toHaveBeenCalledOnce();
 });
 it("uses ILMU Nano after Gemini is unavailable",async()=>{
  const fetcher=vi.fn(async(input:RequestInfo|URL)=>String(input).includes("generativelanguage")?new Response("",{status:503}):new Response(JSON.stringify({choices:[{message:{content:'{"tickers":["T3","T1"]}'}}]}),{status:200}));
  const result=await selectTradedValueShortlist(candidates,"MY",{geminiApiKey:"test",ilmuApiKey:"test"},fetcher as typeof fetch);
  expect(result.provider).toBe("ilmu");expect(result.model).toBe("ilmu-nemo-nano");expect(result.tickers).toEqual(["T3","T1"]);
 });
 it("returns up to 20 candidates when the supplied pool is larger",async()=>{ const pool:MarketLoser[]=Array.from({length:25},(_,i)=>({...candidates[i%candidates.length],ticker:"L"+i,tradedValue:1000-i})); const result=await selectTradedValueShortlist(pool,"US"); expect(result.tickers).toHaveLength(20); expect(result.tickers[0]).toBe("L0"); });
 it("uses deterministic traded-value ranking if both AI providers are unavailable",async()=>{
  const result=await selectTradedValueShortlist(candidates,"US");
  expect(result.provider).toBeUndefined();expect(result.tickers[0]).toBe("T11");
 });
 it("rejects non-decliners and incomplete traded-value evidence",async()=>{
  const result=await selectTradedValueShortlist([{...candidates[0],changePercent:1},{...candidates[1],tradedValue:null}],"US");
  expect(result.tickers).toEqual([]);
 });
});
