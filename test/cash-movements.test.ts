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
        async all<T = Record<string, unknown>>() {
          if (sql.includes("GROUP BY currency")) {
            return { results: [
              { currency: "USD", balance: 125.5 },
              { currency: "MYR", balance: -20 },
            ] as T[] };
          }
          return { results: [] as T[] };
        },
        async run() { return { success: true, meta: { changes: 0 } }; },
      };
      return statement;
    },
    async batch() { return []; },
  } as unknown as D1Database;
  return { db, calls };
}

describe("GET /api/cash-movements", () => {
  it("uses a separate cursor for cash movement pagination and returns currency balances", async () => {
    const { db, calls } = database();
    const response = await worker.fetch(
      new Request("https://sembang.example/api/cash-movements?limit=20&before=7"),
      { DB: db, ACCESS_TEAM_DOMAIN: "team.example", ACCESS_AUD: "aud" } as Env,
    );
    expect(response.status).toBe(200);
    expect(calls[0].sql).toContain("WHERE id<? ORDER BY id DESC LIMIT ?");
    expect(calls[0].values).toEqual([7, 20]);
    expect(calls[1].sql).toContain("GROUP BY currency");
    expect(await response.json()).toMatchObject({
      movements: [],
      balances: [{ currency: "USD", balance: 125.5 }, { currency: "MYR", balance: -20 }],
      nextCursor: null,
    });
  });

  it("rejects invalid cursors before querying the database", async () => {
    const { db, calls } = database();
    const response = await worker.fetch(
      new Request("https://sembang.example/api/cash-movements?before=0"),
      { DB: db, ACCESS_TEAM_DOMAIN: "team.example", ACCESS_AUD: "aud" } as Env,
    );
    expect(response.status).toBe(400);
    expect(calls).toHaveLength(0);
  });
});
