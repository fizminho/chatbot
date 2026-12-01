import { describe, expect, it } from "vitest";
import { adviseAccumulation, type AccumulationInput } from "../src/calc/accumulation";
const base: AccumulationInput = { freshness:"fresh",assetType:"equity",currentPrice:100,stopLoss:90,takeProfit1:120,rewardRisk1:2,signal:"Positive",rsi14:55,managementStatus:"monitor",cashAfter:500,projectedWeightPct:12,projectedQuantity:15,projectedAverageCost:95,fee:1 };
describe("existing holding accumulation advisor",()=>{
 it("allows consideration only when setup and portfolio fit are acceptable",()=>expect(adviseAccumulation(base).verdict).toBe("add_more"));
 it("never recommends averaging down after a breached stop",()=>expect(adviseAccumulation({...base,currentPrice:89,managementStatus:"stop_breached"}).verdict).toBe("reduce_risk"));
 it("waits on negative signal, overbought RSI, or weak reward/risk",()=>{
  expect(adviseAccumulation({...base,signal:"Negative"}).verdict).toBe("wait");
  expect(adviseAccumulation({...base,rsi14:72}).verdict).toBe("wait");
  expect(adviseAccumulation({...base,rewardRisk1:0.8}).verdict).toBe("wait");
 });
 it("holds when cash or concentration limits are breached",()=>{
  expect(adviseAccumulation({...base,cashAfter:-1}).verdict).toBe("hold");
  expect(adviseAccumulation({...base,projectedWeightPct:26}).verdict).toBe("hold");
 });
 it("withholds equity advice for stale data and MMFs",()=>{
  expect(adviseAccumulation({...base,freshness:"stale"}).verdict).toBe("insufficient_data");
  expect(adviseAccumulation({...base,assetType:"mmf"}).verdict).toBe("insufficient_data");
 });
 it("reports hypothetical total-position stop exposure",()=>expect(adviseAccumulation(base).projectedStopRisk).toBe(151));
});
