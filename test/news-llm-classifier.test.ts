import { describe, expect, it, vi } from "vitest";
import { parseNewsClassifierOutput, classifyPortfolioNewsWithIlmu, applyCachedPortfolioNewsClassifications } from "../src/news/llm-classifier";
import type { ComputedReport } from "../src/calc/report";
import type { PortfolioNewsContext } from "../src/news/context";
import type { D1Database, D1PreparedStatement, D1Result, Env } from "../src/types";

const mocks = vi.hoisted(() => ({ generateIlmuPortfolioAdvice: vi.fn() }));
vi.mock("../src/ai/ilmu", () => ({
  generateIlmuPortfolioAdvice: (...args: unknown[]) => mocks.generateIlmuPortfolioAdvice(...args),
}));

const classification = {
  category: "debt_or_liquidity",
  eventNature: "company_specific",
  directionalTone: "negative",
  materialityHint: "high",
  needsPrimarySource: false,
};

function newsContext(): PortfolioNewsContext {
  return {
    provider: "Google News RSS + Bing News RSS (+ Yahoo Finance RSS fallback)",
    retrievedAt: "2026-12-05T10:00:00.000Z",
    coverage: { requested: 1, successful: 1, unavailableTickers: [], partialTickers: [] },
    positions: [{
      ticker: "NVDA",
      name: "NVIDIA",
      newsStatus: "available",
      articles: [
        {
          title: "Company reports debt refinancing",
          publisher: "Example News",
          url: "https://example.com/debt",
          publishedAt: "2026-12-04T09:00:00Z",
          freshness: "fresh",
          categories: ["other"],
          headlineTone: "mixed_or_unclear",
          eventNature: "general_commentary",
          materiality: "unverified",
          thesisRelevance: "commentary_only",
          primarySourceVerified: false,
          classificationSource: "keyword",
        },
        {
          title: "Company announces capital raise",
          publisher: "Example News",
          url: "https://example.com/raise",
          publishedAt: "2026-12-04T10:00:00Z",
          freshness: "fresh",
          categories: ["other"],
          headlineTone: "mixed_or_unclear",
          eventNature: "general_commentary",
          materiality: "unverified",
          thesisRelevance: "commentary_only",
          primarySourceVerified: false,
          classificationSource: "keyword",
        },
      ],
    }],
    limitations: [],
  } as unknown as PortfolioNewsContext;
}

function mockDb() {
  const calls: Array<{ sql: string; values: unknown[] }> = [];
  const db = {
    prepare(sql: string) {
      const call = { sql, values: [] as unknown[] };
      calls.push(call);
      const statement = {
        bind(...values: unknown[]) { call.values = values; return statement; },
        async first<T = Record<string, unknown>>() { return null as T | null; },
        async all<T = Record<string, unknown>>() { return { results: [] as T[] }; },
        async run() { return { meta: { changes: 1 } } as D1Result; },
      };
      return statement;
    },
    async batch<T = unknown>(_statements: D1PreparedStatement[]) { return [] as D1Result<T>[]; },
  };
  return { db: db as unknown as D1Database, calls };
}

