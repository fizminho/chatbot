import { describe, expect, it } from "vitest";
import { calculateAutomaticExitPolicy, calculateExitPlan } from "../src/calc/exit-plan";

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

  it("keeps the protective stop active when the structural target ladder is unavailable", () => {
    const plan = calculateExitPlan({
      quantity: 12,
      policy: null,
      tp1Price: null,
      tp2Price: null,
      stopPrice: 10,
      currentPrice: 9.8,
      priceIsFresh: true,
      sellable: true,
    });
    expect(plan.configured).toBe(false);
    expect(plan.decision.status).toBe("sell_all_stop");
    expect(plan.decision.quantity).toBe(12);
    expect(plan.slEstimatedProceeds).toBe(120);
  });

});
