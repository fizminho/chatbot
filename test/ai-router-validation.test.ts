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

describe("AI provider routing and evidence validation", () => {
  it("falls back to Gemini after ILMU numeric evidence validation fails", async () => {
    mocks.generateIlmuPortfolioAdvice.mockResolvedValue({
      ok: false,
      text: null,
      reason: "invalid_response",
      providerStatus: 200,
      providerMessage: "ILMU response contained unsupported numeric claims: 999.99",
      fallbackReason: "ILMU output failed numeric evidence validation; deterministic report fallback required.",
    });
    mocks.generatePortfolioAdvice.mockResolvedValue({ ok: false, text: null, reason: "invalid_response", providerMessage: "Gemini output failed numeric evidence validation." });
    const result = await generateRoutedPortfolioAdvice("Review", report, env, db, fetch, { validationMode: "off" });
    expect(result).toMatchObject({ ok: false, reason: "invalid_response", provider: "gemini" });
    expect(mocks.generateIlmuPortfolioAdvice).toHaveBeenCalledTimes(1);
    expect(mocks.generateIlmuPortfolioAdvice.mock.calls[0][5]).toMatchObject({
      outputFormat: "structured",
      validationMode: "on",
    });
    expect(mocks.generatePortfolioAdvice).toHaveBeenCalledTimes(1);
    expect(mocks.generatePortfolioAdvice.mock.calls[0][4]).toMatchObject({ outputFormat: "structured", validationMode: "on" });
  });

  it("also enables numeric evidence validation on the Gemini fallback path", async () => {
    mocks.generateIlmuPortfolioAdvice.mockResolvedValue({
      ok: false,
      text: null,
      reason: "budget_limit",
      fallbackReason: "ILMU budget cap reached.",
    });
    mocks.generatePortfolioAdvice.mockResolvedValue({
      ok: true,
      text: "**Position review**",
      model: "gemini-3.8-flash",
    });
    const result = await generateRoutedPortfolioAdvice("Review", report, env, db);
    expect(result).toMatchObject({ ok: true, provider: "gemini" });
    expect(mocks.generatePortfolioAdvice).toHaveBeenCalledTimes(1);
    expect(mocks.generatePortfolioAdvice.mock.calls[0][4]).toMatchObject({
      outputFormat: "structured",
      validationMode: "on",
    });
  });
});
