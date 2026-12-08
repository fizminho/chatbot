import type { D1Database, KVNamespace } from "../../types";
import { getCachedYahooDailyData, persistYahooDailyDataForEvaluation } from "../../data/yahoo";
import { calculateDecisionOutcomes, type DecisionOutcome } from "./outcomes";
import type { DecisionQualityRow } from "./quality";

export interface PendingDecisionOutcomeTicker {
  ticker: string;
  unresolved_rows: number;
  oldest_date: string;
}
export interface PendingDecisionOutcomeJournalRow {
  id: string;
  ticker: string;
  as_of_date: string;
  close: number;
  stop: number | null;
  tp1: number | null;
  tp2: number | null;
  resolved_5: number;
  resolved_20: number;
  resolved_60: number;
}
export interface DecisionOutcomeRecord { journalId: string; outcome: DecisionOutcome }
export interface DecisionOutcomeBackfillSummary {
  status: "complete" | "skipped" | "error";
  tickersSelected: number;
  tickersLoaded: number;
  journalRowsProcessed: number;
  outcomeRowsUpserted: number;
  tickersDeferred: number;
  rowsDeferred: number;
}
const validDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
};

async function resolveCachedSymbol(ticker: string, cache: KVNamespace): Promise<string | null> {
  const key = ticker.trim().toUpperCase();
  if (/^\d{4,6}$/.test(key)) return key + ".KL";
  const mapped = await cache.get("market:yahoo:symbol:v1:" + key);
  if (mapped && /^\d{4,6}\.KL$/.test(mapped)) return mapped;
  if (/^\d{4,6}\.KL$/.test(key)) return key;
  return /^[A-Z0-9.^=_-]{1,32}$/.test(key) ? key : null;
}

export async function listPendingDecisionOutcomeTickers(
  db: D1Database, asOfDate: string, limit = 12,
): Promise<PendingDecisionOutcomeTicker[]> {
  if (!validDate(asOfDate)) throw new Error("Invalid decision outcomes as-of date.");
  const bounded = Math.max(1, Math.min(12, Math.trunc(limit)));
  const result = await db.prepare(`WITH horizons(horizon_days) AS (SELECT 5 UNION ALL SELECT 20 UNION ALL SELECT 60)
    SELECT j.ticker,COUNT(DISTINCT j.id) AS unresolved_rows,MIN(j.as_of_date) AS oldest_date
    FROM decision_journal j
    CROSS JOIN horizons
    LEFT JOIN decision_outcome o ON o.journal_id=j.id AND o.horizon_days=horizons.horizon_days
    WHERE j.as_of_date<? AND o.journal_id IS NULL
    GROUP BY j.ticker
    ORDER BY unresolved_rows DESC,oldest_date ASC,j.ticker ASC LIMIT ?`)
    .bind(asOfDate, bounded).all<PendingDecisionOutcomeTicker>();
  return result.results ?? [];
}

export async function listPendingDecisionOutcomeRows(
  db: D1Database, ticker: string, asOfDate: string, limit: number,
): Promise<PendingDecisionOutcomeJournalRow[]> {
  if (!validDate(asOfDate) || !/^[A-Z0-9.^=_-]{1,32}$/.test(ticker)) throw new Error("Invalid decision outcome query.");
  const bounded = Math.max(1, Math.min(50, Math.trunc(limit)));
  const result = await db.prepare(`WITH horizons(horizon_days) AS (SELECT 5 UNION ALL SELECT 20 UNION ALL SELECT 60)
    SELECT j.id,j.ticker,j.as_of_date,j.close,j.stop,j.tp1,j.tp2,
      EXISTS(SELECT 1 FROM decision_outcome o WHERE o.journal_id=j.id AND o.horizon_days=5) AS resolved_5,
      EXISTS(SELECT 1 FROM decision_outcome o WHERE o.journal_id=j.id AND o.horizon_days=20) AS resolved_20,
      EXISTS(SELECT 1 FROM decision_outcome o WHERE o.journal_id=j.id AND o.horizon_days=60) AS resolved_60
    FROM decision_journal j
    WHERE j.ticker=? AND j.as_of_date<? AND EXISTS (
      SELECT 1 FROM horizons
      LEFT JOIN decision_outcome o ON o.journal_id=j.id AND o.horizon_days=horizons.horizon_days
      WHERE o.journal_id IS NULL
    )
    ORDER BY j.as_of_date ASC,j.policy_version ASC LIMIT ?`)
    .bind(ticker, asOfDate, bounded).all<PendingDecisionOutcomeJournalRow>();
  return result.results ?? [];
}

