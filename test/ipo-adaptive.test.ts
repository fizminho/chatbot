import { describe, expect, it } from "vitest";
import { calculateIndicators, type Candle } from "../src/calc/indicators";
import { calculateBracket } from "../src/calc/brackets";
import { advisePosition } from "../src/calc/management";
import { analyseOpportunity } from "../src/calc/opportunity";

function ipoBars(count: number, withVolume = false): Candle[] {
  return Array.from({ length: count }, (_, index) => {
    const close = 0.40 + index * 0.01;
    return {
      high: close + 0.015,
      low: close - 0.01,
      close,
      ...(withVolume ? { volume: 1000 + index * 100 } : {}),
    };
  });
}

describe("IPO and limited-history analysis", () => {
  it("uses ATR(10), RSI(14) and a 15-bar swing for a 15-session listing", () => {
    const result = calculateIndicators(ipoBars(15, true));
    expect(result.barsAvailable).toBe(15);
    expect(result.adaptive.mode).toBe("limited_history");
    expect(result.adaptive.maturityStage).toBe("early_technical");
    expect(result.adaptive.confidence).toBe("moderate");
    expect(result.adaptive.atrPeriod).toBe(10);
    expect(result.adaptive.swingPeriod).toBe(15);
    expect(result.adaptive.rsiPeriod).toBe(14);
    expect(result.adaptive.atr).not.toBeNull();
    expect(result.adaptive.rsi).not.toBeNull();
    expect(result.adaptive.anchoredVwap).not.toBeNull();
    expect(result.adaptive.listingDayLow).toBeCloseTo(0.39);
  });

  it("uses ATR(7), RSI(7) and a 10-bar swing for an 11-session listing", () => {
    const result = calculateIndicators(ipoBars(11));
    expect(result.adaptive.mode).toBe("limited_history");
    expect(result.adaptive.confidence).toBe("low");
    expect(result.adaptive.atrPeriod).toBe(7);
    expect(result.adaptive.swingPeriod).toBe(10);
    expect(result.adaptive.rsiPeriod).toBe(7);
    expect(result.adaptive.atr).not.toBeNull();
    expect(result.adaptive.rsi).not.toBeNull();
    expect(result.adaptive.anchoredVwap).toBeNull();
  });

  it("withholds all provisional bracket levels before five valid bars", () => {
    const indicators = calculateIndicators(ipoBars(4));
    const result = calculateBracket({
      assetType: "equity", currency: "MYR", last: 0.43, averageCost: 0.42,
      volatilityClass: "normal", atr14: null, swingLow20: null,
      bollingerUpper20: null, sma30: null, high52Week: null,
      adaptive: { ...indicators.adaptive, barsAvailable: indicators.barsAvailable },
    });
    expect(result.status).toBe("insufficient_data");
    expect(result.analysisMode).toBe("ipo_early_stage");
    expect(result.stopLoss).toBeNull();
    expect(advisePosition({
      assetType: "equity", quantity: 100, averageCost: 0.42, last: 0.43,
      atr14: null, stopLoss: null, takeProfit1: null, takeProfit2: null,
      stopAboveCost: false, bracketStatus: "insufficient_data", signal: null, rsi14: null,
      analysisMode: "ipo_early_stage", barsAvailable: 4,
    }).status).toBe("ipo_early_stage");
  });

  it("creates explicitly provisional risk-multiple brackets for 11 bars", () => {
    const indicators = calculateIndicators(ipoBars(11));
    const result = calculateBracket({
      assetType: "equity", currency: "MYR", last: 0.50, averageCost: 0.45,
      volatilityClass: "normal", atr14: null, swingLow20: null,
      bollingerUpper20: null, sma30: null, high52Week: null,
      adaptive: { ...indicators.adaptive, swingHigh: null, barsAvailable: indicators.barsAvailable },
    });
    expect(result.status).toBe("ready");
    expect(result.analysisMode).toBe("limited_history");
    expect(result.confidence).toBe("low");
    expect(result.targetMethod).toBe("risk_multiple");
    expect(result.stopLoss).toBeLessThan(0.50);
    expect(result.takeProfit1!).toBeGreaterThan(0.50);
    expect(result.takeProfit2).toBeGreaterThan(result.takeProfit1!);
    const management = advisePosition({
      assetType: "equity", quantity: 100, averageCost: 0.45, last: 0.50,
      atr14: indicators.adaptive.atr, stopLoss: result.stopLoss,
      takeProfit1: result.takeProfit1, takeProfit2: result.takeProfit2,
      stopAboveCost: false, bracketStatus: result.status, signal: null,
      rsi14: indicators.adaptive.rsi, analysisMode: "limited_history",
      confidence: "low", barsAvailable: 11, atrPeriod: 7, rsiPeriod: 7, swingPeriod: 10,
    });
    expect(management.status).toBe("limited_history");
    expect(management.flags.some(flag => flag.includes("11 daily bars"))).toBe(true);
  });

  it("does not call a limited-history candidate a potential buy setup", () => {
    const indicators = calculateIndicators(ipoBars(11));
    const bracket = calculateBracket({
      assetType: "equity", currency: "MYR", last: 0.50, averageCost: 0.50,
      volatilityClass: "normal", atr14: null, swingLow20: null,
      bollingerUpper20: null, sma30: null, high52Week: null,
      adaptive: { ...indicators.adaptive, swingHigh: null, barsAvailable: indicators.barsAvailable },
    });
    const result = analyseOpportunity({
      currency: "MYR", entry: 0.50, quantity: 100, spend: null, fee: 0,
      cash: 1000, existingQuantity: 0, existingAverageCost: 0,
      existingMarketValue: 0, portfolioValueMyr: 1000, usdMyrRate: null, bracket,
      freshnessStatus: "fresh",
    });
    expect(result.setupStatus).toBe("wait_for_better_entry");
    expect(result.verdict).toBe("wait_for_better_entry");
    expect(result.reasons.some(reason => reason.includes("11 daily bars"))).toBe(true);
  });
});
