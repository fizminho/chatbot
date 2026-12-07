import { describe, expect, it, vi } from "vitest";
import {
  GEMINI_MODEL,
  generatePortfolioAdvice,
  getGeminiModelCandidates,
  PORTFOLIO_SYSTEM_INSTRUCTION,
} from "../src/ai/gemini";
import type { ComputedReport } from "../src/calc/report";

const report = {
  generatedAt: "2026-12-01T10:00:00.000Z",
  positions: [{ portfolio: { ticker: "AAPL", marketValue: 123.45, marketPrice: 123.45, unrealizedPnl: 23.45 } }],
  currencies: [{ currency: "USD", totalValue: 123.45 }],
} as unknown as ComputedReport;

function success(text = "AAPL has a market value of 123.45.") {
  return new Response(JSON.stringify({
    status: "completed",
    steps: [{ type: "model_output", content: [{ type: "text", text }] }],
  }), { status: 200, headers: { "Content-Type": "application/json" } });
}

describe("Gemini portfolio prose", () => {
  it("uses an ordered, de-duplicated free-model allowlist and ignores paid/unknown names", () => {
    expect(getGeminiModelCandidates("gemini-2.5-flash", "gemini-3.1-flash-lite,unknown,gemini-3.1-flash-lite"))
      .toEqual(["gemini-2.5-flash", "gemini-3.1-flash-lite"]);
    expect(getGeminiModelCandidates("paid-model", "paid-model")).toEqual([
      GEMINI_MODEL, "gemini-3.1-flash-lite", "gemini-3-flash-preview", "gemini-2.5-flash-lite", "gemini-2.5-flash",
    ]);
  });

  it("makes one Interactions API call with the computed report JSON when the primary succeeds", async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(_input)).toContain("/v1beta/interactions");
      expect(init?.method).toBe("POST");
      expect(new Headers(init?.headers).get("x-goog-api-key")).toBe("test-secret");
      const body = JSON.parse(String(init?.body));
      expect(body.model).toBe(GEMINI_MODEL);
      expect(body.store).toBe(false);
      expect(body.tools).toBeUndefined();
      expect(body.generation_config).toEqual({ temperature: 0.2, max_output_tokens: 3200 });
      expect(body.input).toContain('"user_question":"Why is AAPL up?"');
      expect(body.input).toContain('"marketValue":123.45');
      return success();
    });
    const result = await generatePortfolioAdvice("Why is AAPL up?", report, "test-secret", fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ ok: true, text: "AAPL has a market value of 123.45.", model: GEMINI_MODEL });
  });

  it("passes deterministic position scenario comparisons to Gemini as separate trusted context", async () => {
    const positionScenarios = [{
      ticker: "NVDA", currency: "USD" as const,
      current: { quantity: 3, averageCost: 156.42, marketPrice: 152.55, stopLoss: 122.04 },
      addMoreAssessment: "not_assessed_without_purchase_size" as const,
      weightBasis: "combined_myr_including_cash" as const,
      quantityIncrement: 1,
      scenarios: [{ action: "HOLD" as const, quantity: 3, averageCost: 156.42, positionValue: 457.65, positionWeightPct: 35.52, cashAfter: 0, priceToStopExposure: 91.53, grossLossAtStop: 103.14, gainAtStop: 0, netPnlAtStop: -103.14, grossTrimProceeds: 0, estimatedSellFees: null, netTrimProceeds: null, cashAfterNetOfFees: null, note: "Keep the existing position and current stop unchanged." }],
    }];
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      const payload = JSON.parse(body.input);
      expect(payload.deterministic_position_scenarios).toEqual(positionScenarios);
      expect(body.system_instruction).toContain("BUY_MORE must be described as not assessed");
      expect(body.system_instruction).toContain("using exitPlan.tp1ActualFraction");
      expect(body.system_instruction).toContain("exact TP2 quantity");
      expect(body.system_instruction).not.toContain("/exitpolicy");
      expect(body.system_instruction).not.toContain("manually marked filled");
      expect(body.system_instruction).toContain("there is no manual percentage override or manual TP1-stage command");
      expect(body.system_instruction).toContain("Illustrative position scenarios (not recommendations)");
      expect(body.system_instruction).toContain("only the hold/defer comparison baseline");
      expect(body.system_instruction).toContain("Use the computed combinedPortfolio MYR valuation as the single portfolio-wide accounting basis");
      expect(body.system_instruction).toContain("Use combinedPortfolio.positions[].weightPct and combinedConcentration for cross-currency position weights and concentration");
      expect(body.system_instruction).toContain("Use combinedRisk for portfolio-wide cost-basis stop risk");
      expect(body.system_instruction).toContain("positionWeightPct is the combined MYR weight");
      expect(body.system_instruction).toContain("nativeCurrencyPositionWeightPct is supplemental only");
      expect(body.system_instruction).toContain("the first sentence immediately after the scenario heading must state");
      expect(body.system_instruction).toContain("HOLD is a hypothetical financial baseline, not advice to maintain this position. REDUCE_RISK remains the authoritative decision.");
      return success();
    });
    const result = await generatePortfolioAdvice("Should I add NVDA?", report, "test-secret", fetcher, { positionScenarios });
    expect(result.ok).toBe(true);
  });

  it("records the actual fallback model that generated the successful response", async () => {
    const calls: string[] = [];
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const model = JSON.parse(String(init?.body)).model;
      calls.push(model);
      if (calls.length === 1) return new Response("model not found", { status: 404 });
      return success();
    });
    const result = await generatePortfolioAdvice("Review", report, "test-secret", fetcher, {
      primaryModel: GEMINI_MODEL,
      fallbackModels: "gemini-3.1-flash-lite",
    });
    expect(result).toMatchObject({ ok: true, model: "gemini-3.1-flash-lite" });
  });

  it("uses the Interactions API-compatible generation config for Gemini 2.5 models", async () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body.model).toBe("gemini-2.5-flash-lite");
      expect(body.generation_config).toEqual({
        temperature: 0.2,
        max_output_tokens: 3200,
      });
      expect(body.generation_config.thinking_budget).toBeUndefined();
      expect(body.generation_config.thinking_level).toBeUndefined();
      return success();
    });

    const result = await generatePortfolioAdvice("Review", report, "test-secret", fetcher, {
      primaryModel: "gemini-2.5-flash-lite",
    });
    expect(result.ok).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("uses the same compatible generation config across Gemini model fallbacks", async () => {
    const configs: Array<{ model: string; config: Record<string, unknown> }> = [];
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      configs.push({ model: body.model, config: body.generation_config });
      if (configs.length === 1) return new Response("model not found", { status: 404 });
      return success();
    });

    const result = await generatePortfolioAdvice("Review", report, "test-secret", fetcher, {
      primaryModel: "gemini-2.5-flash-lite",
      fallbackModels: "gemini-3.1-flash-lite",
    });
    expect(result.ok).toBe(true);
    expect(configs).toEqual([
      { model: "gemini-2.5-flash-lite", config: { temperature: 0.2, max_output_tokens: 3200 } },
      { model: "gemini-3.1-flash-lite", config: { temperature: 0.2, max_output_tokens: 3200 } },
    ]);
  });

  it("moves to the next free model on quota/rate-limit and exposes Retry-After", async () => {
    const calls: string[] = [];
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const model = JSON.parse(String(init?.body)).model;
      calls.push(model);
      if (calls.length === 1) return new Response(JSON.stringify({ error: { message: "RESOURCE_EXHAUSTED quota exceeded" } }), { status: 429, headers: { "retry-after": "30" } });
      return success();
    });
    const result = await generatePortfolioAdvice("Review", report, "test-secret", fetcher);
    expect(calls).toEqual([GEMINI_MODEL, "gemini-3.1-flash-lite"]);
    expect(result.ok).toBe(true);
  });

  it("retries a transient server error once on the same model before failing over", async () => {
    const calls: string[] = [];
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const model = JSON.parse(String(init?.body)).model;
      calls.push(model);
      if (calls.length === 1) return new Response("temporary", { status: 503 });
      if (calls.length === 2) return new Response("temporary", { status: 503 });
      return success();
    });
    const result = await generatePortfolioAdvice("Review", report, "test-secret", fetcher, { timeoutMs: 1000 });
    expect(calls).toEqual([GEMINI_MODEL, GEMINI_MODEL, "gemini-3.1-flash-lite"]);
    expect(result.ok).toBe(true);
  });

  it("treats provider 403 quota exhaustion as a model failover, not an auth failure", async () => {
    const calls: string[] = [];
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)).model);
      if (calls.length === 1) return new Response(JSON.stringify({ error: { message: "quota exceeded" } }), { status: 403 });
      return success();
    });
    const result = await generatePortfolioAdvice("Review", report, "test-secret", fetcher);
    expect(calls).toEqual([GEMINI_MODEL, "gemini-3.1-flash-lite"]);
    expect(result.ok).toBe(true);
  });

  it("skips a missing model and continues with the next approved free model", async () => {
    const calls: string[] = [];
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)).model);
      return calls.length === 1 ? new Response("model not found", { status: 404 }) : success();
    });
    const result = await generatePortfolioAdvice("Review", report, "test-secret", fetcher);
    expect(calls).toEqual([GEMINI_MODEL, "gemini-3.1-flash-lite"]);
    expect(result.ok).toBe(true);
  });

  it("does not retry invalid API credentials across fallback models", async () => {
    const fetcher = vi.fn(async () => new Response("unauthorized", { status: 401 }));
    const result = await generatePortfolioAdvice("Review", report, "test-secret", fetcher);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(result.reason).toBe("auth_error");
    expect(result.providerStatus).toBe(401);
  });

  it("returns quota exhaustion and retry window when all models are rate-limited", async () => {
    const fetcher = vi.fn(async () => new Response("quota exceeded", { status: 429, headers: { "retry-after": "45" } }));
    const result = await generatePortfolioAdvice("Review", report, "test-secret", fetcher);
    expect(result.reason).toBe("quota_exhausted");
    expect(result.retryAfterMs).toBe(45_000);
    expect(fetcher).toHaveBeenCalledTimes(5);
  });

  it("exposes a bounded provider rejection diagnostic without returning raw response bodies", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ error: { message: "Invalid model or unsupported request" } }), { status: 400 }));
    const result = await generatePortfolioAdvice("Review", report, "test-secret", fetcher);
    expect(result).toMatchObject({ ok: false, reason: "request_rejected", providerStatus: 400, providerMessage: "Invalid model or unsupported request" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("rejects empty or malformed model output", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ status: "completed", steps: [] }), { status: 200 }));
    const result = await generatePortfolioAdvice("Review", report, "test-secret", fetcher);
    expect(result).toMatchObject({ ok: false, reason: "invalid_response" });
  });

  it("returns safe shape diagnostics for HTTP 200 incomplete interactions", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      status: "incomplete",
      steps: [{ type: "model_output", content: [{ type: "text", text: "private generated text" }] }],
      usage: { total_output_tokens: 1600 },
    }), { status: 200 }));
    const result = await generatePortfolioAdvice("Review", report, "test-secret", fetcher);
    expect(result).toMatchObject({ ok: false, reason: "invalid_response", providerStatus: 200 });
    expect(result.providerMessage).toContain("status=incomplete");
    expect(result.providerMessage).toContain("textBlocks=1");
    expect(result.providerMessage).not.toContain("private generated text");
    expect(fetcher).toHaveBeenCalledTimes(5);
  });

  it("accepts the documented output_text convenience field on a completed interaction", async () => {
    const fetcher = vi.fn(async () => new Response(JSON.stringify({
      status: "completed", output_text: "AAPL commentary from Gemini.",
    }), { status: 200 }));
    const result = await generatePortfolioAdvice("Review", report, "test-secret", fetcher);
    expect(result).toMatchObject({ ok: true, text: "AAPL commentary from Gemini.", model: GEMINI_MODEL });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("does not call Google when no API key is configured", async () => {
    const fetcher = vi.fn();
    const result = await generatePortfolioAdvice("Review", report, undefined, fetcher);
    expect(fetcher).not.toHaveBeenCalled();
    expect(result.reason).toBe("unconfigured");
  });

  it("accepts explanatory numeric figures without brittle exact-token matching", async () => {
    const fetcher = vi.fn(async () => success("The daily move was -10.73%, with an FX reference of 3.7749."));
    const result = await generatePortfolioAdvice("Explain the move", report, "test-secret", fetcher);
    expect(result).toMatchObject({ ok: true, text: "The daily move was -10.73%, with an FX reference of 3.7749.", model: GEMINI_MODEL });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("describes portfolio risk V2 as historical analysis and not a forecast", () => {
    expect(PORTFOLIO_SYSTEM_INSTRUCTION).toContain("historical MYR-denominated risk analysis");
    expect(PORTFOLIO_SYSTEM_INSTRUCTION).toContain("10-day values use an explicitly approximate square-root-of-time scale");
    expect(PORTFOLIO_SYSTEM_INSTRUCTION).toContain("never replace missing historical FX with the current rate");
  });

  it("describes the active V2 action authority without treating V2 as shadow-only", () => {
    expect(PORTFOLIO_SYSTEM_INSTRUCTION).toContain("deterministic Decision Engine V2 action mapped into management.actionLabel and decisionV2 is authoritative");
    expect(PORTFOLIO_SYSTEM_INSTRUCTION).not.toContain("Decision Engine v2 actions, score, conviction, gates, hysteresis and portfolio attention queue are also shadow-only");
    expect(PORTFOLIO_SYSTEM_INSTRUCTION).toContain("candidate_stabilising as Candidate (research)");
    expect(PORTFOLIO_SYSTEM_INSTRUCTION).toContain("never Potential Buy or a buy signal");
  });

  it("instructs models to keep commentary concise and ignore unrelated general headlines", () => {
    const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body.system_instruction).toContain("at most 250 words");
      expect(body.system_instruction).toContain("unrelated property/sports/labour headlines");
      return success();
    });
    return generatePortfolioAdvice("Review", report, "test-secret", fetcher).then(result => {
      expect(result.ok).toBe(true);
    });
  });
});
