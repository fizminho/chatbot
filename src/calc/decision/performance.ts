import type { D1Database } from "../../types";
import { buildLoserEvaluation, type LoserEvaluationBucket } from "../losers/evaluation";

export interface DecisionPerformanceBucket {
  policyVersion: string;
  horizonDays: 5 | 20 | 60;
  dimension: "action" | "regime" | "coverage";
  bucket: string;
  sampleCount: number;
  avgForwardReturnPct: number | null;
  avgMaePct: number | null;
  avgMfePct: number | null;
  stopHitRatePct: number | null;
  tp1HitRatePct: number | null;
  tp2HitRatePct: number | null;
  stopRegret10RatePct: number | null;
  stopRegret10SampleCount: number;
}

export interface DecisionPerformanceUnresolved {
  horizonDays: 5 | 20 | 60;
  journalRows: number;
  resolvedRows: number;
  unresolvedRows: number;
}

export interface DecisionPerformanceDefensive {
  policyVersion: string;
  action: string;
  horizonDays: 5 | 20 | 60;
  sampleCount: number;
  avgMaePct: number | null;
  stopRegret10RatePct: number | null;
  stopRegret10SampleCount: number;
}

export interface DecisionPerformanceBreakdown {
  minimumSample: 30;
  unresolvedByHorizon: DecisionPerformanceUnresolved[];
  buckets: DecisionPerformanceBucket[];
  defensiveActions: DecisionPerformanceDefensive[];
  loserBaseline: LoserEvaluationBucket[];
  notes: string[];
}

const roundPct = (value: number | null): number | null =>
  value === null || !Number.isFinite(value) ? null : Math.round(value * 100) / 100;

/**
 * Compact, read-only analytics over the existing decision journal and outcome
 * tables. Coverage is shown as a coverage bucket, not relabelled as data quality:
 * the journal does not currently persist a separate canonical data-quality bucket.
 */