describe("optional ILMU news classifier", () => {
  it("accepts only complete, exact-schema classification batches", () => {
    const raw = JSON.stringify({ classifications: [
      { id: "n0", ...classification },
      { id: "n1", ...classification, needsPrimarySource: true },
    ] });
    const parsed = parseNewsClassifierOutput(raw, ["n0","n1"]);
    expect(parsed.ok).toBe(true);
    expect(parsed.classifications.get("n0")).toEqual(classification);
  });

  it("rejects unknown ids, missing items, invalid enums and extra keys", () => {
    expect(parseNewsClassifierOutput(JSON.stringify({ classifications: [{ id: "bad", ...classification }] }), ["n0"]).reasonCode)
      .toBe("unknown_or_duplicate_article");
    expect(parseNewsClassifierOutput(JSON.stringify({ classifications: [{ id: "n0", ...classification }] }), ["n0","n1"]).reasonCode)
      .toBe("incomplete_classification_batch");
    expect(parseNewsClassifierOutput(JSON.stringify({ classifications: [{ id: "n0", ...classification, category: "invented" }] }), ["n0"]).reasonCode)
      .toBe("invalid_classification");
    expect(parseNewsClassifierOutput(JSON.stringify({ classifications: [], extra: true }), []).reasonCode)
      .toBe("invalid_schema");
  });

  it("reuses saved ILMU classifications without contacting a provider", async () => {
    mocks.generateIlmuPortfolioAdvice.mockReset();
    const context = newsContext();
    const db = {
      prepare() {
        const statement: any = {
          bind() { return statement; },
          async first() { return { classification_json: JSON.stringify(classification) }; },
        };
        return statement;
      },
    } as unknown as D1Database;
    const result = await applyCachedPortfolioNewsClassifications(context, db, new Date("2026-12-05T12:00:00.000Z"));
    expect(result.positions[0].articles[0]).toMatchObject({
      categories: ["debt_or_liquidity"],
      headlineTone: "potentially_negative",
      eventNature: "company_specific",
      materiality: "high",
      classificationSource: "ilmu",
    });
    expect(mocks.generateIlmuPortfolioAdvice).not.toHaveBeenCalled();
  });

  it("does not make a model call when the classifier flag is off", async () => {
    mocks.generateIlmuPortfolioAdvice.mockReset();
    const { db } = mockDb();
    const original = newsContext();
    const result = await classifyPortfolioNewsWithIlmu(
      original, {} as ComputedReport, { AI_NEWS_CLASSIFIER: "off" } as Env, db,
    );
    expect(result).toBe(original);
    expect(mocks.generateIlmuPortfolioAdvice).not.toHaveBeenCalled();
  });

  it("uses the classification task once, audits only metadata and preserves unverified-source safeguards", async () => {
    mocks.generateIlmuPortfolioAdvice.mockReset().mockResolvedValue({
      ok: true,
      text: JSON.stringify({ classifications: [
        { id: "n0", ...classification },
        { id: "n1", ...classification, category: "capital_raise", needsPrimarySource: true },
      ] }),
    });
    const { db, calls } = mockDb();
    const result = await classifyPortfolioNewsWithIlmu(
      newsContext(),
      {} as ComputedReport,
      { AI_NEWS_CLASSIFIER: "on", ILMU_API_KEY: "test-key", ILMU_BUDGET_RM: "20" } as Env,
      db,
      vi.fn() as unknown as typeof fetch,
    );
    expect(mocks.generateIlmuPortfolioAdvice).toHaveBeenCalledTimes(1);
    const args = mocks.generateIlmuPortfolioAdvice.mock.calls[0];
    expect(args[5]).toMatchObject({ task: "classification", maxRequestCostRm: 0.05, maxOutputTokens: 900 });
    const payload = args[5].rawPayload as { articles: Array<Record<string, unknown>> };
    expect(payload.articles).toHaveLength(2);
    expect(Object.keys(payload.articles[0]).sort()).toEqual(["id","publishedAt","publisher","ticker","title","url"]);
    const articles = result.positions[0].articles;
    expect(articles[0]).toMatchObject({
      categories: ["debt_or_liquidity"], headlineTone: "potentially_negative",
      eventNature: "company_specific", materiality: "high", primarySourceVerified: false,
      classificationSource: "ilmu", needsPrimarySource: false,
    });
    expect(articles[1]).toMatchObject({
      categories: ["capital_raise"], headlineTone: "mixed_or_unclear",
      eventNature: "unclear", materiality: "unverified", primarySourceVerified: false,
      classificationSource: "ilmu", needsPrimarySource: true,
    });
    const auditWrites = calls.filter(call => call.sql.startsWith("INSERT INTO news_classifications"));
    expect(auditWrites).toHaveLength(2);
    expect(auditWrites[0].values[3]).toBe("Company reports debt refinancing");
  });

  it("falls back to the existing keyword classification when the LLM schema is invalid", async () => {
    mocks.generateIlmuPortfolioAdvice.mockReset().mockResolvedValue({ ok: true, text: '{"classifications":[]}' });
    const { db } = mockDb();
    const original = newsContext();
    const result = await classifyPortfolioNewsWithIlmu(
      original, {} as ComputedReport,
      { AI_NEWS_CLASSIFIER: "on", ILMU_API_KEY: "test-key" } as Env, db,
    );
    expect(result.positions[0].articles[0].classificationSource).toBe("keyword");
    expect(result.positions[0].articles[0].eventNature).toBe("general_commentary");
  });
});
