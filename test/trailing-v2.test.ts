import { describe, expect, it } from "vitest";
import { updateTrailingStateV2, type TrailingUpdateV2Input } from "../src/calc/trailing";

const base: TrailingUpdateV2Input = {
  ticker: "AAA", quantity: 100, averageCost: 100, close: 104, high: 105,
  atr14: 2, initialStop: 90, technicalStop: 95, latestBuyPrice: 100,
  tp1Filled: false, barsHeld: null, researchComposite: null,
  currency: "MYR", assetType: "equity",
  asOf: "2026-01-01", updatedAt: "2026-01-01T16:00:00.000Z",
  previous: null,
};

describe("v2 high-watermark trailing stop", () => {
  it("uses daily highs and starts with a 3 ATR chandelier before +1R", () => {
    const result = updateTrailingStateV2(base);
    expect(result.state?.highestHigh).toBe(105);
    expect(result.state?.highWatermarkDate).toBe("2026-01-01");
    expect(result.candidateChandelier).toBe(99);
    expect(result.effectiveStop).toBe(99);
    expect(result.state?.atrMultiplier).toBe(3);
    expect(result.state?.stage).toBe("pre_1r");
  });

  it("preserves the global watermark on added shares and tracks a separate lot stop", () => {
    const first = updateTrailingStateV2(base);
    const result = updateTrailingStateV2({
      ...base, quantity: 200, averageCost: 102, close: 103, high: 103,
      latestBuyPrice: 110, technicalStop: 94,
      asOf: "2026-01-02", updatedAt: "2026-01-02T16:00:00.000Z",
      previous: first.state,
    });
    expect(result.resetReason).toBe("added_shares");
    expect(result.state?.highestHigh).toBe(105);
    expect(result.state?.highWatermarkDate).toBe("2026-01-01");
    expect(result.effectiveStop).toBe(99);
    expect(result.state?.lotEntryPrice).toBe(110);
    expect(result.state?.lotProtectiveStop).toBe(104);
    expect(result.state?.lotProtectiveStopBasis).toBe("latest_buy");
  });

  it("tightens to 2.5 ATR after +1R and 2 ATR after TP1 with a break-even floor", () => {
    const first = updateTrailingStateV2(base);
    const afterOneR = updateTrailingStateV2({
      ...base, close: 118, high: 120, technicalStop: 110,
      asOf: "2026-01-02", updatedAt: "2026-01-02T16:00:00.000Z", previous: first.state,
    });
    expect(afterOneR.state?.atrMultiplier).toBe(2.5);
    expect(afterOneR.state?.stage).toBe("after_1r");
    expect(afterOneR.effectiveStop).toBe(115);
    const afterTp1 = updateTrailingStateV2({
      ...base, close: 118, high: 120, technicalStop: 110, tp1Filled: true,
      asOf: "2026-01-02", updatedAt: "2026-01-02T16:00:00.000Z", previous: first.state,
    });
    expect(afterTp1.state?.atrMultiplier).toBe(2);
    expect(afterTp1.onePointFiveRReached).toBe(true);
    expect(afterTp1.breakevenFloor).toBe(100);
    expect(afterTp1.state?.stage).toBe("breakeven_protected");
    expect(afterTp1.effectiveStop).toBe(116);
  });

  it("rounds a binding break-even floor upward to a valid Bursa tick", () => {
    const first = updateTrailingStateV2({ ...base, averageCost: 100.01, initialStop: 90 });
    const result = updateTrailingStateV2({
      ...base, averageCost: 100.01, close: 118, high: 120, atr14: 15,
      initialStop: 90, technicalStop: 80, tp1Filled: true,
      asOf: "2026-01-02", updatedAt: "2026-01-02T16:00:00.000Z", previous: first.state,
    });
    expect(result.breakevenFloor).toBe(100.02);
    expect(result.effectiveStop).toBe(100.02);
  });

  it("never loosens a previously ratcheted stop", () => {
    const first = updateTrailingStateV2(base);
    const prior = { ...first.state!, trailingStop: 120 };
    const result = updateTrailingStateV2({
      ...base, close: 110, high: 121, atr14: 10, technicalStop: 90,
      asOf: "2026-01-02", updatedAt: "2026-01-02T16:00:00.000Z", previous: prior,
    });
    expect(result.effectiveStop).toBe(120);
  });

  it("withholds actionable stops when exchange tick rules are unknown", () => {
    const result = updateTrailingStateV2({
      ...base, currency: "USD", exchange: "UNKNOWN",
    });
    expect(result.state?.highestHigh).toBe(105);
    expect(result.effectiveStop).toBeNull();
    expect(result.state?.trailingStop).toBeNull();
    expect(result.state?.lotProtectiveStop).toBeNull();
  });

  it("adjusts the high watermark and stop for splits and flags a stalled position", () => {
    const first = updateTrailingStateV2(base);
    const split = updateTrailingStateV2({
      ...base, quantity: 400, close: 29, high: 31, averageCost: 25,
      atr14: 0.5, initialStop: 22.5, technicalStop: 27,
      splitRatioSincePrevious: 4, asOf: "2026-01-02",
      updatedAt: "2026-01-02T16:00:00.000Z", previous: first.state,
    });
    expect(split.resetReason).toBe("split_adjusted");
    expect(split.state?.highestHigh).toBe(31);
    expect(split.state?.initialEntryPrice).toBe(25);
    expect(split.state?.lotEntryPrice).toBe(25);
    expect(split.state?.lotProtectiveStop).toBe(23.5);
    const stalled = updateTrailingStateV2({
      ...base, close: 99.5, high: 100, barsHeld: 30, researchComposite: -0.1,
    });
    expect(stalled.stalledPosition).toBe(true);
  });
});
