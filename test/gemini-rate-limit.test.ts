import { describe, expect, it, vi } from "vitest";
import type { D1Database } from "../src/types";
import { consumeGeminiRateLimit } from "../src/ai/rate-limit";

function fakeDb(row: { request_count: number } | null) {
  const statements: Array<{ sql: string; values: unknown[] }> = [];
  const db = {
    prepare(sql: string) {
      return {
        bind(...values: unknown[]) {
          return {
            run: async () => { statements.push({ sql, values }); return {}; },
            first: async <T>() => {
              statements.push({ sql, values });
              return row as T | null;
            },
            all: async () => ({ results: [] }),
          };
        },
      };
    },
    batch: async () => [],
  } as unknown as D1Database;
  return { db, statements };
}

describe("Gemini D1 rate limit", () => {
  it("atomically consumes one request in the user's hourly bucket", async () => {
    const { db, statements } = fakeDb({ request_count: 1 });
    const now = 1_700_000_000_000;
    const result = await consumeGeminiRateLimit(db, "access-subject", now, 10);
    expect(result).toEqual({ limited: false, retryAfterSeconds: 0 });
    expect(statements).toHaveLength(2);
    expect(statements[0].sql).toContain("DELETE FROM gemini_request_limits");
    expect(statements[1].sql).toContain("ON CONFLICT(user_subject,window_started_at)");
    expect(statements[1].sql).toContain("WHERE gemini_request_limits.request_count<? RETURNING request_count");
    expect(statements[1].values[0]).toBe("access-subject");
    expect(statements[1].values[3]).toBe(10);
  });

  it("returns the exact time until the next hour when the limit is reached", async () => {
    const { db } = fakeDb(null);
    const now = 1_700_000_000_000;
    const result = await consumeGeminiRateLimit(db, "access-subject", now, 10);
    const expected = Math.ceil((Math.floor(now / 3_600_000) * 3_600_000 + 3_600_000 - now) / 1000);
    expect(result).toEqual({ limited: true, retryAfterSeconds: expected });
  });

  it("isolates limits by authenticated Access subject", async () => {
    const { db, statements } = fakeDb({ request_count: 2 });
    await consumeGeminiRateLimit(db, "user-a", 1_700_000_000_000);
    await consumeGeminiRateLimit(db, "user-b", 1_700_000_000_000);
    expect(statements.filter(item => item.sql.startsWith("INSERT")).map(item => item.values[0]))
      .toEqual(["user-a", "user-b"]);
  });
});
