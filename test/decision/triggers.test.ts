import { describe, expect, it } from "vitest";
import {
  buildDecisionTriggerCandidates,
  decisionTriggerKey,
  persistDecisionMonitoringTriggers,
  reconcileDecisionTriggers,
  type DecisionTriggerRow,
} from "../../src/calc/decision/triggers";
import type { ComputedReport } from "../../src/calc/report";
import type { D1Database, D1PreparedStatement } from "../../src/types";

const activeRow = (overrides: Partial<DecisionTriggerRow> = {}): DecisionTriggerRow => ({
  id: "trigger-1", ticker: "NVDA", trigger_key: "stop_breached",
  condition: "stop breached", level: 100, status: "triggered",
  first_seen_at: "2026-12-01T00:00:00.000Z",
  last_evaluated_at: "2026-12-01T00:00:00.000Z",
  last_transition_at: "2026-12-01T00:00:00.000Z",
  decision_journal_id: "decision_v2.0:NVDA:2026-12-01",
  seen_at: null, expires_at: "2026-12-31T00:00:00.000Z",
  ...overrides,
});

function report(positionOverrides: Record<string, unknown> = {}): ComputedReport {
  return {
    positions: [{
      portfolio: { ticker: "NVDA", quantity: 2 },
      decisionV2: { reviewTriggers: [{ condition: "stop breached", level: 100 }] },
      freshness: { status: "fresh" },
      source: "yahoo", asOf: "2026-12-08",
      ...positionOverrides,
    }],
  } as unknown as ComputedReport;
}

function fakeDb(active: DecisionTriggerRow[] = []) {
  const sql: string[] = [];
  const batches: D1PreparedStatement[][] = [];
  const db = {
    prepare(query: string) {
      sql.push(query);
      let values: unknown[] = [];
      const statement = {
        bind(...args: unknown[]) { values = args; return statement; },
        async all<T>() { return { results: (query.includes("FROM decision_monitoring_triggers") ? active : []) as T[] }; },
        async first<T>() { return null as T | null; },
        async run() { return { success: true, meta: { changes: 1 } }; },
      };
      return statement;
    },
    async batch(statements: D1PreparedStatement[]) { batches.push(statements); return statements.map(() => ({ success: true })); },
  };
  return { db: db as unknown as D1Database, sql, batches };
}

describe("persistent decision monitoring triggers", () => {
  it("normalizes a stable trigger identity without embedding a changing level", () => {
    expect(decisionTriggerKey("  Stop breached: review at $100.00  ")).toBe("stop_breached_review_at_100_00");
  });

  it("builds candidates from deterministic DecisionV2 review triggers and links the journal row", () => {
    const candidates = buildDecisionTriggerCandidates(report()).get("NVDA")!;
    expect(candidates).toEqual([{
      ticker: "NVDA", triggerKey: "stop_breached",
      condition: "stop breached", level: 100,
      decisionJournalId: "decision_v2.0:NVDA:2026-12-08",
    }]);
  });

  it("keeps an existing condition active and inserts only a newly observed condition", () => {
    const result = reconcileDecisionTriggers({
      existing: [activeRow()],
      candidates: [
        { ticker: "NVDA", triggerKey: "stop_breached", condition: "stop breached", level: 99, decisionJournalId: null },
        { ticker: "NVDA", triggerKey: "known_event", condition: "known event", level: null, decisionJournalId: null },
      ],
      canEvaluate: true, evaluatedAt: "2026-12-08T00:00:00.000Z",
    });
    expect(result.updates).toEqual([{ id: "trigger-1", status: "still_active", candidate: expect.objectContaining({ triggerKey: "stop_breached" }) }]);
    expect(result.inserts.map(item => item.triggerKey)).toEqual(["known_event"]);
  });

  it("does not resolve active warnings when market data is stale or missing", () => {
    const result = reconcileDecisionTriggers({
      existing: [activeRow()], candidates: [], canEvaluate: false,
      evaluatedAt: "2026-12-08T00:00:00.000Z",
    });
    expect(result.updates).toEqual([{ id: "trigger-1", status: "unable_to_evaluate" }]);
    expect(result.inserts).toEqual([]);
  });

  it("resolves a trigger only after a fresh evaluation no longer contains it", () => {
    const result = reconcileDecisionTriggers({
      existing: [activeRow()], candidates: [], canEvaluate: true,
      evaluatedAt: "2026-12-08T00:00:00.000Z",
    });
    expect(result.updates).toEqual([{ id: "trigger-1", status: "resolved" }]);
  });

  it("resolves all active triggers when the position is explicitly closed", () => {
    const result = reconcileDecisionTriggers({
      existing: [activeRow()], candidates: [], canEvaluate: true, positionClosed: true,
      evaluatedAt: "2026-12-08T00:00:00.000Z",
    });
    expect(result.updates).toEqual([{ id: "trigger-1", status: "resolved" }]);
  });

  it("persists a new trigger episode idempotently through the active-state query", async () => {
    const state = fakeDb();
    const first = await persistDecisionMonitoringTriggers(state.db, report(), Date.parse("2026-12-08T00:00:00.000Z"));
    expect(first).toEqual({ inserted: 1, updated: 0 });
    expect(state.sql[0]).toContain("status IN ('triggered','still_active','unable_to_evaluate')");
    expect(state.batches).toHaveLength(1);
    expect(state.batches[0]).toHaveLength(1);
  });

  it("does not resolve active triggers when a fresh quote has no deterministic decision", async () => {
    const state = fakeDb([activeRow()]);
    const result = await persistDecisionMonitoringTriggers(state.db, report({ decisionV2: null }), Date.parse("2026-12-08T00:00:00.000Z"));
    expect(result).toEqual({ inserted: 0, updated: 1 });
    expect(state.batches[0]).toHaveLength(1);
  });

  it("moves an existing active trigger to unable_to_evaluate when its position is stale", async () => {
    const state = fakeDb([activeRow()]);
    const result = await persistDecisionMonitoringTriggers(state.db, report({
      freshness: { status: "stale" },
    }), Date.parse("2026-12-08T00:00:00.000Z"));
    expect(result).toEqual({ inserted: 0, updated: 1 });
    expect(state.batches[0]).toHaveLength(1);
  });
});
