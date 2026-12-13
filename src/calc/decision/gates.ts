import type { DecisionInput, ActionV2 } from "./types";

export interface GateAssessment {
  forcedAction: ActionV2 | null;
  gatesTriggered: string[];
  dataQualityFlags: string[];
  blockAdd: boolean;
  convictionCap: "low" | null;
  eventWithinThreeSessions: boolean;
  addBlockers: string[];
}

function validDate(value: string | null): value is string {
  return value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + "T00:00:00Z"));
}
function tradingDaysBetween(from: string, to: string): number | null {
  if (!validDate(from) || !validDate(to) || to < from) return null;
  if (to === from) return 0;
  let count = 0;
  const cursor = new Date(from + "T00:00:00Z");
  const end = new Date(to + "T00:00:00Z");
  while (cursor < end) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) count++;
  }
  return count;
}

/** Hard gates are evaluated before the score. The first applicable gate owns the action. */
export function evaluateDecisionGates(input: DecisionInput): GateAssessment {
  let forcedAction: ActionV2 | null = null;
  const gatesTriggered: string[] = [];
  const dataQualityFlags: string[] = [];
  let blockAdd = false;
  const addBlockers: string[] = [];
  const block = (code: string) => { if (!addBlockers.includes(code)) addBlockers.push(code); };
  const defensive = new Set<ActionV2>(["TRIM_REVIEW", "REDUCE_RISK", "EXIT_REVIEW"]);
  const force = (action: ActionV2) => {
    if (forcedAction === null || (forcedAction === "HOLD_NO_ADD" && defensive.has(action))) forcedAction = action;
  };
  let convictionCap: "low" | null = null;

  const gate = (name: string, action: ActionV2) => {
    gatesTriggered.push(name);
    force(action);
  };

  if (!input.ticker || !validDate(input.asOfDate) || !Number.isFinite(input.quantity) ||
      input.quantity <= 0 || input.close === null || !Number.isFinite(input.close) || input.close <= 0) {
    gate("invalid_or_insufficient_position_data", "WAIT_DATA");
    blockAdd = true;
    block("invalid_or_insufficient_position_data");
  }
  if (input.managementStatus === "stop_breached") {
    // A breached stop outranks stale-data, score, news and every softer gate.
    gatesTriggered.push("stop_breached");
    forcedAction = "EXIT_REVIEW";
    blockAdd = true;
    block("stop_breached");
  }
  if (input.freshness !== "fresh") {
    gate(input.freshness === "stale" ? "market_data_stale" : "market_data_unknown", "WAIT");
    blockAdd = true;
    block(input.freshness === "stale" ? "market_data_stale" : "market_data_unknown");
  }
  if (input.barsAvailable < 60 || input.analysisMode !== "standard") {
    gate("ipo_or_limited_history", "WAIT");
    blockAdd = true;
    dataQualityFlags.push("limited_history_provisional");
    block("ipo_or_limited_history");
  }
  if (input.combinedWeightPct !== null && input.combinedWeightPct > 25) {
    gate("concentration_over_25", "HOLD_NO_ADD");
    blockAdd = true;
    block("concentration_over_25");
  }
  if (!input.combinedNavComplete || input.combinedWeightPct === null) {
    dataQualityFlags.push("combined_nav_or_weight_incomplete");
    blockAdd = true;
    block("combined_nav_or_weight_incomplete");
  }
  if (input.projectedAddQuantity === null || !Number.isFinite(input.projectedAddQuantity) || input.projectedAddQuantity <= 0 ||
      input.projectedCombinedWeightPct === null || input.projectedStopExposurePct === null) {
    dataQualityFlags.push("projected_add_risk_unavailable");
    blockAdd = true;
    block("projected_add_risk_unavailable");
  }
  if (input.projectedCombinedWeightPct !== null && input.projectedCombinedWeightPct > 25) {
    gatesTriggered.push("projected_concentration_over_25");
    blockAdd = true;
    block("projected_concentration_over_25");
  }
  if (input.projectedStopExposurePct !== null && input.projectedStopExposurePct > 5) {
    gatesTriggered.push("projected_stop_exposure_over_5");
    blockAdd = true;
    block("projected_stop_exposure_over_5");
  }
  if (input.aggregateStopExposurePct !== null && input.aggregateStopExposurePct > 5) {
    if (input.riskContributionRank !== null && input.riskContributionRank <= 2) {
      gate("portfolio_stop_exposure_over_5_top_contributor", "REDUCE_RISK");
    } else {
      gate("portfolio_stop_exposure_over_5", "HOLD_NO_ADD");
    }
    blockAdd = true;
    block("portfolio_stop_exposure_over_5");
  } else if (input.aggregateStopExposurePct === null) {
    dataQualityFlags.push("portfolio_stop_exposure_unavailable");
    blockAdd = true;
    block("portfolio_stop_exposure_unavailable");
  }

  const sessionsToEvent = input.nextEventDate && input.asOfDate
    ? tradingDaysBetween(input.asOfDate, input.nextEventDate) : null;
  const eventWithinThreeSessions = sessionsToEvent !== null && sessionsToEvent <= 3;
  if (input.nextEventDate && sessionsToEvent === null) {
    dataQualityFlags.push("next_event_date_invalid_or_expired");
    blockAdd = true;
    block("next_event_date_invalid_or_expired");
  }
  if (eventWithinThreeSessions) {
    gatesTriggered.push("known_event_within_3_trading_days");
    convictionCap = "low";
    blockAdd = true;
    block("known_event_within_3_trading_days");
  }

  if (input.negativeMaterialNews === true) {
    gatesTriggered.push("negative_material_news");
    force("TRIM_REVIEW");
    blockAdd = true;
    block("negative_material_news");
  } else if (input.negativeMaterialNews === null) {
    dataQualityFlags.push("news_assessment_unavailable");
    blockAdd = true;
    block("news_assessment_unavailable");
  }
  if (input.negativeNewsTone === true && input.negativeMaterialNews !== true) {
    gatesTriggered.push("negative_news_tone");
    blockAdd = true;
    block("negative_news_tone");
  }

  if (!input.indicators || !input.features || input.regime === "UNKNOWN") {
    dataQualityFlags.push("v2_features_or_regime_unavailable");
    blockAdd = true;
    block("v2_features_or_regime_unavailable");
  }
  if (!input.bracketV2 || input.bracketV2.status !== "ready" || input.bracketV2.riskReward1 === null) {
    dataQualityFlags.push("structural_bracket_unavailable");
    blockAdd = true;
    block("structural_bracket_unavailable");
  }

  return { forcedAction, gatesTriggered, dataQualityFlags, blockAdd, addBlockers, convictionCap, eventWithinThreeSessions };
}
