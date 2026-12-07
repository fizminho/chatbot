import type { DecisionInput, DecisionV2, ActionV2, DecisionQueueCandidate, DecisionQueueItem } from "./types";
import { evaluateDecisionGates } from "./gates";
import { calculateDecisionScore } from "./score";
import { applyDecisionHysteresis } from "./transition";
import { explainDecision } from "./explain";

export * from "./types";
export { evaluateDecisionGates } from "./gates";
export { calculateDecisionScore } from "./score";
export { applyDecisionHysteresis } from "./transition";

const clamp = (value: number, low = -1, high = 1) => Math.max(low, Math.min(high, value));
const LEGACY: Record<ActionV2, DecisionV2["legacyActionLabel"]> = {
  ADD_CANDIDATE: "Add Candidate",
  HOLD: "Hold",
  HOLD_NO_ADD: "Hold",
  WATCH: "Hold",
  TRIM_REVIEW: "Reduce Risk",
  REDUCE_RISK: "Reduce Risk",
  EXIT_REVIEW: "Exit Review",
  WAIT: "Wait",
  WAIT_DATA: "Wait",
};

const LEGACY_NEWS: Record<ActionV2, DecisionV2["legacyNewsDecision"]> = {
  ADD_CANDIDATE: "hold", HOLD: "hold", HOLD_NO_ADD: "hold", WATCH: "hold",
  TRIM_REVIEW: "review_thesis", REDUCE_RISK: "reduce_risk", EXIT_REVIEW: "review_thesis",
  WAIT: "wait", WAIT_DATA: "wait",
};

function entryQuality(input: DecisionInput, score: number | null, coverage: number, blockAdd: boolean, eventWithinThreeSessions: boolean): boolean {
  const indicators = input.indicators;
  const bracket = input.bracketV2;
  if (blockAdd || score === null || score < 0.45 || coverage < 0.7 || !indicators || !bracket ||
      bracket.status !== "ready" || bracket.riskReward1 === null || bracket.riskReward1 < 2 ||
      bracket.breakevenWinRateNet === null || !bracket.feeEstimateComplete ||
      (input.regime !== "TREND_UP" && input.regime !== "RANGE") ||
      input.close === null || indicators.atr14 === null || indicators.atr14 <= 0 ||
      indicators.relativeStrength60 === null || indicators.relativeStrength60 < 0) return false;

  const stopDistanceAtr = bracket.stopLoss === null ? null : (input.close - bracket.stopLoss) / indicators.atr14;
  if (stopDistanceAtr === null || stopDistanceAtr <= 0 || stopDistanceAtr > 3) return false;
  const distanceSma20 = indicators.distanceSma20Atr;
  if (distanceSma20 !== null && distanceSma20 > 2.5) return false;
  const pullbackQuality = distanceSma20 !== null && Math.abs(distanceSma20) <= 1;
  const breakoutQuality = indicators.donchian20.position !== null && indicators.donchian20.position >= 0.98 &&
    indicators.volumeRatio !== null && indicators.volumeRatio >= 1.2 &&
    (distanceSma20 === null || distanceSma20 <= 2.5);
  if (input.regime === "TREND_UP" && !pullbackQuality && !breakoutQuality) return false;

  if (input.regime === "RANGE") {
    const nearHigherLow = bracket.recentHigherLow !== null && input.close >= bracket.recentHigherLow &&
      input.close - bracket.recentHigherLow <= indicators.atr14;
    if (!nearHigherLow) return false;
  }
  return input.combinedNavComplete && input.projectedAddQuantity !== null && input.projectedAddQuantity > 0 &&
    input.projectedCombinedWeightPct !== null && input.projectedCombinedWeightPct <= 25 &&
    input.projectedStopExposurePct !== null && input.projectedStopExposurePct <= 5 &&
    input.negativeMaterialNews === false && !eventWithinThreeSessions;
}

function actionForScore(score: number | null, input: DecisionInput, eligible: boolean): ActionV2 {
  if (score === null) return "WAIT";
  if (score <= -0.7 && (input.strategy === "trend" || input.strategy === "pullback" || input.strategy === "unknown")) return "EXIT_REVIEW";
  if (score <= -0.45) return "REDUCE_RISK";
  if (score <= -0.25) return "TRIM_REVIEW";
  if (score >= 0.45) return eligible ? "ADD_CANDIDATE" : "WATCH";
  if (score > 0.1) return "HOLD";
  if ((input.strategy === "value" || input.strategy === "income") && input.regime === "TREND_DOWN") return "WATCH";
  return "WATCH";
}

function invalidationLevel(input: DecisionInput): { level: number | null; basis: string } {
  const structuralStop = input.bracketV2?.stopLoss ?? null;
  if (structuralStop !== null && Number.isFinite(structuralStop)) return { level: structuralStop, basis: "v2 structural stop reference" };
  if (input.stopLoss !== null && Number.isFinite(input.stopLoss)) return { level: input.stopLoss, basis: "existing effective daily-close stop reference (v1)" };
  return { level: null, basis: "unavailable: no validated stop level" };
}

