import type { D1Database, KVNamespace } from "../../types";
import { getCachedYahooDailyData } from "../../data/yahoo";
import { calculateDecisionOutcomes, type DecisionOutcome } from "./outcomes";

export interface PendingDecisionOutcomeTicker {
  ticker: string;
  unresolved_count: number;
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
  if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
  const parsed = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
};

function cachedSymbolForTicker(ticker: string, mappedSymbol: string | null): string | null {
  const key = ticker.trim().toUpperCase();
  if (!/^[A-Z0-9.^=_-]{1,32}$/.test(key)) return null;
  if (mappedSymbol && /^[A-Z0-9.^=_-]{1,32}$/.test(mappedSymbol)) return mappedSymbol;
  if (/^\\d{4,6}$/.test(key)) return key + ".KL";
  if (/^\\d{4,6}\\.KL$/.test(key)) return key;
  // US symbols use their portfolio ticker. Bursa alphabetic symbols require the
  // previously cached Yahoo symbol mapping; this job never performs symbol search.
  return key;
}

async function resolveCachedSymbol(ticker: string, cache: KVNamespace): Promise<string | null> {
  const key = ticker.trim().toUpperCase();
  if (/^\\d{4,6}$/.test(key)) return key + ".KL";
  const mapped = await cache.get("market:yahoo:symbol:v1:" + key);
  if (mapped && /^\\d{4,6}\\.KL$/.test(mapped)) return mapped;
  if (/^\\d{4,6}\\.KL$/.test(key)) return key;
  return /^[A-Z0-9.^=_-]{1,32}$/.test(key) ? key : null;
}

export async function listPendingDecisionOutcomeTickers(
  db: D1Database, asOfDate: string, limit = 12,
): Promise<PendingDecisionOutcomeTicker[]> {
  if (!validDate(asOfDate)) throw new Error("Invalid decision outcomes as-of date.");
  const bounded = Math.max(1, Math.min(12, Math.trunc(limit)));
  const result = await db.prepare(`WITH horizons(horizon_days) AS (SELECT 5 UNION ALL SELECT 20 UNION ALL SELECT 60)
    SELECT j.ticker,COUNT(*) AS unresolved_count,MIN(j.as_of_date) AS oldest_date
    FROM decision_journal j
    CROSS JOIN horizons
    LEFT JOIN decision_outcome o ON o.journal_id=j.id AND o.horizon_days=horizons.horizon_days
    WHERE j.as_of_date<? AND o.journal_id IS NULL
    GROUP BY j.ticker
    ORDER BY unresolved_count DESC,oldest_date ASC,j.ticker ASC LIMIT ?`)
    .bind(asOfDate, bounded).all<PendingDecisionOutcomeTicker>();
  return result.results ?? [];
}

export async function listPendingDecisionOutcomeRows(
  db: D1Database, ticker: string, asOfDate: string, limit: number,
): Promise<PendingDecisionOutcomeJournalRow[]> {
  if (!validDate(asOfDate) || !/^[A-Z0-9.^=_-]{1,32}$/.test(ticker)) throw new Error("Invalid decision outcome query.");
  const bounded = Math.max(1, Math.min(50, Math.trunc(limit)));
  const result = await db.prepare(`WITH horizons(horizon_days) AS (SELECT 5 UNION ALL SELECT 20 UNION ALL SELECT 60)
    SELECT j.id,j.ticker,j.as_of_date,j.close,j.stop,j.tp1,j.tp2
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
        [outcome.stopHit,outcome.tp1Hit,outcome.tp2Hit].some(value => value !== null && typeof value !== "boolean") ||
        !Number.isFinite(Date.parse(outcome.resolvedAt))) throw new Error("Invalid decision outcome record.");
    return db.prepare(`INSERT INTO decision_outcome
      (journal_id,horizon_days,fwd_return_pct,mae_pct,mfe_pct,stop_hit,tp1_hit,tp2_hit,resolved_at)
      VALUES (?,?,?,?,?,?,?,?,?)
      ON CONFLICT(journal_id,horizon_days) DO UPDATE SET
      fwd_return_pct=excluded.fwd_return_pct,mae_pct=excluded.mae_pct,mfe_pct=excluded.mfe_pct,
      stop_hit=excluded.stop_hit,tp1_hit=excluded.tp1_hit,tp2_hit=excluded.tp2_hit,resolved_at=excluded.resolved_at`)
      .bind(journalId,outcome.horizonDays,outcome.fwdReturnPct,outcome.maePct,outcome.mfePct,
        outcome.stopHit===null?null:outcome.stopHit?1:0,
        outcome.tp1Hit===null?null:outcome.tp1Hit?1:0,
        outcome.tp2Hit===null?null:outcome.tp2Hit?1:0,outcome.resolvedAt);
  });
  for (let offset=0; offset<statements.length; offset+=100) await db.batch(statements.slice(offset,offset+100));
  return statements.length;
}

/**
 * Uses only Yahoo daily data already cached by the report refresh. It never calls
 * Yahoo directly, so it cannot consume or exceed the report's 12-symbol fetch budget.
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
        summary.rowsDeferred = tickers.slice(i+1).reduce((sum,item)=>sum+item.unresolved_count,0);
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
