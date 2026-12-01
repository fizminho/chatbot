import { describe, expect, it } from "vitest";
import { buildNewsAwarePortfolioDecision } from "../../src/calc/news-assessment";
import type { ComputedReport } from "../../src/calc/report";
import type { PortfolioNewsContext } from "../../src/news/context";

function fixture(status: string = "monitor", freshness: string = "fresh", technical: string = "Positive"): ComputedReport {
  return {
    generatedAt: "2026-12-01T12:00:00.000Z",
    positions: [{
      name: "Example Berhad",
      assetType: "equity",
      portfolio: { ticker: "EXAMPLE", quantity: 100, currency: "MYR", weightPct: 10 },
      management: { status, actionLabel: status === "stop_breached" ? "Reduce Risk" : "Hold" },
      indicators: { signal: { label: technical } },
      freshness: { status: freshness },
      bracket: { stopLoss: 0.9, takeProfit1: 1.2, takeProfit2: 1.5 },
      trailing: { effectiveStop: 0.95 },
    }],
    currencies: [{ currency: "MYR", cash: 1000, totalValue: 10000 }],
  } as unknown as ComputedReport;
}
function news(tone: "potentially_positive" | "potentially_negative" | "mixed_or_unclear", category: string): PortfolioNewsContext {
  return {
    provider: "Google News RSS",
    retrievedAt: "2026-12-01T12:00:00.000Z",
    coverage: { requested: 1, successful: 1, unavailableTickers: [] },
    positions: [{
      ticker: "EXAMPLE",
      name: "Example Berhad",
      newsStatus: "available",
      articles: [{
        id: "a", ticker: "EXAMPLE", title: "Example headline", url: "https://example.com/story",
        publisher: "Example News", publishedAt: "2026-12-01T10:00:00.000Z",
        retrievedAt: "2026-12-01T12:00:00.000Z", freshness: "fresh", ageHours: 2,
        source: "google_news_rss", categories: [category as never], headlineTone: tone,
      }],
    }],
    limitations: [],
  };
}

describe("deterministic news-aware decision overlay", () => {
  it("never lets positive news override a breached stop", () => {
    const result = buildNewsAwarePortfolioDecision(fixture("stop_breached"), news("potentially_positive", "contract_or_order"));
    expect(result.positions[0].decision).toBe("reduce_risk");
    expect(result.positions[0].newsImpact).toBe("hard_risk_gate");
  });

  it("blocks an add-style conclusion when market data is stale", () => {
    const result = buildNewsAwarePortfolioDecision(fixture("monitor", "stale"), news("potentially_positive", "contract_or_order"));
    expect(result.positions[0].decision).toBe("wait");
    expect(result.positions[0].newsImpact).toBe("insufficient_evidence");
  });

  it("flags material negative news for thesis review without inventing an automatic sale", () => {
    const result = buildNewsAwarePortfolioDecision(fixture(), news("potentially_negative", "capital_raise"));
    expect(result.positions[0].decision).toBe("review_thesis");
    expect(result.positions[0].newsImpact).toBe("review_thesis");
  });

  it("does not turn positive headlines into a buy/add instruction", () => {
    const result = buildNewsAwarePortfolioDecision(fixture(), news("potentially_positive", "contract_or_order"));
    expect(result.positions[0].decision).toBe("hold");
    expect(result.positions[0].addMoreAssessment).toBe("not_assessed_without_purchase_size");
  });

  it("treats no-news and provider failure as missing evidence, not positive sentiment", () => {
    const empty = news("mixed_or_unclear", "other");
    empty.positions[0].articles = [];
    empty.positions[0].newsStatus = "no_recent_articles";
    const result = buildNewsAwarePortfolioDecision(fixture(), empty);
    expect(result.positions[0].newsSignal).toBe("no_recent_articles");
    expect(result.positions[0].decision).toBe("hold");
    expect(result.positions[0].reasons.join(" ")).toContain("not evidence");
  });
});
