export type ManagementStatus =
  | "insufficient_data"
  | "cash_equivalent"
  | "stop_breached"
  | "stop_watch"
  | "tp1_reached"
  | "tp2_reached"
  | "protect_gains"
  | "review_risk"
  | "monitor"
  | "limited_history"
  | "ipo_early_stage";

export interface ManagementInput {
  assetType: "equity" | "etf" | "mmf";
  quantity: number;
  averageCost: number;
  last: number | null;
  atr14: number | null;
  stopLoss: number | null;
  takeProfit1: number | null;
  takeProfit2: number | null;
  stopAboveCost: boolean;
  bracketStatus: "ready" | "weak_reward_risk" | "stop_breached" | "no_valid_bracket" | "cash_equivalent" | "insufficient_data";
  signal: "Positive" | "Neutral" | "Negative" | null;
  rsi14: number | null;
  analysisMode?: "standard" | "limited_history" | "ipo_early_stage";
  confidence?: "standard" | "moderate" | "low" | "very_low";
  barsAvailable?: number;
  atrPeriod?: number | null;
  rsiPeriod?: number | null;
  swingPeriod?: number | null;
  anchoredVwap?: number | null;
  aboveVwapSessions?: number | null;
  higherSwingLow?: boolean | null;
}

export interface ManagementAdvice {
  status: ManagementStatus;
  title: string;
  action: string;
  reasons: string[];
  flags: string[];
  stopDistanceAtr: number | null;
  actionLabel: "Hold" | "Wait" | "Add Candidate" | "Reduce Risk" | "Exit Review";
  recoveryStatus: "confirmed" | "building" | "weak" | "unavailable" | "not_applicable";
  recoverySignals: string[];
}

/**
 * Read-only position management rules. Never creates orders or changes holdings.
 * Price comparisons use the latest available daily close, not an intraday quote.
 */
