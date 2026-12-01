import { describe, expect, it } from "vitest";
import { updateTrailingState, describeTrailingStopSource, type TrailingState } from "../src/calc/trailing";

const previous: TrailingState = {
  ticker: "AAPL", quantity: 10, averageCost: 100, highestClose: 120,
  highWatermarkDate: "2026-11-30", trailingStop: 110, lastClose: 118,
  lastCandleDate: "2026-11-30", atrMultiplier: 2.5, updatedAt: "2026-11-30T23:00:00Z",
};
const run = (overrides: Partial<Parameters<typeof updateTrailingState>[0]> = {}) =>
  updateTrailingState({
    ticker: "AAPL", quantity: 10, averageCost: 100, close: 119, atr14: 3,
    technicalStop: 108, asOf: "2026-12-01", updatedAt: "2026-12-01T23:00:00Z",
    previous, ...overrides,
  });

describe("high-watermark ATR chandelier", () => {
  it("ratchets the stop upward as new closing highs arrive", () => {
    const first = run({ close: 125, atr14: 3 });
    expect(first.state?.highestClose).toBe(125);
    expect(first.effectiveStop).toBe(117.5);
    const second = updateTrailingState({
      ticker: "AAPL", quantity: 10, averageCost: 100, close: 126, atr14: 2,
      technicalStop: 110, asOf: "2026-12-02", updatedAt: "2026-12-02T23:00:00Z",
      previous: first.state,
    });
    expect(second.effectiveStop).toBe(121);
    expect(second.effectiveStop).toBeGreaterThan(first.effectiveStop!);
  });

  it("never loosens after a price decline or volatility expansion", () => {
    const result = run({ close: 115, atr14: 8, technicalStop: 105 });
    expect(result.state?.highestClose).toBe(120);
    expect(result.effectiveStop).toBe(110);
  });

  it("retains the previous stop if ATR or new market candles are missing", () => {
    const result = run({ atr14: null, technicalStop: null });
    expect(result.state?.highestClose).toBe(120);
    expect(result.effectiveStop).toBe(110);
    expect(result.candidateChandelier).toBeNull();
  });

  it("resets the watermark when shares are added but retains the prior stop", () => {
    const result = run({ quantity: 15, averageCost: 105, close: 112, atr14: 3 });
    expect(result.resetReason).toBe("added_shares");
    expect(result.state?.highestClose).toBe(112);
    expect(result.effectiveStop).toBe(110);
  });

  it("resets the watermark when average cost changes without a quantity increase", () => {
    const result = run({ averageCost: 102, close: 114, atr14: 2 });
    expect(result.resetReason).toBe("cost_basis_changed");
    expect(result.state?.highestClose).toBe(114);
    expect(result.effectiveStop).toBe(110);
  });

  it("preserves the watermark after a partial sale", () => {
    const result = run({ quantity: 6, close: 115, atr14: 3 });
    expect(result.resetReason).toBeNull();
    expect(result.state?.highestClose).toBe(120);
    expect(result.effectiveStop).toBe(112.5);
  });

  it("clears state after a full exit", () => {
    const result = run({ quantity: 0 });
    expect(result.state).toBeNull();
    expect(result.effectiveStop).toBeNull();
    expect(result.changed).toBe(true);
  });

  it("adjusts the previous watermark and stop for a 4-for-1 split", () => {
    const result = run({
      quantity: 40, averageCost: 25, close: 30, atr14: 1,
      technicalStop: 26, splitRatioSincePrevious: 4,
    });
    expect(result.resetReason).toBe("split_adjusted");
    expect(result.state?.highestClose).toBe(30);
    expect(result.effectiveStop).toBe(27.5);
  });

  it("ignores out-of-order candles", () => {
    const result = run({ asOf: "2026-11-29", close: 200, technicalStop: 190 });
    expect(result.state).toEqual(previous);
    expect(result.changed).toBe(false);
  });

  it("rejects invalid input and supports a new position", () => {
    expect(() => run({ atrMultiplier: 0 })).toThrow();
    const fresh = run({ previous: null, close: 110, atr14: 2, technicalStop: 100 });
    expect(fresh.resetReason).toBe("new_position");
    expect(fresh.state?.highestClose).toBe(110);
    expect(fresh.effectiveStop).toBe(105);
  });
});


describe("trailing stop provenance", () => {
  it("identifies a provisional IPO technical stop and its confidence", () => {
    expect(describeTrailingStopSource({
      effectiveStop: 0.163, technicalStop: 0.163, chandelierCandidate: null,
      previousStop: null, analysisMode: "ipo_early_stage", barsAvailable: 6, confidence: "very_low",
    })).toBe("Provisional technical bracket (ipo early stage; 6 bars; very_low confidence)");
  });

  it("identifies a previously ratcheted stop when it sets the maximum", () => {
    expect(describeTrailingStopSource({
      effectiveStop: 110, technicalStop: 105, chandelierCandidate: 108,
      previousStop: 110, analysisMode: "standard", barsAvailable: 80, confidence: "standard",
    })).toBe("Previously ratcheted stop");
  });

  it("identifies combined sources when multiple components tie", () => {
    expect(describeTrailingStopSource({
      effectiveStop: 110, technicalStop: 110, chandelierCandidate: 110,
      previousStop: null, analysisMode: "standard", barsAvailable: 80, confidence: "standard",
    })).toBe("Combined: technical bracket + chandelier");
  });

  it("reports unavailable when no effective stop exists", () => {
    expect(describeTrailingStopSource({
      effectiveStop: null, technicalStop: null, chandelierCandidate: null,
      previousStop: null, analysisMode: "ipo_early_stage", barsAvailable: 1, confidence: "very_low",
    })).toBe("Unavailable");
  });
});
