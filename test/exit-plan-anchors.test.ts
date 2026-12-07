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
    expect(result?.note).toContain("price-only declines cannot lower TP1 or TP2");
  });

  it("raises TP1 when a stronger valid setup raises it without lowering TP2", () => {
    const result = calculateAnchoredTargets(anchor, 0.40, 0.32, "Current bracket.", {
      takeProfit1: 0.57, takeProfit2: 0.61,
    });
    expect(result?.takeProfit1).toBe(0.57);
    expect(result?.takeProfit2).toBe(0.61);
  });

  it("raises both targets when the stronger setup supports a higher ladder", () => {
    const result = calculateAnchoredTargets(anchor, 0.42, 0.34, "Current bracket.", {
      takeProfit1: 0.58, takeProfit2: 0.67,
    });
    expect(result?.takeProfit1).toBe(0.58);
    expect(result?.takeProfit2).toBe(0.67);
  });

  it("does not lower either target when a pullback recalculates both objectives lower", () => {
    const result = calculateAnchoredTargets(anchor, 0.37, 0.30, "Current bracket.", {
      takeProfit1: 0.49, takeProfit2: 0.56,
    });
    expect(result?.takeProfit1).toBe(anchor.takeProfit1);
    expect(result?.takeProfit2).toBe(anchor.takeProfit2);
  });

  it("rejects an incoherent candidate ladder rather than crossing TP1 and TP2", () => {
    const result = calculateAnchoredTargets(anchor, 0.42, 0.34, "Current bracket.", {
      takeProfit1: 0.65, takeProfit2: 0.64,
    });
    expect(result?.takeProfit1).toBe(anchor.takeProfit1);
    expect(result?.takeProfit2).toBe(anchor.takeProfit2);
  });

  it("does not report positive reward/risk after a target has already been crossed", () => {
    const result = calculateAnchoredTargets(anchor, 0.54, 0.32, "Current bracket.");
    expect(result?.takeProfit1).toBe(0.53);
    expect(result?.riskReward1).toBeNull();
    expect(result?.riskReward2).toBeCloseTo((0.61 - 0.54) / (0.54 - 0.32));
  });

  it("freezes TP1 once reached while allowing an unreached TP2 to rise", () => {
    const result = calculateAnchoredTargets(anchor, 0.54, 0.32, "Current bracket.", {
      takeProfit1: 0.57, takeProfit2: 0.67,
    });
    expect(result?.takeProfit1).toBe(anchor.takeProfit1);
    expect(result?.takeProfit2).toBe(0.67);
    expect(result?.note).toContain("reached targets are frozen");
  });

  it("freezes both targets once TP2 has been reached", () => {
    const result = calculateAnchoredTargets(anchor, 0.62, 0.32, "Current bracket.", {
      takeProfit1: 0.70, takeProfit2: 0.80,
    });
    expect(result?.takeProfit1).toBe(anchor.takeProfit1);
    expect(result?.takeProfit2).toBe(anchor.takeProfit2);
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
