import { describe, expect, it } from "vitest";
import type { Candle } from "../src/calc/indicators";
import { calculateIndicators } from "../src/calc/indicators";
import { calculateIndicatorsV2 } from "../src/calc/indicators-v2";
import { classifyRegime, regimeInputFromIndicators } from "../src/calc/regime";
import { calculateBracketV2 } from "../src/calc/brackets-v2";
import { classifyTickMarket } from "../src/calc/ticks";
import { analyseStructure } from "../src/calc/structure";

function fixture(count = 150): Candle[] {
  return Array.from({ length: count }, (_, index) => {
    const close = 50 + index * 0.18 + Math.sin(index / 4) * 0.35;
    return {
      timestamp: Math.floor(Date.UTC(2026, 0, 1 + index) / 1000),
      date: new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10),
      open: close - 0.08,
      high: close + 0.45,
      low: close - 0.42,
      close,
      volume: 100_000 + index * 50,
    };
  });
}

describe("shared structure analysis", () => {
  it.each(["entry", "holding"] as const)("matches the existing indicator, regime and bracket composition for %s policy", targetPolicy => {
    const candles = fixture();
    const indicators = calculateIndicators(candles);
    const benchmarkCandles = null;
    const indicatorsV2 = calculateIndicatorsV2(candles, benchmarkCandles);
    const previous = calculateIndicatorsV2(candles.slice(0, -1), null);
    const regime = classifyRegime(regimeInputFromIndicators(indicatorsV2), regimeInputFromIndicators(previous));
    const bracketV2 = calculateBracketV2({
      assetType: "equity",
      currency: "USD",
      market: classifyTickMarket("USD", "NMS", "NasdaqGS"),
      last: candles[candles.length - 1].close,
      averageCost: 50,
      atr14: indicators.atr14,
      swingLow20: indicators.swing20.low,
      candles,
      indicatorsV2,
      regime: regime.regime,
      atrPctPercentile: indicatorsV2.atrPctPercentile,
      p95AbsGapPct: indicatorsV2.p95AbsGapPct,
      high52Week: indicatorsV2.high52Week,
      bollingerUpper20: indicators.bollinger20.upper,
      targetPolicy,
    });
    const actual = analyseStructure({
      candles,
      indicators,
      benchmarkCandles,
      currency: "USD",
      assetType: "equity",
      exchangeName: "NMS",
      fullExchangeName: "NasdaqGS",
      last: candles[candles.length - 1].close,
      averageCost: 50,
      targetPolicy,
    });
    expect(actual.indicatorsV2).toEqual(indicatorsV2);
    expect(actual.regime).toEqual(regime);
    expect(actual.bracketV2).toEqual(bracketV2);
  });

  it("uses the supplied prior regime snapshot when one is available", () => {
    const candles = fixture();
    const indicators = calculateIndicators(candles);
    const current = calculateIndicatorsV2(candles, null);
    const prior = regimeInputFromIndicators(calculateIndicatorsV2(candles.slice(0, -1), null));
    const actual = analyseStructure({
      candles,
      indicators,
      benchmarkCandles: null,
      currency: "MYR",
      assetType: "equity",
      exchangeName: "KLS",
      fullExchangeName: "Kuala Lumpur",
      last: candles[candles.length - 1].close,
      averageCost: 50,
      targetPolicy: "entry",
      previousRegimeInput: prior,
    });
    expect(actual.regime).toEqual(classifyRegime(regimeInputFromIndicators(current), prior));
  });
  it("preserves the Daily Losers Donchian-20 stop anchor", () => {
    const candles = fixture();
    const indicators = calculateIndicators(candles);
    const indicatorsV2 = calculateIndicatorsV2(candles, null);
    const regime = classifyRegime(regimeInputFromIndicators(indicatorsV2), null);
    const expected = calculateBracketV2({
      assetType: "equity", currency: "MYR", market: classifyTickMarket("MYR", "KLS", "Kuala Lumpur"),
      last: candles[candles.length - 1].close, averageCost: candles[candles.length - 1].close,
      atr14: indicatorsV2.atr14, swingLow20: indicatorsV2.donchian20.low, candles, indicatorsV2,
      regime: regime.regime, atrPctPercentile: indicatorsV2.atrPctPercentile,
      p95AbsGapPct: indicatorsV2.p95AbsGapPct, high52Week: indicatorsV2.high52Week,
      bollingerUpper20: indicators.bollinger20.upper, targetPolicy: "entry",
    });
    const actual = analyseStructure({
      candles, indicators, benchmarkCandles: null, currency: "MYR", assetType: "equity",
      exchangeName: "KLS", fullExchangeName: "Kuala Lumpur",
      last: candles[candles.length - 1].close, averageCost: candles[candles.length - 1].close,
      targetPolicy: "entry", swingLowSource: "donchian20",
    });
    expect(actual.bracketV2).toEqual(expected);
  });
  it("preserves an explicitly unavailable prior regime instead of deriving one from the last candle", () => {
    const candles = fixture();
    const indicators = calculateIndicators(candles);
    const current = calculateIndicatorsV2(candles, null);
    const actual = analyseStructure({
      candles, indicators, benchmarkCandles: null, currency: "USD", assetType: "equity",
      exchangeName: "NMS", fullExchangeName: "NasdaqGS",
      last: candles[candles.length - 1].close, averageCost: 50,
      targetPolicy: "holding", previousRegimeInput: null,
    });
    expect(actual.regime).toEqual(classifyRegime(regimeInputFromIndicators(current), null));
  });
});
