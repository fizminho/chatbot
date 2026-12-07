import { describe, expect, it } from "vitest";
import type { ClassifiedNewsArticle, PositionNewsContext } from "../../src/news/context";
import { summarizeNewsFindings } from "../../src/news/findings";

const article = (overrides: Partial<ClassifiedNewsArticle> = {}): ClassifiedNewsArticle => ({
  id: "article-1",
  ticker: "TEST",
  title: "Company reports an update",
  url: "https://example.com/news",
  publisher: "Example",
  publishedAt: "2026-12-07T08:00:00.000Z",
  retrievedAt: "2026-12-07T09:00:00.000Z",
  freshness: "fresh",
  ageHours: 1,
  source: "google_news_rss",
  categories: ["earnings"],
  headlineTone: "mixed_or_unclear",
  eventNature: "company_specific",
  materiality: "medium",
  thesisRelevance: "direct_fundamental",
  primarySourceVerified: false,
  ...overrides,
});
const news = (overrides: Partial<PositionNewsContext> = {}): PositionNewsContext => ({
  ticker: "TEST",
  name: "Test Corp",
  newsStatus: "available",
  articles: [article()],
  ...overrides,
});

describe("Decision V2 news findings", () => {
  it("marks recent material negative capital/debt/legal news as a hard negative finding", () => {
    const result = summarizeNewsFindings(news({ articles: [article({
      title: "Company faces debt default investigation",
      categories: ["debt_or_liquidity"],
      headlineTone: "potentially_negative",
      materiality: "high",
    })] }), "2026-12-07T09:00:00.000Z");
    expect(result.status).toBe("checked");
    expect(result.negativeMaterialNews).toBe(true);
    expect(result.negativeTone).toBe(false);
    expect(result.signal).toBe("negative");
  });

  it("separates non-material negative headline tone from material negative news", () => {
    const result = summarizeNewsFindings(news({ articles: [article({
      title: "Company earnings fall slightly",
      categories: ["earnings"],
      headlineTone: "potentially_negative",
      materiality: "low",
    })] }), "2026-12-07T09:00:00.000Z");
    expect(result.negativeMaterialNews).toBe(false);
    expect(result.negativeTone).toBe(true);
  });

  it("treats an empty successful check as checked, not proof that no news exists", () => {
    const result = summarizeNewsFindings(news({ newsStatus: "no_recent_articles", articles: [] }), "2026-12-07T09:00:00.000Z");
    expect(result.status).toBe("checked");
    expect(result.negativeMaterialNews).toBe(false);
    expect(result.negativeTone).toBe(false);
    expect(result.note).toContain("not proof");
  });

  it("treats failed retrieval as unavailable, never as a clean news check", () => {
    const result = summarizeNewsFindings(news({ newsStatus: "unavailable", articles: [], retrievalError: "provider timeout" }), "2026-12-07T09:00:00.000Z");
    expect(result.status).toBe("unavailable");
    expect(result.signal).toBe("unavailable");
    expect(result.negativeMaterialNews).toBe(false);
    expect(result.note).toBe("provider timeout");
  });
});