export async function getDecisionPerformanceBreakdown(db: D1Database): Promise<DecisionPerformanceBreakdown> {
  const [unresolvedResult, bucketResult, defensiveResult, loserResult] = await Promise.all([
    db.prepare(`SELECT h.horizon_days,
      COUNT(DISTINCT j.id) AS journal_rows,
      COUNT(DISTINCT o.journal_id) AS resolved_rows
      FROM (SELECT 5 AS horizon_days UNION ALL SELECT 20 UNION ALL SELECT 60) h
      LEFT JOIN decision_journal j ON 1=1
      LEFT JOIN decision_outcome o ON o.journal_id=j.id AND o.horizon_days=h.horizon_days
      GROUP BY h.horizon_days ORDER BY h.horizon_days`)
      .all<{horizon_days:5|20|60;journal_rows:number;resolved_rows:number}>(),
    db.prepare(`SELECT j.policy_version,o.horizon_days,'action' AS dimension,
      COALESCE(NULLIF(j.action,''),'unknown') AS bucket,COUNT(*) AS sample_count,
      AVG(o.fwd_return_pct) AS avg_forward_return_pct,AVG(o.mae_pct) AS avg_mae_pct,
      AVG(o.mfe_pct) AS avg_mfe_pct,
      AVG(CASE WHEN o.stop_hit IS NOT NULL THEN CAST(o.stop_hit AS REAL) END)*100 AS stop_hit_rate_pct,
      AVG(CASE WHEN o.tp1_hit IS NOT NULL THEN CAST(o.tp1_hit AS REAL) END)*100 AS tp1_hit_rate_pct,
      AVG(CASE WHEN o.tp2_hit IS NOT NULL THEN CAST(o.tp2_hit AS REAL) END)*100 AS tp2_hit_rate_pct,
      AVG(CASE WHEN o.stop_regret_10 IS NOT NULL THEN CAST(o.stop_regret_10 AS REAL) END)*100 AS stop_regret_10_rate_pct,
      SUM(CASE WHEN o.stop_regret_10 IS NOT NULL THEN 1 ELSE 0 END) AS stop_regret_10_sample_count
      FROM decision_outcome o JOIN decision_journal j ON j.id=o.journal_id
      WHERE o.horizon_days IN (5,20,60)
      GROUP BY j.policy_version,o.horizon_days,COALESCE(NULLIF(j.action,''),'unknown')
      UNION ALL
      SELECT j.policy_version,o.horizon_days,'regime' AS dimension,
      COALESCE(NULLIF(j.regime,''),'unknown') AS bucket,COUNT(*) AS sample_count,
      AVG(o.fwd_return_pct),AVG(o.mae_pct),AVG(o.mfe_pct),
      AVG(CASE WHEN o.stop_hit IS NOT NULL THEN CAST(o.stop_hit AS REAL) END)*100,
      AVG(CASE WHEN o.tp1_hit IS NOT NULL THEN CAST(o.tp1_hit AS REAL) END)*100,
      AVG(CASE WHEN o.tp2_hit IS NOT NULL THEN CAST(o.tp2_hit AS REAL) END)*100,
      AVG(CASE WHEN o.stop_regret_10 IS NOT NULL THEN CAST(o.stop_regret_10 AS REAL) END)*100,
      SUM(CASE WHEN o.stop_regret_10 IS NOT NULL THEN 1 ELSE 0 END)
      FROM decision_outcome o JOIN decision_journal j ON j.id=o.journal_id
      WHERE o.horizon_days IN (5,20,60)
      GROUP BY j.policy_version,o.horizon_days,COALESCE(NULLIF(j.regime,''),'unknown')
      UNION ALL
      SELECT j.policy_version,o.horizon_days,'coverage' AS dimension,
      CASE WHEN j.coverage IS NULL THEN 'unknown'
        WHEN j.coverage < 0.6 THEN 'low'
        WHEN j.coverage < 0.8 THEN 'medium'
        ELSE 'high' END AS bucket,COUNT(*) AS sample_count,
      AVG(o.fwd_return_pct),AVG(o.mae_pct),AVG(o.mfe_pct),
      AVG(CASE WHEN o.stop_hit IS NOT NULL THEN CAST(o.stop_hit AS REAL) END)*100,
      AVG(CASE WHEN o.tp1_hit IS NOT NULL THEN CAST(o.tp1_hit AS REAL) END)*100,
      AVG(CASE WHEN o.tp2_hit IS NOT NULL THEN CAST(o.tp2_hit AS REAL) END)*100,
      AVG(CASE WHEN o.stop_regret_10 IS NOT NULL THEN CAST(o.stop_regret_10 AS REAL) END)*100,
      SUM(CASE WHEN o.stop_regret_10 IS NOT NULL THEN 1 ELSE 0 END)
      FROM decision_outcome o JOIN decision_journal j ON j.id=o.journal_id
      WHERE o.horizon_days IN (5,20,60)
      GROUP BY j.policy_version,o.horizon_days,
        CASE WHEN j.coverage IS NULL THEN 'unknown'
          WHEN j.coverage < 0.6 THEN 'low'
          WHEN j.coverage < 0.8 THEN 'medium' ELSE 'high' END
      ORDER BY policy_version,horizon_days,dimension,bucket`)
      .all<{
        policy_version:string;horizon_days:5|20|60;dimension:"action"|"regime"|"coverage";bucket:string;
        sample_count:number;avg_forward_return_pct:number|null;avg_mae_pct:number|null;avg_mfe_pct:number|null;
        stop_hit_rate_pct:number|null;tp1_hit_rate_pct:number|null;tp2_hit_rate_pct:number|null;
        stop_regret_10_rate_pct:number|null;stop_regret_10_sample_count:number;
      }>(),
    db.prepare(`SELECT j.policy_version,j.action,o.horizon_days,COUNT(*) AS sample_count,
      AVG(o.mae_pct) AS avg_mae_pct,
      AVG(CASE WHEN o.stop_regret_10 IS NOT NULL THEN CAST(o.stop_regret_10 AS REAL) END)*100 AS stop_regret_10_rate_pct,
      SUM(CASE WHEN o.stop_regret_10 IS NOT NULL THEN 1 ELSE 0 END) AS stop_regret_10_sample_count
      FROM decision_outcome o JOIN decision_journal j ON j.id=o.journal_id
      WHERE o.horizon_days IN (5,20,60) AND (
        j.action IN ('TRIM_REVIEW','REDUCE_RISK','EXIT_REVIEW','HOLD_NO_ADD','Reduce Risk','Exit Review')
        OR j.legacy_action IN ('Reduce Risk','Exit Review')
      )
      GROUP BY j.policy_version,j.action,o.horizon_days
      ORDER BY j.policy_version,o.horizon_days,j.action`)
      .all<{
        policy_version:string;action:string;horizon_days:5|20|60;sample_count:number;
        avg_mae_pct:number|null;stop_regret_10_rate_pct:number|null;stop_regret_10_sample_count:number;
      }>(),
    db.prepare(`SELECT j.market,j.losers_verdict,j.drop_cause,j.close,j.stop,j.features_json,
      o.horizon_days,o.fwd_excess_vs_benchmark_pct,o.mae_pct,o.stop_hit
      FROM loser_outcome o JOIN loser_candidate_journal j ON j.id=o.journal_id
      WHERE j.in_pool=1 AND o.horizon_days IN (5,10,20)
      ORDER BY j.as_of_date DESC,j.market,j.ticker,o.horizon_days LIMIT 20000`)
      .all<{
        market:"US"|"MY";losers_verdict:string;drop_cause:string|null;close:number;stop:number|null;
        features_json:string;horizon_days:5|10|20;fwd_excess_vs_benchmark_pct:number|null;
        mae_pct:number|null;stop_hit:number|null;
      }>(),
  ]);

  const unresolvedByHorizon = (unresolvedResult.results ?? []).map(row => {
    const journalRows = Number(row.journal_rows) || 0;
    const resolvedRows = Number(row.resolved_rows) || 0;
    return { horizonDays:row.horizon_days,journalRows,resolvedRows,unresolvedRows:Math.max(0,journalRows-resolvedRows) };
  });
  const buckets = (bucketResult.results ?? []).map(row => ({
    policyVersion:row.policy_version,horizonDays:row.horizon_days,dimension:row.dimension,bucket:row.bucket,
    sampleCount:Number(row.sample_count)||0,
    avgForwardReturnPct:roundPct(row.avg_forward_return_pct),avgMaePct:roundPct(row.avg_mae_pct),
    avgMfePct:roundPct(row.avg_mfe_pct),stopHitRatePct:roundPct(row.stop_hit_rate_pct),
    tp1HitRatePct:roundPct(row.tp1_hit_rate_pct),tp2HitRatePct:roundPct(row.tp2_hit_rate_pct),
    stopRegret10RatePct:roundPct(row.stop_regret_10_rate_pct),
    stopRegret10SampleCount:Number(row.stop_regret_10_sample_count)||0,
  }));
  const defensiveActions = (defensiveResult.results ?? []).map(row => ({
    policyVersion:row.policy_version,action:row.action,horizonDays:row.horizon_days,
    sampleCount:Number(row.sample_count)||0,avgMaePct:roundPct(row.avg_mae_pct),
    stopRegret10RatePct:roundPct(row.stop_regret_10_rate_pct),
    stopRegret10SampleCount:Number(row.stop_regret_10_sample_count)||0,
  }));
  const loserRows = (loserResult.results ?? []).map(row => {
    let baselineOnly = false;
    try {
      const features = JSON.parse(row.features_json) as { baselineOnly?: unknown };
      baselineOnly = features?.baselineOnly === true;
    } catch {
      // Malformed metadata is not treated as baseline-only.
    }
    return {
      market:row.market,verdict:row.losers_verdict,dropCause:row.drop_cause,
      horizonDays:row.horizon_days,excessPct:row.fwd_excess_vs_benchmark_pct,
      maePct:row.mae_pct,baselineOnly,
      maeVsStopPct:row.stop!==null&&row.close>0&&row.mae_pct!==null
        ? row.mae_pct-(row.stop/row.close-1)*100 : null,
      stopHit:row.stop_hit===null?null:row.stop_hit===1,
    };
  });
  const loserBaseline = buildLoserEvaluation(loserRows);
  return {
    minimumSample:30,unresolvedByHorizon,buckets,defensiveActions,loserBaseline,
    notes:[
      "Horizons are completed trading bars, not calendar days.",
      "Unresolved counts include both horizons that have not matured yet and outcomes still awaiting a successful cached-candle backfill.",
      "Negative MAE means the market moved below the decision close during the evaluation window; it describes adverse excursion, not a realised loss.",
      "Coverage buckets are used because the current decision journal does not store a separate canonical data-quality bucket.",
      "Benchmark excess return is not stored for held-position outcomes. Daily Losers are evaluated separately against their in-pool cohort using the existing loser journal.",
      "Percentages and bucket comparisons require at least 30 resolved observations; smaller groups remain visible by count only.",
    ],
  };
}
