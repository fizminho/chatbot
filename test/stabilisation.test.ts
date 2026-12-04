import { describe, expect, it } from "vitest";
import { assessLoserTrendAndStabilisation } from "../src/calc/losers/stabilisation";
import type { Candle } from "../src/calc/indicators";

function rising(count = 230): Candle[] {
  return Array.from({ length: count }, (_, i) => {
    const close = 100 + i * 0.2;
    return { high: close + 1, low: close - 1, close, volume: 1000 };
  });
}
function falling(count = 100): Candle[] {
  return Array.from({ length: count }, (_, i) => {
    const close = 200 - i * 0.5;
    return { high: close + 0.5, low: close - 0.5, close, volume: 1000 };
  });
}

describe("Daily Losers trend context", () => {
  it("recognises a measured pullback while the long-term trend remains positive", () => {
    const candles = rising();
    const last = candles.length - 1;
    candles[last] = { high: candles[last - 1].close - 1.5, low: candles[last - 1].close - 3, close: candles[last - 1].close - 2, volume: 1000 };
    const result = assessLoserTrendAndStabilisation(candles, "market_wide");
    expect(result.trendContext).toBe("pullback_in_uptrend");
    expect(result.drawdownAtr).toBeGreaterThanOrEqual(0.8);
    expect(result.drawdownAtr).toBeLessThanOrEqual(2.5);
  });

  it("flags a confirmed breakdown only when price, SMA50 slope and a recent 20-bar low agree", () => {
    const candles = falling();
    const result = assessLoserTrendAndStabilisation(candles, "drift_selloff");
    expect(result.trendContext).toBe("breakdown");
    expect(result.new20BarLowWithin3Bars).toBe(true);
  });

  it("returns unknown rather than guessing with insufficient history", () => {
    const result = assessLoserTrendAndStabilisation(rising(59), "gap_event");
    expect(result.trendContext).toBe("unknown");
    expect(result.stabilised).toBe(false);
    expect(result.sma60).toBeNull();
  });

  it("requires three stabilisation signals for drift selloffs and two for other causes", () => {
    const candles = rising();
    const previous = candles[candles.length - 2];
    candles[candles.length - 1] = { high: previous.close + 2, low: previous.low + 1, close: previous.close + 1, volume: 500 };
    const drift = assessLoserTrendAndStabilisation(candles, "drift_selloff");
    const other = assessLoserTrendAndStabilisation(candles, "market_wide");
    expect(drift.requiredStabilisationCount).toBe(3);
    expect(other.requiredStabilisationCount).toBe(2);
    expect(drift.stabilised).toBe(drift.stabilisationCount >= 3);
    expect(other.stabilised).toBe(other.stabilisationCount >= 2);
  });

  it("detects volume contraction only after a recent 2x volume spike", () => {
    const candles = rising(80);
    candles[candles.length - 2].volume = 3000;
    candles[candles.length - 1].volume = 500;
    const result = assessLoserTrendAndStabilisation(candles, "market_wide");
    expect(result.stabilisation.volumeContractionAfterSpike).toBe(true);
  });

  it("does not treat low volume alone as contraction without a prior spike", () => {
    const candles = rising(80);
    candles[candles.length - 1].volume = 500;
    const result = assessLoserTrendAndStabilisation(candles, "market_wide");
    expect(result.stabilisation.volumeContractionAfterSpike).toBe(false);
  });

  it("requires both SMA5 and capitulation midpoint for the reclaim signal", () => {
    const candles = rising(80);
    const noCandle = assessLoserTrendAndStabilisation(candles, "capitulation");
    const withCandle = assessLoserTrendAndStabilisation(candles, "capitulation", { high: 110, low: 100 });
    expect(noCandle.stabilisation.reclaim).toBe(false);
    expect(withCandle.stabilisation.reclaim).toBe(true);
  });

  it("fails closed on malformed candles and missing volume/RSI evidence", () => {
    const malformed = rising(80);
    malformed[10].close = Number.NaN;
    expect(assessLoserTrendAndStabilisation(malformed, "drift_selloff").trendContext).toBe("unknown");
    const missingVolume = rising(80).map(({ volume: _volume, ...candle }) => candle);
    expect(assessLoserTrendAndStabilisation(missingVolume, "market_wide").stabilisation.volumeContractionAfterSpike).toBe(false);
  });
});
