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
        async run() { return { success: true, meta: { changes: sql.includes("portfolio_mutations") ? 1 : 0 } }; },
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

  it("records a dividend in both the cash ledger and dividend ledger atomically", async () => {
    const { db, calls } = database();
    const response = await worker.fetch(
      new Request("https://sembang.example/api/cash-movements", {
        method: "POST",
        headers: {
          Origin: "https://sembang.example",
          "Content-Type": "application/json",
          "Idempotency-Key": "dividend-test-0001",
        },
        body: JSON.stringify({
          currency: "USD", type: "dividend", ticker: "AAPL", amount: 9,
          grossAmount: 10, taxAmount: 1, description: "Quarterly dividend",
          payDate: "2026-12-05", shares: 10, perShare: 1, exDate: "2026-11-20",
        }),
      }),
      { DB: db, ACCESS_TEAM_DOMAIN: "team.example", ACCESS_AUD: "aud" } as Env,
    );
    expect(response.status).toBe(201);
    expect(calls.some(call => call.sql.includes("INSERT INTO cash_movements") && call.values[1] === "dividend" && call.values[4] === "AAPL")).toBe(true);
    expect(calls.some(call => call.sql.includes("INSERT INTO dividends") && call.values[0] === "AAPL" && call.values[4] === 9)).toBe(true);
    expect(await response.json()).toMatchObject({ ticker: "AAPL", netDividend: 9, currency: "USD" });
  });

  it("preserves legacy untickered dividend cash entries without inventing a ticker", async () => {
    const { db, calls } = database();
    const response = await worker.fetch(
      new Request("https://sembang.example/api/cash-movements", {
        method: "POST",
        headers: {
          Origin: "https://sembang.example",
          "Content-Type": "application/json",
          "Idempotency-Key": "dividend-legacy-0001",
        },
        body: JSON.stringify({
          currency: "MYR", type: "dividend", amount: 5,
          description: "Legacy dividend entry",
        }),
      }),
      { DB: db, ACCESS_TEAM_DOMAIN: "team.example", ACCESS_AUD: "aud" } as Env,
    );
    expect(response.status).toBe(201);
    expect(calls.some(call => call.sql.includes("INSERT INTO cash_movements") && call.values[1] === "dividend")).toBe(true);
    expect(calls.some(call => call.sql.includes("INSERT INTO dividends"))).toBe(false);
  });

  it("rejects a dividend when gross less tax does not equal net cash received", async () => {
    const { db, calls } = database();
    const response = await worker.fetch(
      new Request("https://sembang.example/api/cash-movements", {
        method: "POST",
        headers: {
          Origin: "https://sembang.example",
          "Content-Type": "application/json",
          "Idempotency-Key": "dividend-test-0002",
        },
        body: JSON.stringify({
          currency: "USD", type: "dividend", ticker: "AAPL", amount: 9,
          grossAmount: 10, taxAmount: 0.5, description: "Invalid dividend",
          payDate: "2026-12-05",
        }),
      }),
      { DB: db, ACCESS_TEAM_DOMAIN: "team.example", ACCESS_AUD: "aud" } as Env,
    );
    expect(response.status).toBe(400);
    expect(calls).toHaveLength(0);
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