export async function upsertDecisionOutcomes(db: D1Database, records: DecisionOutcomeRecord[]): Promise<number> {
  if (!records.length) return 0;
  const statements = records.map(({ journalId, outcome }) => {
    if (!journalId || ![5,20,60].includes(outcome.horizonDays) ||
        ![outcome.fwdReturnPct,outcome.maePct,outcome.mfePct].every(Number.isFinite) ||
        [outcome.stopHit,outcome.tp1Hit,outcome.tp2Hit,outcome.stopRegret10].some(value => value !== null && typeof value !== "boolean") ||
        !Number.isFinite(Date.parse(outcome.resolvedAt))) throw new Error("Invalid decision outcome record.");
    return db.prepare(`INSERT INTO decision_outcome
      (journal_id,horizon_days,fwd_return_pct,mae_pct,mfe_pct,stop_hit,tp1_hit,tp2_hit,stop_regret_10,resolved_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(journal_id,horizon_days) DO UPDATE SET
      fwd_return_pct=excluded.fwd_return_pct,mae_pct=excluded.mae_pct,mfe_pct=excluded.mfe_pct,
      stop_hit=excluded.stop_hit,tp1_hit=excluded.tp1_hit,tp2_hit=excluded.tp2_hit,
      stop_regret_10=excluded.stop_regret_10,resolved_at=excluded.resolved_at`)
      .bind(journalId,outcome.horizonDays,outcome.fwdReturnPct,outcome.maePct,outcome.mfePct,
        outcome.stopHit===null?null:outcome.stopHit?1:0,
        outcome.tp1Hit===null?null:outcome.tp1Hit?1:0,
        outcome.tp2Hit===null?null:outcome.tp2Hit?1:0,
        outcome.stopRegret10===null?null:outcome.stopRegret10?1:0,outcome.resolvedAt);
  });
  for (let offset=0; offset<statements.length; offset+=100) await db.batch(statements.slice(offset,offset+100));
  return statements.length;
}

/**
 * Uses only Yahoo daily data already cached by the report refresh. It never calls
 * Yahoo directly, so it cannot consume or exceed the report's 12-symbol fetch budget.
 * A validated copy is retained separately for up to one year so the 15-minute live
 * market cache can expire without destroying the historical evaluation series.
 */
export async function runDecisionOutcomeBackfill(
  db: D1Database | undefined, cache: KVNamespace | undefined, scheduledTime: number,
): Promise<DecisionOutcomeBackfillSummary> {
  const summary: DecisionOutcomeBackfillSummary = {
    status: "complete", tickersSelected: 0, tickersLoaded: 0,
    journalRowsProcessed: 0, outcomeRowsUpserted: 0, tickersDeferred: 0, rowsDeferred: 0,
  };
  if (!db || !cache) return { ...summary, status: "skipped" };
  const asOfDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date(scheduledTime));
  try {
    const tickers = await listPendingDecisionOutcomeTickers(db, asOfDate, 12);
    summary.tickersSelected = tickers.length;
    const records: DecisionOutcomeRecord[] = [];
    for (let i=0; i<tickers.length; i++) {
      const ticker = tickers[i].ticker.trim().toUpperCase();
      const symbol = await resolveCachedSymbol(ticker, cache);
      if (!symbol) { summary.tickersDeferred++; continue; }
      const daily = await getCachedYahooDailyData(symbol, cache);
      if (!daily) { summary.tickersDeferred++; continue; }
      // Preserve the daily series before the short-lived market cache expires.
      // A KV retention failure must not block otherwise-valid outcome calculations.
      await persistYahooDailyDataForEvaluation(daily, cache).catch(error => {
        console.warn("Decision outcome candle retention failed", error instanceof Error ? error.message : "unknown error");
      });
      summary.tickersLoaded++;
      const rows = await listPendingDecisionOutcomeRows(db, ticker, asOfDate, 50-summary.journalRowsProcessed);
      for (const row of rows) {
        if (summary.journalRowsProcessed >= 50) break;
        summary.journalRowsProcessed++;
        const outcomes = calculateDecisionOutcomes({
          asOfDate: row.as_of_date, decisionClose: row.close, stop: row.stop,
          tp1: row.tp1, tp2: row.tp2, candles: daily.candles,
          resolvedAt: new Date(scheduledTime).toISOString(),
        });
        for (const outcome of outcomes) records.push({ journalId: row.id, outcome });
      }
      if (summary.journalRowsProcessed >= 50) {
        summary.rowsDeferred = tickers.slice(i+1).reduce((sum,item)=>sum+item.unresolved_rows,0);
        break;
      }
    }
    summary.tickersDeferred += Math.max(0, tickers.length-summary.tickersLoaded-summary.tickersDeferred);
    summary.outcomeRowsUpserted = await upsertDecisionOutcomes(db, records);
    return summary;
  } catch (error) {
    console.warn("Decision outcome backfill failed", error instanceof Error ? error.message : "unknown error");
    return { ...summary, status: "error" };
  }
}


