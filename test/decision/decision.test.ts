import { describe, expect, it } from "vitest";
import { decidePosition, buildDecisionActionQueue } from "../../src/calc/decision";
import { applyDecisionHysteresis } from "../../src/calc/decision/transition";
import type { DecisionInput } from "../../src/calc/decision/types";
import type { V2FeatureSet } from "../../src/calc/features";
import type { IndicatorSnapshotV2 } from "../../src/calc/indicators-v2";
import type { BracketV2Result } from "../../src/calc/brackets-v2";

const indicators: IndicatorSnapshotV2 = {
  barsAvailable: 100, close: 100, sma60: 95, atr14: 2, rsi14: 58, adx14: 30,
  macd: { line: 1, signal: 0.5, histogram: 0.5, histogramSlope: 0.1 },
  sma20SlopeAtr: 0.2, distanceSma20Atr: 0.4, distanceSma60Atr: 2.5,
  atrPctPercentile: 40, bbWidthPercentile: 50,
  donchian20: { high: 101, low: 90, position: 0.9 },
  donchian55: { high: 105, low: 85, position: 0.75 },
  volumeRatio: 1.3, volumeAvailable: true, upVolume20: 100, downVolume20: 50,
  upDownVolumeRatio: 2, high52Week: 110, low52Week: 70,
  relativeStrength60: 0.05, medianAbsGapPct: 1, p95AbsGapPct: 2,
};
const features: V2FeatureSet = {
  regime: "TREND_UP",
  values: {
    trend_ma: 0.7, trend_slope: 0.8, breakout: 0.6, momentum_rsi: 0.6,
    momentum_macd: 0.7, rel_strength: 0.5, volume_conf: 0.4,
    risk_room: 0.4, reward_room: 0.6, news: null,
  },
  families: {
    trend: { contribution: 0.2, weight: 0.45, coverage: 1 },
    momentum: { contribution: 0.14, weight: 0.2, coverage: 1 },
    relative_strength: { contribution: 0.075, weight: 0.15, coverage: 1 },
    volume: { contribution: 0.02, weight: 0.05, coverage: 1 },
    risk: { contribution: 0.07, weight: 0.15, coverage: 1 },
  },
  news: null, researchComposite: 0.6, weightCoverage: 1,
};
const bracket: BracketV2Result = {
  status: "ready", stopLoss: 96, stopBasis: "structure", lossCapBinding: false,
  volatilityClass: "normal", atrMultiplier: 2.5, tickSize: 0.01, tickSource: "test", tickNote: null,
  takeProfit1: 108, takeProfit2: 112, riskReward1: 2, riskReward2: 3,
  targetMethod: "structure", target2Method: "structure", resistanceCandidates: [108, 112],
  recentHigherLow: 98, breakevenWinRateGross: 1 / 3, breakevenWinRateNet: 0.32,
  feeEstimateComplete: true, feeNote: null, note: "test",
};
function base(overrides: Partial<DecisionInput> = {}): DecisionInput {
  return {
    ticker: "TEST", asOfDate: "2026-12-01", quantity: 10, close: 100, stopLoss: 96,
    freshness: "fresh", managementStatus: "monitor", analysisMode: "standard", barsAvailable: 100,
    strategy: "trend", regime: "TREND_UP", indicators, features, bracketV2: bracket,
    combinedNavComplete: true, combinedWeightPct: 10, aggregateStopExposurePct: 2,
    projectedAddQuantity: 5, projectedCombinedWeightPct: 12, projectedStopExposurePct: 2.5,
    riskContributionRank: 3, nextEventDate: null, negativeMaterialNews: false,
    previousDecisions: [], ...overrides,
  };
}

