import { describe, expect, it } from "vitest";
import { bootstrapMeanLowerBound, decisionFlipsPer20Bars, maximumDrawdownPct, summarizeTrades } from "../src/calc/backtest-metrics";

describe("offline backtest metrics", () => {
  it("summarises net R and deterministic bootstrap bounds", () => {
    const trades = [
      { netR: 1, netPnl: 100, entryDate: "2026-01-01", exitDate: "2026-01-05", exitReason: "tp1" },
      { netR: -0.5, netPnl: -50, entryDate: "2026-01-06", exitDate: "2026-01-08", exitReason: "stop" },
      { netR: 0.5, netPnl: 50, entryDate: "2026-01-09", exitDate: "2026-01-12", exitReason: "exit_review" },
      { netR: -0.25, netPnl: -25, entryDate: "2026-01-13", exitDate: "2026-01-14", exitReason: "stop" },
    ];
    const result = summarizeTrades(trades);
    expect(result.count).toBe(4);
    expect(result.wins).toBe(2);
    expect(result.losses).toBe(2);
    expect(result.expectancyR).toBe(0.1875);
    expect(result.bootstrapLower90R).toBe(bootstrapMeanLowerBound([1, -0.5, 0.5, -0.25]));
  });
  it("does not turn an empty sample into zero expectancy", () => {
    expect(summarizeTrades([]).expectancyR).toBeNull();
    expect(summarizeTrades([]).bootstrapLower90R).toBeNull();
  });
  it("calculates drawdown and normalised flip rate", () => {
    expect(maximumDrawdownPct([100, 110, 99, 105])).toBeCloseTo(-10);
    expect(decisionFlipsPer20Bars(["HOLD", "HOLD", "WAIT", "HOLD"])).toBeCloseTo(40 / 3);
    expect(decisionFlipsPer20Bars(["HOLD"])).toBeNull();
  });
});
