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
      portfolio: { ticker: "EXAMPLE", quantity: 100, currency: "MYR", marketValue: 1000, weightPct: 10 },
      management: { status, actionLabel: status === "stop_breached" ? "Reduce Risk" : "Hold" },
      indicators: { signal: { label: technical } },
      freshness: { status: freshness },
      bracket: { status: "ready", stopLoss: 0.9, takeProfit1: 1.2, takeProfit2: 1.5, analysisMode: "standard", confidence: "standard", barsAvailable: 120 },
      trailing: { effectiveStop: 0.95 },
    }],
    currencies: [{ currency: "MYR", cash: 1000, totalValue: 10000 }],
    combinedPortfolio: { valuationComplete: true, totalValueMyr: 10000, usdMyrRate: null, positions: [{ ticker: "EXAMPLE", weightPct: 10 }] },
  } as unknown as ComputedReport;
}
function news(tone: "potentially_positive" | "potentially_negative" | "mixed_or_unclear", category: string): PortfolioNewsContext {
  return {
    provider: "Google News RSS + Bing News RSS (+ Yahoo Finance RSS fallback)",
    retrievedAt: "2026-12-01T12:00:00.000Z",
    coverage: { requested: 1, successful: 1, unavailableTickers: [], partialTickers: [] },
    positions: [{
      ticker: "EXAMPLE",
      name: "Example Berhad",
      newsStatus: "available",
      articles: [{
        id: "a", ticker: "EXAMPLE", title: "Example headline", url: "https://example.com/story",
        publisher: "Example News", publishedAt: "2026-12-01T10:00:00.000Z",
        retrievedAt: "2026-12-01T12:00:00.000Z", freshness: "fresh", ageHours: 2,
        source: "google_news_rss", categories: [category as never], headlineTone: tone,
        eventNature: category === "sector_or_macro" ? "sector_or_macro" : "company_specific",
        materiality: category === "capital_raise" ? "high" : category === "contract_or_order" ? "medium" : "unverified",
        thesisRelevance: category === "sector_or_macro" ? "indirect_context" : "direct_fundamental",
        primarySourceVerified: false,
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
    expect(result.positions[0].materialNegative).toBe(true);
  });

  it("does not classify non-material negative keyword tone as a material-news gate", () => {
    const result = buildNewsAwarePortfolioDecision(fixture(), news("potentially_negative", "other"));
    expect(result.positions[0].decision).toBe("review_thesis");
    expect(result.positions[0].materialNegative).toBe(false);
  });

  it("does not turn positive headlines into a buy/add instruction", () => {
    const result = buildNewsAwarePortfolioDecision(fixture(), news("potentially_positive", "contract_or_order"));
    expect(result.positions[0].decision).toBe("hold");
    expect(result.positions[0].addMoreAssessment).toBe("not_assessed_without_purchase_size");
    expect(result.positions[0].levelConfidence).toBe("verified");
    expect(result.positions[0].evidence[0]).toMatchObject({eventNature:"company_specific",materiality:"medium",thesisRelevance:"direct_fundamental",primarySourceVerified:false});
  });

  it("marks short-history brackets provisional and includes the available bar count", () => {
    const short = fixture("limited_history");
    (short.positions[0].bracket as unknown as Record<string, unknown>).analysisMode = "limited_history";
    (short.positions[0].bracket as unknown as Record<string, unknown>).confidence = "low";
    (short.positions[0].bracket as unknown as Record<string, unknown>).barsAvailable = 18;
    const result = buildNewsAwarePortfolioDecision(short, news("mixed_or_unclear", "other"));
    expect(result.positions[0].levelConfidence).toBe("provisional");
    expect(result.positions[0].levelBasis.barsAvailable).toBe(18);
    expect(result.positions[0].decision).toBe("wait");
  });

  it("uses combined MYR concentration and withholds it when combined valuation is incomplete", () => {
    const mixed = fixture();
    mixed.positions[0].portfolio.currency = "USD";
    mixed.positions[0].portfolio.marketValue = 3000;
    mixed.positions[0].portfolio.weightPct = 60;
    mixed.currencies = [
      { currency: "USD", cash: 0, totalValue: 5000 },
      { currency: "MYR", cash: 0, totalValue: 10000 },
    ] as never;
    mixed.combinedPortfolio = { valuationComplete: true, totalValueMyr: 32500, usdMyrRate: 4.5, positions: [{ ticker: "EXAMPLE", weightPct: 3000 * 4.5 / 32500 * 100 }] } as never;
    const converted = buildNewsAwarePortfolioDecision(mixed, news("mixed_or_unclear", "other"), { rate: 4.5, asOf: "2026-12-01" });
    expect(converted.positions[0].concentration.basis).toBe("combined_myr");
    expect(converted.positions[0].concentration.weightPct).toBeCloseTo(41.538, 2);
    mixed.combinedPortfolio = { valuationComplete: false, totalValueMyr: null, usdMyrRate: null, positions: [{ ticker: "EXAMPLE", weightPct: null }] } as never;
    const noFx = buildNewsAwarePortfolioDecision(mixed, news("mixed_or_unclear", "other"));
    expect(noFx.positions[0].concentration.basis).toBe("unavailable");
    expect(noFx.positions[0].concentration.weightPct).toBeNull();
    expect(noFx.portfolioWarnings.join(" ")).toContain("No native-currency percentage is substituted");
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
