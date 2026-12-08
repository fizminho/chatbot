import type { D1Database, Env } from "../../types";

export interface StoredLoserAssessment { payload: Record<string, unknown>; savedAt: string }
export interface LoserAssessmentToSave { market: "US" | "MY"; ticker: string; sessionDate: string; payload: Record<string, unknown> }

/** How long a saved assessment may be reused. Default 24h; clamp 15 minutes to 48 hours. */
export function resolveLoserResultTtlMs(env: Pick<Env, "LOSERS_RESULT_TTL_MINUTES">): number {
  const parsed = Number(String(env.LOSERS_RESULT_TTL_MINUTES ?? "").trim());
  const minutes = Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 1440;
  return Math.max(15, Math.min(2880, minutes)) * 60 * 1000;
}

/** Exchange-local calendar date for a provider timestamp (ISO date or instant). */
export function providerSessionDate(market: "US" | "MY", value: string | null | undefined): string | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: market === "US" ? "America/New_York" : "Asia/Kuala_Lumpur", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(parsed);
  const values = new Map(parts.map(part => [part.type, part.value]));
  return values.get("year") + "-" + values.get("month") + "-" + values.get("day");
}

export async function saveLoserAssessments(db: D1Database, rows: LoserAssessmentToSave[], now = new Date()): Promise<number> {
  if (!rows.length) return 0;
  const savedAt = now.toISOString();
  const statements = rows.slice(0, 200).map(row => db.prepare(
    `INSERT INTO loser_assessment_cache (market,ticker,session_date,payload_json,saved_at) VALUES (?,?,?,?,?)
     ON CONFLICT(market,ticker,session_date) DO UPDATE SET payload_json=excluded.payload_json,saved_at=excluded.saved_at`)
    .bind(row.market, row.ticker.toUpperCase(), row.sessionDate, JSON.stringify(row.payload), savedAt));
  // Opportunistic pruning keeps the table small without a dedicated cron.
  statements.push(db.prepare("DELETE FROM loser_assessment_cache WHERE saved_at<?")
    .bind(new Date(now.getTime() - 4 * 24 * 60 * 60 * 1000).toISOString()));
  await db.batch(statements);
  return rows.length;
}

export async function loadLoserAssessments(
  db: D1Database, market: "US" | "MY", wanted: Map<string, string>, maxAgeMs: number, now = new Date(),
): Promise<Map<string, StoredLoserAssessment>> {
  const found = new Map<string, StoredLoserAssessment>();
  const dates = [...new Set(wanted.values())];
  if (!dates.length) return found;
  const oldest = new Date(now.getTime() - maxAgeMs).toISOString();
  const placeholders = dates.map(() => "?").join(",");
  const result = await db.prepare(
    `SELECT ticker,session_date,payload_json,saved_at FROM loser_assessment_cache
     WHERE market=? AND saved_at>=? AND session_date IN (${placeholders})`)
    .bind(market, oldest, ...dates).all<{ ticker: string; session_date: string; payload_json: string; saved_at: string }>();
  for (const row of result.results ?? []) {
    if (wanted.get(row.ticker) !== row.session_date) continue;
    try {
      const payload = JSON.parse(row.payload_json) as Record<string, unknown>;
      if (payload && typeof payload === "object" && !Array.isArray(payload)) found.set(row.ticker, { payload, savedAt: row.saved_at });
    } catch { /* malformed saved payloads are recomputed */ }
  }
  return found;
}

export async function hasLoserAssessment(db: D1Database, market: "US" | "MY", ticker: string, sessionDate: string, maxAgeMs: number, now = new Date()): Promise<boolean> {
  const oldest = new Date(now.getTime() - maxAgeMs).toISOString();
  const row = await db.prepare("SELECT 1 AS present FROM loser_assessment_cache WHERE market=? AND ticker=? AND session_date=? AND saved_at>=? LIMIT 1")
    .bind(market, ticker.toUpperCase(), sessionDate, oldest).first<{ present: number }>();
  return !!row;
}
