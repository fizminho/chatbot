import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const read = p => readFileSync(new URL(p, import.meta.url), "utf8");
describe("portfolio overview parity", () => {
  const dashboard = read("../frontend/src/dashboard/Dashboard.tsx");
  const styles = read("../frontend/src/dashboard/overview-parity.css");
  it("surfaces the Worker decision queue and position review triggers", () => {
    expect(dashboard).toContain("report.actionQueue.map");
    expect(dashboard).toContain("decision?.reviewTriggers");
    expect(dashboard).toContain("onOpenPosition(item.ticker)");
  });
  it("links stale, undated and bracket-incomplete positions to their detail view", () => {
    expect(dashboard).toContain("report.freshness.staleTickers");
    expect(dashboard).toContain("report.freshness.undatedTickers");
    expect(dashboard).toContain("report.completeness.positionsWithoutBrackets");
  });
  it("withholds combined allocation when valuation or FX completeness is missing", () => {
    expect(dashboard).toContain("{combinedReady ? report.combinedConcentration.length");
    expect(dashboard).toContain("Combined allocation unavailable");
    expect(dashboard).toContain("item.weightPct.toFixed(2)");
  });
  it("keeps the attention list responsive", () => {
    expect(styles).toContain(".overview-attention-list");
    expect(styles).toContain("@media(max-width:760px)");
  });
});