export interface DecisionOutcomePolicyHorizon {
  policyVersion: "decision_v1" | "decision_v2.0";
  horizonDays: 5 | 20 | 60;
  sampleCount: number;
  latestDecisionDate: string | null;
  latestResolvedAt: string | null;
  avgForwardReturnPct: number | null;
  avgMaePct: number | null;
  avgMfePct: number | null;
  stopHitRatePct: number | null;
  tp1HitRatePct: number | null;
  tp2HitRatePct: number | null;
}
export interface DecisionJournalComparison {
  pairedCount: number;
  sameActionCount: number;
  changedActionCount: number;
  changedActionPct: number | null;
}
export interface DecisionJournalFlipRate {
  policyVersion: "decision_v1" | "decision_v2.0";
  snapshotCount: number;
  transitionCount: number;
  flipCount: number;
  flipRatePct: number | null;
}
export interface DecisionOutcomeEvaluation {
  horizons: Array<Omit<DecisionOutcomePolicyHorizon, "policyVersion">>;
  byPolicyVersion: DecisionOutcomePolicyHorizon[];
  pairedDecisions: DecisionJournalComparison;
  actionFlipRates: DecisionJournalFlipRate[];
}

const roundPct = (value: number | null): number | null =>
  value === null || !Number.isFinite(value) ? null : Math.round(value * 100) / 100;

