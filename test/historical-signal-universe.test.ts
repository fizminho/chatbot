import { describe, expect, it } from "vitest";
import { aggregateHistoricalSignalResearch } from "../src/calc/historical-signal-universe";
import type { HistoricalSignalResearch, ResearchHorizon } from "../src/calc/historical-signal-research";

function fixture(sampleCount: number, forwardTotal: number): HistoricalSignalResearch {
  const horizons = ([5, 20, 60] as ResearchHorizon[]).map(horizonDays => ({
    horizonDays,
    sampleCount,
    status: sampleCount >= 30 ? "ready" as const : "below_minimum" as const,
    averageForwardReturnPct: sampleCount >= 30 ? forwardTotal / sampleCount : null,
    averageMaePct: sampleCount >= 30 ? -2 : null,
    averageMfePct: sampleCount >= 30 ? 3 : null,
    totalForwardReturnPct: forwardTotal,
    totalMaePct: -sampleCount * 2,
    totalMfePct: sampleCount * 3,
  }));
  return {
    status: "available",
    fromDate: "2025-12-01",
    toDate: "2026-08-31",
    snapshotsEvaluated: sampleCount,
    legacySignalSnapshots: sampleCount,
    v2ScoreSnapshots: sampleCount,
    minimumSampleCount: 30,
    samplingIntervalSessions: 5,
    snapshots: [],
    groups: [{ basis: "legacy_technical_signal", bucket: "Positive", horizons }],
    notes: [],
  };
}

describe("multi-ticker historical research aggregation", () => {
  it("pools raw sums across tickers before applying the 30-sample threshold", () => {
    const result = aggregateHistoricalSignalResearch({
      fromDate: "2025-12-01",
      toDate: "2026-08-31",
      tickers: [
        { ticker: "AAA", yahooSymbol: "AAA", source: "cache", historyFrom: "2025-12-01", historyTo: "2026-12-01", research: fixture(15, 15) },
        { ticker: "BBB", yahooSymbol: "BBB", source: "yahoo", historyFrom: "2025-12-01", historyTo: "2026-12-01", research: fixture(15, 45) },
      ],
      failed: [],
    });
    const pooled = result.groups[0].horizons[0];
    expect(pooled.sampleCount).toBe(30);
    expect(pooled.status).toBe("ready");
    expect(pooled.averageForwardReturnPct).toBe(2);
    expect(pooled.averageMaePct).toBe(-2);
    expect(pooled.averageMfePct).toBe(3);
    expect(result.successfulTickerCount).toBe(2);
    expect(result.totalSnapshotsEvaluated).toBe(30);
  });

  it("keeps failed tickers visible without counting them as successful", () => {
    const result = aggregateHistoricalSignalResearch({
      fromDate: "2025-12-01",
      toDate: "2026-08-31",
      tickers: [{ ticker: "AAA", yahooSymbol: "AAA", source: "cache", historyFrom: "2025-12-01", historyTo: "2026-12-01", research: fixture(15, 15) }],
      failed: [{ ticker: "BAD", yahooSymbol: "BAD", error: "Unavailable" }],
    });
    expect(result.status).toBe("partial");
    expect(result.successfulTickerCount).toBe(1);
    expect(result.failedTickerCount).toBe(1);
    expect(result.tickers[1].status).toBe("unavailable");
    expect(result.tickers[1].source).toBeNull();
  });
});
