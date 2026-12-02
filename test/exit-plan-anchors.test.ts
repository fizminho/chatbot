import { describe, expect, it } from "vitest";
import { calculateAnchoredTargets } from "../src/calc/exit-plan";

describe("anchored take-profit targets", () => {
  const anchor = { asOfDate: "2026-11-30", takeProfit1: 0.53, takeProfit2: 0.61 };

  it("keeps the original targets when the latest price falls", () => {
    const result = calculateAnchoredTargets(anchor, 0.385, 0.32, "Current bracket.");
    expect(result?.takeProfit1).toBe(0.53);
    expect(result?.takeProfit2).toBe(0.61);
    expect(result?.riskReward1).toBeCloseTo((0.53 - 0.385) / (0.385 - 0.32));
    expect(result?.riskReward2).toBeCloseTo((0.61 - 0.385) / (0.385 - 0.32));
    expect(result?.note).toContain("price-only declines do not lower TP1 or TP2");
  });

  it("does not report positive reward/risk after a target has already been crossed", () => {
    const result = calculateAnchoredTargets(anchor, 0.54, 0.32, "Current bracket.");
    expect(result?.takeProfit1).toBe(0.53);
    expect(result?.riskReward1).toBeNull();
    expect(result?.riskReward2).toBeCloseTo((0.61 - 0.54) / (0.54 - 0.32));
  });

  it("rejects invalid or inverted anchor levels", () => {
    expect(calculateAnchoredTargets({ ...anchor, takeProfit2: 0.5 }, 0.4, 0.3, "")).toBeNull();
  });

  it("keeps target levels while withholding reward/risk if stop or price is unavailable", () => {
    const result = calculateAnchoredTargets(anchor, null, null, "");
    expect(result?.takeProfit1).toBe(0.53);
    expect(result?.riskReward1).toBeNull();
    expect(result?.riskReward2).toBeNull();
  });
});