/** Read-only comparison of the v1 and v2 journals; values are descriptive, never predictive. */
export async function getDecisionOutcomeEvaluation(db: D1Database): Promise<DecisionOutcomeEvaluation> {
  const [aggregateResult, policyResult, paired, flipResult] = await Promise.all([
    db.prepare(`SELECT o.horizon_days,COUNT(*) AS sample_count,
      MAX(j.as_of_date) AS latest_decision_date,MAX(o.resolved_at) AS latest_resolved_at,
      AVG(o.fwd_return_pct) AS avg_forward_return_pct,AVG(o.mae_pct) AS avg_mae_pct,
      AVG(o.mfe_pct) AS avg_mfe_pct,
      AVG(CASE WHEN o.stop_hit IS NOT NULL THEN CAST(o.stop_hit AS REAL) END)*100 AS stop_hit_rate_pct,
      AVG(CASE WHEN o.tp1_hit IS NOT NULL THEN CAST(o.tp1_hit AS REAL) END)*100 AS tp1_hit_rate_pct,
      AVG(CASE WHEN o.tp2_hit IS NOT NULL THEN CAST(o.tp2_hit AS REAL) END)*100 AS tp2_hit_rate_pct
      FROM decision_outcome o JOIN decision_journal j ON j.id=o.journal_id
      WHERE o.horizon_days IN (5,20,60) GROUP BY o.horizon_days ORDER BY o.horizon_days`)
      .all<{horizon_days:5|20|60;sample_count:number;latest_decision_date:string|null;latest_resolved_at:string|null;
        avg_forward_return_pct:number|null;avg_mae_pct:number|null;avg_mfe_pct:number|null;
        stop_hit_rate_pct:number|null;tp1_hit_rate_pct:number|null;tp2_hit_rate_pct:number|null}>(),
    db.prepare(`SELECT j.policy_version,o.horizon_days,COUNT(*) AS sample_count,
      MAX(j.as_of_date) AS latest_decision_date,MAX(o.resolved_at) AS latest_resolved_at,
      AVG(o.fwd_return_pct) AS avg_forward_return_pct,AVG(o.mae_pct) AS avg_mae_pct,
      AVG(o.mfe_pct) AS avg_mfe_pct,
      AVG(CASE WHEN o.stop_hit IS NOT NULL THEN CAST(o.stop_hit AS REAL) END)*100 AS stop_hit_rate_pct,
      AVG(CASE WHEN o.tp1_hit IS NOT NULL THEN CAST(o.tp1_hit AS REAL) END)*100 AS tp1_hit_rate_pct,
      AVG(CASE WHEN o.tp2_hit IS NOT NULL THEN CAST(o.tp2_hit AS REAL) END)*100 AS tp2_hit_rate_pct
      FROM decision_outcome o JOIN decision_journal j ON j.id=o.journal_id
      WHERE j.policy_version IN ('decision_v1','decision_v2.0') AND o.horizon_days IN (5,20,60)
      GROUP BY j.policy_version,o.horizon_days ORDER BY j.policy_version,o.horizon_days`)
      .all<{policy_version:"decision_v1"|"decision_v2.0";horizon_days:5|20|60;sample_count:number;
        latest_decision_date:string|null;latest_resolved_at:string|null;avg_forward_return_pct:number|null;
        avg_mae_pct:number|null;avg_mfe_pct:number|null;stop_hit_rate_pct:number|null;
        tp1_hit_rate_pct:number|null;tp2_hit_rate_pct:number|null}>(),
    db.prepare(`SELECT COUNT(*) AS paired_count,
      SUM(CASE WHEN v1.action=v2.legacy_action THEN 1 ELSE 0 END) AS same_action_count,
      SUM(CASE WHEN v1.action<>v2.legacy_action THEN 1 ELSE 0 END) AS changed_action_count
      FROM decision_journal v1 JOIN decision_journal v2
        ON v2.ticker=v1.ticker AND v2.as_of_date=v1.as_of_date
      WHERE v1.policy_version='decision_v1' AND v2.policy_version='decision_v2.0'`)
      .first<{paired_count:number;same_action_count:number;changed_action_count:number}>(),
    db.prepare(`WITH normalized AS (
      SELECT ticker,policy_version,as_of_date,
        CASE WHEN policy_version='decision_v2.0' THEN legacy_action ELSE action END AS comparable_action
      FROM decision_journal WHERE policy_version IN ('decision_v1','decision_v2.0')
    ), ordered AS (
      SELECT ticker,policy_version,as_of_date,comparable_action,
        LAG(comparable_action) OVER (PARTITION BY ticker,policy_version ORDER BY as_of_date) AS previous_action
      FROM normalized
    )
    SELECT policy_version,COUNT(*) AS snapshot_count,
      SUM(CASE WHEN previous_action IS NOT NULL THEN 1 ELSE 0 END) AS transition_count,
      SUM(CASE WHEN previous_action IS NOT NULL AND comparable_action<>previous_action THEN 1 ELSE 0 END) AS flip_count
    FROM ordered GROUP BY policy_version ORDER BY policy_version`)
      .all<{policy_version:"decision_v1"|"decision_v2.0";snapshot_count:number;transition_count:number;flip_count:number}>(),
  ]);
  const mapHorizon = (row: {
    horizon_days:5|20|60;sample_count:number;latest_decision_date:string|null;latest_resolved_at:string|null;
    avg_forward_return_pct:number|null;avg_mae_pct:number|null;avg_mfe_pct:number|null;
    stop_hit_rate_pct:number|null;tp1_hit_rate_pct:number|null;tp2_hit_rate_pct:number|null;
  }) => ({
    horizonDays:row.horizon_days,sampleCount:Number(row.sample_count)||0,
    latestDecisionDate:row.latest_decision_date,latestResolvedAt:row.latest_resolved_at,
    avgForwardReturnPct:roundPct(row.avg_forward_return_pct),avgMaePct:roundPct(row.avg_mae_pct),
    avgMfePct:roundPct(row.avg_mfe_pct),stopHitRatePct:roundPct(row.stop_hit_rate_pct),
    tp1HitRatePct:roundPct(row.tp1_hit_rate_pct),tp2HitRatePct:roundPct(row.tp2_hit_rate_pct),
  });
  const aggregateByHorizon = new Map((aggregateResult.results??[]).map(row=>[row.horizon_days,row]));
  const horizons = ([5,20,60] as const).map(horizonDays => {
    const row=aggregateByHorizon.get(horizonDays);
    return row ? mapHorizon(row) : {
      horizonDays,sampleCount:0,latestDecisionDate:null,latestResolvedAt:null,
      avgForwardReturnPct:null,avgMaePct:null,avgMfePct:null,
      stopHitRatePct:null,tp1HitRatePct:null,tp2HitRatePct:null,
    };
  });
  const byPolicyVersion:DecisionOutcomePolicyHorizon[]=[];
  for(const policyVersion of ["decision_v1","decision_v2.0"] as const) {
    for(const horizonDays of [5,20,60] as const) {
      const row=(policyResult.results??[]).find(item=>item.policy_version===policyVersion&&item.horizon_days===horizonDays);
      byPolicyVersion.push(row?{policyVersion,...mapHorizon(row)}:{
        policyVersion,horizonDays,sampleCount:0,latestDecisionDate:null,latestResolvedAt:null,
        avgForwardReturnPct:null,avgMaePct:null,avgMfePct:null,
        stopHitRatePct:null,tp1HitRatePct:null,tp2HitRatePct:null,
      });
    }
  }
  const pairedCount=Number(paired?.paired_count)||0;
  const sameActionCount=Number(paired?.same_action_count)||0;
  const changedActionCount=Number(paired?.changed_action_count)||0;
  const actionFlipRates:DecisionJournalFlipRate[]=(flipResult.results??[]).map(row=>{
    const transitionCount=Number(row.transition_count)||0;
    const flipCount=Number(row.flip_count)||0;
    return {policyVersion:row.policy_version,snapshotCount:Number(row.snapshot_count)||0,
      transitionCount,flipCount,flipRatePct:transitionCount?roundPct(flipCount/transitionCount*100):null};
  });
  return {
    horizons,byPolicyVersion,
    pairedDecisions:{pairedCount,sameActionCount,changedActionCount,
      changedActionPct:pairedCount?roundPct(changedActionCount/pairedCount*100):null},
    actionFlipRates,
  };
}

