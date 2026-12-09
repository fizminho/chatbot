import { describe, expect, it } from "vitest";
import type { D1Database } from "../src/types";
import { listPendingLoserOutcomes, upsertLoserOutcomes } from "../src/calc/losers/journal";

describe("Daily Losers outcome repair", () => {
  it("keeps journal rows eligible when any horizon lacks benchmark excess", async () => {
    let sql = "";
    const db = {
      prepare(query: string) {
        sql = query;
        return {
          bind() { return this; },
          async all() { return { results: [] }; },
        };
      },
    } as unknown as D1Database;
    await listPendingLoserOutcomes(db, "2026-12-09", 100);
    expect(sql).toContain("(SELECT COUNT(*) FROM loser_outcome o WHERE o.journal_id=j.id)<4");
    expect(sql).toContain("incomplete.fwd_excess_vs_benchmark_pct IS NULL");
  });

  it("repairs a previously missing benchmark excess without overwriting existing measurements", async () => {
    let sql = "";
    let bindings: unknown[] = [];
    const db = {
      prepare(query: string) {
        sql = query;
        return {
          bind(...values: unknown[]) { bindings = values; return this; },
        };
      },
      async batch() { return []; },
    } as unknown as D1Database;
    await upsertLoserOutcomes(db, [{
      journalId: "journal-1",
      outcome: {
        horizonDays: 5,
        fwdReturnPct: 2,
        fwdExcessVsBenchmarkPct: 1.25,
        maePct: -1,
        mfePct: 3,
        stopHit: false,
        resolvedAt: "2026-12-09T00:00:00.000Z",
      },
    }]);
    expect(sql).toContain("COALESCE(loser_outcome.fwd_excess_vs_benchmark_pct,excluded.fwd_excess_vs_benchmark_pct)");
    expect(bindings).toContain(1.25);
  });
});
