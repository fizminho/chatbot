import { describe, expect, it } from "vitest";
import { classifyVolatility } from "../src/calc/volatility";

describe("v2 volatility classification", () => {
  it("uses ATR percent thresholds", () => {
    expect(classifyVolatility({ close: 100, atr14: 1, atrPctPercentile: 50 }).volatilityClass).toBe("low");
    expect(classifyVolatility({ close: 100, atr14: 2.5, atrPctPercentile: 50 }).volatilityClass).toBe("normal");
    expect(classifyVolatility({ close: 100, atr14: 4, atrPctPercentile: 50 }).volatilityClass).toBe("high");
  });

  it("lets rolling percentile extremes override absolute ATR percent", () => {
    expect(classifyVolatility({ close: 100, atr14: 3, atrPctPercentile: 90 }).volatilityClass).toBe("high");
    expect(classifyVolatility({ close: 100, atr14: 3, atrPctPercentile: 10 }).volatilityClass).toBe("low");
  });

  it("returns provisional normal when ATR inputs are missing", () => {
    expect(classifyVolatility({ close: 100, atr14: null, atrPctPercentile: null })).toMatchObject({
      volatilityClass: "normal", atrPct: null, source: "unavailable",
    });
  });
});
