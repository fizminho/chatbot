import { describe, expect, it, vi } from "vitest";
import {
  GEMINI_MODEL,
  generatePortfolioAdvice,
  unsupportedNumericClaims,
} from "../src/ai/gemini";
import type { ComputedReport } from "../src/calc/report";

const report = {
  generatedAt: "2026-12-01T10:00:00.000Z",
  positions: [{ portfolio: { ticker: "AAPL", marketValue: 123.45, marketPrice: 123.45, unrealizedPnl: 23.45 } }],
  currencies: [{ currency: "USD", totalValue: 123.45 }],
} as unknown as ComputedReport;

describe("Gemini portfolio prose", () => {
  it("makes exactly one Interactions API call with the computed report JSON", async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.method).toBe("POST");
      expect(new Headers(init?.headers).get("x-goog-api-key")).toBe("test-secret");
      const body = JSON.parse(String(init?.body));
      expect(body.model).toBe(GEMINI_MODEL);
      expect(body.store).toBe(false);
      expect(body.tools).toBeUndefined();
      expect(body.input).toContain('"user_question":"Why is AAPL up?"');
      expect(body.input).toContain('"marketValue":123.45');
      return new Response(JSON.stringify({
        status: "completed",
        steps: [{ type: "model_output", content: [{ type: "text", text: "AAPL has a market value of 123.45." }] }],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    const result = await generatePortfolioAdvice("Why is AAPL up?", report, "test-secret", fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ ok: true, text: "AAPL has a market value of 123.45." });
  });

  it("uses deterministic fallback for provider rate limits and server errors", async () => {
    const fetcher = vi.fn(async () => new Response("quota", { status: 429 }));
    const result = await generatePortfolioAdvice("Review", report, "test-secret", fetcher);
    expect(result).toEqual({ ok: false, text: null, reason: "http_error" });
  });

  it("rejects empty or malformed model output", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ status: "completed", steps: [] }), { status: 200 }));
    const result = await generatePortfolioAdvice("Review", report, "test-secret", fetcher);
    expect(result).toEqual({ ok: false, text: null, reason: "invalid_response" });
  });

  it("does not call Google when no API key is configured", async () => {
    const fetcher = vi.fn();
    const result = await generatePortfolioAdvice("Review", report, undefined, fetcher);
    expect(fetcher).not.toHaveBeenCalled();
    expect(result.reason).toBe("unconfigured");
  });

  it("detects numeric claims not present in the report JSON", () => {
    expect(unsupportedNumericClaims("AAPL is 123.45 and risk is 99%.", report)).toContain("99%");
    expect(unsupportedNumericClaims("AAPL is 123.45.", report)).toEqual([]);
  });
});
