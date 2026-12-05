import { describe, expect, it } from "vitest";
import { PORTFOLIO_PROMPT_SENTENCES, PORTFOLIO_SYSTEM_INSTRUCTION, PROMPT_VERSION } from "../src/ai/prompt";
import { validateAiText } from "../src/ai/validation";

const evidence = {
  report: {
    generatedAt: "2026-12-05T10:00:00.000Z",
    positions: [{ portfolio: { ticker: "AAPL", marketPrice: 123.456, quantity: 2 }, bracket: { stopLoss: 100.1234 } }],
    combinedPortfolio: { usdMyrRate: 4.5123 },
  },
  newsContext: { positions: [{ articles: [{ publishedAt: "2026-12-04T09:00:00Z" }] }] },
};

describe("shared AI evidence validation", () => {
  it("accepts exact and ordinarily rounded values present in deterministic evidence", () => {
    expect(validateAiText("AAPL is at 123.46 with a stop of 100.123 and FX of 4.5123.", evidence))
      .toEqual({ valid: true, unsupportedCount: 0 });
  });

  it("rejects a numeric claim that is not present in supplied evidence", () => {
    expect(validateAiText("AAPL is at 999.99.", evidence))
      .toEqual({ valid: false, unsupportedCount: 1 });
  });

  it("accepts numeric facts embedded in supplied news evidence strings", () => {
    const sourced = { ...evidence, newsContext: { headline: "Company reported a 15% revenue decline." } };
    expect(validateAiText("The supplied headline reports a 15% revenue decline.", sourced))
      .toEqual({ valid: true, unsupportedCount: 0 });
    expect(validateAiText("The supplied headline reports a 16% revenue decline.", sourced))
      .toEqual({ valid: false, unsupportedCount: 1 });
  });

  it("allows technical labels and date components without treating them as financial claims", () => {
    expect(validateAiText("The SMA20 and ATR(14) context is experimental. Review TP1 after 2026-12-04.", evidence))
      .toEqual({ valid: true, unsupportedCount: 0 });
  });

  it("does not treat numeric Bursa ticker symbols as standalone claims", () => {
    expect(validateAiText("Review 1155.KL and 18003765.FD using the supplied report.", evidence))
      .toEqual({ valid: true, unsupportedCount: 0 });
  });

  it("keeps prompt sections deduplicated, versioned and free of the known hard-coded ticker literals", () => {
    expect(PROMPT_VERSION).toBe("portfolio_prompt_v2.3");
    expect(new Set(PORTFOLIO_PROMPT_SENTENCES).size).toBe(PORTFOLIO_PROMPT_SENTENCES.length);
    expect(PORTFOLIO_SYSTEM_INSTRUCTION).not.toContain("18003765.FD");
    expect(PORTFOLIO_SYSTEM_INSTRUCTION).not.toContain("SPUS");
  });
});
