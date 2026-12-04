import { describe, expect, it } from "vitest";
import { calculateDecisionV2 } from "../src/calc/decision/engine";
import { applyMaterialNewsOverlay } from "../src/calc/decision/news-overlay";
import { decisionWeightsFor } from "../src/calc/weights";
import type { DecisionV2Input, PreviousDecisionV2 } from "../src/calc/decision/types";

const featureSet = {
  regime: "TREND_UP",
  values: {
    trend_ma: 0.8, trend_slope: 0.7, breakout: 0.6, momentum_rsi: 0.7,
    momentum_macd: 0.6, rel_strength: 0.8, volume_conf: 0.6,
    risk_room: 0.7, reward_room: 0.8, news: null,
  },
  families: {
    trend: { contribution: 0.7, weight: 0.35, coverage: 1 },
    momentum: { contribution: 0.65, weight: 0.25, coverage: 1 },
    relative_strength: { contribution: 0.8, weight: 0.1, coverage: 1 },
    volume: { contribution: 0.6, weight: 0.1, coverage: 1 },
    risk: { contribution: 0.75, weight: 0.2, coverage: 1 },
  },
  news: null, researchComposite: 0.7, weightCoverage: 1,
} as any;

const bracket = {
  status: "ready", stopLoss: 96, stopBasis: "structure", recentHigherLow: 98,
  takeProfit1: 110, takeProfit2: 120, riskReward1: 2.5, riskReward2: 4,
  targetMethod: "structure", target2Method: "structure",
  breakevenWinRateGross: 0.2857, breakevenWinRateNet: 0.34,
  feeEstimateComplete: true, volatilityClass: "normal", atrMultiplier: 2.5,
  tickSize: 0.01, tickSource: "US NMS", tickNote: null,
  lossCapBinding: false, resistanceCandidates: [110, 120],
} as any;

const base = {
  ticker: "ABC", asOfDate: "2026-12-03", assetType: "equity", quantity: 10,
  averageCost: 90, last: 100, atr14: 2, barsAvailable: 80, analysisMode: "standard",
  freshnessStatus: "fresh", bracketV2: bracket, trailingStop: 96,
  regime: { regime: "TREND_UP", candidate: "TREND_UP", confirmed: true, highVol: false },
  features: featureSet, strategy: "trend", legacyActionLabel: "HOLD",
  managementStatus: "holding", combinedNavComplete: true, combinedWeightPct: 15,
  projectedWeightPct: 20, portfolioStopExposurePct: 4, projectedStopExposurePct: 4.5,
  portfolioStopExposureComplete: true, positionStopExposurePct: 0.5,
  riskContributionPct: 12, riskContributionRank: 3, sizingAvailable: true,
  maximumAdditionalQuantity: 10, distanceSma20Atr: 0.5, donchian20Position: 0.8,
  volumeRatio: 1.5, relativeStrength60: 0.2, pullbackWithin1Atr: true,
  breakoutConfirmed: false, rangeSupportStabilized: false,
  nextEventDate: null, tradingDaysToEvent: null, newsSignal: null,
  materialNegativeNews: false, previousDecisions: [],
} as unknown as DecisionV2Input;

function prior(overrides: Partial<PreviousDecisionV2> = {}): PreviousDecisionV2 {
  return {
    asOfDate: "2026-12-03", action: "WATCH", candidateAction: "ADD_CANDIDATE",
    score: 0.8, coverage: 0.95, gatesTriggered: ["G_ADD_HYSTERESIS"], ...overrides,
  };
}

