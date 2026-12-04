import type { Candle } from "../indicators";

export type LoserOutcomeHorizon = 1 | 5 | 10 | 20;
export interface LoserOutcome {
  horizonDays: LoserOutcomeHorizon;
  fwdReturnPct: number;
  fwdExcessVsBenchmarkPct: number | null;
  maePct: number;
  mfePct: number;
  stopHit: boolean | null;
  resolvedAt: string;
}
export interface LoserOutcomeInput {
  asOfDate: string;
  decisionClose: number;
  stop: number | null;
  stockCandles: Candle[];
  benchmarkCandles: Candle[];
  resolvedAt?: string;
}
const HORIZONS: LoserOutcomeHorizon[] = [1, 5, 10, 20];
const finitePositive = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;
function dateMap(candles: Candle[]): Map<string, Candle> {
  const map = new Map<string, Candle>();
  for (const candle of candles) if (candle.date && /^\d{4}-\d{2}-\d{2}$/.test(candle.date)) map.set(candle.date, candle);
  return map;
}
/** Uses only candles strictly after the decision date; the decision-day candle is never counted forward. */
export function calculateLoserOutcomes(input: LoserOutcomeInput): LoserOutcome[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.asOfDate) || !finitePositive(input.decisionClose) ||
      input.stop !== null && (!finitePositive(input.stop) || input.stop >= input.decisionClose)) return [];
  const future = input.stockCandles
    .filter(candle => !!candle.date && candle.date > input.asOfDate &&
      finitePositive(candle.close) && finitePositive(candle.high) && finitePositive(candle.low) && candle.high >= candle.low)
    .sort((a, b) => a.date!.localeCompare(b.date!));
  const benchmarkByDate = dateMap(input.benchmarkCandles);
  const benchmarkBase = benchmarkByDate.get(input.asOfDate);
  const resolvedAt = input.resolvedAt ?? new Date().toISOString();
  const results: LoserOutcome[] = [];
  for (const horizonDays of HORIZONS) {
    if (future.length < horizonDays) continue;
    const window = future.slice(0, horizonDays);
    const end = window[window.length - 1];
    const fwdReturnPct = (end.close / input.decisionClose - 1) * 100;
    const maePct = (Math.min(...window.map(candle => candle.low)) / input.decisionClose - 1) * 100;
    const mfePct = (Math.max(...window.map(candle => candle.high)) / input.decisionClose - 1) * 100;
    const benchmarkEnd = end.date ? benchmarkByDate.get(end.date) : undefined;
    const benchmarkReturn = benchmarkBase && benchmarkEnd && finitePositive(benchmarkBase.close) && finitePositive(benchmarkEnd.close)
      ? (benchmarkEnd.close / benchmarkBase.close - 1) * 100 : null;
    results.push({
      horizonDays, fwdReturnPct,
      fwdExcessVsBenchmarkPct: benchmarkReturn === null ? null : fwdReturnPct - benchmarkReturn,
      maePct, mfePct,
      stopHit: input.stop === null ? null : window.some(candle => candle.low <= input.stop!),
      resolvedAt,
    });
  }
  return results;
}
