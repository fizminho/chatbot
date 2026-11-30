import { beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { executeCommand } from "../src/portfolio";
import type { D1Database, D1PreparedStatement, Env } from "../src/types";

vi.mock("../src/auth", () => ({
  isAccessConfigured: () => true,
  authenticateAccess: vi.fn(async () => ({ subject: "owner" })),
}));

vi.mock("../src/portfolio", () => ({
  executeCommand: vi.fn(async () => "Portfolio action saved."),
}));

function requestEnv(db: D1Database = {} as D1Database): Env {
  return { DB: db, ACCESS_TEAM_DOMAIN: "team.example", ACCESS_AUD: "aud" } as Env;
}

describe("portfolio management APIs", () => {
  beforeEach(() => vi.clearAllMocks());

  it("creates a position through the existing domain command and normalises Bursa symbols", async () => {
    const response = await worker.fetch(
      new Request("https://sembang.example/api/positions", {
        method: "POST",
        headers: { Origin: "https://sembang.example", "Content-Type": "application/json" },
        body: JSON.stringify({ ticker: "0482", yahooSymbol: "0482.BMS", name: "Example Berhad", assetType: "equity", currency: "MYR" }),
      }),
      requestEnv(),
    );
    expect(response.status).toBe(201);
    expect(executeCommand).toHaveBeenCalledWith(expect.anything(), {
      kind: "newpos", ticker: "0482", yahooSymbol: "0482.KL", name: "Example Berhad", assetType: "equity", currency: "MYR",
    }, undefined);
  });

  it("records buys and sells using the same existing accounting commands", async () => {
    for (const [side, kind] of [["buy", "add"], ["sell", "sell"]] as const) {
      const response = await worker.fetch(
        new Request("https://sembang.example/api/positions/NVDA/trades", {
          method: "POST",
          headers: { Origin: "https://sembang.example", "Content-Type": "application/json" },
          body: JSON.stringify({ side, quantity: 2, price: 150, fee: 1 }),
        }),
        requestEnv(),
      );
      expect(response.status).toBe(201);
      expect(executeCommand).toHaveBeenLastCalledWith(expect.anything(), {
        kind, ticker: "NVDA", qty: 2, price: 150, fee: 1,
      }, undefined);
    }
  });

  it("rejects mutations without a same-origin Origin header", async () => {
    const response = await worker.fetch(
      new Request("https://sembang.example/api/positions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticker: "NVDA", name: "NVIDIA", assetType: "equity", currency: "USD" }),
      }),
      requestEnv(),
    );
    expect(response.status).toBe(403);
    expect(executeCommand).not.toHaveBeenCalled();
  });

  it("does not allow metadata updates to overwrite quantity or average cost", async () => {
    const response = await worker.fetch(
      new Request("https://sembang.example/api/positions/NVDA", {
        method: "PATCH",
        headers: { Origin: "https://sembang.example", "Content-Type": "application/json" },
        body: JSON.stringify({ qty: 99, avg_cost: 1 }),
      }),
      requestEnv(),
    );
    expect(response.status).toBe(400);
  });

  it("serves paginated activity without requiring a GET Origin header", async () => {
    const db = {
      prepare(sql: string) {
        const statement: D1PreparedStatement = {
          bind() { return statement; },
          async first<T = Record<string, unknown>>() { return null as T | null; },
          async all<T = Record<string, unknown>>() { return { results: [{ id: 8, ticker: "NVDA", side: "buy", qty: 2, price: 150, fee: 1, ts: "2026-12-01T12:00:00.000Z", currency: "USD" }] as T[] }; },
          async run() { return { success: true, meta: { changes: 0 } }; },
        };
        return statement;
      },
      async batch() { return []; },
    } as unknown as D1Database;
    const response = await worker.fetch(new Request("https://sembang.example/api/activity?limit=10"), requestEnv(db));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ transactions: [{ ticker: "NVDA", currency: "USD" }], nextCursor: null });
  });
});
