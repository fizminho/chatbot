import { describe, expect, it } from "vitest";
import { compareMonitoringSnapshots, type MonitoringSnapshot } from "../src/calc/monitoring-history";

const previous: MonitoringSnapshot = {
  asOfDate: "2026-11-30", closePrice: 354.535, status: "protect_gains",
  stopLoss: 323.32, takeProfit1: 360.83, takeProfit2: 432.58,
  gainLockFloor: 277.31, atr14: 8.03, rsi14: 55.75, signal: "Positive",
};

describe("daily monitoring history comparisons", () => {
  it("detects status transition, price change and tightened stop", () => {
    const result = compareMonitoringSnapshots(previous, {
      ...previous, asOfDate: "2026-12-01", closePrice: 360,
      status: "tp1_reached", stopLoss: 330, takeProfit1: 365, takeProfit2: 440,
    });
    expect(result.statusChange).toBe("protect_gains → tp1_reached");
    expect(result.closeChangePct).toBeCloseTo((360 / 354.535 - 1) * 100);
    expect(result.stopChange).toBe("tightened");
    expect(result.tp1Change).toBe("raised");
    expect(result.tp2Change).toBe("raised");
  });

  it("detects a loosened stop and lower targets", () => {
    const result = compareMonitoringSnapshots(previous, {
      ...previous, stopLoss: 320, takeProfit1: 355, takeProfit2: 420,
    });
    expect(result.stopChange).toBe("loosened");
    expect(result.tp1Change).toBe("lowered");
    expect(result.tp2Change).toBe("lowered");
  });

  it("returns no comparison for the first snapshot", () => {
    expect(compareMonitoringSnapshots(null, previous)).toEqual({
      statusChange: null, closeChangePct: null, stopChange: null, tp1Change: null, tp2Change: null,
    });
  });

  it("handles missing price and levels without inventing changes", () => {
    const result = compareMonitoringSnapshots({ ...previous, closePrice: null, stopLoss: null }, {
      ...previous, closePrice: 10, stopLoss: 12,
    });
    expect(result.closeChangePct).toBeNull();
    expect(result.stopChange).toBeNull();
  });
});