describe("Decision Engine v2", () => {
  it("keeps score deterministic and explicitly not a probability", () => {
    const result = decidePosition(base());
    expect(result.score).toBe(0.6);
    expect(result.isProbability).toBe(false);
    expect(result.policyVersion).toBe("decision_v2.0");
  });
  it("applies hard gates before the score", () => {
    expect(decidePosition(base({ quantity: 0 })).action).toBe("WAIT_DATA");
    const breached = decidePosition(base({ managementStatus: "stop_breached" }));
    expect(breached.action).toBe("EXIT_REVIEW");
    expect(breached.legacyActionLabel).toBe("Exit Review");
    expect(breached.legacyNewsDecision).toBe("review_thesis");
    expect(breached.addBlockers).toContain("stop_breached");
    expect(decidePosition(base({ freshness: "stale" })).action).toBe("WAIT");
    expect(decidePosition(base({ freshness: "stale" })).legacyNewsDecision).toBe("wait");
    expect(decidePosition(base({ freshness: "unknown" })).action).toBe("WAIT");
    expect(decidePosition(base({ barsAvailable: 30 })).action).toBe("WAIT");
    const concentrated = decidePosition(base({ combinedWeightPct: 26 }));
    expect(concentrated.action).toBe("HOLD_NO_ADD");
    expect(concentrated.legacyActionLabel).toBe("Hold");
    expect(concentrated.reviewTriggers.some(item => item.condition.startsWith("trim review:"))).toBe(true);
    expect(decidePosition(base({ aggregateStopExposurePct: 6, riskContributionRank: 1 })).action).toBe("REDUCE_RISK");
    expect(decidePosition(base({ aggregateStopExposurePct: 6, riskContributionRank: 4 })).action).toBe("HOLD_NO_ADD");
  });
  it("blocks additions when FX/combined NAV or news evidence is missing", () => {
    expect(decidePosition(base({ combinedNavComplete: false })).entryQualityMet).toBe(false);
    expect(decidePosition(base({ projectedCombinedWeightPct: 26 })).entryQualityMet).toBe(false);
    expect(decidePosition(base({ projectedStopExposurePct: 5.1 })).entryQualityMet).toBe(false);
    expect(decidePosition(base({ projectedAddQuantity: 0 })).entryQualityMet).toBe(false);
    expect(decidePosition(base({ negativeMaterialNews: null })).dataQualityFlags).toContain("news_assessment_unavailable");
  });
  it("blocks additions when a configured event date is invalid or expired", () => {
    const result = decidePosition(base({ nextEventDate: "not-a-date" }));
    expect(result.entryQualityMet).toBe(false);
    expect(result.dataQualityFlags).toContain("next_event_date_invalid_or_expired");
    const expired = decidePosition(base({ nextEventDate: "2026-11-30" }));
    expect(expired.entryQualityMet).toBe(false);
    expect(expired.dataQualityFlags).toContain("next_event_date_invalid_or_expired");
  });
  it("caps conviction and blocks additions around a known event", () => {
    const result = decidePosition(base({ nextEventDate: "2026-12-04" }));
    expect(result.conviction).toBe("low");
    expect(result.gatesTriggered).toContain("known_event_within_3_trading_days");
    expect(result.entryQualityMet).toBe(false);
  });
  it("blocks TRANSITION and UNKNOWN regimes from add qualification", () => {
    expect(decidePosition(base({ regime: "TRANSITION" })).entryQualityMet).toBe(false);
    const unknown = decidePosition(base({ regime: "UNKNOWN" }));
    expect(unknown.entryQualityMet).toBe(false);
    expect(unknown.dataQualityFlags).toContain("market_regime_unknown");
  });
  it("applies negative material news as a thesis-review gate", () => {
    const result = decidePosition(base({ negativeMaterialNews: true }));
    expect(result.action).toBe("TRIM_REVIEW");
    expect(result.gatesTriggered).toContain("negative_material_news");
    expect(result.legacyActionLabel).toBe("Reduce Risk");
    expect(result.legacyNewsDecision).toBe("review_thesis");
  });
  it("reports every add blocker and lets a defensive news gate override concentration", () => {
    const result = decidePosition(base({ combinedWeightPct: 26, negativeMaterialNews: true }));
    expect(result.action).toBe("TRIM_REVIEW");
    expect(result.addBlockers).toContain("concentration_over_25");
    expect(result.addBlockers).toContain("negative_material_news");
    expect(result.entryQualityMet).toBe(false);
  });
  it("treats negative headline tone as an add blocker, not a defensive action", () => {
    const result = decidePosition(base({ negativeNewsTone: true }));
    expect(result.action).toBe("WATCH");
    expect(result.addBlockers).toContain("negative_news_tone");
    expect(result.gatesTriggered).toContain("negative_news_tone");
  });
  it("maps severe trend deterioration to exit review but preserves value thesis", () => {
    const severe = { ...features, researchComposite: -0.8 };
    const trend = decidePosition(base({ features: severe, previousDecisions: [{ action: "HOLD", score: -0.2, asOfDate: "2026-11-30" }] }));
    expect(trend.action).toBe("EXIT_REVIEW");
    expect(trend.legacyActionLabel).toBe("Exit Review");
    expect(trend.legacyNewsDecision).toBe("review_thesis");
    const value = decidePosition(base({ strategy: "value", features: severe, previousDecisions: [{ action: "HOLD", score: -0.2, asOfDate: "2026-11-30" }] }));
    expect(value.action).toBe("REDUCE_RISK");
    expect(value.legacyActionLabel).toBe("Reduce Risk");
  });
  it("allows a confirmed range support setup only above a recent higher low", () => {
    const rangeFeatures = { ...features, regime: "RANGE" as const };
    const previous = [{ action: "WATCH" as const, score: 0.5, asOfDate: "2026-11-30", entryQualityMet: true }];
    expect(decidePosition(base({ regime: "RANGE", features: rangeFeatures, previousDecisions: previous })).action).toBe("ADD_CANDIDATE");
    expect(decidePosition(base({ regime: "RANGE", close: 97, features: rangeFeatures, previousDecisions: previous })).entryQualityMet).toBe(false);
  });
  it("does not turn a downtrend value holding into an exit solely on trend", () => {
    const result = decidePosition(base({ strategy: "value", regime: "TREND_DOWN", features: { ...features, regime: "TREND_DOWN", researchComposite: -0.3 } }));
    expect(result.action).not.toBe("EXIT_REVIEW");
  });
  it("emits ADD_CANDIDATE only after every entry condition and a prior qualifying snapshot", () => {
    const result = decidePosition(base({ previousDecisions: [{ action: "WATCH", score: 0.5, asOfDate: "2026-11-30", entryQualityMet: true }] }));
    expect(result.entryQualityMet).toBe(true);
    expect(result.action).toBe("ADD_CANDIDATE");
    expect(result.legacyActionLabel).toBe("Add Candidate");
    expect(result.legacyNewsDecision).toBe("hold");
  });
  it("requires two qualifying snapshots for add-candidate and defensive escalation", () => {
    const noHistory = applyDecisionHysteresis({ candidate: "ADD_CANDIDATE", score: 0.6, entryQualityMet: true, forcedByGate: false, previousDecisions: [] });
    expect(noHistory).toEqual({ action: "WATCH", transition: "held_by_hysteresis" });
    const confirmed = applyDecisionHysteresis({
      candidate: "ADD_CANDIDATE", score: 0.6, entryQualityMet: true, forcedByGate: false,
      previousDecisions: [{ action: "WATCH", score: 0.5, asOfDate: "2026-11-30", entryQualityMet: true }],
    });
    expect(confirmed.action).toBe("ADD_CANDIDATE");
    const blocked = applyDecisionHysteresis({
      candidate: "TRIM_REVIEW", score: -0.3, entryQualityMet: false, forcedByGate: false,
      previousDecisions: [{ action: "HOLD", score: -0.1, asOfDate: "2026-11-30" }],
    });
    expect(blocked).toEqual({ action: "HOLD", transition: "held_by_hysteresis" });
  });
  it("lets a stop-breach gate escalate from a prior wait state", () => {
    const result = applyDecisionHysteresis({
      candidate: "EXIT_REVIEW", score: 0, entryQualityMet: false, forcedByGate: true,
      previousDecisions: [{ action: "WAIT", score: null, asOfDate: "2026-11-30" }],
    });
    expect(result).toEqual({ action: "EXIT_REVIEW", transition: "escalated" });
  });
  it("does not downgrade an existing defensive action when a softer gate appears", () => {
    const result = applyDecisionHysteresis({
      candidate: "TRIM_REVIEW", score: -0.1, entryQualityMet: false, forcedByGate: true,
      previousDecisions: [{ action: "REDUCE_RISK", score: -0.5, asOfDate: "2026-11-30" }],
    });
    expect(result).toEqual({ action: "REDUCE_RISK", transition: "held_by_hysteresis" });
  });
  it("requires the prior gate to be cleared before de-escalation", () => {
    const result = applyDecisionHysteresis({
      candidate: "HOLD", score: -0.1, entryQualityMet: false, forcedByGate: false,
      previousDecisions: [{ action: "REDUCE_RISK", score: -0.1, asOfDate: "2026-11-30", hasActiveGate: true }],
    });
    expect(result).toEqual({ action: "REDUCE_RISK", transition: "held_by_hysteresis" });
  });
  it("uses the prior defensive entry threshold plus the recovery buffer", () => {
    const result = applyDecisionHysteresis({
      candidate: "HOLD", score: -0.3, entryQualityMet: false, forcedByGate: false,
      previousDecisions: [{ action: "REDUCE_RISK", score: -0.3, asOfDate: "2026-11-30", hasActiveGate: false }],
    });
    expect(result).toEqual({ action: "HOLD", transition: "de-escalated" });
  });
  it("allows immediate severe or gate-driven defensive escalation", () => {
    expect(applyDecisionHysteresis({
      candidate: "REDUCE_RISK", score: -0.5, entryQualityMet: false, forcedByGate: false,
      previousDecisions: [{ action: "HOLD", score: 0.2, asOfDate: "2026-11-30" }],
    }).action).toBe("REDUCE_RISK");
    expect(applyDecisionHysteresis({
      candidate: "REDUCE_RISK", score: 0, entryQualityMet: false, forcedByGate: true,
      previousDecisions: [{ action: "HOLD", score: 0, asOfDate: "2026-11-30" }],
    }).action).toBe("REDUCE_RISK");
  });
  it("builds a ranked top-five attention queue", () => {
    const decision = decidePosition(base({ managementStatus: "stop_breached" }));
    const queue = buildDecisionActionQueue([
      { ticker: "TEST", decision, stopBreached: true, stopWithinHalfAtr: true, concentrationOver25: true,
        tpPlanPending: false, riskContributionRank: 1, staleData: false },
    ]);
    expect(queue[0].priority).toBe(170);
    expect(queue[0].reasons).toHaveLength(3);
  });

  it("keeps positive news from creating or upgrading an ADD_CANDIDATE", () => {
    const baseFeatures = { ...features, researchComposite: 0.4, news: null, values: { ...features.values, news: null } };
    const positiveNews = { ...baseFeatures, news: 0.15, values: { ...baseFeatures.values, news: 0.15 } };
    const withoutNews = decidePosition(base({ features: baseFeatures }));
    const withPositiveNews = decidePosition(base({ features: positiveNews }));
    expect(withPositiveNews.score).toBe(withoutNews.score);
    expect(withPositiveNews.action).toBe(withoutNews.action);
    expect(withPositiveNews.action).not.toBe("ADD_CANDIDATE");

    const negativeNews = decidePosition(base({ negativeMaterialNews: true }));
    expect(negativeNews.entryQualityMet).toBe(false);
    expect(negativeNews.action).toBe("TRIM_REVIEW");
  });

  it("preserves the complete v2-to-legacy action mapping contract", () => {
    const rows = [
      { expected: "ADD_CANDIDATE", result: decidePosition(base({
        previousDecisions: [{ action: "WATCH", score: 0.5, asOfDate: "2026-11-30", entryQualityMet: true }],
      })) },
      { expected: "HOLD", result: decidePosition(base({ features: { ...features, researchComposite: 0.2 } })) },
      { expected: "HOLD_NO_ADD", result: decidePosition(base({ combinedWeightPct: 26 })) },
      { expected: "WATCH", result: decidePosition(base({ features: { ...features, researchComposite: 0 } })) },
      { expected: "TRIM_REVIEW", result: decidePosition(base({ negativeMaterialNews: true })) },
      { expected: "EXIT_REVIEW", result: decidePosition(base({ managementStatus: "stop_breached" })) },
      { expected: "EXIT_REVIEW", result: decidePosition(base({
        features: { ...features, researchComposite: -0.8 },
        previousDecisions: [{ action: "HOLD", score: -0.2, asOfDate: "2026-11-30" }],
      })) },
      { expected: "WAIT", result: decidePosition(base({ freshness: "stale" })) },
      { expected: "WAIT_DATA", result: decidePosition(base({ quantity: 0 })) },
    ];
    const expectedLegacy: Record<string, [string, string]> = {
      ADD_CANDIDATE: ["Add Candidate", "hold"],
      HOLD: ["Hold", "hold"],
      HOLD_NO_ADD: ["Hold", "hold"],
      WATCH: ["Hold", "hold"],
      TRIM_REVIEW: ["Reduce Risk", "review_thesis"],
      REDUCE_RISK: ["Reduce Risk", "reduce_risk"],
      EXIT_REVIEW: ["Exit Review", "review_thesis"],
      WAIT: ["Wait", "wait"],
      WAIT_DATA: ["Wait", "wait"],
    };
    for (const row of rows) {
      expect(row.result.action).toBe(row.expected);
      expect([row.result.legacyActionLabel, row.result.legacyNewsDecision]).toEqual(expectedLegacy[row.expected]);
    }
  });

  it("keeps hard gates above a strong score and news context", () => {
    const stop = decidePosition(base({ managementStatus: "stop_breached" }));
    expect(stop.score).toBe(0.6);
    expect(stop.action).toBe("EXIT_REVIEW");
    const stale = decidePosition(base({ freshness: "stale" }));
    expect(stale.score).toBe(0.6);
    expect(stale.action).toBe("WAIT");
  });

});