export function advisePosition(input: ManagementInput): ManagementAdvice {
  const recoveryChecks = [
    { label: "Latest close above anchored VWAP", passed: input.last !== null && input.anchoredVwap != null && input.last > input.anchoredVwap },
    { label: "At least 3 consecutive closes above anchored VWAP", passed: input.aboveVwapSessions !== null && input.aboveVwapSessions !== undefined && input.aboveVwapSessions >= 3 },
    { label: "Adaptive RSI at or above 50", passed: input.rsi14 !== null && input.rsi14 >= 50 },
    { label: "Higher recent 5-session swing low", passed: input.higherSwingLow === true },
  ];
  const mode = input.analysisMode ?? "standard";
  const recoveryAvailable = input.anchoredVwap != null && input.aboveVwapSessions != null;
  const recoveryCount = recoveryChecks.filter(check => check.passed).length;
  const recoveryStatus = mode === "standard" || input.assetType === "mmf" ? "not_applicable"
    : !recoveryAvailable ? "unavailable"
    : recoveryCount === recoveryChecks.length ? "confirmed"
    : recoveryCount >= 2 ? "building" : "weak";
  const actionFor = (status: ManagementStatus): ManagementAdvice["actionLabel"] => {
    if (status === "stop_breached") return "Exit Review";
    if (status === "stop_watch") return "Reduce Risk";
    if (status === "review_risk") return "Exit Review";
    if (status === "monitor" || status === "protect_gains" || status === "tp1_reached" || status === "tp2_reached" || status === "cash_equivalent") return "Hold";
    if (status === "limited_history" || status === "ipo_early_stage" || status === "insufficient_data") return "Wait";
    return "Wait";
  };
  const empty = (status: ManagementStatus, title: string, action: string, reasons: string[] = [], flags: string[] = [], stopDistanceAtr: number | null = null): ManagementAdvice =>
    ({ status, title, action, reasons, flags, stopDistanceAtr, actionLabel: actionFor(status), recoveryStatus,
      recoverySignals: recoveryChecks.filter(check => check.passed).map(check => check.label) });

  if (input.assetType === "mmf") {
    return empty("cash_equivalent", "Cash equivalent", "No trading bracket or equity-style profit-taking plan is generated for this money-market fund.");
  }
  const analysisMode = input.analysisMode ?? "standard";
  const barsAvailable = input.barsAvailable ?? 20;
  if (!Number.isFinite(input.quantity) || input.quantity <= 0 ||
      !Number.isFinite(input.averageCost) || input.averageCost <= 0 ||
      input.last === null || !Number.isFinite(input.last) || input.last <= 0) {
    return empty("insufficient_data", "Insufficient position data", "A valid open quantity, average cost and dated daily close are required before position management can be assessed.");
  }
  if (analysisMode === "ipo_early_stage" || barsAvailable < 5) {
    return empty("ipo_early_stage", "IPO early stage", "There are fewer than five valid daily bars. Track the listing range and liquidity; do not manufacture ATR, support, resistance or a stop/target bracket yet.", [], ["Very low confidence: initial price discovery can be unusually volatile."]);
  }
  if (analysisMode === "limited_history" && (input.atr14 === null || input.stopLoss === null || input.takeProfit1 === null || input.takeProfit2 === null)) {
    return empty(
      "review_risk",
      "Elevated short-history risk",
      "The short trading record cannot produce a complete, validated bracket. Treat downside as unresolved, review the position exposure and original thesis, and do not interpret missing stop or volatility evidence as safety.",
      ["The risk distance cannot be calculated reliably because the automatic stop/target assessment is incomplete."],
      ["Elevated unresolved risk: limited history with missing ATR, stop or target evidence. Automatic sizing and stop coverage must remain unavailable."],
    );
  }
  if (input.atr14 === null || !Number.isFinite(input.atr14) || input.atr14 <= 0 ||
      input.stopLoss === null || (input.bracketStatus !== "weak_reward_risk" && input.bracketStatus !== "stop_breached" && (input.takeProfit1 === null || input.takeProfit2 === null))) {
    return empty("insufficient_data", "Insufficient data", "No position-management view is available until a valid ATR and protective stop are available.");
  }

  const flags: string[] = [];
  const atrPctOfPrice = input.last > 0 ? (input.atr14 / input.last) * 100 : null;
  // Reconcile any persisted bracket warning against the same latest-close and
  // effective-stop inputs used by the live position review. A stale base-bracket
  // status must not override a valid tighter effective stop.
  const stopRisk = input.last - input.stopLoss;
  const tp1RemainingReward = input.takeProfit1 !== null ? input.takeProfit1 - input.last : null;
  const tp1RewardRisk = stopRisk > 0 && tp1RemainingReward !== null && tp1RemainingReward > 0
    ? tp1RemainingReward / stopRisk
    : null;
  const weakRewardRisk = input.bracketStatus === "weak_reward_risk" &&
    (tp1RewardRisk === null || tp1RewardRisk < 1);
  const bracketStatusMismatch = input.bracketStatus === "weak_reward_risk" &&
    tp1RewardRisk !== null && tp1RewardRisk >= 1;
  if (analysisMode === "limited_history") {
    flags.push("Elevated-risk classification: limited history is not evidence of low volatility or low downside risk. Treat this position as provisional and size conservatively.");
    flags.push("Limited-history mode: " + barsAvailable + " daily bars. Confidence is " + (input.confidence ?? "low") + "; provisional levels use ATR(" + (input.atrPeriod ?? "N/A") + ") and " + (input.swingPeriod ?? "N/A") + "-bar swing data, not the standard 20-bar setup.");
    if (atrPctOfPrice !== null && atrPctOfPrice >= 10) flags.push("Very high measured volatility: ATR is " + atrPctOfPrice.toFixed(1) + "% of the latest close. Ordinary daily movement can be large relative to the share price.");
    flags.push(recoveryStatus === "confirmed" ? "Recovery confirmation: all four VWAP, persistence, RSI and higher-low checks are met. This is not a buy guarantee; wait for mature history and assess portfolio fit."
      : recoveryStatus === "building" ? "Recovery is building: " + recoveryCount + " of 4 confirmation checks are met. Continue waiting; do not treat this as a buy signal."
      : recoveryStatus === "unavailable" ? "Recovery confirmation is unavailable because anchored VWAP or volume history is missing."
      : "Recovery confirmation is weak: fewer than two checks are currently met.");
  }
  if (weakRewardRisk) {
    flags.push(tp1RewardRisk === null
      ? "The remaining TP1 reward/risk cannot be validated against the effective stop and latest close."
      : "TP1 offers " + tp1RewardRisk.toFixed(2) + "R from the latest close against the effective stop, below the 1.0R minimum.");
  } else if (bracketStatusMismatch) {
    flags.push("The supplied bracket status flags weak reward/risk, but TP1 provides " + tp1RewardRisk!.toFixed(2) + "R against the effective stop; the effective-stop calculation takes precedence.");
  }
  // The legacy rule-count signal only informs provisional (short-history) reviews; mature positions are judged by the decision engine.
  if (input.signal === "Negative" && analysisMode !== "standard") flags.push("The provisional technical rule-count signal is Negative; review the position thesis and risk rather than relying on targets alone.");
  if (input.rsi14 !== null && input.rsi14 >= 70) flags.push("RSI(" + (input.rsiPeriod ?? 14) + ") is at or above 70, indicating an overbought reading, not a sell signal by itself.");

  const stopDistanceAtr = (input.last - input.stopLoss) / input.atr14;
  if (input.last <= input.stopLoss) {
    return empty("stop_breached", "Reference stop reached or breached", "The latest daily close is at or below the calculated stop. Review your pre-defined risk plan promptly; this is not an automatic sell instruction.", ["The stop level is a reference and cannot guarantee an execution price, especially after a gap."], flags, stopDistanceAtr);
  }
  if (input.takeProfit1 === null || input.takeProfit2 === null) {
    return empty("review_risk", "No clean structural target", "The V2 structural analysis did not find a clean upside target at the minimum reward/risk distance. Keep the protective stop visible, but do not treat a legacy target as the active V2 objective or add risk on the basis of an unavailable target ladder.", ["Target levels are withheld rather than fabricated from a fixed risk multiple."], flags, stopDistanceAtr);
  }
  if (input.last >= input.takeProfit2) {
    return empty("tp2_reached", "TP2 reached", "The latest daily close has reached or exceeded TP2. Review whether to realise more gains or continue holding a smaller remainder, and reassess the stop against the updated chart.", ["Targets are reference levels, not guaranteed fills."], flags, stopDistanceAtr);
  }
  if (input.last >= input.takeProfit1) {
    return empty("tp1_reached", "TP1 reached", "Consider taking partial profit here. Decide how many shares remain for TP2 and define the stop for that remainder before continuing.", ["No default trim percentage is imposed; position size, fees and your risk budget matter."], flags, stopDistanceAtr);
  }
  if (stopDistanceAtr <= 0.5) {
    return empty("stop_watch", "Close to reference stop", "The latest close is within half an ATR of the stop. Review whether the original position thesis still holds and avoid widening the stop merely to postpone a loss.", ["Daily-close data can lag intraday movement."], flags, stopDistanceAtr);
  }
  if (input.stopAboveCost) {
    return empty("protect_gains", "Protect existing gains", "The calculated technical stop is above average cost. Keep the profit-protection level visible, and review it as new daily candles arrive. Avoid widening the stop without a fresh risk assessment.", ["The stop is not guaranteed; gaps, slippage and fees can reduce realised proceeds."], flags, stopDistanceAtr);
  }
  if (analysisMode === "limited_history" && (input.signal === "Negative" || (atrPctOfPrice !== null && atrPctOfPrice >= 10))) {
    return empty("review_risk", "Elevated short-history risk", "The short trading record is accompanied by a negative technical signal or very high measured volatility. Review the original thesis and position exposure; do not interpret limited history as a neutral or low-risk status.", ["Provisional indicators cannot establish mature support/resistance. The position deserves an explicit risk review rather than an automatic wait label."], flags, stopDistanceAtr);
  }
  if (weakRewardRisk) {
    return empty("review_risk", "Review reward versus risk", tp1RewardRisk === null ? "The remaining TP1 reward/risk cannot be validated against the effective stop and latest close. Avoid adding solely because the position is already held; reassess the remaining upside against downside exposure." : "TP1 offers " + tp1RewardRisk.toFixed(2) + "R from the latest close against the effective stop, below the 1.0R minimum. Avoid adding solely because the position is already held; reassess whether the remaining upside justifies the downside exposure.", [], flags, stopDistanceAtr);
  }
  if (analysisMode === "limited_history") return empty("limited_history", "Limited trading history", "Use the provisional stop and risk-multiple targets as review levels only. Avoid adding solely on the basis of this short chart; confidence should improve as more sessions accumulate.", ["Targets without confirmed resistance are calculated from risk multiples, not historical supply zones."], flags, stopDistanceAtr);
  return empty("monitor", "Monitor position", "No target or stop threshold has been reached. Keep the current plan under review and reassess after new daily price data; do not treat the indicator signal as a standalone trade instruction.", [], flags, stopDistanceAtr);
}
