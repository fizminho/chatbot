import type { Candle } from "../indicators";

export type LoserTrendContext = "pullback_in_uptrend" | "breakdown" | "unknown";

export interface StabilisationSignals {
  higherLow: boolean;
  volumeContractionAfterSpike: boolean;
  rsiTurnedUp: boolean;
  reclaim: boolean;
}

export interface LoserTrendAssessment {
  trendContext: LoserTrendContext;
  sma50: number | null;
  sma50Slope: number | null;
  sma60: number | null;
  sma60Slope: number | null;
  sma200: number | null;
  sma200Slope: number | null;
  atr14: number | null;
  drawdownAtr: number | null;
  new20BarLowWithin3Bars: boolean | null;
  stabilisation: StabilisationSignals;
  stabilisationCount: number;
  requiredStabilisationCount: 2 | 3;
  stabilised: boolean;
}

const unavailableSignals = (): StabilisationSignals => ({
  higherLow: false,
  volumeContractionAfterSpike: false,
  rsiTurnedUp: false,
  reclaim: false,
});

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

function validCandles(candles: Candle[]): boolean {
  return candles.every(candle =>
    finite(candle.high) && finite(candle.low) && finite(candle.close) &&
    candle.low > 0 && candle.high >= candle.low && candle.close > 0 &&
    (candle.open === undefined || (finite(candle.open) && candle.open > 0 && candle.open >= candle.low && candle.open <= candle.high)) &&
    (candle.volume === undefined || (finite(candle.volume) && candle.volume >= 0))
  );
}

function mean(values: number[]): number | null {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function smaAt(values: number[], end: number, period: number): number | null {
  if (end + 1 < period) return null;
  return mean(values.slice(end - period + 1, end + 1));
}

function smaSlope(values: number[], period: number): number | null {
  const series: number[] = [];
  for (let end = values.length - 10; end < values.length; end++) {
    const value = smaAt(values, end, period);
    if (value === null) return null;
    series.push(value);
  }
  if (series.length !== 10) return null;
  const average = mean(series)!;
  let numerator = 0;
  let denominator = 0;
  for (let i = 0; i < series.length; i++) {
    numerator += (i - 4.5) * (series[i] - average);
    denominator += (i - 4.5) ** 2;
  }
  return denominator > 0 ? numerator / denominator : null;
}

function atr14(candles: Candle[]): number | null {
  if (candles.length < 14) return null;
  const ranges = candles.slice(-14).map((candle, offset) => {
    const index = candles.length - 14 + offset;
    const previousClose = candles[index - 1]?.close;
    return finite(previousClose)
      ? Math.max(candle.high - candle.low, Math.abs(candle.high - previousClose), Math.abs(candle.low - previousClose))
      : candle.high - candle.low;
  });
  return mean(ranges);
}

function rsiSeries(closes: number[], period = 14): Array<number | null> {
  const result: Array<number | null> = Array(closes.length).fill(null);
  if (closes.length <= period) return result;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const change = closes[i] - closes[i - 1];
    gain += Math.max(change, 0);
    loss += Math.max(-change, 0);
  }
  let averageGain = gain / period;
  let averageLoss = loss / period;
  const value = () => averageLoss === 0
    ? (averageGain === 0 ? 50 : 100)
    : averageGain === 0 ? 0 : 100 - 100 / (1 + averageGain / averageLoss);
  result[period] = value();
  for (let i = period + 1; i < closes.length; i++) {
    const change = closes[i] - closes[i - 1];
    averageGain = (averageGain * (period - 1) + Math.max(change, 0)) / period;
    averageLoss = (averageLoss * (period - 1) + Math.max(-change, 0)) / period;
    result[i] = value();
  }
  return result;
}

function volumeContractionAfterSpike(candles: Candle[]): boolean {
  if (candles.length < 26) return false;
  const lastIndex = candles.length - 1;
  const currentVolume = candles[lastIndex].volume;
  const priorVolumes = candles.slice(lastIndex - 20, lastIndex).map(candle => candle.volume);
  if (!finite(currentVolume) || priorVolumes.length !== 20 || !priorVolumes.every(finite)) return false;
  const average = mean(priorVolumes);
  if (average === null || average <= 0 || currentVolume >= 0.8 * average) return false;

  for (let index = Math.max(20, lastIndex - 5); index < lastIndex; index++) {
    const volume = candles[index].volume;
    const baseline = candles.slice(index - 20, index).map(candle => candle.volume);
    if (!finite(volume) || baseline.length !== 20 || !baseline.every(finite)) continue;
    const baselineAverage = mean(baseline);
    if (baselineAverage !== null && baselineAverage > 0 && volume >= 2 * baselineAverage) return true;
  }
  return false;
}

