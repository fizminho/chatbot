import { describe, expect, it } from "vitest";
import { assessPositionEvidence, type PositionEvidenceInput } from "../src/calc/evidence";

const base: PositionEvidenceInput = {
  barsAvailable: 80,
  atr: 2,
  currentPrice: 100,
  stopLoss: 90,
  takeProfit1: 112,
  takeProfit2: 125,
  signal: "Positive",
  rsi: 58,
  freshness: "fresh",
  bracketStatus: "ready",
  source: "yahoo",
  asOf: "2026-12-03",
  assetType: "equity",
  assessedAt: "2026-12-03T00:00:00.000Z",
};

describe("deterministic position evidence assessment", () => {
  it("awards high confidence only when every hard evidence gate is met", () => {
    const result = assessPositionEvidence(base);
    expect(result.score).toBe(100);
    expect(result.confidence).toBe("high");
    expect(result.isProbability).toBe(false);
    expect(result.dimensions).toHaveLength(6);
    expect(result.dimensions.every(item => item.provenance.state === "available")).toBe(true);
  });


  it("labels source observations, deterministic derivations, provisional interpretations and unknown evidence separately", () => {
    const result = assessPositionEvidence(base);
    const byKey = Object.fromEntries(result.dimensions.map(item => [item.key, item]));
    expect(byKey.price_history.epistemic).toBe("observed");
    expect(byKey.data_freshness.epistemic).toBe("observed");
    expect(byKey.volatility.epistemic).toBe("derived");
    expect(byKey.exit_structure.epistemic).toBe("derived");
    expect(byKey.risk_reward.epistemic).toBe("derived");

    const provisional = assessPositionEvidence({
      ...base, barsAvailable: 17, signal: null, trendSignal: "Positive", trendBasis: "provisional",
    });
    expect(provisional.dimensions.find(item => item.key === "trend")?.epistemic).toBe("inferred");

    const missing = assessPositionEvidence({
      ...base, signal: null, trendSignal: null, trendBasis: "pending",
    });
    expect(missing.dimensions.find(item => item.key === "trend")?.epistemic).toBe("unknown");
  });

  it("keeps provenance state, source and observation date alongside epistemic labels", () => {
    const cached = assessPositionEvidence({ ...base, source: "cache" });
    const volatility = cached.dimensions.find(item => item.key === "volatility")!;
    expect(volatility.epistemic).toBe("derived");
    expect(volatility.provenance.state).toBe("fallback");
    expect(volatility.provenance.source).toBe("Cached Yahoo Finance");
    expect(volatility.provenance.observedAt).toBe("2026-12-03");

    const stale = assessPositionEvidence({ ...base, freshness: "stale" });
    expect(stale.dimensions.every(item => item.epistemic === "unknown")).toBe(true);
    expect(stale.dimensions.every(item => item.provenance.state === "stale")).toBe(true);

    const estimated = assessPositionEvidence({ ...base, estimatedInputs: true });
    expect(estimated.dimensions.every(item => item.epistemic === "inferred")).toBe(true);
  });

  it("keeps limited-history positions below high confidence even with positive indicators", () => {
    const result = assessPositionEvidence({ ...base, barsAvailable: 18 });
    expect(result.confidence).toBe("moderate");
    expect(result.dimensions.find(item => item.key === "price_history")?.level).toBe("limited");
    expect(result.nextEvidence.some(item => item.includes("60 sessions"))).toBe(true);
  });

  it("labels unavailable trend as pending rather than adverse", () => {
    const result = assessPositionEvidence({ ...base, barsAvailable: 17, signal: null, rsi: 58, trendSignal: null, trendBasis: "pending" });
    const trend = result.dimensions.find(item => item.key === "trend");
    expect(trend?.points).toBe(0);
    expect(trend?.status).toBe("pending");
    expect(trend?.detail).toContain("unassessed, not bearish");
    expect(trend?.provenance.state).toBe("missing");
    expect(result.confidence).toBe("low");
  });

  it("scores limited-history trend as provisional and never grants high confidence", () => {
    const result = assessPositionEvidence({ ...base, barsAvailable: 17, signal: null, rsi: 58, trendSignal: "Positive", trendBasis: "provisional" });
    const trend = result.dimensions.find(item => item.key === "trend");
    expect(trend?.points).toBe(10);
    expect(trend?.status).toBe("provisional");
    expect(trend?.provenance.state).toBe("partial");
    expect(result.confidence).not.toBe("high");
  });

  it("treats stale market data as a hard confidence restriction and a separate provenance state", () => {
    const result = assessPositionEvidence({ ...base, freshness: "stale" });
    expect(result.confidence).toBe("low");
    expect(result.dimensions.find(item => item.key === "data_freshness")?.level).toBe("stale");
    expect(result.dimensions.every(item => item.provenance.state === "stale")).toBe(true);
    expect(result.nextEvidence.some(item => item.includes("Refresh the market-data feed"))).toBe(true);
  });

  it("marks cached market data as fallback without calling it adverse", () => {
    const result = assessPositionEvidence({ ...base, source: "cache" });
    expect(result.dimensions.every(item => item.provenance.state === "fallback")).toBe(true);
    expect(result.dimensions[0].provenance.source).toBe("Cached Yahoo Finance");
  });

  it("marks manual-price assessments partial and identifies their source", () => {
    const result = assessPositionEvidence({ ...base, source: "manual", asOf: null, freshness: "unknown" });
    expect(result.dimensions.every(item => item.provenance.state === "partial" || item.provenance.state === "missing")).toBe(true);
    expect(result.dimensions[0].provenance.source).toBe("Manual price");
    expect(result.dimensions[0].provenance.detail).toContain("manually entered price");
  });

  it("keeps unavailable inputs as missing rather than guessing that a fetch failed", () => {
    const result = assessPositionEvidence({ ...base, source: "unavailable", asOf: null, freshness: "unknown" });
    expect(result.dimensions.every(item => item.provenance.state === "missing")).toBe(true);
  });

  it("distinguishes an explicit fetch failure from an ordinary missing input", () => {
    const result = assessPositionEvidence({ ...base, currentPrice: null, source: "unavailable", asOf: null, freshness: "unknown", fetchStatus: "failed" });
    expect(result.dimensions.every(item => item.provenance.state === "fetch_failed")).toBe(true);
    const fallback = assessPositionEvidence({ ...base, source: "manual", freshness: "unknown", fetchStatus: "failed" });
    expect(fallback.dimensions.every(item => item.provenance.state === "fallback")).toBe(true);
  });

  it("supports explicitly estimated inputs without treating them as measured data", () => {
    const result = assessPositionEvidence({ ...base, estimatedInputs: true });
    expect(result.dimensions.every(item => item.provenance.state === "estimated")).toBe(true);
  });

  it("marks technical evidence as not supported for money-market funds", () => {
    const result = assessPositionEvidence({ ...base, assetType: "mmf", freshness: "not_applicable" });
    expect(result.dimensions.every(item => item.provenance.state === "not_supported")).toBe(true);
  });

  it("reduces evidence quality for high volatility without calling it missing data", () => {
    const result = assessPositionEvidence({ ...base, atr: 12 });
    expect(result.dimensions.find(item => item.key === "volatility")?.level).toBe("limited");
    expect(result.limitations.some(item => item.includes("12.0%"))).toBe(true);
    expect(result.confidence).not.toBe("high");
    expect(result.dimensions.find(item => item.key === "volatility")?.provenance.state).toBe("available");
  });

  it("withholds exit-structure and risk/reward evidence when stop or targets are invalid", () => {
    const result = assessPositionEvidence({ ...base, stopLoss: null, takeProfit2: null });
    expect(result.dimensions.find(item => item.key === "exit_structure")?.level).toBe("missing");
    expect(result.dimensions.find(item => item.key === "risk_reward")?.level).toBe("missing");
    expect(result.confidence).toBe("low");
  });

  it("does not call TP1 below 1R when the effective-stop calculation is above the threshold", () => {
    const result = assessPositionEvidence({ ...base, bracketStatus: "weak_reward_risk", bracketNote: "Nearby resistance caps TP1." });
    const structure = result.dimensions.find(item => item.key === "exit_structure");
    expect(structure?.level).toBe("adequate");
    expect(structure?.points).toBe(20);
    expect(structure?.detail).toContain("1.20R");
    expect(structure?.detail).toContain("meeting the 1.0R minimum");
    expect(structure?.detail).toContain("inconsistent with the effective-stop calculation");
    expect(structure?.detail).not.toContain("below the 1.0R minimum");
  });

  it("marks exit structure limited only when effective-stop TP1 reward is below 1R", () => {
    const result = assessPositionEvidence({ ...base, takeProfit1: 109, bracketStatus: "weak_reward_risk", bracketNote: "Nearby resistance caps TP1." });
    const structure = result.dimensions.find(item => item.key === "exit_structure");
    expect(structure?.level).toBe("limited");
    expect(structure?.points).toBe(10);
    expect(structure?.detail).toContain("0.90R");
    expect(structure?.detail).toContain("below the 1.0R minimum");
    expect(structure?.detail).toContain("Nearby resistance caps TP1.");
  });

  it("does not award a high confidence label to a negative trend", () => {
    const result = assessPositionEvidence({ ...base, signal: "Negative" });
    expect(result.dimensions.find(item => item.key === "trend")?.level).toBe("limited");
    expect(result.confidence).toBe("moderate");
    expect(result.dimensions.find(item => item.key === "trend")?.provenance.state).toBe("available");
  });

  it("distinguishes a Worker-budget skip from a failed Yahoo request", () => {
    const skippedWithoutPrice = assessPositionEvidence({
      ...base, currentPrice: null, source: "unavailable", asOf: null,
      freshness: "unknown", fetchStatus: "not_attempted",
    });
    const missing = skippedWithoutPrice.dimensions[0].provenance;
    expect(missing.state).toBe("missing");
    expect(missing.detail).toContain("skipped to stay within the free Worker request budget");
    expect(missing.detail).not.toContain("retrieval failed");

    const skippedWithManualPrice = assessPositionEvidence({
      ...base, source: "manual", asOf: null, freshness: "unknown", fetchStatus: "not_attempted",
    });
    const partial = skippedWithManualPrice.dimensions[0].provenance;
    expect(partial.state).toBe("partial");
    expect(partial.source).toBe("Manual price");
    expect(partial.detail).toContain("refresh was skipped");
  });

  it("uses a manual price as fallback only when an attempted market-data request failed", () => {
    const result = assessPositionEvidence({
      ...base, source: "manual", asOf: null, freshness: "unknown", fetchStatus: "failed",
    });
    const provenance = result.dimensions[0].provenance;
    expect(provenance.state).toBe("fallback");
    expect(provenance.detail).toContain("retrieval failed");
    expect(provenance.detail).toContain("manually entered price");
  });

  it("does not label a successful response without usable candles as a fetch failure", () => {
    const result = assessPositionEvidence({
      ...base, currentPrice: null, source: "unavailable", asOf: null,
      freshness: "unknown", fetchStatus: "succeeded",
    });
    expect(result.dimensions.every(item => item.provenance.state === "missing")).toBe(true);
    expect(result.dimensions.every(item => !item.provenance.detail.includes("retrieval failed"))).toBe(true);
  });
});
