import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const read=p=>readFileSync(new URL(p,import.meta.url),"utf8");
describe("P3 workspace parity",()=>{
 const activity=read("../frontend/src/activity/ActivityWorkspace.tsx");
 const performance=read("../frontend/src/performance/PerformanceWorkspace.tsx");
 const chat=read("../frontend/src/chat/ChatWorkspace.tsx");
 const data=read("../frontend/src/data/PortfolioDataWorkspace.tsx");
 it("restores activity search, side/currency filters and reset while retaining cursor pagination",()=>{
  expect(activity).toContain("activity-filter-bar");
  expect(activity).toContain("setSide");
  expect(activity).toContain("setCurrency");
  expect(activity).toContain("setSearch");
  expect(activity).toContain("Load older transactions");
 });
 it("restores portfolio history range charts and snapshot detail",()=>{
  for(const range of ['"1M"','"3M"','"6M"','"1Y"','"ALL"'])expect(performance).toContain(range);
  expect(performance).toContain("performance-history-chart");
  expect(performance).toContain("points.slice(-20).reverse()");
  expect(performance).toContain("sampleMinimum");
 });
 it("supports copying the full chat conversation and preserves existing focused prompts",()=>{
  expect(chat).toContain("copyConversation");
  expect(chat).toContain("Copy conversation");
  expect(chat).toContain("PROMPTS");
 });
 it("requires explicit confirmation for CSV draft import and destructive restore",()=>{
  expect(data).toContain("Import \" + positions.length");
  expect(data).toContain("window.confirm(\"This replaces the current portfolio financial records");
  expect(data).toContain("restorePreviewData.confirmation");
 });
});
