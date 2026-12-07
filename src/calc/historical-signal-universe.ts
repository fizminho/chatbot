import type { HistoricalResearchGroup, HistoricalResearchHorizonStats, HistoricalSignalResearch, ResearchHorizon } from "./historical-signal-research";

export interface HistoricalUniverseTickerResult {
  ticker: string;
  yahooSymbol: string;
  source: "yahoo" | "cache" | null;
  historyFrom: string | null;
  historyTo: string | null;
  status: "available" | "insufficient_history" | "unavailable";
  snapshotsEvaluated: number;
  legacySignalSnapshots: number;
  v2ScoreSnapshots: number;
  error?: string;
}

export interface HistoricalUniverseHorizonDiagnostics {
  completedObservations: number;
  pendingObservations: number;
  distinctTickerCount: number;
  distinctDateCount: number;
}
export interface HistoricalUniverseResearchGroup extends HistoricalResearchGroup {
  horizons: Array<HistoricalResearchHorizonStats & HistoricalUniverseHorizonDiagnostics>;
}

export interface HistoricalUniverseResearch {
  status: "available" | "partial" | "unavailable";
  fromDate: string;
  toDate: string;
  requestedTickerCount: number;
  successfulTickerCount: number;
  failedTickerCount: number;
  totalSnapshotsEvaluated: number;
  legacySignalSnapshots: number;
  v2ScoreSnapshots: number;
  minimumSampleCount: number;
  groups: HistoricalUniverseResearchGroup[];
  tickers: HistoricalUniverseTickerResult[];
  notes: string[];
}

const HORIZONS: ResearchHorizon[] = [5, 20, 60];
const MINIMUM_SAMPLE_COUNT = 30;

interface Accumulator {
  count: number;
  forward: number;
  mae: number;
  mfe: number;
}

function emptyAccumulator(): Accumulator {
  return { count: 0, forward: 0, mae: 0, mfe: 0 };
}

function toStats(value: Accumulator, horizonDays: ResearchHorizon): HistoricalResearchHorizonStats {
  const ready = value.count >= MINIMUM_SAMPLE_COUNT;
  return {
    horizonDays,
    sampleCount: value.count,
    status: value.count === 0 ? "no_samples" : ready ? "ready" : "below_minimum",
    averageForwardReturnPct: ready ? value.forward / value.count : null,
    averageMaePct: ready ? value.mae / value.count : null,
    averageMfePct: ready ? value.mfe / value.count : null,
    totalForwardReturnPct: value.forward,
    totalMaePct: value.mae,
    totalMfePct: value.mfe,
  };
}

