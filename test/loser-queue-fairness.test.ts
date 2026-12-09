import { describe, expect, it } from "vitest";
import type { D1Database } from "../src/types";
import { claimLoserBaselineQueue } from "../src/calc/losers/journal";

describe("Daily Losers queue fairness and leasing", () => {
  it("claims the oldest pending rows atomically instead of repeatedly preferring the newest session", async () => {
    let sql = "";
    let bindings: unknown[] = [];
    const db = {
      prepare(query: string) {
        sql = query;
        return {
          bind(...values: unknown[]) { bindings = values; return this; },
          async all() { return { results: [] }; },
        };
      },
    } as unknown as D1Database;
    await claimLoserBaselineQueue(db, 2, new Date("2026-12-09T00:00:00.000Z"));
    expect(sql).toContain("UPDATE loser_baseline_queue SET next_attempt_at");
    expect(sql).toContain("RETURNING id,market,ticker");
    expect(sql).toContain("ORDER BY created_at ASC,provider_session_date ASC,market,ticker LIMIT ?");
    expect(bindings.at(-1)).toBe(2);
  });
});