describe("decision v2 shadow engine", () => {
  it("requires all entry-quality conditions and two consecutive daily snapshots before ADD_CANDIDATE", () => {
    const first = calculateDecisionV2(base);
    expect(first.candidateAction).toBe("ADD_CANDIDATE");
    expect(first.action).toBe("WATCH");
    expect(first.transition).toBe("held_by_hysteresis");
    const second = calculateDecisionV2({ ...base, asOfDate: "2026-12-04", previousDecisions: [prior()] });
    expect(second.action).toBe("ADD_CANDIDATE");
    expect(second.transition).toBe("de_escalated");
  });

  it("blocks ADD_CANDIDATE when projected allocation or stop exposure exceeds its cap", () => {
    expect(calculateDecisionV2({ ...base, projectedWeightPct: 26 }).candidateAction).toBe("HOLD_NO_ADD");
    expect(calculateDecisionV2({ ...base, projectedStopExposurePct: 5.1 }).candidateAction).toBe("HOLD_NO_ADD");
  });

  it("returns WAIT_DATA for invalid inputs but preserves an existing v1 stop breach", () => {
    expect(calculateDecisionV2({ ...base, features: null }).action).toBe("WAIT_DATA");
    expect(calculateDecisionV2({ ...base, features: null, bracketV2: null, last: null, managementStatus: "stop_breached" as any }).action).toBe("REDUCE_RISK");
  });

  it("allows material negative news to trigger immediate thesis review when no higher gate exists", () => {
    const result = calculateDecisionV2({ ...base, materialNegativeNews: true, newsSignal: "negative" });
    expect(result.action).toBe("TRIM_REVIEW");
    expect(result.newsDecision).toBe("review_thesis");
  });

  it("keeps material news below higher-priority stale and stop gates", () => {
    const stale = calculateDecisionV2({ ...base, freshnessStatus: "stale", materialNegativeNews: true, newsSignal: "negative" });
    expect(stale.action).toBe("WAIT");
    const breached = applyMaterialNewsOverlay(calculateDecisionV2({ ...base, last: 95 }), { signal: "negative", materialNegative: true });
    expect(breached.action).toBe("REDUCE_RISK");
  });

  it("uses gate precedence for stop breaches, stale data and limited history", () => {
    expect(calculateDecisionV2({ ...base, last: 95 }).action).toBe("REDUCE_RISK");
    expect(calculateDecisionV2({ ...base, freshnessStatus: "stale" }).action).toBe("WAIT");
    expect(calculateDecisionV2({ ...base, barsAvailable: 50 }).action).toBe("WAIT");
  });

  it("caps concentration and event gates at HOLD_NO_ADD", () => {
    expect(calculateDecisionV2({ ...base, combinedWeightPct: 26 }).action).toBe("HOLD_NO_ADD");
    expect(calculateDecisionV2({ ...base, tradingDaysToEvent: 2, nextEventDate: "2026-12-07" }).action).toBe("HOLD_NO_ADD");
  });

  it("reduces risk for the largest contributors when portfolio stop exposure exceeds 5% NAV", () => {
    const top = calculateDecisionV2({ ...base, portfolioStopExposurePct: 6, riskContributionRank: 1 });
    const smaller = calculateDecisionV2({ ...base, portfolioStopExposurePct: 6, riskContributionRank: 4 });
    expect(top.action).toBe("REDUCE_RISK");
    expect(smaller.action).toBe("HOLD_NO_ADD");
  });

  it("requires a second consecutive snapshot for score-based TRIM_REVIEW", () => {
    const negative = { ...base, features: { ...featureSet, values: Object.fromEntries(Object.entries(featureSet.values).map(([k,v]) => [k, v === null ? null : -0.4])) } as any };
    const first = calculateDecisionV2(negative);
    expect(first.candidateAction).toBe("TRIM_REVIEW");
    expect(first.action).toBe("WATCH");
    const previous = prior({ action: "WATCH", candidateAction: "TRIM_REVIEW", score: -0.3, coverage: 0.95 });
    const second = calculateDecisionV2({ ...negative, asOfDate: "2026-12-04", previousDecisions: [previous] });
    expect(second.action).toBe("TRIM_REVIEW");
  });

  it("requires two consecutive recovered snapshots before de-escalating REDUCE_RISK", () => {
    const recovery = { ...base, features: { ...featureSet, values: Object.fromEntries(Object.entries(featureSet.values).map(([k,v]) => [k, v === null ? null : -0.2])) } as any };
    const previous = prior({ action: "REDUCE_RISK", candidateAction: "REDUCE_RISK", score: -0.2, coverage: 0.95, gatesTriggered: [] });
    const recovered = calculateDecisionV2({ ...recovery, asOfDate: "2026-12-04", previousDecisions: [previous] });
    expect(recovered.action).toBe("WATCH");
    expect(recovered.transition).toBe("de_escalated");
    const notRecovered = calculateDecisionV2({ ...recovery, asOfDate: "2026-12-04", previousDecisions: [prior({ action: "REDUCE_RISK", candidateAction: "REDUCE_RISK", score: -0.4, coverage: 0.95, gatesTriggered: [] })] });
    expect(notRecovered.action).toBe("REDUCE_RISK");
    expect(notRecovered.transition).toBe("held_by_hysteresis");
  });

  it("allows a strong negative score to escalate immediately", () => {
    const negative = { ...base, features: { ...featureSet, values: Object.fromEntries(Object.entries(featureSet.values).map(([k,v]) => [k, v === null ? null : -0.8])) } as any };
    expect(calculateDecisionV2(negative).action).toBe("EXIT_REVIEW");
  });

  it("caps conviction when coverage is low or a near-term event is known", () => {
    const event = calculateDecisionV2({ ...base, tradingDaysToEvent: 1, nextEventDate: "2026-12-04" });
    expect(event.conviction).toBe("low");
    const sparse = calculateDecisionV2({ ...base, features: { ...featureSet, values: { ...featureSet.values, trend_ma: null, trend_slope: null, breakout: null, momentum_rsi: null, momentum_macd: null, rel_strength: null, volume_conf: null, risk_room: null, reward_room: 0.8 } } as any });
    expect(sparse.coverage).toBeLessThan(0.6);
    expect(sparse.conviction).toBe("low");
  });

  it("uses thesis-specific weights without changing the regime baseline", () => {
    const trend = decisionWeightsFor("TREND_UP", "trend");
    const value = decisionWeightsFor("TREND_UP", "value");
    expect(trend.trend_ma).toBeGreaterThan(value.trend_ma);
    expect(value.risk_room).toBeGreaterThan(trend.risk_room);
    expect(decisionWeightsFor("UNKNOWN", "trend").trend_ma).toBe(0);
  });

  it("only material negative news can trigger review_thesis", () => {
    const decision = calculateDecisionV2(base);
    const neutral = applyMaterialNewsOverlay(decision, { signal: "mixed", materialNegative: false });
    expect(neutral.newsDecision).toBeNull();
    const negative = applyMaterialNewsOverlay(decision, { signal: "negative", materialNegative: true });
    expect(negative.newsDecision).toBe("review_thesis");
    expect(negative.action).toBe("TRIM_REVIEW");
    expect(negative.gatesTriggered.some(g => g.code === "G_NEWS_MATERIAL_NEGATIVE")).toBe(true);
  });
});
