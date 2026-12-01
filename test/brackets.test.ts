import { describe, expect, it } from "vitest";
import { calculateBracket } from "../src/calc/brackets";

const base = {
  assetType: "equity" as const,
  currency: "USD" as const,
  last: 100,
  averageCost: 90,
  volatilityClass: "normal" as const,
  atr14: 2,
  swingLow20: 94,
  bollingerUpper20: 110,
  sma30: 98,
  high52Week: 120,
};

describe("deterministic portfolio brackets", () => {
  it("calculates a volatility stop, resistance-aware targets and reward/risk", () => {
    const result = calculateBracket(base);
    expect(result.status).toBe("ready");
    expect(result.stopLoss).toBe(93.5);
    expect(result.takeProfit1).toBe(109.75);
    expect(result.takeProfit2).toBe(116.25);
    expect(result.support).toBe(94);
    expect(result.resistance).toBe(110);
    expect(result.riskReward1).toBeCloseTo(1.5);
    expect(result.stopPctFromAverageCost).toBeCloseTo(3.8888889);
    expect(result.profitLockLevel).toBe(95);
    expect(result.profitLockGainPerShare).toBe(5);
    expect(result.profitLockPctFromLast).toBeCloseTo(-5);
  });

  it("labels TP1 as a risk multiple when observed resistance is above the calculated objective", () => {
    const result = calculateBracket(base);
    expect(result.takeProfit1Method).toBe("risk_multiple");
    expect(result.targetMethod).toBe("risk_multiple");
    expect(result.takeProfit1Reference).toBeNull();
    expect(result.takeProfit2Method).toBe("risk_multiple");
  });

  it("labels TP1 as resistance-capped only when resistance actually limits the target", () => {
    const result = calculateBracket({ ...base, bollingerUpper20: 101, sma30: null, high52Week: null });
    expect(result.takeProfit1Method).toBe("technical_resistance");
    expect(result.takeProfit1Reference).toBe(101);
    expect(result.targetMethod).toBe("technical_resistance");
  });

  it("identifies a TP2 risk-multiple target capped by the 52-week high", () => {
    const result = calculateBracket({ ...base, high52Week: 110.5 });
    expect(result.takeProfit2Method).toBe("risk_multiple_capped_by_52_week_high");
    expect(result.takeProfit2Reference).toBe(110.5);
    expect(result.takeProfit2).toBe(110.5);
  });

  it("does not create a gain-lock floor when the position is at or below cost", () => {
    const result = calculateBracket({ ...base, last: 80 });
    expect(result.profitLockLevel).toBeNull();
    expect(result.profitLockGainPerShare).toBeNull();
  });

  it("rejects invalid profit-lock ratios", () => {
    expect(() => calculateBracket({ ...base, profitLockRatio: 1 })).toThrow("profit lock ratio");
  });

  it("flags nearby resistance when TP1 reward is below 1R", () => {
    const result = calculateBracket({ ...base, bollingerUpper20: 101, sma30: null, high52Week: null });
    expect(result.status).toBe("weak_reward_risk");
    expect(result.riskReward1).toBeLessThan(1);
  });

  it("returns no bracket for a stop at or above the latest close", () => {
    const result = calculateBracket({ ...base, last: 1, atr14: 1, swingLow20: 0.1, maxLossPct: 100 });
    expect(result.status).toBe("no_valid_bracket");
    expect(result.stopLoss).toBeNull();
  });

  it("requires sufficient indicator inputs", () => {
    const result = calculateBracket({ ...base, atr14: null });
    expect(result.status).toBe("insufficient_data");
  });

  it("does not create trading brackets for money-market funds", () => {
    const result = calculateBracket({ ...base, assetType: "mmf" });
    expect(result.status).toBe("cash_equivalent");
  });

  it("uses a 0.001 tick for MYR instruments below RM1", () => {
    const result = calculateBracket({
      ...base, currency: "MYR", last: 0.5, averageCost: 0.4,
      atr14: 0.01, swingLow20: 0.48, bollingerUpper20: 0.6, sma30: 0.55, high52Week: 0.7,
    });
    expect(result.stopLoss?.toFixed(3)).toBe("0.475");
  });

  it("rejects invalid bracket settings", () => {
    expect(() => calculateBracket({ ...base, maxLossPct: 101 })).toThrow("Bracket settings");
  });
});
