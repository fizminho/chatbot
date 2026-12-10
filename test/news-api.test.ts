import { beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import type { ComputedReport } from "../src/calc/report";
import type { D1Database, Env } from "../src/types";

const report = {
  generatedAt: "2026-12-01T12:00:00.000Z",
  freshness: { status: "fresh", staleTickers: [], undatedTickers: [] },
  positions: [
    { name: "ABC Berhad", assetType: "equity", portfolio: { ticker: "ABC", quantity: 10 } },
    { name: "XYZ Inc", assetType: "equity", portfolio: { ticker: "XYZ", quantity: 5 } },
  ],
  currencies: [],
  risk: [],
  concentration: [],
} as unknown as ComputedReport;

const loadPortfolioNews = vi.fn(async (scoped: ComputedReport) => ({
  provider: "test",
  retrievedAt: "2026-12-01T12:00:00.000Z",
  coverage: { requested: scoped.positions.length, successful: scoped.positions.length, unavailableTickers: [], partialTickers: [] },
  positions: scoped.positions.map(position => ({ ticker: position.portfolio.ticker, name: position.name, newsStatus: "no_recent_articles", articles: [] })),
  limitations: [],
}));

vi.mock("../src/auth", () => ({
  isAccessConfigured: () => true,
  authenticateAccess: vi.fn(async () => ({ subject: "owner" })),
}));
vi.mock("../src/portfolio", () => ({
  executeCommand: vi.fn(async (_db: unknown, _command: unknown, _cache: unknown, formatter?: (value: ComputedReport, fallback: string) => Promise<string>) => {
    if (formatter) return formatter(report, "fallback");
    return "ok";
  }),
}));
vi.mock("../src/news/context", () => ({ loadPortfolioNews: (...args: [ComputedReport]) => loadPortfolioNews(...args) }));

const env = { DB: {} as D1Database, CACHE: {} as Env["CACHE"], ACCESS_TEAM_DOMAIN: "team.example", ACCESS_AUD: "aud" } as Env;

describe("GET /api/news", () => {
  beforeEach(() => vi.clearAllMocks());

  it("preserves the news envelope and portfolio-news context field names", async () => {
    const response = await worker.fetch(new Request("https://sembang.example/api/news"), env);
    expect(response.status).toBe(200);
    const body = await response.json() as { generatedAt: string; news: { provider: string; retrievedAt: string; coverage: object; positions: unknown[]; limitations: string[] } };
    expect(Object.keys(body).sort()).toEqual(["generatedAt", "news"]);
    expect(body.news.positions).toHaveLength(2);
    expect(Object.keys(body.news).sort()).toEqual(["coverage", "limitations", "positions", "provider", "retrievedAt"]);
    expect(Object.keys(body.news.coverage).sort()).toEqual(["partialTickers", "requested", "successful", "unavailableTickers"]);
  });

  it("scopes the lookup to one ticker without changing the response envelope", async () => {
    const response = await worker.fetch(new Request("https://sembang.example/api/news?ticker=abc"), env);
    const body = await response.json() as { generatedAt: string; news: { positions: Array<{ ticker: string }> } };
    expect(Object.keys(body).sort()).toEqual(["generatedAt", "news"]);
    expect(body.news.positions.map(position => position.ticker)).toEqual(["ABC"]);
  });

  it("bypasses the short-lived cache when refresh=1 is requested", async () => {
    const response = await worker.fetch(new Request("https://sembang.example/api/news?ticker=abc&refresh=1"), env);
    expect(response.status).toBe(200);
    expect(loadPortfolioNews).toHaveBeenCalledWith(expect.objectContaining({positions:[expect.objectContaining({portfolio:expect.objectContaining({ticker:"ABC"})})]}),expect.anything(),expect.any(Function),expect.any(Date),true);
  });

  it("rejects malformed tickers before any provider request", async () => {
    const response = await worker.fetch(new Request("https://sembang.example/api/news?ticker=%3Cscript%3E"), env);
    expect(response.status).toBe(400);
    expect(loadPortfolioNews).not.toHaveBeenCalled();
  });

  it("keeps a clear error when the news module throws", async () => {
    loadPortfolioNews.mockRejectedValueOnce(new Error("boom"));
    const response = await worker.fetch(new Request("https://sembang.example/api/news"), env);
    expect(response.status).toBe(502);
  });
});
