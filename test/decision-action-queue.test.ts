import { describe, expect, it } from "vitest";
import { buildPortfolioActionQueue } from "../src/calc/decision/action-queue";
import type { DecisionV2 } from "../src/calc/decision/types";

function decision(action: DecisionV2["action"], gates: DecisionV2["gatesTriggered"] = [], rank: number | null = null): DecisionV2 {
  return {
    policyVersion: "decision_v2.0", ticker: "ABC", asOfDate: "2026-12-03", action, candidateAction: action,
    legacyActionLabel: "HOLD", score: 0.2, conviction: "medium", convictionValue: 0.5, coverage: 0.9,
    agreementFactor: 0.8, regime: "TREND_UP", regimeCandidate: "TREND_UP", regimeConfirmed: true,
    highVol: false, transition: "new", previousAction: null, gatesTriggered: gates,
    drivers: [], counterEvidence: [], featureWeights: {} as any, featureContributions: [],
    invalidationLevel: 90, invalidationBasis: "structure", reviewTriggers: [], nextReview: "next close",
    dataQualityFlags: [], newsSignal: null, newsDecision: null, combinedWeightPct: 10,
    projectedWeightPct: 15, portfolioStopExposurePct: 6, projectedStopExposurePct: 6,
    riskContributionRank: rank, riskContributionPct: 20, isProbability: false, note: "shadow",
  };
}

describe("portfolio action queue", () => {
  it("prioritises stop breaches, stale data and largest stop-risk contributors", () => {
    const queue = buildPortfolioActionQueue([
      { ticker: "A", decision: decision("HOLD"), stopBreached: false, stale: false, tp1Reached: false, tp2Reached: false },
      { ticker: "B", decision: decision("REDUCE_RISK"), stopBreached: true, stale: false, tp1Reached: false, tp2Reached: false },
      { ticker: "C", decision: decision("WAIT"), stopBreached: false, stale: true, tp1Reached: false, tp2Reached: false },
      { ticker: "D", decision: decision("REDUCE_RISK", [{code:"G6_PORTFOLIO_RISK",reason:"cap",action:"REDUCE_RISK"}], 1), stopBreached: false, stale: false, tp1Reached: false, tp2Reached: false },
    ]);
    expect(queue.map(x => x.ticker)).toEqual(["B", "C", "D"]);
    expect(queue[0].priority).toBeGreaterThan(queue[1].priority);
  });

  it("returns no more than five items and ignores positions without review triggers", () => {
    const inputs = Array.from({length:8},(_,i)=>({
      ticker: "T"+i, decision: decision("TRIM_REVIEW"), stopBreached:false, stale:false, tp1Reached:false, tp2Reached:false,
    }));
    const queue = buildPortfolioActionQueue(inputs, 8);
    expect(queue).toHaveLength(5);
  });
});
