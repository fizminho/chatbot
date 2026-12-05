import {describe,it,expect} from "vitest";
import {classifyLoserBaselineRejection,summariseLoserBaselineRejections} from "../src/calc/losers/queue-diagnostics";

describe("Daily Losers baseline rejection diagnostics",()=>{
 it("classifies known deterministic rejection reasons",()=>{
  expect(classifyLoserBaselineRejection("Bursa Yahoo symbol could not be resolved.",1)).toBe("symbol_resolution_failed");
  expect(classifyLoserBaselineRejection("Original-session liquidity or trading-status filters did not pass.",1)).toBe("original_session_hard_filter_failed");
  expect(classifyLoserBaselineRejection("Yahoo history does not contain the original provider session yet.",5)).toBe("original_session_candle_missing");
  expect(classifyLoserBaselineRejection("Benchmark history is not aligned to the original provider session yet.",5)).toBe("benchmark_session_misaligned");
 });
 it("classifies fetch failures without exposing provider error text",()=>{
  expect(classifyLoserBaselineRejection("Yahoo HTTP 429: private response details",5)).toBe("yahoo_history_fetch_failed");
 });
 it("aggregates only market and safe reason codes, never ticker or raw errors",()=>{
  const result=summariseLoserBaselineRejections([
   {market:"US",attempts:5,last_error:"Yahoo HTTP 429: private response details"},
   {market:"US",attempts:1,last_error:"Original-session liquidity or trading-status filters did not pass."},
   {market:"MY",attempts:1,last_error:"Bursa Yahoo symbol could not be resolved."},
  ]);
  expect(result.total).toBe(3);
  expect(result.byMarket).toEqual([
   {market:"US",reasons:[
    {reason:"original_session_hard_filter_failed",count:1},
    {reason:"yahoo_history_fetch_failed",count:1},
   ]},
   {market:"MY",reasons:[{reason:"symbol_resolution_failed",count:1}]},
  ]);
  expect(JSON.stringify(result)).not.toContain("private response");
 });
});