/** Pools raw sums and counts, never averages of per-ticker averages. */
export function aggregateHistoricalSignalResearch(input: {
  fromDate: string;
  toDate: string;
  tickers: Array<{ ticker: string; yahooSymbol: string; source: "yahoo" | "cache"; historyFrom: string | null; historyTo: string | null; research: HistoricalSignalResearch }>;
  failed: Array<{ ticker: string; yahooSymbol: string; error: string }>;
}): HistoricalUniverseResearch {
  const buckets = new Map<string, { basis: HistoricalResearchGroup["basis"]; bucket: string; horizons: Map<ResearchHorizon, Accumulator> }>();
  const ensure = (basis: HistoricalResearchGroup["basis"], bucket: string) => {
    const key = basis + ":" + bucket;
    let current = buckets.get(key);
    if (!current) {
      current = { basis, bucket, horizons: new Map(HORIZONS.map(horizon => [horizon, emptyAccumulator()])) };
      buckets.set(key, current);
    }
    return current;
  };
  const tickerResults: HistoricalUniverseTickerResult[] = input.tickers.map(item => {
    for (const group of item.research.groups) {
      const target = ensure(group.basis, group.bucket);
      for (const row of group.horizons) {
        const sum = target.horizons.get(row.horizonDays)!;
        sum.count += row.sampleCount;
        sum.forward += row.totalForwardReturnPct;
        sum.mae += row.totalMaePct;
        sum.mfe += row.totalMfePct;
      }
    }
    return {
      ticker: item.ticker,
      yahooSymbol: item.yahooSymbol,
      source: item.source,
      historyFrom: item.historyFrom,
      historyTo: item.historyTo,
      status: item.research.status,
      snapshotsEvaluated: item.research.snapshotsEvaluated,
      legacySignalSnapshots: item.research.legacySignalSnapshots,
      v2ScoreSnapshots: item.research.v2ScoreSnapshots,
    };
  });
  tickerResults.push(...input.failed.map(item => ({
    ...item,
    source: null,
    historyFrom: null,
    historyTo: null,
    status: "unavailable" as const,
    snapshotsEvaluated: 0,
    legacySignalSnapshots: 0,
    v2ScoreSnapshots: 0,
  })));
  const diagnostics = new Map<string, Map<ResearchHorizon, {
    pending: number; tickers: Set<string>; dates: Set<string>;
  }>>();
  const ensureDiagnostics = (basis: HistoricalResearchGroup["basis"], bucket: string) => {
    const key = basis + ":" + bucket;
    let byHorizon = diagnostics.get(key);
    if (!byHorizon) {
      byHorizon = new Map(HORIZONS.map(horizon => [horizon, {
        pending: 0, tickers: new Set<string>(), dates: new Set<string>(),
      }]));
      diagnostics.set(key, byHorizon);
    }
    return byHorizon;
  };
  for (const item of input.tickers) {
    for (const snapshot of item.research.snapshots) {
      const memberships: Array<[HistoricalResearchGroup["basis"], string]> = [];
      if (snapshot.legacyTechnicalSignal) memberships.push(["legacy_technical_signal", snapshot.legacyTechnicalSignal]);
      if (snapshot.v2ResearchScore !== null && Number.isFinite(snapshot.v2ResearchScore)) {
        memberships.push(["v2_research_score", snapshot.v2ResearchScore >= 0.25 ? "positive" : snapshot.v2ResearchScore <= -0.25 ? "negative" : "mixed"]);
      }
      for (const [basis, bucket] of memberships) {
        const byHorizon = ensureDiagnostics(basis, bucket);
        for (const horizon of HORIZONS) {
          const entry = byHorizon.get(horizon)!;
          if (snapshot.futureBarsAvailable < horizon) entry.pending++;
          else {
            entry.tickers.add(item.ticker);
            entry.dates.add(snapshot.asOfDate);
          }
        }
      }
    }
  }
  const groups: HistoricalUniverseResearchGroup[] = [...buckets.values()].map(group => ({
    basis: group.basis,
    bucket: group.bucket,
    horizons: HORIZONS.map(horizon => {
      const stats = toStats(group.horizons.get(horizon)!, horizon);
      const coverage = diagnostics.get(group.basis + ":" + group.bucket)?.get(horizon);
      return {
        ...stats,
        completedObservations: stats.sampleCount,
        pendingObservations: coverage?.pending ?? 0,
        distinctTickerCount: coverage?.tickers.size ?? 0,
        distinctDateCount: coverage?.dates.size ?? 0,
      };
    }),
  }));
  const successfulTickerCount = input.tickers.length;
  return {
    status: successfulTickerCount === 0 ? "unavailable" : input.failed.length ? "partial" : "available",
    fromDate: input.fromDate,
    toDate: input.toDate,
    requestedTickerCount: tickerResults.length,
    successfulTickerCount,
    failedTickerCount: input.failed.length,
    totalSnapshotsEvaluated: input.tickers.reduce((sum, item) => sum + item.research.snapshotsEvaluated, 0),
    legacySignalSnapshots: input.tickers.reduce((sum, item) => sum + item.research.legacySignalSnapshots, 0),
    v2ScoreSnapshots: input.tickers.reduce((sum, item) => sum + item.research.v2ScoreSnapshots, 0),
    minimumSampleCount: MINIMUM_SAMPLE_COUNT,
    groups,
    tickers: tickerResults,
    notes: [
      "This pools technical research across the submitted tickers; it is not a full historical V1/V2 decision-policy replay.",
      "Legacy technical signals are indicator labels only. V2 buckets use the production technical feature score, not the full decision_v2.0 action.",
      "Each ticker's score uses only candles dated on or before its as-of date; forward outcomes use only later candles.",
      "Longer forward windows overlap across sampled ticker dates, and the same market regime may affect several tickers. Pooled sample counts are not independent observations or statistical significance.",
      "Average metrics are withheld until the pooled bucket has at least 30 completed ticker-date observations per horizon.",
      "No historical fundamentals, news, event calendar, portfolio sizing, trailing stops, fees or historical FX are reconstructed.",
      "Results are descriptive research, not probabilities, trade instructions or activation evidence. Decision flags are not activation evidence.",
    ],
  };
}
