import { describe, expect, it } from "vitest";
import { buildOpportunityResearchArtifact, buildResearchArtifact } from "../../src/calc/research-artifact";
import type { DecisionV2 } from "../../src/calc/decision/types";
import type { PositionEvidenceAssessment } from "../../src/calc/evidence";

const decision = (overrides: Partial<DecisionV2> = {}) => ({
  policyVersion: "decision_v2.0", ticker: "NVDA", asOfDate: "2026-12-08",
  action: "REDUCE_RISK", legacyActionLabel: "Reduce Risk", legacyNewsDecision: "reduce_risk",
  score: -0.3, conviction: "medium", coverage: 0.8, regime: "TREND_DOWN", highVol: false,
  gatesTriggered: ["stop_breached"], addBlockers: ["concentration_over_25"], advisories: ["stalled_position"],
  drivers: [{ key: "trend_slope", contribution: -0.3, text: "The trend slope is negative." }, { key: "momentum_rsi", contribution: 0.2, text: "Momentum is improving." }],
  counterEvidence: [{ key: "momentum_macd", contribution: 0.1, text: "Momentum is improving." }],
  invalidation: { level: 95, basis: "A close above the invalidation level." },
  reviewTriggers: [{ condition: "Review after a fresh close above the stop reference", level: 100 }],
  nextReview: "next daily close", dataQualityFlags: ["benchmark_partial"],
  previousAction: "HOLD", transition: "escalated", isProbability: false, entryQualityMet: false,
  ...overrides,
}) as unknown as DecisionV2;

const evidence = {
  score: 65, confidence: "moderate", isProbability: false,
  dimensions: [{
    key: "trend", label: "Trend", level: "limited", points: 5, maxPoints: 10,
    detail: "Trend evidence is limited.",
    epistemic: "unknown",
    provenance: { state: "partial", source: "Yahoo Finance", observedAt: "2026-12-08", detail: "Only partial trend evidence is available." },
  }],
  limitations: ["ATR percentile is unavailable."], nextEvidence: ["Wait for more dated candles."],
  assessedAt: "2026-12-08T00:00:00.000Z",
} as unknown as PositionEvidenceAssessment;

const input = (overrides = {}) => ({
  ticker: "NVDA", currency: "USD" as const, strategy: "trend", regime: "TREND_DOWN",
  source: "yahoo" as const, asOf: "2026-12-08", freshness: "fresh",
  evidence, decision: decision(), combinedWeightPct: 27,
  negativeMaterialNews: true, negativeNewsTone: true,
  newsAssessment: { status: "checked" as const, signal: "unavailable", checkedAt: "2026-12-08T00:00:00.000Z", note: "Headlines were checked." },
  nextEventDate: "2026-12-15",
  previous: {
    action: "HOLD", asOfDate: "2026-12-05",
    gates: ["concentration_over_25", "old_gate"], driverKeys: ["trend_ma", "trend_slope"], driverEvidenceAvailable: true,
    drivers: [{ key: "trend_slope", contribution: -0.1 }],
    counterEvidenceAvailable: true, counterEvidenceKeys: ["old_risk"],
  },
  ...overrides,
});

