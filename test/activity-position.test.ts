import { describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import type { D1Database, D1PreparedStatement, Env } from "../src/types";

vi.mock("../src/auth", () => ({
  isAccessConfigured: () => true,
  authenticateAccess: vi.fn(async () => ({ subject: "owner" })),
}));

function database() {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  const db = {
    prepare(sql: string) {
      const call = { sql, values: [] as unknown[] };
      calls.push(call);
      const statement: D1PreparedStatement = {
        bind(...values: unknown[]) { call.values = values; return statement; },
        async first<T = Record<string, unknown>>() { return null as T | null; },
        async all<T = Record<string, unknown>>() { return { results: [] as T[] }; },
        async run() { return { success: true, meta: { changes: 0 } }; },
      };
      return statement;
    },
    async batch() { return []; },
  } as unknown as D1Database;
  return { db, calls };
}

describe("GET /api/activity position filter", () => {
  it("filters activity by ticker and preserves cursor pagination", async () => {
    const { db, calls } = database();
    const response = await worker.fetch(
      new Request("https://sembang.example/api/activity?ticker=nvda&limit=20&before=42"),
      { DB: db, ACCESS_TEAM_DOMAIN: "team.example", ACCESS_AUD: "aud" } as Env,
    );
    expect(response.status).toBe(200);
    expect(calls[0].sql).toContain("WHERE ticker=? AND id<? ORDER BY id DESC LIMIT ?");
    expect(calls[0].values).toEqual(["NVDA", 42, 20]);
    expect(await response.json()).toMatchObject({ transactions: [], nextCursor: null });
  });

  it("keeps unfiltered activity pagination valid", async () => {
    const { db, calls } = database();
    const response = await worker.fetch(
      new Request("https://sembang.example/api/activity?limit=10&before=7"),
      { DB: db, ACCESS_TEAM_DOMAIN: "team.example", ACCESS_AUD: "aud" } as Env,
    );
    expect(response.status).toBe(200);
    expect(calls[0].sql).toContain("WHERE id<? ORDER BY id DESC LIMIT ?");
    expect(calls[0].values).toEqual([7, 10]);
  });

  it("rejects malformed ticker filters", async () => {
    const { db, calls } = database();
    const response = await worker.fetch(
      new Request("https://sembang.example/api/activity?ticker=bad%20ticker"),
      { DB: db, ACCESS_TEAM_DOMAIN: "team.example", ACCESS_AUD: "aud" } as Env,
    );
    expect(response.status).toBe(400);
    expect(calls).toHaveLength(0);
  });
});
