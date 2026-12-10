import { describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import type { D1Database, D1PreparedStatement, Env } from "../src/types";

vi.mock("../src/auth", () => ({
  isAccessConfigured: () => true,
  authenticateAccess: vi.fn(async () => ({ subject: "owner" })),
}));
vi.mock("../src/data/fx", () => ({
  getUsdMyrRate: vi.fn(async () => ({ rate: 4.2, asOf: "2026-12-09", source: "cache" })),
}));
vi.mock("../src/calc/fees", () => ({
  estimateMoomooMyBuyFees: vi.fn(() => ({
    market: "US", currency: "USD", grossAmount: 300, totalKnownFees: 1.1, netProceeds: null,
    lines: [], completeness: "complete", assumptions: ["One order"], profileId: "moomoo-my-2026-12", effectiveFrom: "2026-12-03",
  })),
  estimateMoomooMySellFees: vi.fn(() => null),
}));

describe("POST /api/fees/estimate contract", () => {
  it("returns fee, native wallets and combined buying-power fields", async () => {
    const db = {
      prepare(sql: string) {
        const statement = {
          bind() { return statement; },
          async first<T = Record<string, unknown>>() {
            return (sql.includes("FROM holdings") ? { currency: "USD", asset_type: "equity" } : null) as T | null;
          },
          async all<T = Record<string, unknown>>() {
            return { results: [{ currency: "USD", balance: 500 }, { currency: "MYR", balance: 1000 }] as T[] };
          },
          async run() { return { success: true }; },
        } as D1PreparedStatement;
        return statement;
      },
    } as unknown as D1Database;
    const response = await worker.fetch(new Request("https://sembang.example/api/fees/estimate", {
      method: "POST",
      headers: { Origin: "https://sembang.example", "Content-Type": "application/json" },
      body: JSON.stringify({ ticker: "NVDA", side: "buy", quantity: 2, price: 150 }),
    }), { DB: db, CACHE: {} as Env["CACHE"], ACCESS_TEAM_DOMAIN: "team.example", ACCESS_AUD: "aud" } as Env);
    expect(response.status).toBe(200);
    const body = await response.json() as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(["buyingPower", "buyingPowerCurrency", "combinedMyr", "currency", "estimate", "fxAsOf", "side", "ticker", "usdMyrRate", "wallets"]);
    expect(body).toMatchObject({ ticker: "NVDA", side: "buy", currency: "USD", buyingPowerCurrency: "USD", usdMyrRate: 4.2, fxAsOf: "2026-12-09" });
    expect(body.estimate).toMatchObject({ totalKnownFees: 1.1, completeness: "complete", profileId: "moomoo-my-2026-12" });
    expect(body.wallets).toEqual({ USD: 500, MYR: 1000 });
  });
});
