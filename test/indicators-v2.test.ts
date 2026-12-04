import { describe, expect, it } from "vitest";
import { calculateIndicatorsV2, type IndicatorSnapshotV2 } from "../src/calc/indicators-v2";
import type { Candle } from "../src/calc/indicators";

function risingBars(count: number): Candle[] {
  return Array.from({ length: count }, (_, index) => {
    const close = 100 + index;
    return {
      open: index === 0 ? close : close - 1,
      high: close + 1,
      low: close - 1,
      close,
      volume: 100,
    };
  });
}

describe("indicators v2", () => {
  it("calculates Wilder ADX, MACD, ATR-normalised distances and true 252-bar highs/lows", () => {
    const bars = risingBars(260);
    const result = calculateIndicatorsV2(bars, bars);
    expect(result.adx14).toBeCloseTo(100);
    expect(result.macd.line).not.toBeNull();
    expect(result.macd.signal).not.toBeNull();
    expect(result.macd.histogram).not.toBeNull();
    expect(result.sma20SlopeAtr).toBeCloseTo(0.5);
    expect(result.distanceSma20Atr).toBeCloseTo(4.75);
    expect(result.distanceSma60Atr).toBeCloseTo(14.75);
    expect(result.high52Week).toBe(360);
    expect(result.low52Week).toBe(107);
  });

  it("captures a positive MACD histogram in an accelerating advance", () => {
    const accelerating = Array.from({ length: 80 }, (_, index) => {
      const close = 100 + index + index * index * 0.05;
      return { high: close + 1, low: close - 1, close };
    });
    expect(calculateIndicatorsV2(accelerating).macd.histogram).toBeGreaterThan(0);
  });

  it("ranks volatility and squeeze percentiles over the rolling 120 observations", () => {
    const result = calculateIndicatorsV2(risingBars(260));
    expect(result.atrPctPercentile).toBeCloseTo(100 / 120);
    expect(result.bbWidthPercentile).toBeCloseTo(100 / 120);
  });

  it("calculates Donchian channels, volume and benchmark-relative strength", () => {
    const bars = risingBars(260);
    const result = calculateIndicatorsV2(bars, bars);
    expect(result.donchian20).toMatchObject({ high: 360, low: 339 });
    expect(result.donchian20.position).toBeCloseTo(20 / 21);
    expect(result.donchian55.position).toBeCloseTo(55 / 56);
    expect(result.volumeRatio).toBe(1);
    expect(result.upDownVolumeRatio).toBeNull();
    expect(result.relativeStrength60).toBeCloseTo(0);
  });

  it("aligns benchmark-relative strength by calendar date when markets miss different sessions", () => {
    const day = 86400;
    const stock = Array.from({ length: 61 }, (_, index) => {
      const close = 100 + index;
      return { timestamp: (10 + index) * day, high: close + 1, low: close - 1, close };
    });
    const benchmark = Array.from({ length: 61 }, (_, index) => {
      const close = 90 + index;
      return { timestamp: index * day, high: close + 1, low: close - 1, close };
    });
    const result = calculateIndicatorsV2(stock, benchmark);
    expect(result.relativeStrength60).toBeCloseTo(0.1);
  });

  it("aligns relative strength on shared session dates across market holidays", () => {
    const stock = Array.from({ length: 80 }, (_, index) => {
      const close = 100 + index;
      return { date: new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10), high: close + 1, low: close - 1, close };
    });
    const benchmark = stock.filter((_, index) => index % 9 !== 0).map((bar, index) => ({
      ...bar, close: 200 + Number(bar.date.slice(-2)) + index * 0.5,
    }));
    const benchmarkDates = new Set(benchmark.map(bar => bar.date));
    const common = stock.filter(bar => benchmarkDates.has(bar.date)).slice(-61);
    const benchmarkByDate = new Map(benchmark.map(bar => [bar.date, bar.close]));
    const expected = (common[common.length - 1].close / common[0].close - 1) -
      (benchmarkByDate.get(common[common.length - 1].date)! / benchmarkByDate.get(common[0].date)! - 1);
    expect(calculateIndicatorsV2(stock, benchmark).relativeStrength60).toBeCloseTo(expected);
  });

  it("uses open-to-previous-close gaps and withholds gap stats without open data", () => {
    const bars = risingBars(80);
    const withGaps = bars.map((bar, index) => {
      const open = index === 0 ? bar.close : (bar.close - 1) * 1.01;
      return { ...bar, open, high: Math.max(bar.high, open), low: Math.min(bar.low, open) };
    });
    const result = calculateIndicatorsV2(withGaps);
    expect(result.medianAbsGapPct).toBeCloseTo(1);
    expect(result.p95AbsGapPct).toBeCloseTo(1);
    expect(calculateIndicatorsV2(bars.map(({ open: _open, ...bar }) => bar)).medianAbsGapPct).toBeNull();
  });

  it("returns null for metrics whose lookback requirements are not met", () => {
    const result = calculateIndicatorsV2(risingBars(39), risingBars(39));
    expect(result.adx14).toBeNull();
    expect(result.atrPctPercentile).toBeNull();
    expect(result.bbWidthPercentile).toBeNull();
    expect(result.donchian55.high).toBeNull();
    expect(result.high52Week).toBeNull();
    expect(result.relativeStrength60).toBeNull();
  });

  it("rejects an invalid optional open without changing the legacy candle contract", () => {
    const bars = risingBars(40);
    bars[39] = { ...bars[39], open: bars[39].high + 1 };
    expect(() => calculateIndicatorsV2(bars)).toThrow("Invalid OHLC candle");
  });
});
