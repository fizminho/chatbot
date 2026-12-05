import { describe, expect, it } from "vitest";
import { calculateHistoricalSignalResearch } from "../src/calc/historical-signal-research";
import type { Candle } from "../src/calc/indicators";

function candles(count: number): Array<Candle & { date: string }> {
  const rows: Array<Candle & { date: string }> = [];
  let close = 20;
  const start = Date.parse("2025-01-01T00:00:00Z");
  for (let index = 0; index < count; index++) {
    close *= index % 3 === 0 ? 1.004 : index % 3 === 1 ? 0.999 : 1.002;
    const date = new Date(start + index * 86400000).toISOString().slice(0, 10);
    rows.push({ date, open: close * 0.998, high: close * 1.012, low: close * 0.988, close, volume: 100000 + index * 10 });
  }
  return rows;
}

describe("historical signal research", () => {
  it("uses only the as-of prefix for signals and later candles for outcomes", () => {
    const rows = candles(240);
    const from = rows[150].date, to = rows[170].date;
    const baseline = calculateHistoricalSignalResearch(rows, from, to);
    const changedFuture = rows.map(row => ({ ...row }));
    for (let index = 171; index < changedFuture.length; index++) {
      changedFuture[index].close *= 1.5;
      changedFuture[index].high *= 1.5;
      changedFuture[index].low *= 1.5;
    }
    const changed = calculateHistoricalSignalResearch(changedFuture, from, to);
    expect(changed.snapshots.map(row => [row.asOfDate, row.legacyTechnicalSignal, row.v2ResearchScore]))
      .toEqual(baseline.snapshots.map(row => [row.asOfDate, row.legacyTechnicalSignal, row.v2ResearchScore]));
    expect(changed.notes).toContain("Every score uses only candles dated on or before its as-of date. Forward outcomes use candles strictly after that date.");
  });

  it("withholds averages until the 30-observation minimum", () => {
    const rows = candles(230);
    const result = calculateHistoricalSignalResearch(rows, rows[150].date, rows[170].date);
    expect(result.minimumSampleCount).toBe(30);
    for (const group of result.groups) {
      for (const horizon of group.horizons) {
        if (horizon.sampleCount < 30) {
          expect(horizon.averageForwardReturnPct).toBeNull();
          expect(horizon.averageMaePct).toBeNull();
          expect(horizon.averageMfePct).toBeNull();
        }
      }
    }
  });

  it("samples every configured number of trading sessions", () => {
    const rows = candles(240);
    const result = calculateHistoricalSignalResearch(rows, rows[150].date, rows[170].date, 5);
    expect(result.samplingIntervalSessions).toBe(5);
    expect(result.snapshots).toHaveLength(5);
  });

  it("rejects invalid sampling intervals", () => {
    const rows = candles(100);
    expect(() => calculateHistoricalSignalResearch(rows, rows[10].date, rows[50].date, 0)).toThrow("Invalid historical research date range.");
  });

  it("rejects invalid date ranges", () => {
    const rows = candles(100);
    expect(() => calculateHistoricalSignalResearch(rows, "2026-02-30", rows[50].date)).toThrow("Invalid historical research date range.");
  });
});
