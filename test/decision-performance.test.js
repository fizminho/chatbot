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
    const v2 = model.horizons[0].policies.find(policy => policy.key === "decision_v2.0");
    expect(v2.sampleCount).toBe(29);
    expect(v2.ready).toBe(false);
    expect(v2.metrics).toBeNull();
    expect(MIN_DECISION_SAMPLE).toBe(30);
  });

  it("exposes metrics at the 30-observation threshold", () => {
    const model = decisionPerformanceViewModel({
      byPolicyVersion: [row("decision_v2.0", 5, 30)],
    });
    const v2 = model.horizons[0].policies.find(policy => policy.key === "decision_v2.0");
    expect(v2.ready).toBe(true);
    expect(v2.metrics.avgForwardReturnPct).toBe(4.25);
  });


  it("withholds every breakdown metric below 30 while retaining its sample count", () => {
    const model = decisionPerformanceViewModel({
      performance: {
        buckets: [
          { policyVersion: "decision_v2.0", horizonDays: 20, dimension: "action", bucket: "HOLD", sampleCount: 29, avgMaePct: -5 },
          { policyVersion: "decision_v2.0", horizonDays: 20, dimension: "regime", bucket: "TREND_UP", sampleCount: 30, avgForwardReturnPct: 3.5, avgMaePct: -2 },
          { policyVersion: "decision_v2.0", horizonDays: 20, dimension: "coverage", bucket: "low", sampleCount: 30, stopRegret10SampleCount: 12, stopRegret10RatePct: 50 },
        ],
        defensiveActions: [
          { policyVersion: "decision_v2.0", action: "REDUCE_RISK", horizonDays: 20, sampleCount: 30, avgMaePct: -4, stopRegret10SampleCount: 29, stopRegret10RatePct: 20 },
        ],
        unresolvedByHorizon: [{ horizonDays: 20, journalRows: 100, resolvedRows: 65, unresolvedRows: 35 }],
      },
    });
    expect(model.performance.buckets[0].sampleCount).toBe(29);
    expect(model.performance.buckets[0].metrics).toBeNull();
    expect(model.performance.buckets[1].metrics.avgForwardReturnPct).toBe(3.5);
    expect(model.performance.buckets[2].metrics.stopRegret10RatePct).toBeNull();
    expect(model.performance.defensiveActions[0].avgMaePct).toBe(-4);
    expect(model.performance.defensiveActions[0].stopRegret10RatePct).toBeNull();
    expect(model.performance.unresolvedByHorizon[0].unresolvedRows).toBe(35);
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
