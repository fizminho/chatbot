import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const read=p=>readFileSync(new URL(p,import.meta.url),"utf8");
describe("Daily Losers queue and evaluation parity",()=>{
 const ui=read("../frontend/src/opportunities/Opportunities.tsx");
 const api=read("../frontend/src/api/research.ts");
 it("shows independent US and Bursa queue progress and heartbeat",()=>{
  expect(ui).toContain("queueStatus.markets?.[m]");
  expect(ui).toContain("queueStatus.heartbeat?.completedAt");
  expect(ui).toContain("q?.ready");
  expect(ui).toContain("q?.deferred");
  expect(api).toContain("/api/opportunities/losers/queue-status");
 });
 it("loads live outcome evaluation and shows sample-size-aware results",()=>{
  expect(api).toContain("/api/opportunities/losers/evaluation");
  expect(ui).toContain("evaluation.minimumSample");
  expect(ui).toContain('bucket.status==="ready"');
  expect(ui).toContain("Insufficient sample");
 });
 it("labels saved watch states without claiming a persistent watchlist",()=>{
  expect(ui).toContain('["watch_trigger_pending","watch_only"]');
  expect(ui).toContain("not a separate order list or a claim of a persistent user watchlist");
 });
});
