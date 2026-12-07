import { describe, expect, it } from "vitest";
import { advisePosition, type ManagementInput } from "../src/calc/management";

const base: ManagementInput = {
  assetType: "equity", quantity: 7, averageCost: 200.10, last: 356.119,
  atr14: 7.94, stopLoss: 323.34, takeProfit1: 360.83, takeProfit2: 438.07,
  stopAboveCost: true, bracketStatus: "weak_reward_risk", signal: "Positive", rsi14: 57.43,
};

describe("read-only position management advisor", () => {
  it("recommends protecting existing gains before TP1", () => {
    const result = advisePosition(base);
    expect(result.status).toBe("protect_gains");
    expect(result.stopDistanceAtr).toBeCloseTo((356.119 - 323.34) / 7.94);
    expect(result.flags.some(flag => flag.includes("below the 1.0R minimum"))).toBe(true);
  });

  it("does not retain a weak reward/risk warning when the effective stop makes TP1 exceed 1R", () => {
    const result = advisePosition({
      ...base, stopLoss: 352.90, stopAboveCost: true, bracketStatus: "weak_reward_risk",
    });
    expect(result.status).toBe("stop_watch");
    expect(result.action).toContain("within half an ATR");
    expect(result.flags.some(flag => flag.includes("below the 1.0R minimum"))).toBe(false);
    expect(result.flags.some(flag => flag.includes("1.46R against the effective stop"))).toBe(true);
  });

  it("keeps the review-risk warning when TP1 is genuinely below 1R against the effective stop", () => {
    const result = advisePosition({
      ...base, stopLoss: 323.34, stopAboveCost: false, bracketStatus: "weak_reward_risk",
    });
    expect(result.status).toBe("review_risk");
    expect(result.action).toContain("0.14R");
    expect(result.flags.some(flag => flag.includes("below the 1.0R minimum"))).toBe(true);
  });

  it("suggests considering partial profit when TP1 is reached", () => {
    const result = advisePosition({ ...base, last: 361 });
    expect(result.status).toBe("tp1_reached");
    expect(result.action).toContain("partial profit");
    expect(result.reasons[0]).toContain("No default trim percentage");
  });

  it("prioritises TP2 over TP1 when both are crossed", () => {
    expect(advisePosition({ ...base, last: 440 }).status).toBe("tp2_reached");
  });

  it("flags a breached stop without issuing an automatic sell instruction", () => {
    const result = advisePosition({ ...base, last: 320 });
    expect(result.status).toBe("stop_breached");
    expect(result.action).toContain("not an automatic sell instruction");
  });

  it("warns when price is within half an ATR of the stop", () => {
    const result = advisePosition({ ...base, last: 326 });
    expect(result.status).toBe("stop_watch");
  });

  it("monitors positions without profit protection or weak reward/risk", () => {
    const result = advisePosition({ ...base, last: 340, stopAboveCost: false, bracketStatus: "ready" });
    expect(result.status).toBe("monitor");
  });

  it("shows recovery confirmation but still waits for limited IPO history to mature", () => {
    const result = advisePosition({
      ...base, last: 110, atr14: 10, stopLoss: 90, takeProfit1: 120, takeProfit2: 130,
      stopAboveCost: false, bracketStatus: "ready", analysisMode: "limited_history",
      barsAvailable: 15, anchoredVwap: 100, aboveVwapSessions: 3, rsi14: 55,
      higherSwingLow: true, confidence: "moderate", atrPeriod: 10, swingPeriod: 15,
    });
    expect(result.status).toBe("limited_history");
    expect(result.actionLabel).toBe("Wait");
    expect(result.recoveryStatus).toBe("confirmed");
    expect(result.recoverySignals).toHaveLength(4);
    expect(result.flags.some(flag => flag.includes("not a buy guarantee"))).toBe(true);
  });

  it("does not generate equity trade advice for money-market funds", () => {
    expect(advisePosition({ ...base, assetType: "mmf" }).status).toBe("cash_equivalent");
  });

  it("withholds advice when required data is missing", () => {
    expect(advisePosition({ ...base, atr14: null }).status).toBe("insufficient_data");
  });

  it("flags overbought RSI as a caution, not an automatic sell signal, and leaves trend judgement to the decision engine", () => {
    const result = advisePosition({ ...base, signal: "Negative", rsi14: 72 });
    expect(result.flags.some(flag => flag.includes("Negative"))).toBe(false);
    expect(result.flags.some(flag => flag.includes("overbought"))).toBe(true);
    expect(result.status).toBe("protect_gains");
  });

  it("still flags the provisional negative rule-count signal for short-history positions", () => {
    const result = advisePosition({ ...base, signal: "Negative", rsi14: 50, analysisMode: "limited_history", barsAvailable: 30, confidence: "low" });
    expect(result.flags.some(flag => flag.includes("Negative"))).toBe(true);
  });
});


describe("limited-history risk classification", () => {
  it("escalates incomplete limited-history evidence even when no negative signal is available", () => {
    const result = advisePosition({
      ...base, analysisMode: "limited_history", barsAvailable: 16,
      confidence: "very_low", signal: null, atr14: null,
      stopLoss: null, takeProfit1: null, takeProfit2: null,
      stopAboveCost: false, bracketStatus: "insufficient_data",
    });
    expect(result.status).toBe("review_risk");
    expect(result.actionLabel).toBe("Exit Review");
    expect(result.title).toContain("Elevated");
    expect(result.flags.some(flag => flag.includes("missing ATR, stop or target evidence"))).toBe(true);
    expect(result.reasons.some(reason => reason.includes("risk distance cannot be calculated"))).toBe(true);
  });

  it("escalates a short-history position with a negative signal to explicit risk review", () => {
    const result = advisePosition({
      ...base, analysisMode: "limited_history", barsAvailable: 16,
      confidence: "low", signal: "Negative", atr14: 0.05, last: 0.385,
      stopLoss: 0.32, takeProfit1: 0.50, takeProfit2: 0.58,
      stopAboveCost: false, bracketStatus: "ready",
    });
    expect(result.status).toBe("review_risk");
    expect(result.actionLabel).toBe("Exit Review");
    expect(result.flags.some(flag => flag.includes("not evidence of low volatility"))).toBe(true);
  });

  it("escalates very high ATR relative to price even without a negative signal", () => {
    const result = advisePosition({
      ...base, analysisMode: "limited_history", barsAvailable: 16,
      confidence: "low", signal: "Neutral", atr14: 0.05, last: 0.385,
      stopLoss: 0.32, takeProfit1: 0.50, takeProfit2: 0.58,
      stopAboveCost: false, bracketStatus: "ready",
    });
    expect(result.status).toBe("review_risk");
    expect(result.flags.some(flag => flag.includes("ATR is 13.0%"))).toBe(true);
  });
});
