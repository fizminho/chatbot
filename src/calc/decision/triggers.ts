import type { ComputedReport } from "../report";
import type { D1Database } from "../../types";

export type DecisionTriggerStatus = "triggered" | "still_active" | "resolved" | "expired" | "unable_to_evaluate";

export interface DecisionTriggerRow {
  id: string;
  ticker: string;
  trigger_key: string;
  condition: string;
  level: number | null;
  status: DecisionTriggerStatus;
  first_seen_at: string;
  last_evaluated_at: string;
  last_transition_at: string;
  decision_journal_id: string | null;
  seen_at: string | null;
  expires_at: string;
}

export interface DecisionTriggerCandidate {
  ticker: string;
  triggerKey: string;
  condition: string;
  level: number | null;
  decisionJournalId: string | null;
}

export interface TriggerReconciliation {
  updates: Array<{ id: string; status: DecisionTriggerStatus; candidate?: DecisionTriggerCandidate }>;
  inserts: DecisionTriggerCandidate[];
}

const ACTIVE_STATUSES: DecisionTriggerStatus[] = ["triggered", "still_active", "unable_to_evaluate"];
const EXPIRY_DAYS = 30;

export function decisionTriggerKey(condition: string): string {
  return condition.trim().toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 120);
}

export function buildDecisionTriggerCandidates(report: ComputedReport): Map<string, DecisionTriggerCandidate[]> {
  const result = new Map<string, DecisionTriggerCandidate[]>();
  for (const position of report.positions) {
    const ticker = position.portfolio.ticker.toUpperCase();
    if (!ticker || position.portfolio.quantity <= 0 || !position.decisionV2) continue;
    const unique = new Map<string, DecisionTriggerCandidate>();
    for (const trigger of position.decisionV2.reviewTriggers ?? []) {
      const condition = typeof trigger.condition === "string"
        ? trigger.condition.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 240)
        : "";
      if (!condition) continue;
      const triggerKey = decisionTriggerKey(condition);
      if (!triggerKey) continue;
      const level = typeof trigger.level === "number" && Number.isFinite(trigger.level) ? trigger.level : null;
      unique.set(triggerKey, {
        ticker,
        triggerKey,
        condition,
        level,
        decisionJournalId: position.asOf
          ? "decision_v2.0:" + ticker + ":" + position.asOf
          : null,
      });
    }
    result.set(ticker, [...unique.values()]);
  }
  return result;
}

export function reconcileDecisionTriggers(input: {
  existing: DecisionTriggerRow[];
  candidates: DecisionTriggerCandidate[];
  canEvaluate: boolean;
  positionClosed?: boolean;
  evaluatedAt: string;
}): TriggerReconciliation {
  const candidatesByKey = new Map(input.candidates.map(candidate => [candidate.triggerKey, candidate]));
  const existingByKey = new Map(input.existing.map(row => [row.trigger_key, row]));
  const updates: TriggerReconciliation["updates"] = [];
  const inserts: DecisionTriggerCandidate[] = [];

  for (const row of input.existing) {
    if (input.positionClosed) {
      updates.push({ id: row.id, status: "resolved" });
      continue;
    }
    if (!input.canEvaluate) {
      updates.push({ id: row.id, status: "unable_to_evaluate" });
      continue;
    }
    const candidate = candidatesByKey.get(row.trigger_key);
    updates.push(candidate
      ? { id: row.id, status: "still_active", candidate }
      : { id: row.id, status: "resolved" });
    if (candidate) candidatesByKey.delete(row.trigger_key);
  }

  if (input.canEvaluate && !input.positionClosed) {
    for (const candidate of candidatesByKey.values()) {
      if (!existingByKey.has(candidate.triggerKey)) inserts.push(candidate);
    }
  }
  return { updates, inserts };
}

function validIso(value: string): boolean {
  return Number.isFinite(Date.parse(value)) && new Date(Date.parse(value)).toISOString() === value;
}

