import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const read = p => readFileSync(new URL(p, import.meta.url), "utf8");
describe("position history and saved research parity", () => {
  const workspace = read("../frontend/src/positions/PositionDetailWorkspace.tsx");
  const api = read("../frontend/src/api/research.ts");
  const activity = read("../frontend/src/api/activity.ts");
  it("loads per-position ledger history using the existing activity endpoint", () => {
    expect(workspace).toContain("loadActivity(ticker, controller.signal)");
    expect(workspace).toContain("history.data.transactions.map");
    expect(activity).toContain('params.set("ticker", ticker)');
  });
  it("loads saved holding analyses and position news through existing endpoints", () => {
    expect(workspace).toContain("loadHoldingAnalyses(ticker, controller.signal)");
    expect(workspace).toContain("loadPositionNews(ticker, false, controller.signal)");
    expect(workspace).toContain("createHoldingAnalysis(ticker)");
    expect(api).toContain("/analyses");
    expect(api).toContain("/analyse");
  });
  it("requires HTTPS for external publisher links and keeps AI review separate from deterministic decisions", () => {
    expect(workspace).toContain('url.protocol === "https:"');
    expect(workspace).toContain('rel="noopener noreferrer"');
    expect(workspace).toContain("AI commentary does not change deterministic levels or decisions.");
  });
});
