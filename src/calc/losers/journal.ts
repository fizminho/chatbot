import type { D1Database } from "../../types";
import type { DropCause } from "./drop-cause";
import type { LosersVerdict } from "./plan";
import type { LoserTrendContext } from "./stabilisation";
import type { LoserOutcome } from "./outcomes";
import type { RegimeInput } from "../regime";

export interface LoserJournalRow {
  market: "US" | "MY";
  ticker: string;
  yahooSymbol: string;
  asOfDate: string;
  losersVerdict: LosersVerdict;
  dropCause: DropCause | null;
  retDay: number | null;
  gapPct: number | null;
  relVolume: number | null;
  residualZ: number | null;
  stabilisationCount: number | null;
  trendContext: LoserTrendContext | null;
  close: number;
  stop: number | null;
  tp1: number | null;
  atr: number | null;
  features: Record<string, unknown>;
}
export interface LoserWatchlistItem {
  market: "US" | "MY";
  ticker: string;
  addedDate: string;
  triggerLevel: number | null;
  triggerText: string | null;
  lastVerdict: string;
}
export interface LoserOutcomeRecord { journalId: string; outcome: LoserOutcome }

const validDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value;
};
const finiteOrNull = (value: number | null): boolean => value === null || Number.isFinite(value);
function addCalendarDays(startDate: string, days: number): string {
  const date = new Date(startDate + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export async function upsertLoserJournal(db: D1Database, rows: LoserJournalRow[], now = new Date()): Promise<number> {
  if (!rows.length) return 0;
  const createdAt = now.toISOString();
  const statements = rows.map(row => {
    const ticker = row.ticker.trim().toUpperCase();
    const yahooSymbol = row.yahooSymbol.trim().toUpperCase();
    const featuresJson = JSON.stringify(row.features);
    if (!["US","MY"].includes(row.market) || !/^[A-Z0-9.^_-]{1,24}$/.test(ticker) || !/^[A-Z0-9.^=_-]{1,32}$/.test(yahooSymbol) ||
        !validDate(row.asOfDate) || !Number.isFinite(row.close) || row.close <= 0 ||
        row.stabilisationCount !== null && (!Number.isInteger(row.stabilisationCount) || row.stabilisationCount < 0) ||
        ![row.retDay,row.gapPct,row.relVolume,row.residualZ,row.stop,row.tp1,row.atr].every(finiteOrNull) ||
        featuresJson.length > 20000) throw new Error("Invalid Daily Losers journal row.");
    return db.prepare(`INSERT INTO loser_candidate_journal
      (id,market,ticker,yahoo_symbol,as_of_date,policy_version,losers_verdict,drop_cause,ret_day,gap_pct,rel_volume,residual_z,stabilisation_count,trend_context,close,stop,tp1,atr,features_json,in_pool,created_at)
      VALUES (?,?,?,?,?,'losers_v2.0',?,?,?,?,?,?,?,?,?,?,?,?,?,1,?)
      ON CONFLICT(market,ticker,as_of_date,policy_version) DO UPDATE SET
      yahoo_symbol=excluded.yahoo_symbol,losers_verdict=excluded.losers_verdict,drop_cause=excluded.drop_cause,
      ret_day=excluded.ret_day,gap_pct=excluded.gap_pct,rel_volume=excluded.rel_volume,residual_z=excluded.residual_z,
      stabilisation_count=excluded.stabilisation_count,trend_context=excluded.trend_context,close=excluded.close,
      stop=excluded.stop,tp1=excluded.tp1,atr=excluded.atr,features_json=excluded.features_json,in_pool=1`)
      .bind(crypto.randomUUID(),row.market,ticker,yahooSymbol,row.asOfDate,row.losersVerdict,row.dropCause,row.retDay,row.gapPct,row.relVolume,row.residualZ,row.stabilisationCount,row.trendContext,row.close,row.stop,row.tp1,row.atr,featuresJson,createdAt);
  });
  await db.batch(statements);
  return statements.length;
}

export async function upsertLoserWatchlist(db: D1Database, items: LoserWatchlistItem[], now = new Date()): Promise<number> {
  if (!items.length) return 0;
  const statements = items.map(item => {
    const ticker = item.ticker.trim().toUpperCase();
    if (!["US","MY"].includes(item.market) || !/^[A-Z0-9.^_-]{1,24}$/.test(ticker) || !validDate(item.addedDate) ||
        item.triggerLevel !== null && (!Number.isFinite(item.triggerLevel) || item.triggerLevel <= 0)) {
      throw new Error("Invalid Daily Losers watchlist item.");
    }
    const expiresDate = addCalendarDays(item.addedDate, 30);
    return db.prepare(`INSERT INTO loser_watchlist (market,ticker,added_date,expires_date,trigger_level,trigger_text,last_verdict,updated_at)
      VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(market,ticker) DO UPDATE SET
      added_date=CASE WHEN loser_watchlist.expires_date <= excluded.added_date THEN excluded.added_date ELSE loser_watchlist.added_date END,
      expires_date=CASE WHEN loser_watchlist.expires_date <= excluded.added_date THEN excluded.expires_date ELSE loser_watchlist.expires_date END,
      trigger_level=excluded.trigger_level,trigger_text=excluded.trigger_text,last_verdict=excluded.last_verdict,updated_at=excluded.updated_at`)
      .bind(item.market,ticker,item.addedDate,expiresDate,item.triggerLevel,item.triggerText,item.lastVerdict,now.toISOString());
  });
  await db.batch(statements);
  return statements.length;
}

export async function markLoserWatchlistTriggered(db: D1Database, market: "US" | "MY", ticker: string, updatedAt = new Date().toISOString()): Promise<void> {
  await db.prepare("UPDATE loser_watchlist SET last_verdict='triggered',updated_at=? WHERE market=? AND ticker=?")
    .bind(updatedAt,market,ticker.trim().toUpperCase()).run();
}

/** Expire a watchlist item after its tenth observed exchange session, not a weekday estimate. */
export async function markLoserWatchlistExpired(db: D1Database, market: "US" | "MY", ticker: string, asOfDate: string, updatedAt = new Date().toISOString()): Promise<void> {
  if (!validDate(asOfDate)) throw new Error("Invalid Daily Losers watchlist expiry date.");
  const expiresDate = addCalendarDays(asOfDate, -1);
  await db.prepare("UPDATE loser_watchlist SET expires_date=?,last_verdict='expired',updated_at=? WHERE market=? AND ticker=?")
    .bind(expiresDate,updatedAt,market,ticker.trim().toUpperCase()).run();
}

export async function listActiveLoserWatchlist(db: D1Database, asOfDate: string, market?: "US" | "MY"): Promise<Array<{
  market: "US" | "MY"; ticker: string; added_date: string; expires_date: string;
  trigger_level: number | null; trigger_text: string | null; last_verdict: string | null; updated_at: string;
}>> {
  if (!validDate(asOfDate)) throw new Error("Invalid watchlist as-of date.");
  const query = market
    ? db.prepare("SELECT market,ticker,added_date,expires_date,trigger_level,trigger_text,last_verdict,updated_at FROM loser_watchlist WHERE expires_date>=? AND market=? ORDER BY added_date DESC,ticker").bind(asOfDate,market)
    : db.prepare("SELECT market,ticker,added_date,expires_date,trigger_level,trigger_text,last_verdict,updated_at FROM loser_watchlist WHERE expires_date>=? ORDER BY added_date DESC,ticker").bind(asOfDate);
  const result = await query.all<{
    market: "US" | "MY"; ticker: string; added_date: string; expires_date: string;
    trigger_level: number | null; trigger_text: string | null; last_verdict: string | null; updated_at: string;
  }>();
  return result.results ?? [];
}

export interface PendingLoserOutcomeJournalRow {
  id: string; market: "US" | "MY"; ticker: string; yahoo_symbol: string;
  as_of_date: string; close: number; stop: number | null;
}
export async function listPendingLoserOutcomes(db: D1Database, asOfDate: string, limit = 500): Promise<PendingLoserOutcomeJournalRow[]> {
  if (!validDate(asOfDate)) throw new Error("Invalid outcomes as-of date.");
  const boundedLimit = Math.max(1,Math.min(1000,Math.trunc(limit)));
  const result = await db.prepare(`SELECT j.id,j.market,j.ticker,j.yahoo_symbol,j.as_of_date,j.close,j.stop
    FROM loser_candidate_journal j
    WHERE j.in_pool=1 AND j.as_of_date<?
      AND ((SELECT COUNT(*) FROM loser_outcome o WHERE o.journal_id=j.id)<4 OR EXISTS (SELECT 1 FROM loser_outcome incomplete WHERE incomplete.journal_id=j.id AND incomplete.fwd_excess_vs_benchmark_pct IS NULL))
    ORDER BY j.as_of_date ASC,j.market,j.ticker LIMIT ?`)
    .bind(asOfDate,boundedLimit).all<PendingLoserOutcomeJournalRow>();
  return result.results ?? [];
}

export interface ActiveLoserWatchlistWithSymbol {
  market: "US" | "MY"; ticker: string; added_date: string; expires_date: string;
  trigger_level: number | null; trigger_text: string | null; last_verdict: string | null;
  updated_at: string; yahoo_symbol: string | null;
}
export async function listActiveLoserWatchlistWithSymbols(db: D1Database, asOfDate: string, limit = 100): Promise<ActiveLoserWatchlistWithSymbol[]> {
  if (!validDate(asOfDate)) throw new Error("Invalid watchlist as-of date.");
  const boundedLimit = Math.max(1,Math.min(500,Math.trunc(limit)));
  const result = await db.prepare(`SELECT w.market,w.ticker,w.added_date,w.expires_date,w.trigger_level,w.trigger_text,w.last_verdict,w.updated_at,
    (SELECT j.yahoo_symbol FROM loser_candidate_journal j WHERE j.market=w.market AND j.ticker=w.ticker ORDER BY j.as_of_date DESC LIMIT 1) AS yahoo_symbol
    FROM loser_watchlist w WHERE w.expires_date>=?
    ORDER BY w.expires_date ASC,w.added_date ASC,w.ticker LIMIT ?`)
    .bind(asOfDate,boundedLimit).all<ActiveLoserWatchlistWithSymbol>();
  return result.results ?? [];
}

export async function getPreviousLoserRegimeInput(db: D1Database, market: "US" | "MY", ticker: string, beforeDate: string): Promise<RegimeInput | null> {
  if (!validDate(beforeDate)) return null;
  const row = await db.prepare("SELECT features_json FROM loser_candidate_journal WHERE market=? AND ticker=? AND as_of_date<? ORDER BY as_of_date DESC LIMIT 1")
    .bind(market,ticker.trim().toUpperCase(),beforeDate).first<{features_json:string}>();
  if (!row?.features_json) return null;
  try {
    const features = JSON.parse(row.features_json) as { regimeEvidence?: Partial<RegimeInput> | null };
    const evidence = features.regimeEvidence;
    if (!evidence || !Number.isInteger(evidence.barsAvailable) || (evidence.barsAvailable ?? -1) < 0) return null;
    const numeric = [evidence.adx14,evidence.sma20SlopeAtr,evidence.close,evidence.sma60,evidence.bbWidthPercentile,evidence.atrPctPercentile];
    if (!numeric.every(value => value === null || typeof value === "number" && Number.isFinite(value))) return null;
    return {
      barsAvailable:evidence.barsAvailable!,
      adx14:evidence.adx14 ?? null,
      sma20SlopeAtr:evidence.sma20SlopeAtr ?? null,
      close:evidence.close ?? null,
      sma60:evidence.sma60 ?? null,
      bbWidthPercentile:evidence.bbWidthPercentile ?? null,
      atrPctPercentile:evidence.atrPctPercentile ?? null,
    };
  } catch { return null; }
}

export async function upsertLoserOutcomes(db: D1Database, records: LoserOutcomeRecord[]): Promise<number> {
  if (!records.length) return 0;
  const statements = records.map(({journalId,outcome}) => {
    if (!journalId || ![1,5,10,20].includes(outcome.horizonDays) ||
        ![outcome.fwdReturnPct,outcome.maePct,outcome.mfePct].every(value => Number.isFinite(value)) || !finiteOrNull(outcome.fwdExcessVsBenchmarkPct) || (typeof outcome.stopHit !== "boolean" && outcome.stopHit !== null) ||
        !validDate(outcome.resolvedAt.slice(0,10))) throw new Error("Invalid Daily Losers outcome record.");
    return db.prepare(`INSERT INTO loser_outcome
      (journal_id,horizon_days,fwd_return_pct,fwd_excess_vs_benchmark_pct,mae_pct,mfe_pct,stop_hit,resolved_at)
      VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(journal_id,horizon_days) DO UPDATE SET
      fwd_excess_vs_benchmark_pct=COALESCE(loser_outcome.fwd_excess_vs_benchmark_pct,excluded.fwd_excess_vs_benchmark_pct),
      resolved_at=CASE WHEN loser_outcome.fwd_excess_vs_benchmark_pct IS NULL AND excluded.fwd_excess_vs_benchmark_pct IS NOT NULL THEN excluded.resolved_at ELSE loser_outcome.resolved_at END`)
      .bind(journalId,outcome.horizonDays,outcome.fwdReturnPct,outcome.fwdExcessVsBenchmarkPct,outcome.maePct,outcome.mfePct,outcome.stopHit===null?null:outcome.stopHit?1:0,outcome.resolvedAt);
  });
  await db.batch(statements);
  return statements.length;
}

export function resolveLoserBatchCeiling(value:unknown):number{
 const parsed=typeof value==="string"?Number(value.trim()):typeof value==="number"?value:NaN;
 if(!Number.isFinite(parsed))return 2;
 return Math.max(1,Math.min(12,Math.trunc(parsed)));
}
export function normalizeLoserBaselineBatchSize(value:unknown,ceiling:number=2):number{
 const max=Math.max(1,Math.min(12,Math.trunc(ceiling)));
 if(typeof value!=="number"||!Number.isFinite(value))return Math.min(2,max);
 return Math.max(1,Math.min(max,Math.trunc(value)));
}

export interface LoserBaselineQueueInput {
 market:"US"|"MY";ticker:string;yahooSymbol:string;name:string;providerAsOf:string;providerSessionDate:string;
 providerPrice:number;providerChangePct:number;providerVolume:number|null;providerTradedValue:number|null;tradingStatus:string|null;
}
export interface PendingLoserBaselineQueueRow {
 id:string;market:"US"|"MY";ticker:string;yahoo_symbol:string;name:string;provider_as_of:string;provider_session_date:string;
 provider_price:number;provider_change_pct:number;provider_volume:number|null;provider_traded_value:number|null;trading_status:string|null;attempts:number;next_attempt_at:string|null;
}
export async function enqueueLoserBaselineCandidates(db:D1Database,rows:LoserBaselineQueueInput[],now=new Date()):Promise<number>{
 if(!rows.length)return 0;
 const at=now.toISOString();
 const snapshotChanged="loser_baseline_queue.yahoo_symbol IS NOT excluded.yahoo_symbol OR loser_baseline_queue.name IS NOT excluded.name OR loser_baseline_queue.provider_as_of IS NOT excluded.provider_as_of OR loser_baseline_queue.provider_price IS NOT excluded.provider_price OR loser_baseline_queue.provider_change_pct IS NOT excluded.provider_change_pct OR loser_baseline_queue.provider_volume IS NOT excluded.provider_volume OR loser_baseline_queue.provider_traded_value IS NOT excluded.provider_traded_value OR loser_baseline_queue.trading_status IS NOT excluded.trading_status";
 const statements=rows.slice(0,100).map(row=>{
  const ticker=row.ticker.trim().toUpperCase(),symbol=row.yahooSymbol.trim().toUpperCase();
  if(!["US","MY"].includes(row.market)||!/^[A-Z0-9.^_-]{1,24}$/.test(ticker)||!/^[A-Z0-9.^=_-]{1,32}$/.test(symbol)||
   !validDate(row.providerSessionDate)||!row.providerAsOf||row.providerAsOf.length>64||!row.name.trim()||row.name.length>120||
   !Number.isFinite(row.providerPrice)||row.providerPrice<=0||!Number.isFinite(row.providerChangePct)||
   !finiteOrNull(row.providerVolume)||!finiteOrNull(row.providerTradedValue))throw new Error("Invalid Daily Losers baseline queue row.");
  return db.prepare(`INSERT INTO loser_baseline_queue
   (id,market,ticker,yahoo_symbol,name,provider_as_of,provider_session_date,provider_price,provider_change_pct,provider_volume,provider_traded_value,trading_status,status,attempts,created_at,updated_at,next_attempt_at)
   VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'pending',0,?,?,?)
   ON CONFLICT(market,ticker,provider_session_date) DO UPDATE SET\n    yahoo_symbol=excluded.yahoo_symbol,name=excluded.name,provider_as_of=excluded.provider_as_of,provider_price=excluded.provider_price,\n    provider_change_pct=excluded.provider_change_pct,provider_volume=excluded.provider_volume,provider_traded_value=excluded.provider_traded_value,\n    trading_status=excluded.trading_status,\n    status=CASE WHEN loser_baseline_queue.status IN ('processed','rejected') AND (${snapshotChanged}) THEN 'pending' WHEN loser_baseline_queue.status='processed' AND NOT EXISTS (SELECT 1 FROM loser_candidate_journal j WHERE j.market=excluded.market AND j.ticker=excluded.ticker AND j.as_of_date=excluded.provider_session_date AND (json_extract(j.features_json,'$.fullUniverseAssessment')=1 OR json_extract(j.features_json,'$.shortlisted')=1)) THEN 'pending' ELSE loser_baseline_queue.status END,\n    attempts=CASE WHEN (${snapshotChanged}) OR (loser_baseline_queue.status='processed' AND NOT EXISTS (SELECT 1 FROM loser_candidate_journal j WHERE j.market=excluded.market AND j.ticker=excluded.ticker AND j.as_of_date=excluded.provider_session_date AND (json_extract(j.features_json,'$.fullUniverseAssessment')=1 OR json_extract(j.features_json,'$.shortlisted')=1))) THEN 0 ELSE loser_baseline_queue.attempts END,\n    next_attempt_at=CASE WHEN (${snapshotChanged}) OR (loser_baseline_queue.status='processed' AND NOT EXISTS (SELECT 1 FROM loser_candidate_journal j WHERE j.market=excluded.market AND j.ticker=excluded.ticker AND j.as_of_date=excluded.provider_session_date AND (json_extract(j.features_json,'$.fullUniverseAssessment')=1 OR json_extract(j.features_json,'$.shortlisted')=1))) THEN excluded.next_attempt_at ELSE loser_baseline_queue.next_attempt_at END,\n    last_error=CASE WHEN (${snapshotChanged}) THEN NULL ELSE loser_baseline_queue.last_error END,\n    updated_at=excluded.updated_at`)
   .bind(crypto.randomUUID(),row.market,ticker,symbol,row.name.trim(),row.providerAsOf,row.providerSessionDate,row.providerPrice,row.providerChangePct,row.providerVolume,row.providerTradedValue,row.tradingStatus,at,at,at);
 });
 await db.batch(statements);return statements.length;
}
export async function listPendingLoserBaselineQueue(db:D1Database,limit=5,now=new Date()):Promise<PendingLoserBaselineQueueRow[]>{
 const bounded=Math.max(1,Math.min(20,Math.trunc(limit)));
 const result=await db.prepare(`SELECT id,market,ticker,yahoo_symbol,name,provider_as_of,provider_session_date,provider_price,provider_change_pct,provider_volume,provider_traded_value,trading_status,attempts,next_attempt_at
 FROM loser_baseline_queue WHERE status='pending' AND attempts<5 AND (next_attempt_at IS NULL OR next_attempt_at<=?) ORDER BY created_at ASC,market,ticker LIMIT ?`).bind(now.toISOString(),bounded).all<PendingLoserBaselineQueueRow>();
 return result.results??[];
}
/**
 * Atomically leases pending rows so several manual lanes can drain the queue in parallel
 * without processing the same candidate twice. The lease reuses next_attempt_at, so a lane
 * that dies leaves rows that become eligible again once the lease expires.
 */
export async function claimLoserBaselineQueue(db:D1Database,limit:number,now=new Date(),market?:"US"|"MY"|null,leaseSeconds=120):Promise<PendingLoserBaselineQueueRow[]>{
 const bounded=Math.max(1,Math.min(12,Math.trunc(limit)));
 const at=now.toISOString(),leaseUntil=new Date(now.getTime()+leaseSeconds*1000).toISOString();
 const marketClause=market?" AND market=?":"";
 const values:unknown[]=[leaseUntil,at,at];if(market)values.push(market);values.push(bounded);
 const result=await db.prepare(`UPDATE loser_baseline_queue SET next_attempt_at=?,updated_at=? WHERE status='pending' AND id IN (
  SELECT id FROM loser_baseline_queue WHERE status='pending' AND attempts<5 AND (next_attempt_at IS NULL OR next_attempt_at<=?)${marketClause}
  ORDER BY created_at ASC,provider_session_date ASC,market,ticker LIMIT ?)
  RETURNING id,market,ticker,yahoo_symbol,name,provider_as_of,provider_session_date,provider_price,provider_change_pct,provider_volume,provider_traded_value,trading_status,attempts,next_attempt_at`)
  .bind(...values).all<PendingLoserBaselineQueueRow>();
 return result.results??[];
}
export async function markLoserBaselineQueue(db:D1Database,id:string,action:"processed"|"rejected"|"retry"|"defer",reason:string|null,now=new Date()):Promise<void>{
 const updatedAt=now.toISOString();
 const cooldownHours=action==="defer"?24:action==="retry"?6:0;
 const nextAttemptAt=new Date(now.getTime()+cooldownHours*60*60*1000).toISOString();
 await db.prepare("UPDATE loser_baseline_queue SET status=CASE WHEN ?='retry' AND attempts+1>=5 THEN 'rejected' WHEN ? IN ('retry','defer') THEN 'pending' ELSE ? END,attempts=attempts+CASE WHEN ?='defer' THEN 0 ELSE 1 END,last_error=?,updated_at=?,next_attempt_at=? WHERE id=? AND status='pending'")
  .bind(action,action,action,action,reason?.slice(0,500)??null,updatedAt,nextAttemptAt,id).run();
}
