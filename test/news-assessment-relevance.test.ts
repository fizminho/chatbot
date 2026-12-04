import { describe, expect, it } from "vitest";
import { buildNewsAwarePortfolioDecision } from "../src/calc/news-assessment";
import type { ComputedReport } from "../src/calc/report";
import type { PortfolioNewsContext } from "../src/news/context";

const report = {
  generatedAt: "2026-12-03T10:00:00.000Z",
  currencies: [{ currency: "MYR", totalValue: 4000, cash: 1000 }],
  combinedPortfolio: { valuationComplete: true, totalValueMyr: 4000, usdMyrRate: null, positions: [{ ticker: "0480", weightPct: 30.45 }] },
  positions: [{
    assetType: "equity",
    name: "Example Berhad",
    portfolio: { ticker: "0480", quantity: 2900, currency: "MYR", marketValue: 1218, weightPct: 30.45 },
    management: { status: "monitor", actionLabel: "Hold" },
    freshness: { status: "fresh" },
    indicators: { signal: { label: "Neutral" } },
    bracket: { stopLoss: 0.34, takeProfit1: 0.527, takeProfit2: 0.638, analysisMode: "standard", confidence: "standard", barsAvailable: 17, status: "valid" },
    trailing: { effectiveStop: 0.34 },
    exitPlan: { configured: false },
  }],
} as unknown as ComputedReport;

function news(eventNature: "general_commentary" | "company_specific" = "general_commentary"): PortfolioNewsContext {
  return {
    provider: "Google News RSS + Bing News RSS (+ Yahoo Finance RSS fallback)",
    retrievedAt: "2026-12-03T10:01:00.000Z",
    coverage: { requested: 1, successful: 1, unavailableTickers: [], partialTickers: [] },
    positions: [{
      ticker: "0480",
      name: "Example Berhad",
      newsStatus: "available",
      articles: [{
        id: "headline-1", ticker: "0480", title: "Property prices rise",
        url: "https://example.com/news", publisher: "Example News",
        publishedAt: "2026-12-03T09:00:00.000Z", retrievedAt: "2026-12-03T10:01:00.000Z",
        freshness: "fresh", ageHours: 1, source: "bing_news_rss",
        categories: ["other"], headlineTone: "potentially_positive",
        eventNature, materiality: "unverified",
        thesisRelevance: eventNature === "general_commentary" ? "commentary_only" : "direct_fundamental",
        primarySourceVerified: false,
      }],
    }],
    limitations: [],
  };
}

describe("news directional relevance", () => {
  it("does not convert unrelated general commentary into positive company news", () => {
    const result = buildNewsAwarePortfolioDecision(report, news());
    expect(result.positions[0]).toMatchObject({
      newsSignal: "no_recent_articles",
      technicalAlignment: "no_clear_alignment",
      newsImpact: "no_change",
      decision: "hold",
    });
  });

  it("retains directional classification for company-specific evidence", () => {
    const result = buildNewsAwarePortfolioDecision(report, news("company_specific"));
    expect(result.positions[0].newsSignal).toBe("positive");
  });
});
