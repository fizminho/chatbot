import { describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import type { D1Database, D1PreparedStatement, Env } from "../src/types";

vi.mock("../src/auth", () => ({
  isAccessConfigured: () => true,
  authenticateAccess: vi.fn(async () => ({ subject: "owner" })),
}));

describe("GET /api/activity contract", () => {
  it("returns transaction fields and an independent cursor", async () => {
    const row = { id: 8, ticker: "NVDA", side: "buy", qty: 2, price: 150, fee: 1, ts: "2026-12-09T12:00:00.000Z", currency: "USD", usd_myr_rate: 4.2 };
    const db = {
      prepare(sql: string) {
        const statement = {
          bind() { return statement; },
          async first<T = Record<string, unknown>>() { return null as T | null; },
          async all<T = Record<string, unknown>>() {
            return { results: (sql.includes("FROM transactions") ? [row] : []) as T[] };
          },
          async run() { return { success: true }; },
        } as D1PreparedStatement;
        return statement;
      },
    } as unknown as D1Database;
    const response = await worker.fetch(new Request("https://sembang.example/api/activity?ticker=NVDA&limit=50"), {
      DB: db, ACCESS_TEAM_DOMAIN: "team.example", ACCESS_AUD: "aud",
    } as Env);
    expect(response.status).toBe(200);
    const body = await response.json() as { transactions: unknown[]; nextCursor: number | null };
    expect(Object.keys(body).sort()).toEqual(["nextCursor", "transactions"]);
    expect(body).toEqual({ transactions: [row], nextCursor: null });
  });
});
