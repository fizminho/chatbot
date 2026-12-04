import type { MarketRegime } from "../regime";
import { decisionWeightsFor } from "../weights";
import { scoreDecisionFeatures, buildReviewTriggers, nextReviewText } from "./explain";
import type {
  DecisionActionV2, DecisionConviction, DecisionGateV2, DecisionTransition,
  DecisionV2, DecisionV2Input, PreviousDecisionV2,
} from "./types";

const ACTION_RANK: Record<DecisionActionV2, number> = {
  ADD_CANDIDATE: 1, HOLD: 2, WATCH: 3, WAIT: 4, HOLD_NO_ADD: 5,
  TRIM_REVIEW: 6, EXIT_REVIEW: 7, REDUCE_RISK: 8, WAIT_DATA: 9,
};

function round(value: number, places = 4): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function isConsecutiveSnapshot(previousDate: string, currentDate: string): boolean {
  const previous = new Date(previousDate + "T00:00:00Z");
  const current = new Date(currentDate + "T00:00:00Z");
  if (!Number.isFinite(previous.getTime()) || !Number.isFinite(current.getTime()) || current <= previous) return false;
  let weekdays = 0;
  for (let time = previous.getTime() + 86_400_000; time <= current.getTime(); time += 86_400_000) {
    const day = new Date(time).getUTCDay();
    if (day !== 0 && day !== 6) weekdays++;
  }
  return weekdays === 1;
}

function previousHasNoGates(previous: PreviousDecisionV2 | undefined): boolean {
  return !!previous && previous.gatesTriggered.every(code => code === "G_ADD_HYSTERESIS" || code === "G_TRIM_HYSTERESIS");
}

function deEscalationThreshold(action: DecisionActionV2): number | null {
  if (action === "EXIT_REVIEW") return -0.55;
  if (action === "REDUCE_RISK") return -0.35;
  if (action === "TRIM_REVIEW") return -0.15;
  if (action === "HOLD_NO_ADD") return 0.25;
  if (action === "WAIT" || action === "WAIT_DATA") return 0.1;
  if (action === "WATCH") return 0.1;
  if (action === "HOLD") return 0.05;
  return null;
}

function chooseTransition(
  candidate: DecisionActionV2,
  score: number | null,
  coverage: number,
  previous: PreviousDecisionV2 | undefined,
  asOfDate: string,
  hardGate: boolean,
): { action: DecisionActionV2; transition: DecisionTransition; previousAction: DecisionActionV2 | null; hysteresisGate: DecisionGateV2 | null } {
  const previousAction = previous?.action ?? null;
  if (!previous) {
    if (candidate === "ADD_CANDIDATE") {
      return { action: "WATCH", transition: "held_by_hysteresis", previousAction: null,
        hysteresisGate: { code: "G_ADD_HYSTERESIS", reason: "A second consecutive daily decision is required before ADD_CANDIDATE.", action: "WATCH" } };
    }
    if (candidate === "TRIM_REVIEW" && (score ?? 0) > -0.45 && !hardGate) {
      return { action: "WATCH", transition: "held_by_hysteresis", previousAction: null,
        hysteresisGate: { code: "G_TRIM_HYSTERESIS", reason: "A second consecutive daily decision is required before TRIM_REVIEW at this score.", action: "WATCH" } };
    }
    return { action: candidate, transition: "new", previousAction: null, hysteresisGate: null };
  }
  if (candidate === previousAction) return { action: candidate, transition: "unchanged", previousAction, hysteresisGate: null };

  const consecutive = isConsecutiveSnapshot(previous.asOfDate, asOfDate);
  const previousRank = ACTION_RANK[previousAction];
  const candidateRank = ACTION_RANK[candidate];

  // Gates can escalate immediately. Score-only TRIM_REVIEW and ADD_CANDIDATE require confirmation.
  if (hardGate && candidateRank > previousRank) {
    return { action: candidate, transition: "escalated", previousAction, hysteresisGate: null };
  }
  if (candidate === "ADD_CANDIDATE") {
    const confirmed = consecutive && previous.candidateAction === "ADD_CANDIDATE" &&
      (previous.score ?? -1) >= 0.45 && (previous.coverage ?? 0) >= 0.7 && previousHasNoGates(previous);
    if (!confirmed) {
      return { action: previousAction, transition: "held_by_hysteresis", previousAction,
        hysteresisGate: { code: "G_ADD_HYSTERESIS", reason: "ADD_CANDIDATE requires two consecutive daily snapshots with score ≥0.45, coverage ≥0.70 and no active gates.", action: previousAction } };
    }
  }
  if (candidate === "TRIM_REVIEW" && (score ?? 0) > -0.45) {
    const confirmed = consecutive && previous.candidateAction === "TRIM_REVIEW" && (previous.score ?? 0) <= -0.25;
    if (!confirmed) {
      return { action: previousAction, transition: "held_by_hysteresis", previousAction,
        hysteresisGate: { code: "G_TRIM_HYSTERESIS", reason: "Score-based TRIM_REVIEW requires two consecutive daily snapshots at or below −0.25.", action: previousAction } };
    }
  }
  if (candidateRank < previousRank) {
    const threshold = deEscalationThreshold(previousAction);
    const recovered = threshold !== null && consecutive && score !== null && previous.score !== null &&
      score >= threshold && previous.score >= threshold && coverage >= 0.7 && (previous.coverage ?? 0) >= 0.7 && !hardGate;
    if (!recovered) {
      return { action: previousAction, transition: "held_by_hysteresis", previousAction,
        hysteresisGate: { code: "G_TRIM_HYSTERESIS", reason: "De-escalation requires two consecutive snapshots above the prior action threshold plus a 0.10 recovery buffer, with no active gates.", action: previousAction } };
    }
    return { action: candidate, transition: "de_escalated", previousAction, hysteresisGate: null };
  }
  return { action: candidate, transition: candidateRank > previousRank ? "escalated" : "unchanged", previousAction, hysteresisGate: null };
}

