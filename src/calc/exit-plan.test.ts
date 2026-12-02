import { describe, expect, it } from "vitest";
import { calculateAutomaticExitPolicy, calculateExitPlan } from "./exit-plan";

describe("calculateAutomaticExitPolicy", () => {
  it("keeps more shares for TP2 when technical evidence is mature and strong", () => {
    const policy = calculateAutomaticExitPolicy({
      ticker: "AAPL", assetType: "equity", currency: "USD", quantity: 100,
      volatilityClass: "low", confidence: "standard", maturityStage: "mature",
      riskReward1: 1.5, riskReward2: 2.5,
    });
    expect(policy?.tp1Fraction).toBe(0.3);
    expect(policy?.lotSize).toBe(1);
  });

  it("automatically realises a larger portion when evidence is weaker and volatility is high", () => {
    const policy = calculateAutomaticExitPolicy({
      ticker: "0480", assetType: "equity", currency: "MYR", quantity: 2900,
      volatilityClass: "high", confidence: "low", maturityStage: "developing",
      riskReward1: 0.8, riskReward2: 1.6,
    });
    expect(policy?.tp1Fraction).toBe(0.65);
    expect(policy?.lotSize).toBe(100);
  });

  it("does not offer a manual override for unsupported ETF sizing", () => {
    expect(calculateAutomaticExitPolicy({
      ticker: "SPY", assetType: "etf", currency: "USD", quantity: 10,
      volatilityClass: "normal", confidence: "standard", maturityStage: "mature",
      riskReward1: 1.5, riskReward2: 2.5,
    })).toBeNull();
  });

  it("carries the completed TP1 stage from recorded trade history", () => {
    const policy = calculateAutomaticExitPolicy({
      ticker: "AAPL", assetType: "equity", currency: "USD", quantity: 70,
      volatilityClass: "low", confidence: "standard", maturityStage: "mature",
      riskReward1: 1.5, riskReward2: 2.5, tp1Filled: true,
    });
    const plan = calculateExitPlan({
      quantity: 70, policy, policySource: "automatic",
      tp1Price: 120, tp2Price: 140, stopPrice: 90,
      currentPrice: 121, priceIsFresh: true,
    });
    expect(plan.tp1AlreadyFilled).toBe(true);
    expect(plan.decision.status).toBe("hold");
    expect(plan.tp2QuantityAfterTp1).toBe(70);
  });
});
