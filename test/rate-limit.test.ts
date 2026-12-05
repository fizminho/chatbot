import { describe, expect, it } from "vitest";
import { cleanupExpiredChatRateLimits, consumeChatRateLimit } from "../src/rate-limit";
import type { D1Database, D1PreparedStatement, D1Result } from "../src/types";

function rateLimitDb() {
  const counts = new Map<string, number>();
  const statements: Array<{ sql: string; values: unknown[] }> = [];
  const db = {
    prepare(sql: string) {
      const call = { sql, values: [] as unknown[] };
      statements.push(call);
      const statement = {
        bind(...values: unknown[]) { call.values = values; return statement; },
        async first<T = Record<string, unknown>>() {
          const [subjectHash, bucket] = call.values as [string, number];
          const key = subjectHash + ":" + bucket;
          const next = (counts.get(key) ?? 0) + 1;
          counts.set(key, next);
          return { request_count: next } as T;
        },
        async all<T = Record<string, unknown>>() { return { results: [] as T[] }; },
        async run() { return { meta: { changes: 4 } } as D1Result; },
      };
      return statement;
    },
    async batch<T = unknown>(_statements: D1PreparedStatement[]) { return [] as D1Result<T>[]; },
  };
  return { db: db as unknown as D1Database, statements };
}

describe("atomic chat rate limiting", () => {
  it("allows exactly the configured number of requests in an hour", async () => {
    const { db } = rateLimitDb();
    const decisions = await Promise.all(
      Array.from({ length: 40 }, () => consumeChatRateLimit(db, "access-subject", 1_800_000, 30)),
    );
    expect(decisions.filter(item => item.allowed)).toHaveLength(30);
    expect(decisions.filter(item => !item.allowed)).toHaveLength(10);
    expect(Math.max(...decisions.map(item => item.count))).toBe(40);
  });

  it("isolates subjects and hourly buckets", async () => {
    const { db } = rateLimitDb();
    const first = await consumeChatRateLimit(db, "subject-a", 1_800_000, 1);
    const second = await consumeChatRateLimit(db, "subject-b", 1_800_000, 1);
    const nextHour = await consumeChatRateLimit(db, "subject-a", 3_600_000, 1);
    expect(first).toEqual({ allowed: true, count: 1 });
    expect(second).toEqual({ allowed: true, count: 1 });
    expect(nextHour).toEqual({ allowed: true, count: 1 });
  });

  it("uses a single atomic upsert with RETURNING and expires old buckets", async () => {
    const { db, statements } = rateLimitDb();
    await consumeChatRateLimit(db, "subject", 1_800_000);
    expect(statements[0].sql).toContain("ON CONFLICT(subject_hash, hour_bucket) DO UPDATE");
    expect(statements[0].sql).toContain("request_count = chat_rate_limit_counters.request_count + 1");
    expect(statements[0].sql).toContain("RETURNING request_count");
    await expect(cleanupExpiredChatRateLimits(db, 10_000_000)).resolves.toBe(4);
    expect(statements[1].sql).toContain("DELETE FROM chat_rate_limit_counters WHERE expires_at <= ?");
  });

  it("fails closed for invalid subjects, timestamps and limits", async () => {
    const { db } = rateLimitDb();
    await expect(consumeChatRateLimit(db, " ", 1_800_000)).rejects.toThrow();
    await expect(consumeChatRateLimit(db, "subject", Number.NaN)).rejects.toThrow();
    await expect(consumeChatRateLimit(db, "subject", 1_800_000, 0)).rejects.toThrow();
  });
});
