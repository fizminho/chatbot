import { describe, expect, it } from "vitest";
import { calculateIndicators, type Candle } from "../src/calc/indicators";

function risingBars(count: number): Candle[] {
  return Array.from({ length: count }, (_, i) => {
    const close = 100 + i;
    return { high: close + 1, low: close - 1, close };
  });
}

describe("technical indicators", () => {
  it("calculates moving averages, RSI, Bollinger Bands, ATR and 20-bar range", () => {
    const result = calculateIndicators(risingBars(80));
    expect(result.asOfClose).toBe(179);
    expect(result.sma[10]).toBeCloseTo(174.5);
    expect(result.sma[20]).toBeCloseTo(169.5);
    expect(result.sma[60]).toBeCloseTo(149.5);
    expect(result.rsi14).toBe(100);
    expect(result.atr14).toBeCloseTo(2);
    expect(result.atrPct).toBeCloseTo((2 / 179) * 100);
    expect(result.swing20.low).toBe(159);
    expect(result.swing20.high).toBe(180);
    expect(result.bollinger20.middle).toBeCloseTo(169.5);
    expect(result.signal.label).toBe("Positive");
  });

  it("returns null when there is not enough history instead of inventing values", () => {
    const result = calculateIndicators(risingBars(9));
    expect(result.sma[10]).toBeNull();
    expect(result.rsi14).toBeNull();
    expect(result.atr14).toBeNull();
    expect(result.bollinger20.upper).toBeNull();
    expect(result.swing20.low).toBeNull();
    expect(result.signal.label).toBeNull();
  });

  it("produces an explicitly provisional trend with limited history", () => {
    const result = calculateIndicators(risingBars(17));
    expect(result.signal.label).toBeNull();
    expect(result.adaptive.trend?.status).toBe("provisional");
    expect(result.adaptive.trend?.label).toBe("Positive");
    expect(result.adaptive.trend?.rules.length).toBe(3);
    expect(result.adaptive.trend?.rules.filter(rule => rule.direction === "unavailable")).toHaveLength(1);
    expect(result.adaptive.trend?.ruleAgreement).toBe("moderate");
    expect(result.adaptive.trend?.agreementDetail).toContain("indicators may be correlated");
    expect(result.adaptive.trend?.recovery.status).toBe("not_improving");
    expect(result.adaptive.trend?.recovery.availableCount).toBe(2);
  });

  it("keeps trend pending when fewer than two provisional rules are available", () => {
    const result = calculateIndicators(risingBars(9));
    expect(result.adaptive.trend?.status).toBe("pending");
    expect(result.adaptive.trend?.label).toBeNull();
  });

  it("exposes standard rule observations and thresholds", () => {
    const result = calculateIndicators(risingBars(80));
    expect(result.adaptive.trend?.status).toBe("standard");
    expect(result.signal.rules?.map(rule => rule.key)).toEqual(["rsi14", "sma20", "sma60", "bollinger20"]);
    expect(result.signal.rules?.find(rule => rule.key === "sma60")?.observation).toContain("SMA60");
  });

  it("uses Wilder smoothing for RSI and ATR and handles a flat market", () => {
    const flat = Array.from({ length: 20 }, () => ({ high: 11, low: 9, close: 10 }));
    const result = calculateIndicators(flat);
    expect(result.rsi14).toBe(50);
    expect(result.atr14).toBeCloseTo(2);
  });

  it("accounts for overnight gaps in true range", () => {
    const bars = [
      { high: 11, low: 9, close: 10 },
      ...Array.from({ length: 13 }, () => ({ high: 21, low: 19, close: 20 })),
    ];
    const result = calculateIndicators(bars);
    expect(result.atr14).toBeCloseTo((11 + 13 * 2) / 14);
  });

  it("measures consecutive closes above anchored VWAP and a higher recent swing low", () => {
    const bars = risingBars(10).map(candle => ({ ...candle, volume: 100 }));
    const result = calculateIndicators(bars);
    expect(result.adaptive.anchoredVwap).not.toBeNull();
    expect(result.adaptive.aboveVwapSessions).toBe(5);
    expect(result.adaptive.higherSwingLow).toBe(true);
  });

  it("keeps the legacy indicator output identical when optional open prices are present", () => {
    const withoutOpen = risingBars(80);
    const withOpen = withoutOpen.map((candle, index) => ({
      ...candle,
      open: index === 0 ? candle.close : withoutOpen[index - 1].close,
    }));
    expect(calculateIndicators(withOpen)).toEqual(calculateIndicators(withoutOpen));
  });

  it("rejects malformed OHLC data", () => {
    expect(() => calculateIndicators([{ high: 9, low: 10, close: 10 }]))
      .toThrow("Invalid OHLC candle");
  });
});
