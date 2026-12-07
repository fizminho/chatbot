import { describe, expect, it, vi } from "vitest";
import { generatePortfolioAdvice } from "../src/ai/gemini";
import { generateIlmuPortfolioAdvice } from "../src/ai/ilmu";
import type { ComputedReport } from "../src/calc/report";
import type { D1Database, D1PreparedStatement, D1Result } from "../src/types";
import { goldenAiScenarios } from "./fixtures/ai/golden-report-scenarios";

const report = {
  generatedAt: "2026-12-05T10:00:00.000Z",
  positions: [{ portfolio: { ticker: "AAPL", marketPrice: 123.45 } }],
} as unknown as ComputedReport;

function geminiResponse(text: string): Response {
  return new Response(JSON.stringify({
    status: "completed",
    output_text: text,
    usage: { total_input_tokens: 20, total_output_tokens: 10 },
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}

function ilmuResponse(text: string): Response {
  return new Response(JSON.stringify({
    choices: [{ message: { content: text } }],
    usage: { prompt_tokens: 20, completion_tokens: 10 },
  }), { status: 200, headers: { "Content-Type": "application/json" } });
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

describe("provider integration with shared AI evidence validation", () => {
  it("rejects unsupported Gemini numbers without trying another model", async () => {
    const fetcher = vi.fn(async () => geminiResponse("AAPL is trading at 999.99."));
    const result = await generatePortfolioAdvice("Review AAPL", report, "test-key", fetcher, {
      validationMode: "on",
    });
    expect(result).toMatchObject({ ok: false, reason: "invalid_response", providerStatus: 200 });
    expect(result.providerMessage).toContain("unsupported numeric claims");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("rejects Gemini output with unsupported numeric claims instead of passing it through", async () => {
    const fetcher = vi.fn(async () => geminiResponse("AAPL is trading at 999.99."));
    const result = await generatePortfolioAdvice("Review AAPL", report, "test-key", fetcher, {
      validationMode: "on",
    });
    expect(result).toMatchObject({ ok: false, text: null, reason: "invalid_response" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("renders valid structured Gemini JSON using deterministic placeholders", async () => {
    const scenario = goldenAiScenarios[4];
    const fetcher = vi.fn(async () => geminiResponse(JSON.stringify(scenario.output)));
    const result = await generatePortfolioAdvice("Review NVDA", scenario.report as unknown as ComputedReport, "test-key", fetcher, {
      outputFormat: "structured", validationMode: "on",
    });
    expect(result).toMatchObject({ ok: true });
    expect(result.text).toContain("USD 123.46");
    expect(result.text).toContain("USD 110.00");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid structured Gemini JSON without provider fan-out", async () => {
    const scenario = goldenAiScenarios[4];
    const invalid = { ...scenario.output, points: [{ ticker: "NVDA", text: "Buy NVDA now.", tone: "positive" }] };
    const fetcher = vi.fn(async () => geminiResponse(JSON.stringify(invalid)));
    const result = await generatePortfolioAdvice("Review NVDA", scenario.report as unknown as ComputedReport, "test-key", fetcher, {
      outputFormat: "structured",
    });
    expect(result).toMatchObject({ ok: false, reason: "invalid_response" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("rejects unsupported ILMU numbers and records the paid request as failed", async () => {
    const { db, calls } = mockDb();
    const fetcher = vi.fn(async () => ilmuResponse("AAPL is trading at 999.99."));
    const result = await generateIlmuPortfolioAdvice(
      "Review AAPL", report, "test-key", db, fetcher,
      { validationMode: "on", budgetRm: 20, maxRequestCostRm: 1 },
    );
    expect(result).toMatchObject({ ok: false, reason: "invalid_response", providerStatus: 200 });
    expect(result.providerMessage).toContain("unsupported numeric claims");
    expect(fetcher).toHaveBeenCalledTimes(1);
    const settlement = calls.find(call => call.sql.startsWith("UPDATE ai_provider_usage"));
    expect(settlement?.values[0]).toBe("failed");
    expect(settlement?.values[5]).toBe("numeric_evidence_rejected");
  });
});
