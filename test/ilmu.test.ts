import { describe, expect, it, vi } from "vitest";
import { generateIlmuPortfolioAdvice } from "../src/ai/ilmu";
import type { D1Database, D1PreparedStatement } from "../src/types";
import type { ComputedReport } from "../src/calc/report";

const report = {
  generatedAt: "2026-12-01T10:00:00.000Z",
  positions: [{ portfolio: { ticker: "AAPL", marketValue: 123.45, marketPrice: 123.45, unrealizedPnl: 23.45 } }],
  currencies: [{ currency: "USD", totalValue: 123.45 }],
} as unknown as ComputedReport;

function mockDb(): D1Database {
  const statements: Array<{ sql: string; values: unknown[] }> = [];
  const db = {
    prepare(sql: string): D1PreparedStatement {
      let values: unknown[] = [];
      const statement = {
        bind(...args: unknown[]) { values = args; return statement; },
        async first<T>() { return null as T | null; },
        async all<T>() { return { results: [] as T[] }; },
        async run() {
          statements.push({ sql, values });
          if (sql.includes("INSERT INTO ai_provider_usage") && sql.includes("SELECT ?, 'ilmu'") && Number(values[5]) > Number(values[6])) {
            return { success: true, meta: { changes: 0 } };
          }
          return { success: true, meta: { changes: 1 } };
        },
      };
      return statement;
    },
    async batch() { return []; },
  } as unknown as D1Database;
  Object.defineProperty(db, "__statements", { value: statements });
  return db;
}
function success(text = "AAPL has a market value of 123.45.") {
  return new Response(JSON.stringify({
    choices: [{ message: { role: "assistant", content: text } }],
    usage: { prompt_tokens: 1200, completion_tokens: 200, total_tokens: 1400, prompt_tokens_details: { cached_tokens: 100 } },
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}

describe("ILMU portfolio provider", () => {
  it("uses the flagship reasoning model for portfolio analysis", async () => {
    const calls: string[] = [];
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      calls.push(body.model);
      expect(String(_input)).toBe("https://api.ilmu.ai/v1/chat/completions");
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer test-secret");
      expect(body.messages[0].role).toBe("system");
      expect(body.messages[1].content).toContain('"computed_portfolio_report"');
      return success();
    });
    const result = await generateIlmuPortfolioAdvice("Review AAPL", report, "test-secret", mockDb(), fetcher);
    expect(calls).toEqual(["ilmu-v3.1"]);
    expect(result).toMatchObject({ ok: true, model: "ilmu-v3.1", promptTokens: 1200, completionTokens: 200, cachedTokens: 100 });
    expect(result.estimatedCostRm).toBeGreaterThan(0);
  });

  it("switches immediately to an ILMU free-plan model on insufficient PAYG credit", async () => {
    const calls: string[] = [];
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const model = JSON.parse(String(init?.body)).model;
      calls.push(model);
      if (model === "ilmu-v3.1") return new Response(JSON.stringify({
        error: { type: "billing_error", code: "insufficient_quota", message: "Insufficient balance" },
      }), { status: 402, headers: { "x-ilmu-error-code": "billing.no_allocation" } });
      return success();
    });
    const result = await generateIlmuPortfolioAdvice("Review AAPL", report, "test-secret", mockDb(), fetcher);
    expect(calls).toEqual(["ilmu-v3.1", "ilmu-nemo-nano"]);
    expect(result).toMatchObject({ ok: true, model: "ilmu-nemo-nano" });
    expect(result.fallbackReason).toContain("Insufficient ILMU credit");
    expect(result.estimatedCostRm).toBe(0);
  });

  it("recognises exhausted monthly plan quota and does not retry the paid model", async () => {
    const calls: string[] = [];
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)).model);
      if (calls.length === 1) return new Response(JSON.stringify({ error: { code: "rate_limit_exceeded", message: "Quota exhausted" } }), {
        status: 429, headers: { "x-ilmu-error-code": "billing.token_quota_exhausted" },
      });
      return success();
    });
    const result = await generateIlmuPortfolioAdvice("Review AAPL", report, "test-secret", mockDb(), fetcher);
    expect(calls).toEqual(["ilmu-v3.1", "ilmu-nemo-nano"]);
    expect(result.ok).toBe(true);
  });

  it("uses only free-plan models when the RM20 budget cannot reserve the paid request", async () => {
    const calls: string[] = [];
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)).model);
      return success();
    });
    const result = await generateIlmuPortfolioAdvice("Review AAPL", report, "test-secret", mockDb(), fetcher, { budgetRm: 0 });
    expect(calls).toEqual(["ilmu-nemo-nano"]);
    expect(result.ok).toBe(true);
    expect(result.fallbackReason).toContain("budget cap reached");
  });

  it("falls through unavailable Claw-plan models instead of treating them as PAYG-free", async () => {
    const calls: string[] = [];
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)).model);
      if (calls.length <= 2) return new Response(JSON.stringify({ error: { code: "model_not_allowed", message: "Plan required" } }), { status: 403 });
      return success();
    });
    const result = await generateIlmuPortfolioAdvice("Review AAPL", report, "test-secret", mockDb(), fetcher);
    expect(calls).toEqual(["ilmu-v3.1", "ilmu-nemo-nano", "nemo-super"]);
    expect(result.ok).toBe(true);
  });

  it("rejects unsupported numeric claims and records no paid charge for failed requests", async () => {
    const fetcher = vi.fn(async () => success("AAPL will reach 999.99."));
    const result = await generateIlmuPortfolioAdvice("Review AAPL", report, "test-secret", mockDb(), fetcher);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe("invalid_response");
  });
});