export interface DecisionOutcomeReadinessSummary {
  status: "available" | "unavailable";
  checkedAt: string;
  asOfDate: string;
  totalJournalRows: number;
  distinctTickers: number;
  oldestDecisionDate: string | null;
  newestDecisionDate: string | null;
  tickerGroupsSelected: number;
  tickerGroupsWithCache: number;
  tickerGroupsWithoutCache: number;
  tickerGroupsNotChecked: number;
  journalRowsScanned: number;
  journalRowsWithoutCache: number;
  journalRowsDeferred: number;
  futureBarBuckets: { zero: number; oneToFour: number; fiveToNineteen: number; twentyToFiftyNine: number; sixtyOrMore: number };
  eligibleUnresolvedRowsByHorizon: { five: number; twenty: number; sixty: number };
  cachedCandleDateRange: { oldest: string | null; newest: string | null };
  note: string;
}

/** Read-only diagnostic: at most 12 ticker groups and 50 unresolved rows; KV reads only. */
export async function getDecisionOutcomeReadiness(
  db: D1Database | undefined, cache: KVNamespace | undefined, checkedAtMs: number,
): Promise<DecisionOutcomeReadinessSummary> {
  const checkedAt = new Date(checkedAtMs).toISOString();
  const asOfDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date(checkedAtMs));
  const summary: DecisionOutcomeReadinessSummary = {
    status: "available", checkedAt, asOfDate,
    totalJournalRows: 0, distinctTickers: 0, oldestDecisionDate: null, newestDecisionDate: null,
    tickerGroupsSelected: 0, tickerGroupsWithCache: 0, tickerGroupsWithoutCache: 0,
    tickerGroupsNotChecked: 0, journalRowsScanned: 0, journalRowsWithoutCache: 0, journalRowsDeferred: 0,
    futureBarBuckets: { zero: 0, oneToFour: 0, fiveToNineteen: 0, twentyToFiftyNine: 0, sixtyOrMore: 0 },
    eligibleUnresolvedRowsByHorizon: { five: 0, twenty: 0, sixty: 0 },
    cachedCandleDateRange: { oldest: null, newest: null },
    note: "Read-only snapshot of cached daily candles. Future bars are counted strictly after each decision date; no market-data requests are made.",
  };
  if (!db || !cache) return { ...summary, status: "unavailable", note: "Database or cache binding is unavailable." };
  try {
    const aggregate = await db.prepare(`SELECT COUNT(*) AS total_rows, COUNT(DISTINCT ticker) AS distinct_tickers,
      MIN(as_of_date) AS oldest_date, MAX(as_of_date) AS newest_date FROM decision_journal`)
      .first<{ total_rows: number; distinct_tickers: number; oldest_date: string | null; newest_date: string | null }>();
    summary.totalJournalRows = Number(aggregate?.total_rows) || 0;
    summary.distinctTickers = Number(aggregate?.distinct_tickers) || 0;
    summary.oldestDecisionDate = aggregate?.oldest_date ?? null;
    summary.newestDecisionDate = aggregate?.newest_date ?? null;
    const tickers = await listPendingDecisionOutcomeTickers(db, asOfDate, 12);
    summary.tickerGroupsSelected = tickers.length;
    summary.tickerGroupsNotChecked = Math.max(0, summary.distinctTickers - tickers.length);
    let remaining = 50;
    for (const item of tickers) {
      if (remaining <= 0) break;
      const ticker = item.ticker.trim().toUpperCase();
      const symbol = await resolveCachedSymbol(ticker, cache);
      const daily = symbol ? await getCachedYahooDailyData(symbol, cache) : null;
      if (daily) {
        summary.tickerGroupsWithCache++;
        for (const candle of daily.candles) {
          const candleDate = candle.date;
          if (typeof candleDate !== "string" || !validDate(candleDate)) continue;
          if (!summary.cachedCandleDateRange.oldest || candleDate < summary.cachedCandleDateRange.oldest) summary.cachedCandleDateRange.oldest = candleDate;
          if (!summary.cachedCandleDateRange.newest || candleDate > summary.cachedCandleDateRange.newest) summary.cachedCandleDateRange.newest = candleDate;
        }
      } else summary.tickerGroupsWithoutCache++;
      const rows = await listPendingDecisionOutcomeRows(db, ticker, asOfDate, remaining);
      remaining -= rows.length;
      summary.journalRowsScanned += rows.length;
      if (!daily) {
        summary.journalRowsWithoutCache += rows.length;
        continue;
      }
      for (const row of rows) {
        const futureBars = daily.candles.reduce((count, candle) => {
          const candleDate = candle.date;
          return count + (typeof candleDate === "string" && validDate(candleDate) && candleDate > row.as_of_date ? 1 : 0);
        }, 0);
        if (futureBars === 0) summary.futureBarBuckets.zero++;
        else if (futureBars < 5) summary.futureBarBuckets.oneToFour++;
        else if (futureBars < 20) summary.futureBarBuckets.fiveToNineteen++;
        else if (futureBars < 60) summary.futureBarBuckets.twentyToFiftyNine++;
        else summary.futureBarBuckets.sixtyOrMore++;
        if (futureBars >= 5 && !row.resolved_5) summary.eligibleUnresolvedRowsByHorizon.five++;
        if (futureBars >= 20 && !row.resolved_20) summary.eligibleUnresolvedRowsByHorizon.twenty++;
        if (futureBars >= 60 && !row.resolved_60) summary.eligibleUnresolvedRowsByHorizon.sixty++;
      }
    }
    summary.journalRowsDeferred = Math.max(0, tickers.reduce((total, item) => total + item.unresolved_rows, 0) - summary.journalRowsScanned);
    return summary;
  } catch {
    return { ...summary, status: "unavailable", note: "Readiness diagnostic query failed; no data was changed." };
  }
}

