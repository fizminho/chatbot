import type { Candle } from "./indicators";
import { calculateIndicators } from "./indicators";

export interface ChannelSnapshot {
  high: number | null;
  low: number | null;
  position: number | null;
}

export interface MacdSnapshot {
  line: number | null;
  signal: number | null;
  histogram: number | null;
  histogramSlope: number | null;
}

export interface IndicatorSnapshotV2 {
  barsAvailable: number;
  close: number | null;
  sma60: number | null;
  atr14: number | null;
  rsi14: number | null;
  adx14: number | null;
  macd: MacdSnapshot;
  sma20SlopeAtr: number | null;
  distanceSma20Atr: number | null;
  distanceSma60Atr: number | null;
  atrPctPercentile: number | null;
  bbWidthPercentile: number | null;
  donchian20: ChannelSnapshot;
  donchian55: ChannelSnapshot;
  volumeRatio: number | null;
  volumeAvailable: boolean;
  upVolume20: number | null;
  downVolume20: number | null;
  upDownVolumeRatio: number | null;
  high52Week: number | null;
  low52Week: number | null;
  /** Decimal excess return over the benchmark, e.g. 0.05 means +5 percentage points. */
  relativeStrength60: number | null;
  medianAbsGapPct: number | null;
  p95AbsGapPct: number | null;
}

const finite = (value: number | null | undefined): value is number =>
  value !== null && value !== undefined && Number.isFinite(value);

function smaSeries(values: number[], period: number): Array<number | null> {
  const result: Array<number | null> = Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) result[i] = sum / period;
  }
  return result;
}

function emaSeries(values: number[], period: number): Array<number | null> {
  const result: Array<number | null> = Array(values.length).fill(null);
  if (values.length < period) return result;
  let current = values.slice(0, period).reduce((sum, value) => sum + value, 0) / period;
  result[period - 1] = current;
  const alpha = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    current = values[i] * alpha + current * (1 - alpha);
    result[i] = current;
  }
  return result;
}

function trueRangeSeries(candles: Candle[]): number[] {
  return candles.map((candle, index) => {
    if (index === 0) return candle.high - candle.low;
    const previousClose = candles[index - 1].close;
    return Math.max(candle.high - candle.low, Math.abs(candle.high - previousClose), Math.abs(candle.low - previousClose));
  });
}

function atrSeries(candles: Candle[], period = 14): Array<number | null> {
  const result: Array<number | null> = Array(candles.length).fill(null);
  if (candles.length < period) return result;
  const ranges = trueRangeSeries(candles);
  let current = ranges.slice(0, period).reduce((sum, value) => sum + value, 0) / period;
  result[period - 1] = current;
  for (let i = period; i < ranges.length; i++) {
    current = (current * (period - 1) + ranges[i]) / period;
    result[i] = current;
  }
  return result;
}

function adx14(candles: Candle[]): number | null {
  if (candles.length < 40) return null;
  const tr: number[] = [];
  const plusDm: number[] = [];
  const minusDm: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const current = candles[i], previous = candles[i - 1];
    const up = current.high - previous.high;
    const down = previous.low - current.low;
    plusDm.push(up > down && up > 0 ? up : 0);
    minusDm.push(down > up && down > 0 ? down : 0);
    tr.push(Math.max(current.high - current.low, Math.abs(current.high - previous.close), Math.abs(current.low - previous.close)));
  }
  const period = 14;
  let trSmooth = tr.slice(0, period).reduce((sum, value) => sum + value, 0);
  let plusSmooth = plusDm.slice(0, period).reduce((sum, value) => sum + value, 0);
  let minusSmooth = minusDm.slice(0, period).reduce((sum, value) => sum + value, 0);
  const dx: number[] = [];
  for (let i = period - 1; i < tr.length; i++) {
    if (i >= period) {
      trSmooth = trSmooth - trSmooth / period + tr[i];
      plusSmooth = plusSmooth - plusSmooth / period + plusDm[i];
      minusSmooth = minusSmooth - minusSmooth / period + minusDm[i];
    }
    if (trSmooth <= 0) continue;
    const plusDi = 100 * plusSmooth / trSmooth;
    const minusDi = 100 * minusSmooth / trSmooth;
    const denominator = plusDi + minusDi;
    dx.push(denominator <= 0 ? 0 : 100 * Math.abs(plusDi - minusDi) / denominator);
  }
  if (dx.length < period) return null;
  let current = dx.slice(0, period).reduce((sum, value) => sum + value, 0) / period;
  for (let i = period; i < dx.length; i++) current = (current * (period - 1) + dx[i]) / period;
  return Number.isFinite(current) ? current : null;
}

function percentileRank(values: number[]): number | null {
  if (!values.length || values.some(value => !Number.isFinite(value))) return null;
  const current = values[values.length - 1];
  const atOrBelow = values.filter(value => value <= current).length;
  return atOrBelow / values.length * 100;
}