/** Persist one daily trigger-state evaluation. No market-data calls are made here. */
export async function persistDecisionMonitoringTriggers(
  db: D1Database,
  report: ComputedReport,
  evaluatedAtMs: number,
): Promise<{ inserted: number; updated: number }> {
  if (!Number.isFinite(evaluatedAtMs)) throw new Error("Invalid trigger evaluation timestamp.");
  const evaluatedAt = new Date(evaluatedAtMs).toISOString();
  const candidatesByTicker = buildDecisionTriggerCandidates(report);
  const activeResult = await db.prepare(
    "SELECT id,ticker,trigger_key,condition,level,status,first_seen_at,last_evaluated_at,last_transition_at,decision_journal_id,seen_at,expires_at FROM decision_monitoring_triggers WHERE status IN ('triggered','still_active','unable_to_evaluate')"
  ).all<DecisionTriggerRow>();
  const activeByTicker = new Map<string, DecisionTriggerRow[]>();
  for (const row of activeResult.results ?? []) {
    const ticker = row.ticker.toUpperCase();
    const list = activeByTicker.get(ticker) ?? [];
    list.push(row);
    activeByTicker.set(ticker, list);
  }

  const positions = new Map(report.positions.map(position => [position.portfolio.ticker.toUpperCase(), position]));
  const tickers = new Set([...positions.keys(), ...activeByTicker.keys()]);
  const statements = [];
  let inserted = 0;
  let updated = 0;

  for (const ticker of tickers) {
    const position = positions.get(ticker);
    const existing = activeByTicker.get(ticker) ?? [];
    const closed = !!position && position.portfolio.quantity <= 0;
    const canEvaluate = !!position && (closed ||
      (position.decisionV2 !== null && position.decisionV2 !== undefined &&
       position.freshness.status === "fresh" && position.asOf !== null &&
       (position.source === "yahoo" || position.source === "cache")));
    const candidates = canEvaluate && !closed ? candidatesByTicker.get(ticker) ?? [] : [];
    const reconciliation = reconcileDecisionTriggers({
      existing, candidates, canEvaluate, positionClosed: closed, evaluatedAt,
    });

    for (const change of reconciliation.updates) {
      const row = existing.find(item => item.id === change.id)!;
      const nextStatus = !position && Date.parse(row.expires_at) <= evaluatedAtMs
        ? "expired" : change.status;
      const candidate = change.candidate;
      const transitionAt = row.status === nextStatus ? row.last_transition_at : evaluatedAt;
      statements.push(db.prepare(
        "UPDATE decision_monitoring_triggers SET status=?,condition=COALESCE(?,condition),level=CASE WHEN ?=1 THEN ? ELSE level END,last_evaluated_at=?,last_transition_at=?,decision_journal_id=COALESCE(?,decision_journal_id),updated_at=? WHERE id=?"
      ).bind(nextStatus,candidate?.condition??null,candidate?1:0,candidate?.level??null,evaluatedAt,transitionAt,
        candidate?.decisionJournalId??null,evaluatedAt,change.id));
      updated++;
    }

    for (const candidate of reconciliation.inserts) {
      const id = crypto.randomUUID();
      const expiresAt = new Date(evaluatedAtMs + EXPIRY_DAYS * 86400000).toISOString();
      statements.push(db.prepare(
        "INSERT INTO decision_monitoring_triggers (id,ticker,trigger_key,condition,level,status,first_seen_at,last_evaluated_at,last_transition_at,decision_journal_id,seen_at,expires_at,created_at,updated_at) VALUES (?,?,?,?,?,'triggered',?,?,?,?,NULL,?,?,?)"
      ).bind(id,ticker,candidate.triggerKey,candidate.condition,candidate.level,evaluatedAt,evaluatedAt,evaluatedAt,
        candidate.decisionJournalId,expiresAt,evaluatedAt,evaluatedAt));
      inserted++;
    }
  }

  if (statements.length) {
    for (let offset = 0; offset < statements.length; offset += 100) {
      await db.batch(statements.slice(offset, offset + 100));
    }
  }
  return { inserted, updated };
}

export async function listDecisionMonitoringTriggers(db: D1Database): Promise<{
  active: DecisionTriggerRow[];
  recent: DecisionTriggerRow[];
}> {
  const result = await db.prepare(
    "SELECT id,ticker,trigger_key,condition,level,status,first_seen_at,last_evaluated_at,last_transition_at,decision_journal_id,seen_at,expires_at FROM decision_monitoring_triggers WHERE status IN ('triggered','still_active','unable_to_evaluate') ORDER BY CASE status WHEN 'triggered' THEN 0 WHEN 'unable_to_evaluate' THEN 1 ELSE 2 END,first_seen_at DESC LIMIT 100"
  ).all<DecisionTriggerRow>();
  const recent = await db.prepare(
    "SELECT id,ticker,trigger_key,condition,level,status,first_seen_at,last_evaluated_at,last_transition_at,decision_journal_id,seen_at,expires_at FROM decision_monitoring_triggers WHERE status IN ('resolved','expired') ORDER BY last_transition_at DESC LIMIT 50"
  ).all<DecisionTriggerRow>();
  return { active: result.results ?? [], recent: recent.results ?? [] };
}

export async function markDecisionMonitoringTriggersSeen(db: D1Database, seenAt: string): Promise<number> {
  if (!validIso(seenAt)) throw new Error("Invalid trigger acknowledgement timestamp.");
  const result = await db.prepare(
    "UPDATE decision_monitoring_triggers SET seen_at=?,updated_at=? WHERE seen_at IS NULL AND status IN ('triggered','still_active','unable_to_evaluate')"
  ).bind(seenAt,seenAt).run();
  return Number(result.meta?.changes ?? 0);
}

export const decisionTriggerActiveStatuses = ACTIVE_STATUSES;
