import { describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import type { ComputedReport } from "../src/calc/report";
import type { D1Database, D1PreparedStatement, Env } from "../src/types";

const report = {
  generatedAt: "2026-12-01T12:00:00.000Z",
  positions: [{ portfolio: { ticker: "NVDA", averageCost: 100, marketPrice: 139 }, trailing: null }],
} as unknown as ComputedReport;

const candles = Array.from({ length: 40 }, (_, index) => {
  const close = 100 + index;
  return { timestamp: Date.UTC(2026, 0, index + 1) / 1000, high: close + 2, low: close - 2, close };
});

vi.mock("../src/auth", () => ({
  isAccessConfigured: () => true,
  authenticateAccess: vi.fn(async () => ({ subject: "owner" })),
}));

vi.mock("../src/portfolio", () => ({
  executeCommand: vi.fn(async (_db: unknown, _command: unknown, _cache: unknown, formatter?: (value: ComputedReport, fallback: string) => Promise<string>) => {
    if (formatter) return formatter(report, "");
    return "ok";
  }),
}));

vi.mock("../src/data/yahoo", () => ({
  getYahooDailyData: vi.fn(async () => ({
    symbol: "NVDA",
    currency: "USD",
    exchangeTimezone: "America/New_York",
    regularMarketPrice: 139,
    regularMarketTime: null,
    candles,
    source: "cache",
    fetchedAt: "2026-12-01T12:00:00.000Z",
    splits: [],
  })),
  yahooCandleDate: (timestamp: number) => new Date(timestamp * 1000).toISOString().slice(0, 10),
}));

function database(holding: Record<string, unknown> | null) {
  const db = {
    prepare(sql: string) {
      const statement: D1PreparedStatement = {
        bind() { return statement; },
        async first<T = Record<string, unknown>>() {
          return (sql.includes("FROM holdings") ? holding : null) as T | null;
        },
        async all<T = Record<string, unknown>>() { return { results: [] as T[] }; },
        async run() { return { success: true, meta: { changes: 0 } }; },
      };
      return statement;
    },
    async batch() { return []; },
  } as unknown as D1Database;
  return db;
}

describe("GET /api/positions/:ticker/chart", () => {
  it("returns daily candles and server-calculated TP/SL levels", async () => {
    const db = database({ ticker: "NVDA", name: "NVIDIA", yahoo_symbol: "NVDA", asset_type: "equity", currency: "USD", qty: 3, avg_cost: 100, vol_class: "normal" });
    const response = await worker.fetch(
      new Request("https://sembang.example/api/positions/NVDA/chart"),
      { DB: db, ACCESS_TEAM_DOMAIN: "team.example", ACCESS_AUD: "aud" } as Env,
    );
    expect(response.status).toBe(200);
    const body = await response.json() as { ticker: string; candles: unknown[]; levels: { averageCost: number; latestClose: number; takeProfit1: number | null; stopLoss: number | null }; source: string };
    expect(body.ticker).toBe("NVDA");
    expect(body.candles).toHaveLength(40);
    expect(body.levels.averageCost).toBe(100);
    expect(body.levels.latestClose).toBe(139);
    expect(body.levels.stopLoss).not.toBeNull();
    expect(body.source).toBe("cache");
  });

  it("does not offer an equity chart for a money-market fund", async () => {
    const db = database({ ticker: "18003765.FD", name: "MMF", yahoo_symbol: null, asset_type: "mmf", currency: "MYR", qty: 100, avg_cost: 1, vol_class: "normal" });
    const response = await worker.fetch(
      new Request("https://sembang.example/api/positions/18003765.FD/chart"),
      { DB: db, ACCESS_TEAM_DOMAIN: "team.example", ACCESS_AUD: "aud" } as Env,
    );
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ error: "chart_not_applicable" });
  });
});
