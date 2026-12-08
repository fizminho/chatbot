import type { Candle } from "../indicators";

export type DecisionOutcomeHorizon = 5 | 20 | 60;
export interface DecisionOutcome {
  horizonDays: DecisionOutcomeHorizon;
  fwdReturnPct: number;
  maePct: number;
  mfePct: number;
  stopHit: boolean | null;
  tp1Hit: boolean | null;
  tp2Hit: boolean | null;
  /** Stop was hit and a later close recovered above entry within the first ten future sessions. */
  stopRegret10: boolean | null;
  resolvedAt: string;
}
export interface DecisionOutcomeInput {
  asOfDate: string;
  decisionClose: number;
  stop: number | null;
  tp1: number | null;
  tp2: number | null;
  candles: Candle[];
  resolvedAt?: string;
}

const HORIZONS: DecisionOutcomeHorizon[] = [5, 20, 60];
const validDate = (value: string | undefined): value is string => {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
};
const positive = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;

/**
 * Resolves only completed trading-bar horizons strictly after the decision candle.
 * Excursions and level hits use future highs/lows, never the decision-day candle.
 */
export function calculateDecisionOutcomes(input: DecisionOutcomeInput): DecisionOutcome[] {
  if (!validDate(input.asOfDate) || !positive(input.decisionClose) ||
      [input.stop, input.tp1, input.tp2].some(value => value !== null && !positive(value))) return [];

  const byDate = new Map<string, Candle>();
  for (const candle of input.candles) {
    if (!validDate(candle.date) || candle.date <= input.asOfDate ||
        !positive(candle.close) || !positive(candle.high) || !positive(candle.low) ||
        candle.high < candle.low || candle.close < candle.low || candle.close > candle.high) continue;
    byDate.set(candle.date, candle);
  }
  const future = [...byDate.values()].sort((a, b) => a.date!.localeCompare(b.date!));
  const resolvedAt = input.resolvedAt ?? new Date().toISOString();
  if (!Number.isFinite(Date.parse(resolvedAt))) return [];

  const results: DecisionOutcome[] = [];
  for (const horizonDays of HORIZONS) {
    if (future.length < horizonDays) continue;
    const window = future.slice(0, horizonDays);
    const end = window[window.length - 1];
    results.push({
      horizonDays,
      fwdReturnPct: (end.close / input.decisionClose - 1) * 100,
      maePct: (Math.min(...window.map(candle => candle.low)) / input.decisionClose - 1) * 100,
      mfePct: (Math.max(...window.map(candle => candle.high)) / input.decisionClose - 1) * 100,
      stopHit: input.stop === null ? null : window.some(candle => candle.low <= input.stop!),
      tp1Hit: input.tp1 === null ? null : window.some(candle => candle.high >= input.tp1!),
      tp2Hit: input.tp2 === null ? null : window.some(candle => candle.high >= input.tp2!),
      stopRegret10: input.stop === null || window.length < 10 ? null : (() => {
        const firstTen = window.slice(0, 10);
        const stopIndex = firstTen.findIndex(candle => candle.low <= input.stop!);
        return stopIndex < 0 ? false : firstTen.slice(stopIndex + 1).some(candle => candle.close > input.decisionClose);
      })(),
      resolvedAt,
    });
  }
  return results;
}
