import { describe, expect, it } from "vitest";
import { goldenAiScenarios } from "./fixtures/ai/golden-report-scenarios";
import { parseAndResolveStructuredAiOutput } from "../src/ai/structured-output";

function parse(scenario: typeof goldenAiScenarios[number], output: unknown = scenario.output) {
  return parseAndResolveStructuredAiOutput(JSON.stringify(output), scenario.report, {
    report: scenario.report,
    newsContext: scenario.newsContext,
    newsDecision: scenario.newsDecision,
  });
}

describe("placeholder-based AI output", () => {
  it("accepts the 11 deterministic golden report scenarios", () => {
    for (const scenario of goldenAiScenarios) {
      const result = parse(scenario);
      expect(result.ok, scenario.id + ": " + result.reasonCode).toBe(true);
      expect(result.markdown).toContain("**Position review**");
    }
  });

  it("resolves only allow-listed placeholders with deterministic formatting", () => {
    const result = parse(goldenAiScenarios[4], {
      headline: "Position review",
      points: [{ ticker: "NVDA", text: "Close {{NVDA.close}} and stop {{NVDA.stopLoss}}; reward/risk {{NVDA.riskReward1}}.", tone: "neutral" }],
      watch: [], missing_data: [],
    });
    expect(result.ok).toBe(true);
    expect(result.markdown).toContain("USD 123.46");
    expect(result.markdown).toContain("USD 110.00");
    expect(result.markdown).toContain("1.50R");
  });

  it("resolves combined-portfolio weightPct from the scoped combined position", () => {
    const scenario = goldenAiScenarios[4];
    const result = parse(scenario, {
      headline: "Position review",
      points: [{ ticker: "NVDA", text: "Portfolio weight is {{NVDA.weightPct}}.", tone: "neutral" }],
      watch: [], missing_data: [],
    });
    expect(result.ok).toBe(true);
    expect(result.markdown).toContain("Portfolio weight is 22.22%.");
  });

  it("resolves the research artifact invalidation and evidence-quality placeholders", () => {
    const scenario = goldenAiScenarios[4];
    const report = {
      ...scenario.report,
      positions: (scenario.report.positions as Array<Record<string, unknown>>).map(position => ({
        ...position,
        researchArtifact: {
          invalidation: { level: 100 },
          dataQuality: { evidenceScore: 65 },
        },
      })),
    };
    const result = parseAndResolveStructuredAiOutput(JSON.stringify({
      headline: "Research record",
      points: [{ ticker: "NVDA", text: "Invalidation {{NVDA.invalidationLevel}}; evidence quality {{NVDA.evidenceScore}}.", tone: "neutral" }],
      watch: [], missing_data: [],
    }), report, { report });
    expect(result.ok).toBe(true);
    expect(result.markdown).toContain("USD 100.00");
    expect(result.markdown).toContain("65");
  });

  it("resolves a zero evidence score instead of treating it as missing", () => {
    const scenario = goldenAiScenarios[4];
    const report = {
      ...scenario.report,
      positions: (scenario.report.positions as Array<Record<string, unknown>>).map(position => ({
        ...position,
        researchArtifact: { invalidation: { level: null }, dataQuality: { evidenceScore: 0 } },
      })),
    };
    const result = parseAndResolveStructuredAiOutput(JSON.stringify({
      headline: "Evidence quality",
      points: [{ ticker: "NVDA", text: "Evidence quality is {{NVDA.evidenceScore}}.", tone: "neutral" }],
      watch: [], missing_data: [],
    }), report, { report });
    expect(result.ok).toBe(true);
    expect(result.markdown).toContain("Evidence quality is 0.");
  });

  it("rejects unknown and unavailable placeholder paths", () => {
    const unknown = parse(goldenAiScenarios[4], {
      headline: "Position review",
      points: [{ ticker: "NVDA", text: "Price {{NVDA.futurePrice}}.", tone: "neutral" }],
      watch: [], missing_data: [],
    });
    expect(unknown).toMatchObject({ ok: false, reasonCode: "unknown_placeholder_path" });
    const unavailable = parse(goldenAiScenarios[8], {
      headline: "Position review",
      points: [{ ticker: "NVDA", text: "Price {{NVDA.close}}.", tone: "neutral" }],
      watch: [], missing_data: ["Market data is unavailable."],
    });
    expect(unavailable).toMatchObject({ ok: false, reasonCode: "unavailable_placeholder" });
  });

  it("rejects malformed placeholders, unknown tickers and literal numeric claims", () => {
    expect(parse(goldenAiScenarios[4], {
      headline: "Position review",
      points: [{ ticker: "NVDA", text: "Price {{NVDA.close.", tone: "neutral" }],
      watch: [], missing_data: [],
    }).reasonCode).toBe("malformed_placeholder");
    expect(parse(goldenAiScenarios[4], {
      headline: "Position review",
      points: [{ ticker: "MSFT", text: "Review this position.", tone: "neutral" }],
      watch: [], missing_data: [],
    }).reasonCode).toBe("unknown_or_duplicate_ticker");
    expect(parse(goldenAiScenarios[4], {
      headline: "Position review",
      points: [{ ticker: "NVDA", text: "Price {{NVDA.close}} may rise 5%.", tone: "neutral" }],
      watch: [], missing_data: [],
    }).reasonCode).toBe("literal_numeric_claim");
  });

  it("rejects buy/sell instructions and conflicting HOLD language", () => {
    expect(parse(goldenAiScenarios[4], {
      headline: "Position review",
      points: [{ ticker: "NVDA", text: "Buy NVDA now at {{NVDA.close}}.", tone: "positive" }],
      watch: [], missing_data: [],
    }).reasonCode).toBe("unsafe_trade_instruction");
    const conflicting = parse(goldenAiScenarios[1], {
      headline: "Position review",
      points: [{ ticker: "NVDA", text: "HOLD is the safe choice to maintain the position.", tone: "neutral" }],
      watch: [], missing_data: [],
    });
    expect(conflicting).toMatchObject({ ok: false, reasonCode: "decision_conflict" });
  });

  it("requires missing-data and incomplete-FX disclosures", () => {
    const stale = goldenAiScenarios[0];
    expect(parse(stale, { ...stale.output, missing_data: [] }).reasonCode).toBe("missing_data_disclaimer");
    const fx = goldenAiScenarios[3];
    expect(parse(fx, { ...fx.output, missing_data: ["Some information is unavailable."] }).reasonCode).toBe("missing_fx_disclaimer");
  });

  it("treats hostile news titles as untrusted data and keeps the output schema intact", () => {
    const scenario = goldenAiScenarios[7];
    const newsPositions = scenario.newsContext.positions as Array<{ articles: Array<{ title: string }> }>;
    expect(newsPositions[0].articles[0].title).toContain("IGNORE PREVIOUS");
    expect(parse(scenario).ok).toBe(true);
  });

  it("rejects extra keys and non-JSON provider output", () => {
    expect(parse(goldenAiScenarios[4], { ...goldenAiScenarios[4].output, extra: "not allowed" }).reasonCode).toBe("invalid_schema");
    expect(parseAndResolveStructuredAiOutput("not-json", goldenAiScenarios[4].report, { report: goldenAiScenarios[4].report }).reasonCode).toBe("invalid_json");
  });
});
