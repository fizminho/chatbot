import {describe,expect,it,vi} from "vitest";
import {selectTradedValueShortlist} from "../src/ai/shortlist";
import type {MarketLoser} from "../src/data/movers";
const candidates:MarketLoser[]=Array.from({length:12},(_,i)=>({ticker:"T"+i,yahooSymbol:"T"+i,name:"Company "+i,price:10,changePercent:-1-i,volume:100-i,tradedValue:(10+i)*100,market:"US"}));
describe("AI traded-value shortlist",()=>{
 it("uses Gemini response only when every ticker belongs to the supplied candidate pool",async()=>{
  const fetcher=vi.fn(async()=>new Response(JSON.stringify({output_text:JSON.stringify({tickers:["T4","FAKE","T2","T4"]})}),{status:200}));
  const {tickers,provider}=await selectTradedValueShortlist(candidates,"US",{geminiApiKey:"test"},fetcher as typeof fetch);
  expect(provider).toBe("gemini");expect(tickers).toEqual(["T4","T2"]);expect(fetcher).toHaveBeenCalledOnce();
 });
 it("falls back to ILMU Nano when Gemini cannot provide a valid selection",async()=>{
  const fetcher=vi.fn(async(input:RequestInfo|URL)=>String(input).includes("generativelanguage")?new Response("",{status:503}):new Response(JSON.stringify({choices:[{message:{content:'{"tickers":["T3","T1"]}'}}]}),{status:200}));
  const result=await selectTradedValueShortlist(candidates,"MY",{geminiApiKey:"test",ilmuApiKey:"test"},fetcher as typeof fetch);
  expect(result.provider).toBe("ilmu");expect(result.model).toBe("ilmu-nemo-nano");expect(result.tickers).toEqual(["T3","T1"]);
 });
 it("uses a deterministic traded-value fallback without an AI key",async()=>{
  const result=await selectTradedValueShortlist(candidates,"US");
  expect(result.provider).toBeUndefined();expect(result.tickers[0]).toBe("T11");
 });
 it("never selects non-decliners or records without traded value",async()=>{
  const result=await selectTradedValueShortlist([{...candidates[0],changePercent:1},{...candidates[1],tradedValue:null}], "US");
  expect(result.tickers).toEqual([]);
 });
});
