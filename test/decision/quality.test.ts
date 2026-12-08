import { describe, expect, it } from "vitest";
import {
  buildDecisionQualityReport,
  DECISION_QUALITY_MIN_SAMPLE,
  type DecisionQualityRow,
} from "../../src/calc/decision/quality";

const base = (overrides: Partial<DecisionQualityRow> = {}): DecisionQualityRow => ({
  action: "HOLD",
  regime: "trend_up",
  conviction: "medium",
  close: 100,
  stop: 95,
  fwdReturnPct: 2,
  stopHit: false,
  ...overrides,
});
const repeat = (count: number, row: DecisionQualityRow) => Array.from({ length: count }, () => ({ ...row }));

describe("decision quality report (§6.3)", () => {
  it("withholds percentages and comparisons below the 30-observation guard", () => {
    const report = buildDecisionQualityReport(repeat(DECISION_QUALITY_MIN_SAMPLE - 1, base()), 20);
    const hold = report.byAction.find(bucket => bucket.key === "HOLD");
    expect(hold).toMatchObject({
      n: 29,
      status: "insufficient_sample",
      avgForwardReturnPct: null,
      stopHitRatePct: null,
      expectancyR: null,
    });
    expect(report.minSample).toBe(30);
  });

  it("shows metrics once a bucket reaches the guard", () => {
    const report = buildDecisionQualityReport(repeat(30, base({ fwdReturnPct: 3, stopHit: true })), 20);
    const hold = report.byAction.find(bucket => bucket.key === "HOLD");
    expect(hold).toMatchObject({ n: 30, status: "ok", avgForwardReturnPct: 3, stopHitRatePct: 100 });
  });

  it("computes expectancy in R from the decision's own stop distance for exposure actions", () => {
    // Stop 5% below close; a +2.5% forward return is +0.5R.
    const report = buildDecisionQualityReport(repeat(30, base({ fwdReturnPct: 2.5 })), 20);
    const hold = report.byAction.find(bucket => bucket.key === "HOLD");
    expect(hold?.expectancyR).toBe(0.5);
    expect(hold?.expectancyN).toBe(30);
    expect(hold?.defensiveFallRatePct).toBeNull();
  });

  it("excludes rows without a valid stop from expectancy but keeps them in the outcome average", () => {
    const rows = [...repeat(29, base({ fwdReturnPct: 2.5 })), base({ stop: null, fwdReturnPct: 5.5 })];
    const hold = buildDecisionQualityReport(rows, 20).byAction.find(bucket => bucket.key === "HOLD");
    expect(hold?.n).toBe(30);
    expect(hold?.expectancyN).toBe(29);
    expect(hold?.avgForwardReturnPct).toBe(2.6);
  });

  it("measures how often price kept falling after defensive actions, not for exposure actions", () => {
    const rows = [
      ...repeat(20, base({ action: "REDUCE_RISK", fwdReturnPct: -4 })),
      ...repeat(10, base({ action: "REDUCE_RISK", fwdReturnPct: 1 })),
    ];
    const reduce = buildDecisionQualityReport(rows, 5).byAction.find(bucket => bucket.key === "REDUCE_RISK");
    expect(reduce?.defensiveFallRatePct).toBeCloseTo(66.67, 2);
    expect(reduce?.expectancyR).toBeNull();
  });

  it("excludes unresolved outcomes (null forward return) from every count", () => {
    const rows = [...repeat(30, base()), ...repeat(10, base({ fwdReturnPct: null }))];
    const hold = buildDecisionQualityReport(rows, 20).byAction.find(bucket => bucket.key === "HOLD");
    expect(hold?.n).toBe(30);
  });

  it("compares high and low conviction only when both buckets are sufficient", () => {
    const high = repeat(30, base({ conviction: "high", fwdReturnPct: 4 }));
    const low = repeat(30, base({ conviction: "low", fwdReturnPct: 1 }));
    const comparable = buildDecisionQualityReport([...high, ...low], 20).conviction;
    expect(comparable.comparable).toBe(true);
    expect(comparable.highMinusLowAvgForwardReturnPct).toBe(3);

    const thin = buildDecisionQualityReport(
      [...high, ...repeat(29, base({ conviction: "low" }))],
      20,
    ).conviction;
    expect(thin.comparable).toBe(false);
    expect(thin.highMinusLowAvgForwardReturnPct).toBeNull();
    expect(thin.low.avgForwardReturnPct).toBeNull();
  });

  it("groups by regime, labels missing regime as unknown and states unavailable metrics", () => {
    const report = buildDecisionQualityReport([base({ regime: null }), base({ regime: "range" })], 60);
    expect(report.byRegime.map(bucket => bucket.key).sort()).toEqual(["range", "unknown"]);
    expect(report.horizonDays).toBe(60);
    expect(report.unavailable.map(item => item.metric)).toContain("stop_out_regret");
    expect(report.sampleStatement).toContain("not predictive guarantees");
  });
});
