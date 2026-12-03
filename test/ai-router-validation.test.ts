import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  generateIlmuPortfolioAdvice: vi.fn(),
  generatePortfolioAdvice: vi.fn(),
}));
vi.mock("../src/ai/ilmu", () => ({ generateIlmuPortfolioAdvice: (...args: unknown[]) => mocks.generateIlmuPortfolioAdvice(...args) }));
vi.mock("../src/ai/gemini", () => ({ generatePortfolioAdvice: (...args: unknown[]) => mocks.generatePortfolioAdvice(...args) }));

import { generateRoutedPortfolioAdvice } from "../src/ai/router";
import type { ComputedReport } from "../src/calc/report";
import type { Env, D1Database } from "../src/types";

const report = { generatedAt: "2026-12-03T00:00:00.000Z", positions: [], currencies: [] } as unknown as ComputedReport;
const db = { prepare: vi.fn() } as unknown as D1Database;
const env = { ILMU_API_KEY: "ilmu-key", GEMINI_API_KEY: "gemini-key" } as Env;

describe("AI provider routing after validation failure", () => {
  it("does not call Gemini when an HTTP 200 ILMU response fails numeric evidence validation", async () => {
    mocks.generateIlmuPortfolioAdvice.mockResolvedValue({
      ok: false,
      text: null,
      reason: "invalid_response",
      providerStatus: 200,
      providerMessage: "ILMU response contained unsupported numeric claims: 999.99",
      fallbackReason: "ILMU output failed numeric evidence validation; deterministic report fallback required.",
    });
    const result = await generateRoutedPortfolioAdvice("Review", report, env, db);
    expect(result).toMatchObject({ ok: false, reason: "invalid_response", provider: "ilmu" });
    expect(mocks.generateIlmuPortfolioAdvice).toHaveBeenCalledTimes(1);
    expect(mocks.generatePortfolioAdvice).not.toHaveBeenCalled();
  });
});
