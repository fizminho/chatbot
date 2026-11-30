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
    expect(result.flags.some(flag => flag.includes("less than 1R"))).toBe(true);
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
    const result = advisePosition({ ...base, last: 210, stopAboveCost: false, bracketStatus: "ready" });
    expect(result.status).toBe("monitor");
  });

  it("does not generate equity trade advice for money-market funds", () => {
    expect(advisePosition({ ...base, assetType: "mmf" }).status).toBe("cash_equivalent");
  });

  it("withholds advice when required data is missing", () => {
    expect(advisePosition({ ...base, atr14: null }).status).toBe("insufficient_data");
  });

  it("flags negative trend and overbought RSI as cautions, not automatic sell signals", () => {
    const result = advisePosition({ ...base, signal: "Negative", rsi14: 72 });
    expect(result.flags.some(flag => flag.includes("Negative"))).toBe(true);
    expect(result.flags.some(flag => flag.includes("overbought"))).toBe(true);
    expect(result.status).toBe("protect_gains");
  });
});
