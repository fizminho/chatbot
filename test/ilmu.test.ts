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
    expect(calls).toEqual(["ilmu-v3.1", "nemo-super"]);
    expect(result).toMatchObject({ ok: true, model: "nemo-super" });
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
    expect(calls).toEqual(["ilmu-v3.1", "nemo-super"]);
    expect(result.ok).toBe(true);
  });

  it("does not use Claw Free quota when the paid RM budget cap blocks a reservation", async () => {
    const fetcher = vi.fn(async () => success());
    const result = await generateIlmuPortfolioAdvice("Review AAPL", report, "test-secret", mockDb(), fetcher, { budgetRm: 0 });
    expect(fetcher).not.toHaveBeenCalled();
    expect(result).toMatchObject({ ok: false, reason: "budget_limit" });
    expect(result.fallbackReason).toContain("budget cap reached");
  });

  it("does not consume Claw Free quota when the paid model is unavailable rather than out of credit", async () => {
    const calls: string[] = [];
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)).model);
      return new Response(JSON.stringify({ error: { code: "model_not_allowed", message: "Plan required" } }), { status: 403 });
    });
    const result = await generateIlmuPortfolioAdvice("Review AAPL", report, "test-secret", mockDb(), fetcher);
    expect(calls).toEqual(["ilmu-v3.1"]);
    expect(result).toMatchObject({ ok: false, reason: "model_unavailable" });
  });

  it("rejects unsupported numeric claims without fanning out and still charges actual paid usage", async () => {
    const calls: string[] = [];
    const db = mockDb();
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)).model);
      return success("AAPL will reach 999.99.");
    });
    const result = await generateIlmuPortfolioAdvice("Review AAPL", report, "test-secret", db, fetcher);
    expect(calls).toEqual(["ilmu-v3.1"]);
    expect(result).toMatchObject({ ok: false, reason: "invalid_response" });
    const statements = (db as unknown as { __statements: Array<{ sql: string; values: unknown[] }> }).__statements;
    const settlement = statements.find(statement => statement.sql.startsWith("UPDATE ai_provider_usage"));
    expect(settlement?.values[0]).toBe("failed");
    expect(Number(settlement?.values[4])).toBeGreaterThan(0);
    expect(statements.find(statement => statement.sql.includes("INSERT INTO ai_provider_usage") && statement.sql.includes("SELECT ?, 'ilmu'"))?.sql).toContain("'failed'");
  });

  it("accepts numeric facts already present in the supplied conversation context", async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body.messages[1].content).toContain("1,039.49");
      expect(body.messages[1].content).toContain("3.7749");
      return success("The previously discussed reference value was 1,039.49 and the exchange-rate reference was 3.7749.");
    });
    const result = await generateIlmuPortfolioAdvice("Continue the previous review", report, "test-secret", mockDb(), fetcher, {
      conversationHistory: [{ role: "assistant", content: "The source report showed 1,039.49 and the supplied FX reference was 3.7749." }],
    });
    expect(result.ok).toBe(true);
  });

  it("accepts the exact trim quantity derived from deterministic HOLD and REDUCE_25 rows", async () => {
    const scenarios = [{ scenarios: [
      { action: "HOLD" as const, quantity: 2900 },
      { action: "REDUCE_25" as const, quantity: 2200 },
    ] }];
    const fetcher = vi.fn(async () => success("The illustrative trim is 700 shares."));
    const result = await generateIlmuPortfolioAdvice("Review AAPL", report, "test-secret", mockDb(), fetcher, { positionScenarios: scenarios as never });
    expect(result.ok).toBe(true);
  });

  it("moves from an unavailable Claw model to the next free model after confirmed quota exhaustion", async () => {
    const calls: string[] = [];
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const model = JSON.parse(String(init?.body)).model;
      calls.push(model);
      if (model === "ilmu-v3.1") return new Response(JSON.stringify({ error: { code: "insufficient_quota" } }), { status: 402 });
      if (model === "nemo-super") return new Response("model unavailable", { status: 403 });
      return success();
    });
    const result = await generateIlmuPortfolioAdvice("Review AAPL", report, "test-secret", mockDb(), fetcher);
    expect(calls).toEqual(["ilmu-v3.1", "nemo-super", "ilmu-nemo-nano"]);
    expect(result).toMatchObject({ ok: true, model: "ilmu-nemo-nano" });
  });

  it("does not call the next Claw model when the first free response fails evidence validation", async () => {
    const calls: string[] = [];
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const model = JSON.parse(String(init?.body)).model;
      calls.push(model);
      if (model === "ilmu-v3.1") return new Response(JSON.stringify({ error: { code: "insufficient_quota" } }), { status: 402 });
      return success("AAPL will reach 999.99.");
    });
    const result = await generateIlmuPortfolioAdvice("Review AAPL", report, "test-secret", mockDb(), fetcher);
    expect(calls).toEqual(["ilmu-v3.1", "nemo-super"]);
    expect(result).toMatchObject({ ok: false, reason: "invalid_response" });
  });
});
