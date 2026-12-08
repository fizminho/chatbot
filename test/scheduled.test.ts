import { describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { dispatchScheduled } from "../src/scheduled";
import type { D1Database, D1PreparedStatement, Env } from "../src/types";

function emptyDatabase() {
  const queries: string[] = [];
  const db = {
    prepare(sql: string) {
      queries.push(sql);
      const statement: D1PreparedStatement = {
        bind() { return statement; },
        async first<T = Record<string, unknown>>() {
          if (sql.includes("SUM(amount)")) return { amount: 0 } as T;
          return null as T | null;
        },
        async all<T = Record<string, unknown>>() {
          if (sql.includes("FROM cash_movements GROUP BY currency")) return { results: [{ currency: "USD", amount: 100 }] as T[] };
          return { results: [] as T[] };
        },
        async run() { return { success: true, meta: { changes: 0 } }; },
      };
      return statement;
    },
    async batch(_statements: D1PreparedStatement[]) { return []; },
  } as unknown as D1Database;
  return { db, queries };
}

describe("Cloudflare daily portfolio snapshot trigger", () => {
  it("runs the deterministic report pipeline in the scheduled event without chat or Gemini", async () => {
    const { db, queries } = emptyDatabase();
    const scheduledTime = Date.UTC(2026, 11, 1, 0, 30);
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    let task: Promise<unknown> | undefined;

    worker.scheduled(
      { cron: "30 0 * * mon-fri", scheduledTime },
      { DB: db } as Env,
      { waitUntil(promise) { task = promise; } },
    );

    expect(task).toBeDefined();
    await task;
    expect(queries.some(sql => sql.includes("FROM holdings"))).toBe(true);
    expect(queries.some(sql => sql.includes("FROM transactions"))).toBe(true);
    expect(queries.some(sql => sql.includes("FROM cash_movements"))).toBe(true);
    expect(queries.some(sql => sql.includes("INSERT INTO portfolio_value_history"))).toBe(true);
    expect(log).toHaveBeenCalledWith("Daily portfolio and position snapshots completed", {
      scheduledAt: "2026-12-01T00:30:00.000Z",
    });
    log.mockRestore();
  });

  it("fails visibly when the D1 binding is missing", async () => {
    let task: Promise<unknown> | undefined;
    worker.scheduled(
      { cron: "30 0 * * mon-fri", scheduledTime: Date.UTC(2026, 11, 1, 0, 30) },
      {} as Env,
      { waitUntil(promise) { task = promise; } },
    );
    await expect(task).rejects.toThrow("D1 binding is unavailable");
  });
});


describe("scheduled cron routing contract", () => {
  it("routes the exact numeric weekday research cron to Daily Losers backfill", async () => {
    const calls: string[] = [];
    let task: Promise<unknown> | undefined;
    dispatchScheduled(
      { cron: "30 9 * * 1-5", scheduledTime: 789 },
      { DB: {} as D1Database } as Env,
      { waitUntil(promise) { task = promise; } },
      {
        cleanupExpiredChatRateLimits: async (_db, now) => { calls.push("cleanup:" + now); },
        runLoserResearchBackfill: async (_env, now) => { calls.push("losers:" + now); },
        runDailyPortfolioSnapshot: async (_env, now) => { calls.push("snapshot:" + now); },
      },
    );
    await task;
    expect(calls).toEqual(["cleanup:789", "losers:789"]);
  });
  it("routes the every-minute cron only to the queue drain", async () => {
    const calls: string[] = [];
    let task: Promise<unknown> | undefined;
    dispatchScheduled(
      { cron: "* * * * *", scheduledTime: 42 },
      { DB: {} as D1Database } as Env,
      { waitUntil(promise) { task = promise; } },
      {
        cleanupExpiredChatRateLimits: async () => { calls.push("cleanup"); },
        runLoserResearchBackfill: async () => { calls.push("losers"); },
        runDailyPortfolioSnapshot: async () => { calls.push("snapshot"); },
        drainLoserQueue: async (_env, now) => { calls.push("drain:" + now); },
      },
    );
    await task;
    expect(calls).toEqual(["drain:42"]);
  });
});