function new20BarLow(candles: Candle[]): boolean {
  if (candles.length < 22) return false;
  const start = Math.max(20, candles.length - 3);
  for (let index = start; index < candles.length; index++) {
    const priorLow = Math.min(...candles.slice(index - 20, index).map(candle => candle.low));
    if (candles[index].low <= priorLow) return true;
  }
  return false;
}

/**
 * Deterministic trend and stabilisation assessment. It never upgrades a verdict;
 * callers must combine it with the separate hard gates and drop-cause policy.
 */
export function assessLoserTrendAndStabilisation(
  candles: Candle[],
  dropCause: string,
  capitulationCandle?: Pick<Candle, "high" | "low"> | null,
): LoserTrendAssessment {
  const requiredStabilisationCount = dropCause === "drift_selloff" ? 3 : 2;
  const unknown: LoserTrendAssessment = {
    trendContext: "unknown",
    sma50: null, sma50Slope: null, sma60: null, sma60Slope: null, sma200: null, sma200Slope: null,
    atr14: null, drawdownAtr: null, new20BarLowWithin3Bars: null,
    stabilisation: unavailableSignals(), stabilisationCount: 0, requiredStabilisationCount, stabilised: false,
  };
  if (candles.length < 60 || !validCandles(candles)) return unknown;

  const closes = candles.map(candle => candle.close);
  const latest = candles[candles.length - 1];
  const lastIndex = candles.length - 1;
  const sma50 = smaAt(closes, lastIndex, 50);
  const sma50SlopeValue = smaSlope(closes, 50);
  const sma60 = smaAt(closes, lastIndex, 60);
  const sma60SlopeValue = smaSlope(closes, 60);
  const sma200 = smaAt(closes, lastIndex, 200);
  const sma200SlopeValue = candles.length >= 209 ? smaSlope(closes, 200) : null;
  const atr = atr14(candles);
  const high20 = Math.max(...candles.slice(-20).map(candle => candle.high));
  const drawdownAtr = atr !== null && atr > 0 ? (high20 - latest.close) / atr : null;
  const lowBreak = new20BarLow(candles);

  const breakdown = sma50 !== null && sma50SlopeValue !== null &&
    latest.close < sma50 && sma50SlopeValue < 0 && lowBreak;
  let uptrend = false;
  if (candles.length >= 200 && sma200 !== null) {
    uptrend = latest.close > sma200 || (sma200SlopeValue !== null && sma200SlopeValue >= 0);
  } else if (sma60 !== null && sma60SlopeValue !== null) {
    uptrend = latest.close > sma60 && sma60SlopeValue >= 0;
  }

  const trendContext: LoserTrendContext = breakdown
    ? "breakdown"
    : uptrend && drawdownAtr !== null && drawdownAtr >= 0.8 && drawdownAtr <= 2.5
      ? "pullback_in_uptrend"
      : "unknown";

  const previousThreeLow = Math.min(...candles.slice(-4, -1).map(candle => candle.low));
  const previousHigh = candles[candles.length - 2].high;
  const higherLow = latest.low > previousThreeLow || latest.close > previousHigh;
  const volumeContraction = volumeContractionAfterSpike(candles);
  const rsi = rsiSeries(closes);
  const currentRsi = rsi[lastIndex];
  const previousRsi = rsi[lastIndex - 1];
  const recentOversold = rsi.slice(-5).some(value => value !== null && value <= 35);
  const rsiTurnedUp = recentOversold && currentRsi !== null && previousRsi !== null && currentRsi > previousRsi;
  const sma5 = smaAt(closes, lastIndex, 5);
  const midpoint = capitulationCandle && finite(capitulationCandle.high) && finite(capitulationCandle.low) &&
    capitulationCandle.high >= capitulationCandle.low
    ? (capitulationCandle.high + capitulationCandle.low) / 2
    : null;
  const reclaim = sma5 !== null && midpoint !== null && latest.close > sma5 && latest.close > midpoint;
  const stabilisation: StabilisationSignals = {
    higherLow,
    volumeContractionAfterSpike: volumeContraction,
    rsiTurnedUp,
    reclaim,
  };
  const stabilisationCount = Object.values(stabilisation).filter(Boolean).length;

  return {
    trendContext, sma50, sma50Slope: sma50SlopeValue, sma60, sma60Slope: sma60SlopeValue,
    sma200, sma200Slope: sma200SlopeValue, atr14: atr, drawdownAtr, new20BarLowWithin3Bars: lowBreak,
    stabilisation, stabilisationCount, requiredStabilisationCount,
    stabilised: stabilisationCount >= requiredStabilisationCount,
  };
}
