import { describe, expect, it } from "vitest";
import { calculateStopProtectionReview } from "../src/calc/stop-protection";

describe("stop protection review", () => {
  it("measures the advisory floor-to-stop gap and price distances", () => {
    const result = calculateStopProtectionReview({
      currentPrice: 0.405, gainLockFloor: 0.397, effectiveStop: 0.324, quantity: 2900,
    });
    expect(result.distanceToGainLockPerShare).toBeCloseTo(0.008);
    expect(result.distanceToGainLockPct).toBeCloseTo(1.9753, 3);
    expect(result.distanceToStopPerShare).toBeCloseTo(0.081);
    expect(result.distanceToStopPct).toBeCloseTo(20);
    expect(result.floorToStopGapPerShare).toBeCloseTo(0.073);
    expect(result.floorToStopGapTotal).toBeCloseTo(211.7);
    expect(result.status).toBe("effective_stop_below_floor");
    expect(result.enforcement).toBe("advisory_only");
  });

  it("reports no floor when the holding has no unrealised gain", () => {
    const result = calculateStopProtectionReview({
      currentPrice: 90, gainLockFloor: null, effectiveStop: 80, quantity: 5,
    });
    expect(result.status).toBe("no_gain_lock");
    expect(result.floorToStopGapPerShare).toBeNull();
  });

  it("does not invent a gap when the effective stop is unavailable", () => {
    const result = calculateStopProtectionReview({
      currentPrice: 110, gainLockFloor: 105, effectiveStop: null, quantity: 2,
    });
    expect(result.status).toBe("stop_unavailable");
    expect(result.floorToStopGapPerShare).toBeNull();
    expect(result.floorToStopGapTotal).toBeNull();
  });

  it("shows no gap when the effective stop is already at or above the reference", () => {
    const result = calculateStopProtectionReview({
      currentPrice: 120, gainLockFloor: 105, effectiveStop: 108, quantity: 2,
    });
    expect(result.status).toBe("effective_stop_at_or_above_floor");
    expect(result.floorToStopGapPerShare).toBe(0);
    expect(result.floorToStopGapTotal).toBe(0);
  });
});
