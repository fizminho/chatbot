import { describe, expect, it, vi } from "vitest";
import { resolveBursaYahooSymbol } from "../src/data/yahoo-symbol";

describe("Bursa to Yahoo Finance symbol resolution",()=>{
 it("resolves a company alias to its numeric Bursa code using the company name",async()=>{
  const fetcher=vi.fn(async(input:RequestInfo|URL)=>new Response(JSON.stringify({quotes:[
   {symbol:"7113.KL",quoteType:"EQUITY",shortname:"TOP GLOVE",longname:"Top Glove Corporation Bhd."},
   {symbol:"TOPGLOV.KL",quoteType:"EQUITY",shortname:"Other instrument"}
  ]}),{status:200}));
  const result=await resolveBursaYahooSymbol("TOPGLOV","Top Glove Corporation Berhad",undefined,fetcher as typeof fetch);
  expect(result).toBe("7113.KL");expect(fetcher).toHaveBeenCalledOnce();
 });
 it("resolves numeric Bursa codes without a Yahoo search request",async()=>{
  const fetcher=vi.fn();
  await expect(resolveBursaYahooSymbol("0480","Example Berhad",undefined,fetcher as typeof fetch)).resolves.toBe("0480.KL");
  expect(fetcher).not.toHaveBeenCalled();
 });
 it("rejects unrelated Yahoo matches",async()=>{
  const fetcher=vi.fn(async()=>new Response(JSON.stringify({quotes:[
   {symbol:"1234.KL",quoteType:"EQUITY",shortname:"Unrelated Holdings"}
  ]}),{status:200}));
  await expect(resolveBursaYahooSymbol("TOPGLOV","Top Glove Corporation Berhad",undefined,fetcher as typeof fetch)).resolves.toBeNull();
 });
 it("accepts a single Bursa equity returned for a ticker-only Yahoo search",async()=>{
  const fetcher=vi.fn(async()=>new Response(JSON.stringify({quotes:[
   {symbol:"1295.KL",quoteType:"EQUITY",shortname:"PUBLIC BANK",longname:"Public Bank Berhad"}
  ]}),{status:200}));
  await expect(resolveBursaYahooSymbol("PBBANK","PBBANK",undefined,fetcher as typeof fetch)).resolves.toBe("1295.KL");
 });
 it("uses the known Bursa company name alias when only the ticker is supplied",async()=>{
  const fetcher=vi.fn(async(input:RequestInfo|URL)=>{
   const url=new URL(String(input));
   expect(url.searchParams.get("q")).toBe("PETRONAS Chemicals Group Berhad");
   return new Response(JSON.stringify({quotes:[
    {symbol:"5183.KL",quoteType:"EQUITY",shortname:"PETRONAS CHEMICALS GROUP",longname:"PETRONAS Chemicals Group Berhad"}
   ]}),{status:200});
  });
  await expect(resolveBursaYahooSymbol("PCHEM","PCHEM",undefined,fetcher as typeof fetch)).resolves.toBe("5183.KL");
  expect(fetcher).toHaveBeenCalledOnce();
 });
 it("uses and stores a verified cached symbol",async()=>{
  const store=new Map<string,string>([["market:yahoo:symbol:v1:TOPGLOV","7113.KL"]]);
  const cache={get:vi.fn(async(key:string)=>store.get(key)??null),put:vi.fn(async(key:string,value:string)=>{store.set(key,value)})};
  const fetcher=vi.fn();
  await expect(resolveBursaYahooSymbol("TOPGLOV","Top Glove",cache,fetcher as typeof fetch)).resolves.toBe("7113.KL");
  await expect(resolveBursaYahooSymbol("TOPGLOV","Top Glove",cache,fetcher as typeof fetch)).resolves.toBe("7113.KL");
  expect(fetcher).not.toHaveBeenCalled();expect(cache.put).not.toHaveBeenCalled();
 });
});
