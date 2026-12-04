import type { DecisionInput, ActionV2 } from "./types";

export interface GateAssessment {
  forcedAction: ActionV2 | null;
  gatesTriggered: string[];
  dataQualityFlags: string[];
  blockAdd: boolean;
  convictionCap: "low" | null;
  eventWithinThreeSessions: boolean;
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
  let convictionCap: "low" | null = null;

  const gate = (name: string, action: ActionV2) => {
    gatesTriggered.push(name);
    if (forcedAction === null) forcedAction = action;
  };

  if (!input.ticker || !validDate(input.asOfDate) || !Number.isFinite(input.quantity) ||
      input.quantity <= 0 || input.close === null || !Number.isFinite(input.close) || input.close <= 0) {
    gate("invalid_or_insufficient_position_data", "WAIT_DATA");
    blockAdd = true;
  }
  if (input.managementStatus === "stop_breached") {
    gate("stop_breached", "REDUCE_RISK");
    blockAdd = true;
  }
  if (input.freshness !== "fresh") {
    gate(input.freshness === "stale" ? "market_data_stale" : "market_data_unknown", "WAIT");
    blockAdd = true;
  }
  if (input.barsAvailable < 60 || input.analysisMode !== "standard") {
    gate("ipo_or_limited_history", "WAIT");
    blockAdd = true;
    dataQualityFlags.push("limited_history_provisional");
  }
  if (input.combinedWeightPct !== null && input.combinedWeightPct > 25) {
    gate("concentration_over_25", "HOLD_NO_ADD");
    blockAdd = true;
  }
  if (!input.combinedNavComplete || input.combinedWeightPct === null) {
    dataQualityFlags.push("combined_nav_or_weight_incomplete");
    blockAdd = true;
  }
  if (input.projectedAddQuantity === null || !Number.isFinite(input.projectedAddQuantity) || input.projectedAddQuantity <= 0 ||
      input.projectedCombinedWeightPct === null || input.projectedStopExposurePct === null) {
    dataQualityFlags.push("projected_add_risk_unavailable");
    blockAdd = true;
  }
  if (input.projectedCombinedWeightPct !== null && input.projectedCombinedWeightPct > 25) {
    gatesTriggered.push("projected_concentration_over_25");
    blockAdd = true;
  }
  if (input.projectedStopExposurePct !== null && input.projectedStopExposurePct > 5) {
    gatesTriggered.push("projected_stop_exposure_over_5");
    blockAdd = true;
  }
  if (input.aggregateStopExposurePct !== null && input.aggregateStopExposurePct > 5) {
    if (input.riskContributionRank !== null && input.riskContributionRank <= 2) {
      gate("portfolio_stop_exposure_over_5_top_contributor", "REDUCE_RISK");
    } else {
      gate("portfolio_stop_exposure_over_5", "HOLD_NO_ADD");
    }
    blockAdd = true;
  } else if (input.aggregateStopExposurePct === null) {
    dataQualityFlags.push("portfolio_stop_exposure_unavailable");
    blockAdd = true;
  }

  const sessionsToEvent = input.nextEventDate && input.asOfDate
    ? tradingDaysBetween(input.asOfDate, input.nextEventDate) : null;
  const eventWithinThreeSessions = sessionsToEvent !== null && sessionsToEvent <= 3;
  if (input.nextEventDate && sessionsToEvent === null) {
    dataQualityFlags.push("next_event_date_invalid_or_expired");
    blockAdd = true;
  }
  if (eventWithinThreeSessions) {
    gatesTriggered.push("known_event_within_3_trading_days");
    convictionCap = "low";
    blockAdd = true;
  }

  if (input.negativeMaterialNews === true) {
    gatesTriggered.push("negative_material_news");
    if (forcedAction === null) forcedAction = "TRIM_REVIEW";
    blockAdd = true;
  } else if (input.negativeMaterialNews === null) {
    dataQualityFlags.push("news_assessment_unavailable");
    blockAdd = true;
  }

  if (!input.indicators || !input.features || input.regime === "UNKNOWN") {
    dataQualityFlags.push("v2_features_or_regime_unavailable");
    blockAdd = true;
  }
  if (!input.bracketV2 || input.bracketV2.status !== "ready" || input.bracketV2.riskReward1 === null) {
    dataQualityFlags.push("structural_bracket_unavailable");
    blockAdd = true;
  }

  return { forcedAction, gatesTriggered, dataQualityFlags, blockAdd, convictionCap, eventWithinThreeSessions };
}
