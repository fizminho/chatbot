import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const read=(p:string)=>readFileSync(new URL(p,import.meta.url),"utf8");
describe("React analyser and opportunities migration",()=>{
 const analyser=read("../frontend/src/analyser/Analyser.tsx"),opportunities=read("../frontend/src/opportunities/Opportunities.tsx"),api=read("../frontend/src/api/research.ts"),app=read("../frontend/src/App.tsx"),docs=read("../docs/WORKSTREAM_B_ANALYSER_OPPORTUNITIES.md");
 it("uses existing per-position chart, news and saved AI endpoints",()=>{
  expect(api).toContain("/api/positions/");
  expect(api).toContain("/api/news?");
  expect(api).toContain("/analyses");
  expect(api).toContain("/analyse");
  expect(analyser).toContain("Refresh AI analysis");
 });
 it("keeps US and Bursa lists separate and delegates opportunity calculations to Worker",()=>{
  expect(api).toContain("/api/opportunities/losers?market=");
  expect(api).toContain("/api/opportunities/analyse");
  expect(opportunities).toContain('loadLosers("US","0"');
  expect(opportunities).toContain('loadLosers("MY","0"');
  expect(opportunities).toContain("combined USD + MYR buying power");
  expect(app).toContain("<Dashboard />");
  expect(app).toContain("<Analyser />");
  expect(app).toContain("<Opportunities />");
  expect(docs).toContain("No Worker routes");
 });
 it("does not introduce portfolio mutation calls from research screens",()=>{
  expect(opportunities).not.toContain("/api/positions/");
  expect(opportunities).toContain("No holding, cash movement or order is created.");
 });
});