export function decidePosition(input: DecisionInput): DecisionV2 {
  const gates = evaluateDecisionGates(input);
  const scored = calculateDecisionScore(input.features, input.negativeMaterialNews);
  const entryQualityMet = entryQuality(input, scored.score, scored.coverage, gates.blockAdd, gates.eventWithinThreeSessions);
  const candidate = gates.forcedAction ?? actionForScore(scored.score, input, entryQualityMet);
  const transition = applyDecisionHysteresis({
    candidate,
    score: scored.score,
    entryQualityMet,
    forcedByGate: gates.forcedAction !== null,
    previousDecisions: input.previousDecisions,
  });
  let conviction = scored.conviction;
  if (gates.convictionCap === "low") conviction = conviction === "none" ? "none" : "low";
  if (gates.forcedAction === "WAIT" || gates.forcedAction === "WAIT_DATA") conviction = "none";
  const explanation = explainDecision(input.features, input.regime, scored.score);
  const reviewTriggers: DecisionV2["reviewTriggers"] = [];
  for (const gate of gates.gatesTriggered) reviewTriggers.push({ condition: gate, level: gate === "stop_breached" ? input.stopLoss : null });
  if (gates.gatesTriggered.includes("concentration_over_25")) {
    reviewTriggers.push({ condition: "trim review: consider reducing combined concentration to 25% or below", level: null });
  }
  if (gates.gatesTriggered.includes("portfolio_stop_exposure_over_5_top_contributor")) {
    reviewTriggers.push({ condition: "review this top stop-risk contributor to bring aggregate exposure within 5% of NAV", level: null });
  }
  if (input.nextEventDate) reviewTriggers.push({ condition: "review after known event date " + input.nextEventDate, level: null });
  if (input.negativeMaterialNews === true) reviewTriggers.push({ condition: "reassess thesis after negative material news", level: null });
  if (transition.transition === "held_by_hysteresis") reviewTriggers.push({ condition: "score must confirm across another daily snapshot before changing the action", level: null });

  const dataQualityFlags = [...gates.dataQualityFlags];
  if (input.regime === "UNKNOWN") dataQualityFlags.push("market_regime_unknown");
  return {
    policyVersion: "decision_v2.0",
    ticker: input.ticker,
    asOfDate: input.asOfDate ?? "",
    action: transition.action,
    legacyActionLabel: LEGACY[transition.action],
    legacyNewsDecision: LEGACY_NEWS[transition.action],
    score: scored.score === null ? null : clamp(scored.score),
    conviction,
    coverage: scored.coverage,
    regime: input.regime,
    highVol: input.indicators?.atrPctPercentile !== null && input.indicators?.atrPctPercentile !== undefined
      ? input.indicators.atrPctPercentile >= 80 : false,
    gatesTriggered: gates.gatesTriggered,
    addBlockers: gates.addBlockers,
    drivers: explanation.drivers,
    counterEvidence: explanation.counterEvidence,
    invalidation: invalidationLevel(input),
    reviewTriggers,
    nextReview: gates.eventWithinThreeSessions && input.nextEventDate
      ? "after known event date " + input.nextEventDate : "next daily close",
    dataQualityFlags: [...new Set(dataQualityFlags)],
    previousAction: input.previousDecisions[0]?.action ?? null,
    transition: transition.transition,
    isProbability: false,
    entryQualityMet,
  };
}

/** Deterministic portfolio attention queue. Scores are priorities, not probabilities. */
export function buildDecisionActionQueue(candidates: DecisionQueueCandidate[], limit = 5): DecisionQueueItem[] {
  if (!Number.isInteger(limit) || limit < 1 || limit > 25) throw new Error("Action queue limit must be between 1 and 25.");
  return candidates.map(item => {
    let priority = 0;
    const reasons: string[] = [];
    const add = (points: number, reason: string) => { priority += points; reasons.push(reason); };
    if (item.stopBreached) add(100, "daily-close stop breached");
    if (item.stopWithinHalfAtr) add(40, "stop is within 0.5 ATR");
    if (item.concentrationOver25) add(30, "combined concentration exceeds 25%");
    if (item.tpPlanPending) add(25, "target reached and exit plan is pending");
    if (item.riskContributionRank !== null && item.riskContributionRank <= 2 &&
        item.decision.score !== null && item.decision.score < 0) add(20, "top-two stop-risk contributor with negative score");
    if (item.staleData) add(15, "market data is stale or unknown");
    if (item.decision.transition === "escalated") add(10, "decision became more defensive");
    return { ticker: item.ticker, action: item.decision.action, priority, reasons };
  }).filter(item => item.priority > 0)
    .sort((a, b) => b.priority - a.priority || a.ticker.localeCompare(b.ticker))
    .slice(0, limit);
}
