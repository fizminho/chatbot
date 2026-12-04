import { describe, expect, it } from "vitest";
import { findConfirmedSwingLevels } from "../src/calc/structure";

describe("confirmed swing structure", () => {
  it("confirms local pivots only after right-hand bars and identifies a higher low", () => {
    const highs = [5,7,10,8,6,9,11,9,7,10,8,6,8,7];
    const lows = [3,4,7,6,2,6,8,7,4,6,5,3,5,4];
    const result = findConfirmedSwingLevels(highs.map((high, index) => ({ high, low: lows[index], close: (high + lows[index]) / 2 })), 1, 60);
    expect(result.swingHighs60.map(item => item.price)).toEqual([10,11,10]);
    expect(result.swingLows60.map(item => item.price)).toEqual([2,3]);
    expect(result.confirmedHigherLow).toBe(3);
  });

  it("uses the prior 20 bars and excludes the current breakout candle", () => {
    const candles = Array.from({ length: 25 }, (_, index) => ({
      high: 100 + index, low: 90 + index, close: 95 + index,
    }));
    candles[24] = { high: 1000, low: 1, close: 999 };
    const result = findConfirmedSwingLevels(candles, 2, 60);
    expect(result.priorHigh20).toBe(123);
    expect(result.priorLow20).toBe(94);
  });
});
