import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");

describe("position detail evidence workspace", () => {
  const workspace = read("../frontend/src/positions/PositionDetailWorkspace.tsx");
  const api = read("../frontend/src/api/research.ts");
  const styles = read("../frontend/src/positions/position-detail.css");

  it("loads position chart data through the existing Worker-backed API", () => {
    expect(api).toContain('"/api/positions/" + encodeURIComponent(ticker) + "/chart"');
    expect(workspace).toContain("loadPositionChart(ticker, controller.signal)");
    expect(workspace).toContain("chart.levels.stopLoss");
    expect(workspace).toContain("chart.levels.takeProfit1");
  });

  it("restores chart range controls and selected candle details", () => {
    for (const range of ['"1M"', '"3M"', '"6M"', '"1Y"', '"ALL"']) {
      expect(workspace).toContain(range);
    }
    expect(workspace).toContain("setSelectedIndex(index)");
    expect(workspace).toContain("selectedCandle.high");
    expect(workspace).toContain("selectedCandle.low");
    expect(workspace).toContain("selectedCandle.close");
    expect(workspace).toContain('aria-live="polite"');
  });

  it("does not fabricate equity chart data for money-market funds", () => {
    expect(workspace).toContain('state.position.assetType === "mmf"');
    expect(workspace).toContain('position.assetType === "mmf" ? <Card><EmptyState title="Chart not applicable"');
    expect(workspace).toContain("Technical indicators not applicable");
  });

  it("presents server-supplied management and indicator evidence accessibly", () => {
    expect(workspace).toContain("position.management.reasons.join");
    expect(workspace).toContain("chart.indicators.rsi14");
    expect(workspace).toContain("chart.indicators.atr14");
    expect(styles).toContain(".position-price-chart");
    expect(styles).toContain("@media(max-width:760px)");
  });
});

describe("position chart decision context", () => {
  const workspace = read("../frontend/src/positions/PositionDetailWorkspace.tsx");
  const styles = read("../frontend/src/positions/position-detail.css");

  it("distinguishes holding management status from market-data freshness", () => {
    expect(workspace).toContain("position.management.title");
    expect(workspace).toContain("Data {position.freshness.status}");
    expect(workspace).toContain("position.management.actionLabel");
    expect(workspace).toContain("position.management.reasons.map");
  });

  it("labels current price, average cost, stop, trailing stop and both targets on the chart", () => {
    for (const label of ["Latest close", "Average cost", "Stop loss", "Trailing stop", "TP1", "TP2"]) {
      expect(workspace).toContain(label);
    }
    expect(workspace).toContain("chart.levels.takeProfit2");
    expect(workspace).toContain("position.trailing?.effectiveStop");
    expect(styles).toContain(".position-chart-decision");
  });

  it("explains that recommendations are read-only and do not place orders", () => {
    expect(workspace).toContain("no order is placed automatically");
  });
});