function percentile(values: number[], quantile: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.max(0, Math.min(sorted.length - 1, Math.ceil(quantile * sorted.length) - 1));
  return sorted[index];
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function channel(candles: Candle[], period: number): ChannelSnapshot {
  if (candles.length < period) return { high: null, low: null, position: null };
  const sample = candles.slice(-period);
  const high = Math.max(...sample.map(candle => candle.high));
  const low = Math.min(...sample.map(candle => candle.low));
  const close = sample[sample.length - 1].close;
  return { high, low, position: high === low ? 0.5 : Math.max(0, Math.min(1, (close - low) / (high - low))) };
}

function rollingBbWidthPercentile(closes: number[]): number | null {
  if (closes.length < 140) return null;
  const widths: number[] = [];
  for (let end = 19; end < closes.length; end++) {
    const sample = closes.slice(end - 19, end + 1);
    const middle = sample.reduce((sum, value) => sum + value, 0) / 20;
    if (middle <= 0) continue;
    const variance = sample.reduce((sum, value) => sum + (value - middle) ** 2, 0) / 20;
    widths.push(4 * Math.sqrt(variance) / middle);
  }
  return widths.length >= 120 ? percentileRank(widths.slice(-120)) : null;
}

function slope(values: number[]): number | null {
  if (values.length < 10) return null;
  const sample = values.slice(-10);
  const xMean = 4.5;
  const yMean = sample.reduce((sum, value) => sum + value, 0) / sample.length;
  let numerator = 0, denominator = 0;
  for (let i = 0; i < sample.length; i++) {
    numerator += (i - xMean) * (sample[i] - yMean);
    denominator += (i - xMean) ** 2;
  }
  return denominator > 0 ? numerator / denominator : null;
}

function macdSnapshot(closes: number[]): MacdSnapshot {
  if (closes.length < 35) return { line: null, signal: null, histogram: null, histogramSlope: null };
  const fast = emaSeries(closes, 12);
  const slow = emaSeries(closes, 26);
  const lineValues: number[] = [];
  for (let i = 0; i < closes.length; i++) {
    const fastValue = fast[i], slowValue = slow[i];
    if (finite(fastValue) && finite(slowValue)) lineValues.push(fastValue - slowValue);
  }
  const signalValues = emaSeries(lineValues, 9);
  const line = lineValues.length ? lineValues[lineValues.length - 1] : null;
  const signal = signalValues.length ? signalValues[signalValues.length - 1] : null;
  const histogram = finite(line) && finite(signal) ? line - signal : null;
  const previousLine = lineValues.length > 1 ? lineValues[lineValues.length - 2] : null;
  const previousSignal = signalValues.length > 1 ? signalValues[signalValues.length - 2] : null;
  const histogramSlope = finite(previousLine) && finite(previousSignal) && finite(histogram)
    ? histogram - (previousLine - previousSignal) : null;
  return { line, signal, histogram, histogramSlope };
}

/** Additive indicator set. Input candles are oldest-to-newest and use one adjusted OHLC scale. */
export function calculateIndicatorsV2(candles: Candle[], benchmarkCandles?: Candle[] | null): IndicatorSnapshotV2 {
  // Reuse the production validator and legacy ATR/SMA/Bollinger definitions.
  const legacy = calculateIndicators(candles);
  const closes = candles.map(candle => candle.close);
  const atrs = atrSeries(candles, 14);
  const currentAtr = legacy.atr14;
  const currentClose = closes.length ? closes[closes.length - 1] : null;
  const sma20 = smaSeries(closes, 20);
  const sma60 = smaSeries(closes, 60);
  const slopeValues = sma20.filter((value): value is number => finite(value));
  const rawSlope = candles.length >= 30 ? slope(slopeValues) : null;
  const sma20SlopeAtr = finite(rawSlope) && finite(currentAtr) && currentAtr > 0 ? rawSlope / currentAtr : null;
  const distanceSma20Atr = finite(currentClose) && finite(sma20[sma20.length - 1]) && finite(currentAtr) && currentAtr > 0
    ? (currentClose - sma20[sma20.length - 1]!) / currentAtr : null;
  const distanceSma60Atr = finite(currentClose) && finite(sma60[sma60.length - 1]) && finite(currentAtr) && currentAtr > 0
    ? (currentClose - sma60[sma60.length - 1]!) / currentAtr : null;

  const atrPercentValues = candles.map((candle, index) =>
    finite(atrs[index]) && candle.close > 0 ? atrs[index]! / candle.close * 100 : null
  ).filter((value): value is number => finite(value));
  const atrPctPercentile = candles.length >= 134 && atrPercentValues.length >= 120
    ? percentileRank(atrPercentValues.slice(-120)) : null;

  const bbWidthPercentile = rollingBbWidthPercentile(closes);
  const last20 = candles.slice(-20);
  const volumes = last20.map(candle => candle.volume);
  const validVolumes = volumes.length === 20 && volumes.every(value => finite(value));
  const averageVolume = validVolumes ? (volumes as number[]).reduce((sum, value) => sum + value, 0) / 20 : null;
  const volumeRatio = averageVolume !== null && averageVolume > 0 && finite(volumes[volumes.length - 1])
    ? volumes[volumes.length - 1]! / averageVolume : null;
  let upVolume = 0, downVolume = 0;
  if (validVolumes) {
    for (let i = candles.length - 20; i < candles.length; i++) {
      if (i === 0) continue;
      const volume = candles[i].volume ?? 0;
      if (candles[i].close > candles[i - 1].close) upVolume += volume;
      else if (candles[i].close < candles[i - 1].close) downVolume += volume;
    }
  }
  const upDownVolumeRatio = validVolumes && downVolume > 0 ? upVolume / downVolume : null;

  const gapValues: number[] = [];
  const gapStart = Math.max(1, candles.length - 60);
  for (let i = gapStart; i < candles.length; i++) {
    const open = candles[i].open;
    const previousClose = candles[i - 1].close;
    if (finite(open) && previousClose > 0) gapValues.push(Math.abs(open / previousClose - 1) * 100);
  }

  let relativeStrength60: number | null = null;
  if (benchmarkCandles && candles.length >= 61 && benchmarkCandles.length >= 61) {
    const stockHasDates = candles.every(candle => typeof candle.date === "string");
    const benchmarkHasDates = benchmarkCandles.every(candle => typeof candle.date === "string");
    if (stockHasDates && benchmarkHasDates) {
      const benchmarkByDate = new Map(benchmarkCandles.map(candle => [candle.date!, candle.close]));
      const common = candles.filter(candle => benchmarkByDate.has(candle.date!)).slice(-61);
      if (common.length >= 61) {
        const stockStart = common[0].close;
        const stockEnd = common[common.length - 1].close;
        const benchmarkStart = benchmarkByDate.get(common[0].date!)!;
        const benchmarkEnd = benchmarkByDate.get(common[common.length - 1].date!)!;
        if (stockStart > 0 && benchmarkStart > 0 && benchmarkEnd > 0) {
          relativeStrength60 = (stockEnd / stockStart - 1) - (benchmarkEnd / benchmarkStart - 1);
        }
      }
    } else {
      const stockHasTimestamps = candles.every(candle => finite(candle.timestamp));
      const benchmarkHasTimestamps = benchmarkCandles.every(candle => finite(candle.timestamp));
      if (stockHasTimestamps && benchmarkHasTimestamps) {
        const stockStart = candles[candles.length - 61];
        const stockEnd = candles[candles.length - 1];
        const benchmarkAtOrBefore = (timestamp: number) => benchmarkCandles
          .filter(candle => finite(candle.timestamp) && candle.timestamp <= timestamp)
          .slice(-1)[0] ?? null;
        const benchmarkStart = benchmarkAtOrBefore(stockStart.timestamp!);
        const benchmarkEnd = benchmarkAtOrBefore(stockEnd.timestamp!);
        if (benchmarkStart && benchmarkEnd && stockStart.close > 0 && benchmarkStart.close > 0) {
          relativeStrength60 = (stockEnd.close / stockStart.close - 1) -
            (benchmarkEnd.close / benchmarkStart.close - 1);
        }
      } else if (!stockHasDates && !benchmarkHasDates && !stockHasTimestamps && !benchmarkHasTimestamps) {
        // Synthetic, undated fixtures are assumed to be pre-aligned.
        const stockStart = candles[candles.length - 61].close;
        const benchmarkStart = benchmarkCandles[benchmarkCandles.length - 61].close;
        const benchmarkEnd = benchmarkCandles[benchmarkCandles.length - 1].close;
        if (stockStart > 0 && benchmarkStart > 0) {
          relativeStrength60 = (candles[candles.length - 1].close / stockStart - 1) -
            (benchmarkEnd / benchmarkStart - 1);
        }
      }
    }
  }

  const recent252 = candles.slice(-252);
  const high52Week = candles.length >= 252 ? Math.max(...recent252.map(candle => candle.high)) : null;
  const low52Week = candles.length >= 252 ? Math.min(...recent252.map(candle => candle.low)) : null;
  return {
    barsAvailable: candles.length,
    close: currentClose,
    sma60: legacy.sma[60],
    atr14: legacy.atr14,
    rsi14: legacy.rsi14,
    adx14: adx14(candles),
    macd: macdSnapshot(closes),
    sma20SlopeAtr,
    distanceSma20Atr,
    distanceSma60Atr,
    atrPctPercentile,
    bbWidthPercentile,
    donchian20: channel(candles, 20),
    donchian55: channel(candles, 55),
    volumeRatio,
    volumeAvailable: validVolumes,
    upVolume20: validVolumes ? upVolume : null,
    downVolume20: validVolumes ? downVolume : null,
    upDownVolumeRatio,
    high52Week,
    low52Week,
    relativeStrength60,
    medianAbsGapPct: gapValues.length >= 40 ? median(gapValues) : null,
    p95AbsGapPct: gapValues.length >= 40 ? percentile(gapValues, 0.95) : null,
  };
}
