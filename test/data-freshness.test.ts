import {describe,expect,it} from "vitest";
import {evaluateDataFreshness} from "../src/calc/data-freshness";

describe("provider-to-Yahoo session freshness",()=>{
 it("passes matching market sessions",()=>{
  expect(evaluateDataFreshness("2026-12-04T12:00:00Z","2026-12-04","America/New_York").sessionSkew).toBe(0);
  expect(evaluateDataFreshness("2026-12-04T12:00:00Z","2026-12-04","America/New_York").status).toBe("pass");
 });
 it("still blocks a provider session date mismatch across a weekend",()=>{
  const result=evaluateDataFreshness("2026-12-07","2026-12-04","America/New_York");
  expect(result.sessionSkew).toBe(1);
  expect(result.status).toBe("stale");
 });
 it("blocks data more than two weekday sessions apart",()=>{
  const result=evaluateDataFreshness("2026-12-10","2026-12-04","America/New_York");
  expect(result.sessionSkew).toBe(4);
  expect(result.status).toBe("stale");
 });
 it("blocks even a weekend date mismatch when weekday distance is zero",()=>{
  const result=evaluateDataFreshness("2026-12-05","2026-12-04","UTC");
  expect(result.sessionSkew).toBe(0);
  expect(result.status).toBe("stale");
 });
 it("converts timestamps into the requested exchange timezone",()=>{
  const result=evaluateDataFreshness("2026-12-04T18:00:00Z","2026-12-05","Asia/Kuala_Lumpur");
  expect(result.providerSessionDate).toBe("2026-12-05");
  expect(result.status).toBe("pass");
 });
 it("fails closed when either timestamp is missing or invalid",()=>{
  expect(evaluateDataFreshness(null,"2026-12-04","UTC").status).toBe("unavailable");
  expect(evaluateDataFreshness("not-a-date","2026-12-04","UTC").status).toBe("unavailable");
  expect(evaluateDataFreshness("2026-12-04",null,"UTC").status).toBe("unavailable");
 });
});
