import type { Candle } from "./indicators";
import { calculateIndicators } from "./indicators";
import { calculateIndicatorsV2 } from "./indicators-v2";
import { classifyRegime, regimeInputFromIndicators } from "./regime";
import { calculateV2Features } from "./features";
import { calculateDecisionScore } from "./decision/score";

export type ResearchHorizon = 5 | 20 | 60;
export type LegacyTechnicalSignal = "Positive" | "Neutral" | "Negative";
export type V2ResearchBucket = "positive" | "mixed" | "negative";

export interface HistoricalResearchSnapshot {
  asOfDate: string;
  legacyTechnicalSignal: LegacyTechnicalSignal | null;
  v2ResearchScore: number | null;
  v2Coverage: number;
  regime: string;
  futureBarsAvailable: number;
}

export interface HistoricalResearchHorizonStats {
  horizonDays: ResearchHorizon;
  sampleCount: number;
  status: "ready" | "below_minimum" | "no_samples";
  averageForwardReturnPct: number | null;
  averageMaePct: number | null;
  averageMfePct: number | null;
  totalForwardReturnPct: number;
  totalMaePct: number;
  totalMfePct: number;
}

export interface HistoricalResearchGroup {
  basis: "legacy_technical_signal" | "v2_research_score";
  bucket: string;
  horizons: HistoricalResearchHorizonStats[];
}

export interface HistoricalSignalResearch {
  status: "available" | "insufficient_history";
  fromDate: string;
  toDate: string;
  snapshotsEvaluated: number;
  legacySignalSnapshots: number;
  v2ScoreSnapshots: number;
  minimumSampleCount: number;
  samplingIntervalSessions: number;
  snapshots: HistoricalResearchSnapshot[];
  groups: HistoricalResearchGroup[];
  notes: string[];
}

const HORIZONS: ResearchHorizon[] = [5, 20, 60];
const MINIMUM_SAMPLE_COUNT = 30;
const validDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
};
const finite = (value: number | null): value is number => value !== null && Number.isFinite(value);

interface Observation { forwardReturnPct: number; maePct: number; mfePct: number }

function stats(rows: Observation[], horizonDays: ResearchHorizon): HistoricalResearchHorizonStats {
  const sampleCount = rows.length;
  const ready = sampleCount >= MINIMUM_SAMPLE_COUNT;
  const average = (key: keyof Observation): number | null => ready
    ? rows.reduce((sum, row) => sum + row[key], 0) / sampleCount : null;
  return {
    horizonDays,
    sampleCount,
    status: sampleCount === 0 ? "no_samples" : ready ? "ready" : "below_minimum",
    averageForwardReturnPct: average("forwardReturnPct"),
    averageMaePct: average("maePct"),
    averageMfePct: average("mfePct"),
    totalForwardReturnPct: rows.reduce((sum, row) => sum + row.forwardReturnPct, 0),
    totalMaePct: rows.reduce((sum, row) => sum + row.maePct, 0),
    totalMfePct: rows.reduce((sum, row) => sum + row.mfePct, 0),
  };
}

/**
 * Point-in-time technical research, not a reconstruction of either full decision policy.
 * Each signal uses a candle prefix ending on its as-of date. Outcomes use only later candles.
 */