export function calculateDecisionV2(input: DecisionV2Input): DecisionV2 {
  const regime = input.regime?.regime ?? "UNKNOWN";
  const regimeCandidate: MarketRegime = input.regime?.candidate ?? "UNKNOWN";
  const regimeConfirmed = input.regime?.confirmed ?? false;
  const highVol = input.regime?.highVol ?? null;
  const weights = decisionWeightsFor(regime, input.strategy);
  const featureScore = scoreDecisionFeatures(input.features, weights);
  const score = featureScore.score === null ? null : round(featureScore.score);
  const coverage = round(featureScore.coverage);
  const agreementFactor = featureScore.agreementFactor === null ? null : round(featureScore.agreementFactor);
  let convictionValue = score === null || agreementFactor === null ? null : Math.abs(score) * coverage * agreementFactor;
  let conviction: DecisionConviction = convictionValue === null ? "unavailable" :
    convictionValue >= 0.7 && coverage >= 0.75 ? "high" :
    convictionValue >= 0.45 && coverage >= 0.6 ? "medium" : "low";

  const bracket = input.bracketV2;
  const last = input.last;
  const stop = bracket?.stopLoss ?? null;
  const atr = input.atr14;
  const stopDistanceAtr = last !== null && stop !== null && atr !== null && atr > 0 ? (last - stop) / atr : null;
  const eventWithin3 = input.tradingDaysToEvent !== null && input.tradingDaysToEvent !== undefined &&
    input.tradingDaysToEvent >= 0 && input.tradingDaysToEvent <= 3;
  const materialNegativeNews = input.materialNegativeNews === true;
  const dataQualityFlags: string[] = [];
  if (last === null || !Number.isFinite(last) || last <= 0 || input.quantity <= 0 || input.averageCost <= 0) dataQualityFlags.push("invalid_position_or_price_data");
  if (!input.features || input.barsAvailable < 40) dataQualityFlags.push("insufficient_indicator_history");
  if (input.barsAvailable >= 40 && input.barsAvailable < 60) dataQualityFlags.push("limited_history_under_60_bars");
  if (!regimeConfirmed) dataQualityFlags.push("regime_not_confirmed");
  if (coverage < 0.6) dataQualityFlags.push("feature_coverage_below_60_percent");
  if (bracket?.breakevenWinRateNet === null || bracket?.breakevenWinRateNet === undefined) dataQualityFlags.push("net_breakeven_unavailable");
  if (!input.combinedNavComplete) dataQualityFlags.push("combined_nav_incomplete");
  if (!input.portfolioStopExposureComplete) dataQualityFlags.push("portfolio_stop_exposure_incomplete");
  if (highVol === true) dataQualityFlags.push("high_volatility_regime");
  if (input.strategy === "unknown") dataQualityFlags.push("thesis_strategy_unknown");
  if (input.features && input.features.values.rel_strength === null) dataQualityFlags.push("relative_strength_unavailable");
  if (input.newsSignal === null || input.newsSignal === undefined) dataQualityFlags.push("news_not_supplied_to_decision_snapshot");

  const gates: DecisionGateV2[] = [];
  const invalid = input.managementStatus !== "stop_breached" && (
    last === null || !Number.isFinite(last) || last <= 0 || input.quantity <= 0 || input.averageCost <= 0 ||
    !input.features || input.barsAvailable < 40 || !bracket || bracket.status === "insufficient_data" || bracket.status === "no_valid_bracket"
  );
  if (invalid) gates.push({ code: "G1_DATA_INVALID", reason: "Position, price, indicators or minimum 40-bar history are missing or invalid.", action: "WAIT_DATA" });
  if (input.managementStatus === "stop_breached" || (last !== null && stop !== null && last <= stop)) gates.push({ code: "G2_STOP_BREACH", reason: "The latest daily close is at or below the v2 invalidation stop.", action: "REDUCE_RISK" });
  if (input.freshnessStatus === "stale" || input.freshnessStatus === "unknown") gates.push({ code: "G3_STALE", reason: "Market data freshness is stale or unknown; new decisions are withheld.", action: "WAIT" });
  if (input.barsAvailable >= 40 && (input.barsAvailable < 60 || input.analysisMode !== "standard")) gates.push({ code: "G4_LIMITED_HISTORY", reason: "History is limited or still in provisional analysis mode.", action: "WAIT" });
  const portfolioRiskExceeded = input.portfolioStopExposureComplete && input.portfolioStopExposurePct !== null &&
    input.portfolioStopExposurePct > 5;
  if (portfolioRiskExceeded) gates.push({
    code: "G6_PORTFOLIO_RISK",
    reason: `Combined stop exposure is ${input.portfolioStopExposurePct!.toFixed(2)}% of NAV, above the 5% cap.`,
    action: input.riskContributionRank !== null && input.riskContributionRank <= 2 ? "REDUCE_RISK" : "HOLD_NO_ADD",
  });
  const concentrationExceeded = input.combinedNavComplete && input.combinedWeightPct !== null && input.combinedWeightPct > 25;
  if (concentrationExceeded) gates.push({ code: "G5_CONCENTRATION", reason: `Combined NAV weight is ${input.combinedWeightPct!.toFixed(2)}%, above the 25% review threshold.`, action: "HOLD_NO_ADD" });
  if (eventWithin3) gates.push({ code: "G7_EVENT", reason: `Configured event on ${input.nextEventDate ?? "an upcoming date"} is within three estimated trading days.`, action: "HOLD_NO_ADD" });
  if (materialNegativeNews) gates.push({ code: "G_NEWS_MATERIAL_NEGATIVE", reason: "Material negative news requires thesis review; news cannot override higher-priority data, stop or portfolio gates.", action: "TRIM_REVIEW" });

  let candidateAction: DecisionActionV2 = "WATCH";
  let hardGate = false;
  if (gates.length) {
    const first = gates[0];
    candidateAction = first.action;
    hardGate = true;
  } else if (score !== null) {
    if (score <= -0.65) candidateAction = "EXIT_REVIEW";
    else if (score <= -0.45) candidateAction = "REDUCE_RISK";
    else if (score <= -0.25) candidateAction = "TRIM_REVIEW";
    else if (score >= 0.45) candidateAction = "HOLD_NO_ADD";
    else if (score >= 0.15) candidateAction = "HOLD";
    else candidateAction = "WATCH";
  } else {
    candidateAction = "WAIT_DATA";
    hardGate = true;
  }

  const regimeOkay = regime === "TREND_UP" || (regime === "RANGE" && input.rangeSupportStabilized);
  const targetQuality = !!bracket && bracket.status === "ready" &&
    (bracket.targetMethod === "structure" || bracket.targetMethod === "measured_move") &&
    (bracket.riskReward1 ?? 0) >= 2 && bracket.breakevenWinRateNet !== null && bracket.breakevenWinRateNet < 0.5;
  const distanceOkay = input.distanceSma20Atr !== null && Math.abs(input.distanceSma20Atr) <= 2.5;
  const pullbackOrBreakout = input.pullbackWithin1Atr || (input.breakoutConfirmed && (input.volumeRatio ?? 0) >= 1.2);
  const riskQuality = stopDistanceAtr !== null && stopDistanceAtr > 0 && stopDistanceAtr <= 3 &&
    input.relativeStrength60 !== null && input.relativeStrength60 >= 0;
  const allocationQuality = input.sizingAvailable && (input.maximumAdditionalQuantity ?? 0) > 0 &&
    input.combinedNavComplete && input.portfolioStopExposureComplete &&
    input.projectedWeightPct !== null && input.projectedWeightPct <= 25 &&
    input.projectedStopExposurePct !== null && input.projectedStopExposurePct <= 5;
  const noHardGate = gates.length === 0;
  const addConditions = noHardGate && regimeOkay && regimeConfirmed && score !== null && score >= 0.45 &&
    coverage >= 0.7 && targetQuality && distanceOkay && pullbackOrBreakout && riskQuality &&
    allocationQuality && !eventWithin3 && !materialNegativeNews && input.barsAvailable >= 60 &&
    input.freshnessStatus === "fresh";
  if (addConditions) candidateAction = "ADD_CANDIDATE";
  else if (score !== null && score >= 0.45 && candidateAction === "WATCH") candidateAction = "HOLD_NO_ADD";

  if (eventWithin3 || highVol === true || materialNegativeNews || coverage < 0.6) conviction = "low";
  if (convictionValue !== null && (eventWithin3 || highVol === true || materialNegativeNews || coverage < 0.6)) convictionValue = Math.min(convictionValue, 0.44);

  const reviewTriggers = buildReviewTriggers({
    stopDistanceAtr,
    tp1Reached: input.managementStatus === "tp1_reached",
    tp2Reached: input.managementStatus === "tp2_reached",
    concentrationPct: input.combinedWeightPct,
    portfolioStopExposurePct: input.portfolioStopExposurePct,
    eventWithin3TradingDays: eventWithin3,
    stale: input.freshnessStatus !== "fresh",
    materialNegativeNews,
    regimeConfirmed,
    targetMissing: bracket?.takeProfit1 === null || bracket?.takeProfit1 === undefined,
  });
  if (!input.sizingAvailable) reviewTriggers.push("No valid add-size calculation is available.");
  if (input.projectedWeightPct !== null && input.projectedWeightPct > 25) reviewTriggers.push("Projected position weight exceeds 25% of combined NAV.");
  if (input.projectedStopExposurePct !== null && input.projectedStopExposurePct > 5) reviewTriggers.push("Projected portfolio stop exposure exceeds 5% of combined NAV.");
  if (bracket?.targetMethod === "volatility_projection") reviewTriggers.push("TP1 uses a volatility projection rather than a structural resistance target.");
  const nextReview = nextReviewText(input.nextEventDate, eventWithin3);
  const previous = input.previousDecisions?.[0];
  const transition = chooseTransition(candidateAction, score, coverage, previous, input.asOfDate, hardGate);
  if (transition.hysteresisGate) gates.push(transition.hysteresisGate);

  return {
    policyVersion: "decision_v2.0",
    ticker: input.ticker,
    asOfDate: input.asOfDate,
    action: transition.action,
    candidateAction,
    legacyActionLabel: input.legacyActionLabel,
    score,
    conviction,
    convictionValue: convictionValue === null ? null : round(convictionValue),
    coverage,
    agreementFactor,
    regime,
    regimeCandidate,
    regimeConfirmed,
    highVol,
    transition: transition.transition,
    previousAction: transition.previousAction,
    gatesTriggered: gates,
    drivers: featureScore.drivers,
    counterEvidence: featureScore.counterEvidence,
    featureWeights: weights,
    featureContributions: featureScore.contributions,
    invalidationLevel: stop,
    invalidationBasis: bracket?.stopBasis ?? null,
    reviewTriggers,
    nextReview,
    dataQualityFlags,
    newsSignal: input.newsSignal ?? null,
    newsDecision: materialNegativeNews ? "review_thesis" : null,
    combinedWeightPct: input.combinedWeightPct,
    projectedWeightPct: input.projectedWeightPct,
    portfolioStopExposurePct: input.portfolioStopExposurePct,
    projectedStopExposurePct: input.projectedStopExposurePct,
    riskContributionRank: input.riskContributionRank,
    riskContributionPct: input.riskContributionPct,
    isProbability: false,
    note: "Conviction is a weighted evidence-strength measure, not a probability or a buy/sell instruction. Decision v2 is shadow-only; v1 remains authoritative.",
  };
}
