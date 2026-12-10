import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const read=p=>readFileSync(new URL(p,import.meta.url),"utf8");
describe("Daily Losers shared-budget basket planner",()=>{
 const ui=read("../frontend/src/opportunities/Opportunities.tsx");
 const api=read("../frontend/src/api/research.ts");
 it("selects only V2 confirmed stabilisation candidates",()=>{
  expect(ui).toContain('c.losersV2?.plan?.losersVerdict==="candidate_stabilising"');
  expect(ui).toContain("Select up to 20 qualified");
  expect(ui).toContain("No qualified V2 candidates");
 });
 it("submits one shared budget and selected names to the Worker planner",()=>{
  expect(ui).toContain("planLoserBasket({totalBudget:budget,budgetCurrency:basketCurrency,maxNames,perNameCapPct,tickers:selected})");
  expect(ui).toContain("runLoserResearchBatch(m,2)");
  expect(api).toContain("/api/opportunities/losers/plan");
 });
 it("caps basket selection to the Worker request limit",()=>{
  expect(ui).toContain("Select no more than 20 candidates per basket plan.");
  expect(ui).toContain(".slice(0,20)");
 });
 it("renders server-returned allocations and exclusions without client-side sizing",()=>{
  expect(ui).toContain("basketResult.plan.allocations.map");
  expect(ui).toContain("basketResult.plan.excluded.map");
  expect(ui).toContain("projectedWeightPct");
  expect(ui).toContain("aggregateStopExposureMyr");
  expect(ui).toContain("excludedForMissingEvidence");
  expect(ui).toContain("Per-name cap (% basket budget)");
  expect(ui).toContain("No holding, cash movement or order is created.");
 });
});

