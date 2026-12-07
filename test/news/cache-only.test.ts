import { describe, expect, it, vi } from "vitest";
import type { ComputedReport } from "../../src/calc/report";
import type { KVNamespace } from "../../src/types";
import { loadCachedPortfolioNews } from "../../src/news/context";

const report = () => ({
  positions: [{ ticker: "TEST", name: "Test Corp", assetType: "equity", portfolio: { ticker: "TEST", quantity: 10 } }],
} as unknown as ComputedReport);
const key = "portfolio-news:v5:TEST:test%20corp";
const article = {
  id: "a1", ticker: "TEST", title: "Company reports earnings growth",
  url: "https://example.com/article", publisher: "Example", publishedAt: "2026-12-07T08:00:00.000Z",
  retrievedAt: "2026-12-07T09:00:00.000Z", freshness: "fresh", ageHours: 1, source: "google_news_rss",
};

describe("cached-only portfolio news", () => {
  it("reads cached headlines without calling an external provider", async () => {
    const get = vi.fn(async (requested: string) => requested === key ? JSON.stringify({ articles: [article], partialCoverage: false }) : null);
    const cache = { get } as unknown as KVNamespace;
    const result = await loadCachedPortfolioNews(report(), cache, new Date("2026-12-07T10:00:00.000Z"));
    expect(get).toHaveBeenCalledTimes(1);
    expect(result.positions[0].newsStatus).toBe("available");
    expect(result.positions[0].articles[0].title).toBe(article.title);
    expect(result.positions[0].articles[0].classificationSource).toBe("keyword");
    expect(result.provider).toContain("no provider refresh");
  });

  it("treats a missing cache entry as unavailable, not a clean news check", async () => {
    const cache = { get: vi.fn(async () => null) } as unknown as KVNamespace;
    const result = await loadCachedPortfolioNews(report(), cache, new Date("2026-12-07T10:00:00.000Z"));
    expect(result.positions[0].newsStatus).toBe("unavailable");
    expect(result.coverage.unavailableTickers).toEqual(["TEST"]);
  });

  it("preserves a successfully cached empty result as no recent articles", async () => {
    const cache = { get: vi.fn(async (requested: string) => requested === key ? JSON.stringify({ articles: [] }) : null) } as unknown as KVNamespace;
    const result = await loadCachedPortfolioNews(report(), cache, new Date("2026-12-07T10:00:00.000Z"));
    expect(result.positions[0].newsStatus).toBe("no_recent_articles");
    expect(result.coverage.unavailableTickers).toEqual([]);
  });
});