interface DecisionQualityDbRow {
  action: string;
  regime: string | null;
  conviction: string | null;
  close: number;
  stop: number | null;
  fwd_return_pct: number | null;
  stop_hit: number | null;
}

/** Row-level resolved outcomes for the decision-quality report; read-only, one horizon, one policy. */
export async function listDecisionQualityRows(
  db: D1Database,
  horizonDays: 5 | 20 | 60,
  policyVersion: "decision_v1" | "decision_v2.0" = "decision_v2.0",
): Promise<DecisionQualityRow[]> {
  const result = await db
    .prepare(
      `SELECT j.action,j.regime,j.conviction,j.close,j.stop,o.fwd_return_pct,o.stop_hit
      FROM decision_outcome o JOIN decision_journal j ON j.id=o.journal_id
      WHERE o.horizon_days=? AND j.policy_version=?`,
    )
    .bind(horizonDays, policyVersion)
    .all<DecisionQualityDbRow>();
  return (result.results ?? []).map(row => ({
    action: row.action,
    regime: row.regime,
    conviction: row.conviction,
    close: Number(row.close),
    stop: row.stop === null ? null : Number(row.stop),
    fwdReturnPct: row.fwd_return_pct === null ? null : Number(row.fwd_return_pct),
    stopHit: row.stop_hit === null ? null : row.stop_hit === 1,
  }));
}