export function calculateHistoricalSignalResearch(
  candles: Array<Candle & { date: string }>,
  fromDate: string,
  toDate: string,
  samplingIntervalSessions = 1,
): HistoricalSignalResearch {
  if (!validDate(fromDate) || !validDate(toDate) || toDate < fromDate ||
      !Number.isInteger(samplingIntervalSessions) || samplingIntervalSessions < 1 || samplingIntervalSessions > 20) {
    throw new Error("Invalid historical research date range.");
  }
  const byDate = new Map<string, Candle & { date: string }>();
  for (const candle of candles) {
    if (!validDate(candle.date) || !finite(candle.close) || candle.close <= 0 ||
        !finite(candle.high) || !finite(candle.low) || candle.low <= 0 ||
        candle.high < candle.low || candle.close < candle.low || candle.close > candle.high) continue;
    byDate.set(candle.date, candle);
  }
  const ordered = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  const snapshots: HistoricalResearchSnapshot[] = [];
  const makeHorizonBuckets = (names: string[]) => new Map(names.map(name =>
    [name, new Map(HORIZONS.map(horizon => [horizon, [] as Observation[]] as const))] as const
  ));
  const legacyGroups = makeHorizonBuckets(["Positive", "Neutral", "Negative"]);
  const v2Groups = makeHorizonBuckets(["positive", "mixed", "negative"]);

  let inRangeIndex = 0;
  for (let index = 0; index < ordered.length; index++) {
    const candle = ordered[index];
    if (candle.date < fromDate || candle.date > toDate) continue;
    const sampleThisSession = inRangeIndex % samplingIntervalSessions === 0;
    inRangeIndex++;
    if (!sampleThisSession) continue;
    const prefix = ordered.slice(0, index + 1);
    const indicatorsV1 = calculateIndicators(prefix);
    const indicatorsV2 = calculateIndicatorsV2(prefix);
    const previousIndicators = index > 0 ? calculateIndicatorsV2(ordered.slice(0, index)) : null;
    const regime = classifyRegime(
      regimeInputFromIndicators(indicatorsV2),
      previousIndicators ? regimeInputFromIndicators(previousIndicators) : null,
    );
    const features = calculateV2Features({
      indicators: indicatorsV2,
      regime: regime.regime,
      stopLoss: null,
      riskReward1: null,
    });
    const scored = calculateDecisionScore(features, null);
    const future = ordered.slice(index + 1);
    snapshots.push({
      asOfDate: candle.date,
      legacyTechnicalSignal: indicatorsV1.signal.label,
      v2ResearchScore: finite(scored.score) ? scored.score : null,
      v2Coverage: scored.coverage,
      regime: regime.regime,
      futureBarsAvailable: future.length,
    });

    for (const horizonDays of HORIZONS) {
      if (future.length < horizonDays) continue;
      const window = future.slice(0, horizonDays);
      const last = window[window.length - 1];
      const observation: Observation = {
        forwardReturnPct: (last.close / candle.close - 1) * 100,
        maePct: (Math.min(...window.map(row => row.low)) / candle.close - 1) * 100,
        mfePct: (Math.max(...window.map(row => row.high)) / candle.close - 1) * 100,
      };
      if (indicatorsV1.signal.label) legacyGroups.get(indicatorsV1.signal.label)!.get(horizonDays)!.push(observation);
      if (finite(scored.score)) {
        const bucket: V2ResearchBucket = scored.score >= 0.25 ? "positive" : scored.score <= -0.25 ? "negative" : "mixed";
        v2Groups.get(bucket)!.get(horizonDays)!.push(observation);
      }
    }
  }

  const buildGroups = (
    basis: HistoricalResearchGroup["basis"],
    source: Map<string, Map<ResearchHorizon, Observation[]>>,
  ): HistoricalResearchGroup[] => [...source.entries()].map(([bucket, byHorizon]) => ({
    basis,
    bucket,
    horizons: HORIZONS.map(horizon => stats(byHorizon.get(horizon) ?? [], horizon)),
  }));
  const groups = [
    ...buildGroups("legacy_technical_signal", legacyGroups),
    ...buildGroups("v2_research_score", v2Groups),
  ];
  return {
    status: snapshots.length ? "available" : "insufficient_history",
    fromDate,
    toDate,
    snapshotsEvaluated: snapshots.length,
    legacySignalSnapshots: snapshots.filter(row => row.legacyTechnicalSignal !== null).length,
    v2ScoreSnapshots: snapshots.filter(row => row.v2ResearchScore !== null).length,
    minimumSampleCount: MINIMUM_SAMPLE_COUNT,
    samplingIntervalSessions,
    snapshots,
    groups,
    notes: [
      "Legacy technical signal means the existing indicator label only; it is not the full decision_v1 action.",
      "V2 research score is the production technical feature score only; it is not decidePosition or the full decision_v2.0 action.",
      "Historical portfolio gates, position sizing, trailing state, news, fundamentals, event dates, fees and historical FX are not reconstructed.",
      "Every score uses only candles dated on or before its as-of date. Forward outcomes use candles strictly after that date.",
      "Forward windows overlap across sampled snapshots, so sample counts are descriptive and are not independent observations.",
      "Average outcome metrics are withheld until a bucket reaches 30 completed observations. These are descriptive results, not probabilities or proof of predictive performance.",
      "Relative strength is unavailable because no historical benchmark series is supplied; missing features reduce coverage.",
    ],
  };
}
