import { describe, expect, it } from "vitest";
import { decisionPerformanceViewModel, MIN_DECISION_SAMPLE } from "../public/modules/decision-performance.js";

const row = (policyVersion, horizonDays, sampleCount, avgForwardReturnPct = 4.25) => ({
  policyVersion, horizonDays, sampleCount,
  avgForwardReturnPct, avgMaePct: -3.2, avgMfePct: 7.1,
  stopHitRatePct: 12.5, tp1HitRatePct: 42, tp2HitRatePct: 18,
});

describe("decision performance sample guard", () => {
  it("withholds outcome metrics below 30 resolved observations", () => {
    const model = decisionPerformanceViewModel({
      byPolicyVersion: [row("decision_v2.0", 5, 29)],
    });
    const v2 = model.horizons[0].policies.find(policy => policy.policyVersion === "decision_v2.0");
    expect(v2.sampleCount).toBe(29);
    expect(v2.ready).toBe(false);
    expect(v2.metrics).toBeNull();
    expect(MIN_DECISION_SAMPLE).toBe(30);
  });

  it("exposes metrics at the 30-observation threshold", () => {
    const model = decisionPerformanceViewModel({
      byPolicyVersion: [row("decision_v2.0", 5, 30)],
    });
    const v2 = model.horizons[0].policies.find(policy => policy.policyVersion === "decision_v2.0");
    expect(v2.ready).toBe(true);
    expect(v2.metrics.avgForwardReturnPct).toBe(4.25);
  });

  it("withholds paired-change and action-flip percentages below their own sample thresholds", () => {
    const model = decisionPerformanceViewModel({
      pairedDecisions: { pairedCount: 29, sameActionCount: 20, changedActionCount: 9, changedActionPct: 31.03 },
      actionFlipRates: [{ policyVersion: "decision_v2.0", snapshotCount: 40, transitionCount: 12, flipCount: 3, flipRatePct: 25 }],
    });
    expect(model.paired.changedActionPct).toBeNull();
    expect(model.flips[0].flipRatePct).toBeNull();
    expect(model.flips[0].ready).toBe(false);
  });
});
