/**
 * Decision-quality report (brief §6.3 / §17.1). Pure and descriptive: every figure is a
 * historical observation from resolved journal outcomes, never a predictive claim.
 * Buckets with fewer than DECISION_QUALITY_MIN_SAMPLE resolved observations expose only
 * their count and an "insufficient_sample" status; no percentages or comparisons are shown.
 */
export const DECISION_QUALITY_MIN_SAMPLE = 30;
export const DEFENSIVE_ACTIONS = ["REDUCE_RISK", "TRIM_REVIEW", "EXIT_REVIEW"] as const;
export const EXPOSURE_ACTIONS = ["HOLD", "HOLD_NO_ADD", "ADD_CANDIDATE"] as const;

export interface DecisionQualityRow {
  action: string;
  regime: string | null;
  conviction: string | null;
  close: number;
  stop: number | null;
  /** Resolved forward return at the report horizon; null rows are excluded from outcome metrics. */
  fwdReturnPct: number | null;
  stopHit: boolean | null;
}

export type DecisionQualityStatus = "ok" | "insufficient_sample";

export interface DecisionQualityBucket {
  key: string;
  /** Resolved observations in this bucket. */
  n: number;
  status: DecisionQualityStatus;
  avgForwardReturnPct: number | null;
  stopHitRatePct: number | null;
  /** Defensive actions only: share of observations where price fell further after the decision. */
  defensiveFallRatePct: number | null;
  /** Exposure actions only: mean forward return divided by the decision's own stop distance (R). */
  expectancyR: number | null;
  /** Observations with a usable stop distance, i.e. the sample behind expectancyR. */
  expectancyN: number;
}

export interface DecisionQualityReport {
  horizonDays: number;
  minSample: number;
  byAction: DecisionQualityBucket[];
  byRegime: DecisionQualityBucket[];
  conviction: {
    high: DecisionQualityBucket;
    low: DecisionQualityBucket;
    comparable: boolean;
    highMinusLowAvgForwardReturnPct: number | null;
  };
  unavailable: Array<{ metric: string; reason: string }>;
  sampleStatement: string;
}

const round2 = (value: number): number => Math.round(value * 100) / 100;
const mean = (values: number[]): number | null =>
  values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;

/** Percent stop distance from the decision close; null when the stop is not a valid level below close. */
function stopDistancePct(row: DecisionQualityRow): number | null {
  if (
    row.stop === null ||
    !Number.isFinite(row.stop) ||
    !Number.isFinite(row.close) ||
    row.close <= 0 ||
    row.stop <= 0 ||
    row.stop >= row.close
  )
    return null;
  return ((row.close - row.stop) / row.close) * 100;
}

function buildBucket(key: string, rows: DecisionQualityRow[]): DecisionQualityBucket {
  const resolved = rows.filter(row => row.fwdReturnPct !== null && Number.isFinite(row.fwdReturnPct));
  const n = resolved.length;
  const status: DecisionQualityStatus = n >= DECISION_QUALITY_MIN_SAMPLE ? "ok" : "insufficient_sample";
  const defensive = (DEFENSIVE_ACTIONS as readonly string[]).includes(key);
  const exposure = (EXPOSURE_ACTIONS as readonly string[]).includes(key);
  const stopKnown = resolved.filter(row => row.stopHit !== null);
  const rValues = exposure
    ? resolved.flatMap(row => {
        const risk = stopDistancePct(row);
        return risk === null ? [] : [(row.fwdReturnPct as number) / risk];
      })
    : [];
  const visible = status === "ok";
  return {
    key,
    n,
    status,
    avgForwardReturnPct: visible
      ? round2(mean(resolved.map(row => row.fwdReturnPct as number)) as number)
      : null,
    stopHitRatePct:
      visible && stopKnown.length
        ? round2((stopKnown.filter(row => row.stopHit === true).length / stopKnown.length) * 100)
        : null,
    defensiveFallRatePct:
      visible && defensive
        ? round2((resolved.filter(row => (row.fwdReturnPct as number) < 0).length / n) * 100)
        : null,
    expectancyR: visible && exposure && rValues.length ? round2(mean(rValues) as number) : null,
    expectancyN: exposure ? rValues.length : 0,
  };
}

function groupBy(
  rows: DecisionQualityRow[],
  keyOf: (row: DecisionQualityRow) => string,
): Map<string, DecisionQualityRow[]> {
  const groups = new Map<string, DecisionQualityRow[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const bucket = groups.get(key);
    if (bucket) bucket.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

/** Builds the per-action, per-regime and conviction-calibration view for one horizon. */
export function buildDecisionQualityReport(
  rows: DecisionQualityRow[],
  horizonDays: number,
): DecisionQualityReport {
  const byAction = [...groupBy(rows, row => row.action).entries()]
    .map(([key, group]) => buildBucket(key, group))
    .sort((a, b) => b.n - a.n || a.key.localeCompare(b.key));
  const byRegime = [...groupBy(rows, row => row.regime || "unknown").entries()]
    .map(([key, group]) => buildBucket(key, group))
    .sort((a, b) => b.n - a.n || a.key.localeCompare(b.key));
  const convictionRows = (level: string) => rows.filter(row => row.conviction === level);
  const high = buildBucket("high", convictionRows("high"));
  const low = buildBucket("low", convictionRows("low"));
  const comparable = high.status === "ok" && low.status === "ok";
  return {
    horizonDays,
    minSample: DECISION_QUALITY_MIN_SAMPLE,
    byAction,
    byRegime,
    conviction: {
      high,
      low,
      comparable,
      highMinusLowAvgForwardReturnPct:
        comparable && high.avgForwardReturnPct !== null && low.avgForwardReturnPct !== null
          ? round2(high.avgForwardReturnPct - low.avgForwardReturnPct)
          : null,
    },
    unavailable: [
      {
        metric: "stop_out_regret",
        reason:
          "Requires the post-stop price path (recovery above entry within 10 bars), which the outcome table does not store.",
      },
      {
        metric: "whipsaw_rate",
        reason: "Reported separately as actionFlipRates per policy version; not duplicated here.",
      },
    ],
    sampleStatement: `Percentages and comparisons are shown only for buckets with at least ${DECISION_QUALITY_MIN_SAMPLE} resolved observations at the ${horizonDays}-bar horizon. These are descriptive journal observations, not predictive guarantees.`,
  };
}
