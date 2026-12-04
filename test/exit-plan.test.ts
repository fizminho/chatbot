import { describe, expect, it } from "vitest";
import { calculateAutomaticExitPolicy, calculateAutomaticExitPolicyV2, calculateExitPlan } from "../src/calc/exit-plan";

const base = {
  ticker: "SPUS",
  assetType: "etf" as const,
  currency: "USD" as const,
  quantity: 10.1234,
  volatilityClass: "normal" as const,
  confidence: "standard" as const,
  maturityStage: "mature" as const,
  riskReward1: 1.5,
  riskReward2: 2.5,
  instrumentConfig: { sellable: true, lotSize: 0.0001, fractional: true, minOrderValue: 0.01 },
};

describe("configured fractional exit sizing", () => {
  it("uses configured fractional increments for an eligible ETF", () => {
    const policy = calculateAutomaticExitPolicy(base);
    expect(policy?.lotSize).toBe(0.0001);
    expect(policy?.minimumTp1Quantity).toBe(0.0001);
    expect(policy?.minimumTp1OrderValue).toBe(0.01);
  });

  it("keeps ETFs unavailable without explicit fractional configuration", () => {
    expect(calculateAutomaticExitPolicy({ ...base, ticker: "OTHER", instrumentConfig: undefined })).toBeNull();
  });

  it("rejects SPUS quantities that do not align to the supported increment", () => {
    expect(calculateAutomaticExitPolicy({ ...base, quantity: 10.12345 })).toBeNull();
  });

  it("sizes fractional TP1 and applies the minimum sell notional", () => {
    const policy = calculateAutomaticExitPolicy(base);
    expect(policy).not.toBeNull();
    const plan = calculateExitPlan({
      quantity: base.quantity,
      policy,
      tp1Price: 0.50,
      tp2Price: 0.60,
      stopPrice: 0.40,
      currentPrice: 0.48,
      priceIsFresh: true,
    });
    expect(plan.configured).toBe(true);
    expect(plan.lotSize).toBe(0.0001);
    expect(plan.tp1Quantity).toBeGreaterThan(0);
    expect(Number((plan.tp1Quantity! / 0.0001).toFixed(6))).toBeCloseTo(Math.round(plan.tp1Quantity! / 0.0001), 6);
  });
});

describe("v2 volatility-aware exit allocation", () => {
  it("raises TP1 by five points above the 2.5 ATR extension threshold and respects the cap", () => {
    const base = {
      ticker: "AAA", assetType: "equity" as const, currency: "MYR" as const, quantity: 100,
      confidence: "standard" as const, maturityStage: "mature" as const,
      riskReward1: 1.5, riskReward2: 2.5, tp1Filled: false,
    };
    const extended = calculateAutomaticExitPolicyV2({ ...base, volatilityClassV2: "low", distanceSma20AtrAtTp1AtTp1: 2.6 });
    const normal = calculateAutomaticExitPolicyV2({ ...base, volatilityClassV2: "low", distanceSma20AtrAtTp1AtTp1: 2.5 });
    const highVol = calculateAutomaticExitPolicyV2({ ...base, volatilityClassV2: "high", distanceSma20AtrAtTp1AtTp1: 2.6 });
    expect(extended?.tp1Fraction).toBe(0.35);
    expect(normal?.tp1Fraction).toBe(0.3);
    expect(highVol?.tp1Fraction).toBe(0.45);
  });
});
