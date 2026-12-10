import { beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import type { ComputedReport } from "../src/calc/report";
import type { D1Database, Env } from "../src/types";

const report = {
  generatedAt: "2026-12-01T12:00:00.000Z",
  freshness: { status: "fresh", staleTickers: [], undatedTickers: [] },
  positions: [],
  currencies: [
    { currency: "USD", cash: 0, investedValue: 100, totalValue: 100, cashWeightPct: 0, costBasis: 90, unrealizedPnl: 10, realizedPnlKnown: 0, positionsWithPrices: 1, positionsWithoutPrices: 0 },
    { currency: "MYR", cash: 0, investedValue: 200, totalValue: 200, cashWeightPct: 0, costBasis: 190, unrealizedPnl: 10, realizedPnlKnown: 0, positionsWithPrices: 1, positionsWithoutPrices: 0 },
  ],
  risk: [],
  concentration: [],
  completeness: { positionCount: 0, pricedPositions: 0, unpricedPositions: 0, datedYahooPositions: 0, positionsWithoutBrackets: [] },
} as unknown as ComputedReport;

vi.mock("../src/auth", () => ({
  isAccessConfigured: () => true,
  authenticateAccess: vi.fn(async () => ({ subject: "owner" })),
}));

vi.mock("../src/portfolio", () => ({
  executeCommand: vi.fn(async (_db: unknown, _command: unknown, _cache: unknown, formatter?: (value: ComputedReport, fallback: string) => Promise<string>) => {
    if (formatter) return formatter(report, "deterministic fallback");
    return "ok";
  }),
}));

vi.mock("../src/data/fx", () => ({
  getUsdMyrRate: vi.fn(async () => ({ symbol: "MYR=X", rate: 4.2, asOf: "2026-12-01", source: "cache", fetchedAt: "2026-12-01T12:00:00.000Z" })),
}));

describe("GET /api/dashboard", () => {
  beforeEach(() => vi.clearAllMocks());

  it("preserves the exact dashboard envelope and deterministic report with display-only FX", async () => {
    const response = await worker.fetch(
      new Request("https://sembang.example/api/dashboard"),
      { DB: {} as D1Database, CACHE: {} as Env["CACHE"], ACCESS_TEAM_DOMAIN: "team.example", ACCESS_AUD: "aud" } as Env,
    );
    expect(response.status).toBe(200);
    const body = await response.json() as { report: ComputedReport; fx: { rate: number; combinedMyr: number; asOf: string; source: string } | null; generatedAt: string };
    expect(Object.keys(body).sort()).toEqual(["fx", "generatedAt", "report"]);
    expect(body.report).toMatchObject({ generatedAt: report.generatedAt, currencies: report.currencies });
    expect(body.generatedAt).toBe(report.generatedAt);
    expect(body.fx).toMatchObject({ rate: 4.2, asOf: "2026-12-01", source: "cache", combinedMyr: 620 });
    expect(Object.keys(body.fx ?? {}).sort()).toEqual(["asOf", "combinedMyr", "rate", "source"]);
  });

  it("keeps the native-currency report available and returns fx:null when the FX provider fails", async () => {
    const fx = await import("../src/data/fx");
    vi.mocked(fx.getUsdMyrRate).mockRejectedValueOnce(new Error("provider unavailable"));
    const response = await worker.fetch(
      new Request("https://sembang.example/api/dashboard"),
      { DB: {} as D1Database, CACHE: {} as Env["CACHE"], ACCESS_TEAM_DOMAIN: "team.example", ACCESS_AUD: "aud" } as Env,
    );
    expect(response.status).toBe(200);
    const body = await response.json() as { report: ComputedReport; fx: null };
    expect(body.report).toMatchObject({ generatedAt: report.generatedAt, currencies: report.currencies });
    expect(body.fx).toBeNull();
  });
});