describe("structured deterministic research artifact", () => {
  it("assembles thesis, sourced evidence, invalidation and next review from deterministic report data", () => {
    const artifact = buildResearchArtifact(input());
    expect(artifact.schemaVersion).toBe("research_v1");
    expect(artifact.thesis).toMatchObject({ strategy: "trend", regime: "TREND_DOWN" });
    expect(artifact.supportingEvidence[0]).toMatchObject({
      key: "trend_slope", source: "Yahoo Finance daily candles", asOf: "2026-12-08",
    });
    expect(artifact.counterEvidence.map(item => item.key)).toContain("gate:stop_breached");
    expect(artifact.counterEvidence.map(item => item.key)).toContain("material_negative_news");
    expect(artifact.counterEvidence.map(item => item.key)).toContain("configured_event_date");
    expect(artifact.invalidation).toEqual({ level: 95, basis: "A close above the invalidation level." });
    expect(artifact.nextAction).toMatchObject({ action: "REDUCE_RISK", label: "Reduce Risk", reviewAt: "next daily close" });
    expect(artifact.newsAssessment).toMatchObject({ status: "checked", signal: "unavailable", checkedAt: "2026-12-08T00:00:00.000Z" });
    expect(artifact.dataQuality.provenance[0]).toMatchObject({ state: "partial", epistemic: "unknown", source: "Yahoo Finance", observedAt: "2026-12-08" });
    expect(artifact.isProbability).toBe(false);
  });

  it("diffs previous action, gates and evidence drivers deterministically", () => {
    const changes = buildResearchArtifact(input()).whatChanged;
    expect(changes).toMatchObject({
      previousAsOfDate: "2026-12-05", previousAction: "HOLD", actionChanged: true,
      addedGates: ["stop_breached"], removedGates: ["old_gate"],
      addedDrivers: ["momentum_rsi"], removedDrivers: ["trend_ma"],
      changedDrivers: [{ key: "trend_slope", previousContribution: -0.1, currentContribution: -0.3 }],
      addedCounterEvidence: ["momentum_macd"], removedCounterEvidence: ["old_risk"],
    });
    expect(changes.transition).toBe("escalated");
    expect(changes.summary).toContain("Action changed from HOLD to REDUCE_RISK (escalated).");
  });

  it("uses the same serialisable contract for opportunity detail without inventing a holding decision", () => {
    const artifact = buildOpportunityResearchArtifact({
      ticker: "XYZ", currency: "MYR", source: "yahoo", asOf: "2026-12-08", freshness: "fresh",
      evidence, regime: "UNASSESSED",
      thesisReason: "Standalone opportunity review; no strategy tag is configured.",
      supportingEvidence: [{ key: "technical_signal", text: "Legacy technical signal is Neutral; display-only." }],
      counterEvidence: ["Recent news was not assessed by this endpoint."],
      invalidationLevel: 0.42, invalidationBasis: "Legacy bracket stop reference only.",
      action: "wait_for_better_entry", actionLabel: "Wait for better entry",
      reviewAt: "next fresh daily close",
      triggers: [{ condition: "Reassess after a fresh daily close.", level: null }],
    });
    expect(artifact).toMatchObject({
      kind: "opportunity", ticker: "XYZ", currency: "MYR",
      nextAction: { action: "wait_for_better_entry", label: "Wait for better entry" },
      whatChanged: { actionChanged: null },
      dataQuality: { provenance: [{ state: "partial", epistemic: "unknown", source: "Yahoo Finance" }] },
      isProbability: false,
    });
    expect(artifact.supportingEvidence[0].source).toBe("Yahoo Finance daily candles");
  });

  it("keeps missing news and incomplete FX-derived weight explicit instead of reassuring", () => {
    const artifact = buildResearchArtifact(input({
      strategy: "unknown", freshness: "unknown", combinedWeightPct: null, nextEventDate: null,
      negativeMaterialNews: null, negativeNewsTone: false,
      previous: null,
    }));
    expect(artifact.thesis.reason).toContain("default trend thesis");
    expect(artifact.dataQuality.flags).toContain("market_data_unknown");
    expect(artifact.dataQuality.limitations).toContain("Reliable material-news assessment is unavailable; absence of a finding is not evidence of no event risk.");
    expect(artifact.dataQuality.limitations).toContain("Combined portfolio weight is unavailable; no portfolio-wide concentration conclusion is inferred.");
    expect(artifact.dataQuality.limitations).toContain("No next event date is configured; upcoming event risk is not assessed from the instrument calendar.");
    expect(artifact.whatChanged.actionChanged).toBeNull();
    expect(artifact.whatChanged.summary).toContain("No prior DecisionV2 journal snapshot");
  });
});
