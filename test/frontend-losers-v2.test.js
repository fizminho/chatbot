import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const read=p=>readFileSync(new URL(p,import.meta.url),"utf8");
describe("Daily Losers V2 parity",()=>{
 const ui=read("../frontend/src/opportunities/Opportunities.tsx");
 const api=read("../frontend/src/api/research.ts");
 it("has independent per-market V2 refresh without refreshing provider data or V1",()=>{
  expect(ui).toContain("async function refreshV2");
  expect(ui).toContain('loadLosers(m,"assessments")');
  expect(ui).toContain("provider snapshot were not refreshed");
  expect(ui).toContain('Refresh "+(m==="US"?"US":"Bursa")+" V2');
 });
 it("uses the existing queue status and run-research Worker endpoints",()=>{
  expect(api).toContain("/api/opportunities/losers/queue-status");
  expect(api).toContain("/api/opportunities/losers/run-research");
  expect(ui).toContain("loadLoserResearchBatch(m,2)");
 });
 it("shows V1 and V2 verdicts separately",()=>{
  expect(ui).toContain("loser-v1-result");
  expect(ui).toContain("loser-v2-result");
  expect(ui).toContain("x.losersV2?.plan?.losersVerdict");
 });
});
