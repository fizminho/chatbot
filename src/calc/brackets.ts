import type { Currency, VolClass } from "../commands";

export type BracketStatus = "ready" | "weak_reward_risk" | "stop_breached" | "no_valid_bracket" | "cash_equivalent" | "insufficient_data";

export interface BracketInput {
  assetType: "equity" | "etf" | "mmf";
  currency: Currency;
  last: number | null;
  averageCost: number;
  volatilityClass: VolClass;
  atr14: number | null;
  swingLow20: number | null;
  bollingerUpper20: number | null;
  sma30: number | null;
  high52Week: number | null;
  maxLossPct?: number;
  minimumRewardRisk?: number;
  profitLockRatio?: number;
  adaptive?: {
    mode: "standard" | "limited_history" | "ipo_early_stage";
    maturityStage: "ipo_discovery" | "early_technical" | "developing" | "mature";
    confidence: "standard" | "moderate" | "low" | "very_low";
    barsAvailable: number;
    anchoredVwap: number | null;
    listingDayHigh: number | null;
    listingDayLow: number | null;
    atr: number | null;
    atrPeriod: number | null;
    swingLow: number | null;
    swingHigh: number | null;
    swingPeriod: number | null;
  };
}

export interface BracketResult {
  /** Identifies whether the effective levels came from the structural model or provisional legacy model. */
  levelSource?: "structural" | "provisional";
  status: BracketStatus;
  stopLoss: number | null;
  takeProfit1: number | null;
  takeProfit2: number | null;
  riskReward1: number | null;
  riskReward2: number | null;
  support: number | null;
  resistance: number | null;
  stopPctFromLast: number | null;
  takeProfit1PctFromLast: number | null;
  takeProfit2PctFromLast: number | null;
  stopPctFromAverageCost: number | null;
  profitLockLevel: number | null;
  profitLockGainPerShare: number | null;
  profitLockPctFromLast: number | null;
  takeProfit1PctFromAverageCost: number | null;
  takeProfit2PctFromAverageCost: number | null;
  note: string;
  analysisMode: "standard" | "limited_history" | "ipo_early_stage";
  maturityStage: "ipo_discovery" | "early_technical" | "developing" | "mature";
  confidence: "standard" | "moderate" | "low" | "very_low";
  anchoredVwap: number | null;
  listingDayHigh: number | null;
  listingDayLow: number | null;
  barsAvailable: number;
  atrPeriod: number | null;
  swingPeriod: number | null;
  targetMethod: "technical_resistance" | "risk_multiple" | "structure" | "measured_move" | "volatility_projection" | "no_clean_target";
  takeProfit1Method: "technical_resistance" | "risk_multiple" | "structure" | "measured_move" | "volatility_projection" | "no_clean_target";
  takeProfit1Reference: number | null;
  takeProfit2Method: "risk_multiple" | "risk_multiple_capped_by_52_week_high" | "structure" | "measured_move" | "volatility_projection" | "no_clean_target";
  takeProfit2Reference: number | null;
}

const empty = (status: BracketStatus, note: string): BracketResult => ({
  levelSource: "provisional",
  status, stopLoss: null, takeProfit1: null, takeProfit2: null,
  riskReward1: null, riskReward2: null, support: null, resistance: null,
  stopPctFromLast: null, takeProfit1PctFromLast: null, takeProfit2PctFromLast: null,
  stopPctFromAverageCost: null, takeProfit1PctFromAverageCost: null, takeProfit2PctFromAverageCost: null,
  profitLockLevel: null, profitLockGainPerShare: null, profitLockPctFromLast: null,
  note,
  analysisMode: "standard", maturityStage: "developing", confidence: "standard", barsAvailable: 0,
  anchoredVwap: null, listingDayHigh: null, listingDayLow: null,
  atrPeriod: null, swingPeriod: null, targetMethod: "risk_multiple",
  takeProfit1Method: "risk_multiple", takeProfit1Reference: null,
  takeProfit2Method: "risk_multiple", takeProfit2Reference: null,
});

function roundDown(value: number, tick: number): number {
  return Math.floor((value + 1e-10) / tick) * tick;
}
function roundUp(value: number, tick: number): number {
  return Math.ceil((value - 1e-10) / tick) * tick;
}
function pct(level: number, base: number): number | null {
  return base > 0 ? ((level - base) / base) * 100 : null;
}

/** Deterministic educational levels. This function never fetches or estimates prices. */
export function calculateBracket(input: BracketInput): BracketResult {
  if (input.assetType === "mmf") return empty("cash_equivalent", "Money-market funds are treated as cash equivalents; no trading bracket is generated.");
  const maxLossPct = input.maxLossPct ?? 20;
  const minimumRewardRisk = input.minimumRewardRisk ?? 1.5;
  const profitLockRatio = input.profitLockRatio ?? 0.5;
  if (!Number.isFinite(maxLossPct) || maxLossPct <= 0 || maxLossPct > 100 ||
      !Number.isFinite(minimumRewardRisk) || minimumRewardRisk <= 0 ||
      !Number.isFinite(profitLockRatio) || profitLockRatio <= 0 || profitLockRatio >= 1) {
    throw new Error("Bracket settings must be positive, max loss cannot exceed 100%, and profit lock ratio must be between 0 and 1.");
  }
  const { last, averageCost } = input;
  const adaptive = input.adaptive;
  const analysisMode = adaptive?.mode ?? "standard";
  const confidence = adaptive?.confidence ?? "standard";
  const barsAvailable = adaptive?.barsAvailable ?? 20;
  const atr = adaptive ? adaptive.atr : input.atr14;
  const swingLow = adaptive ? adaptive.swingLow : input.swingLow20;
  const atrPeriod = adaptive ? adaptive.atrPeriod : 14;
  const swingPeriod = adaptive ? adaptive.swingPeriod : 20;
  if (last === null || atr === null || swingLow === null ||
      ![last, averageCost, atr, swingLow].every(Number.isFinite) ||
      last <= 0 || averageCost <= 0 || atr <= 0 || swingLow <= 0) {
    const result = empty("insufficient_data", analysisMode === "ipo_early_stage"
      ? "IPO early stage: fewer than five valid daily bars. Provisional management levels are withheld until a usable range develops."
      : "A valid daily close, average cost and sufficient ATR/swing history are required.");
    return { ...result, analysisMode, maturityStage: adaptive?.maturityStage ?? "ipo_discovery", confidence, barsAvailable,
      anchoredVwap: adaptive?.anchoredVwap ?? null, listingDayHigh: adaptive?.listingDayHigh ?? null,
      listingDayLow: adaptive?.listingDayLow ?? null, atrPeriod, swingPeriod };
  }

  const multiplier = input.volatilityClass === "low" ? 2 : input.volatilityClass === "high" ? 3 : 2.5;
  const volatilityStop = last - multiplier * atr;
  const technicalStop = swingLow - 0.25 * atr;
  const lossCap = last * (1 - maxLossPct / 100);
  const rawStop = Math.max(Math.min(volatilityStop, technicalStop), lossCap);
  const tick = input.currency === "MYR" && last < 1 ? 0.001 : 0.01;
  const stop = roundDown(rawStop, tick);
  if (stop <= 0 || stop >= last) {
    const result = empty("no_valid_bracket", "The available stop inputs do not produce a valid stop below the latest close.");
    return { ...result, analysisMode, maturityStage: adaptive?.maturityStage ?? "developing", confidence, barsAvailable,
      anchoredVwap: adaptive?.anchoredVwap ?? null, listingDayHigh: adaptive?.listingDayHigh ?? null,
      listingDayLow: adaptive?.listingDayLow ?? null, atrPeriod, swingPeriod };
  }

  const risk = last - stop;
  const resistanceLevels = [input.bollingerUpper20, input.sma30, input.high52Week]
    .filter((value): value is number => value !== null && value !== undefined && Number.isFinite(value) && value > last)
    .sort((a, b) => a - b);
  const resistance = resistanceLevels[0] ?? (adaptive && adaptive.swingHigh !== null && adaptive.swingHigh > last ? adaptive.swingHigh : null);
  const riskMultipleTp1 = last + minimumRewardRisk * risk;
  const tp1UsesResistance = resistance !== null && resistance < riskMultipleTp1;
  const rawTp1 = Math.min(riskMultipleTp1, resistance ?? Number.POSITIVE_INFINITY);
  const tp1 = roundUp(rawTp1, tick);
  const rawTp2Target = last + 2.5 * risk;
  const tp2CappedBy52Week = input.high52Week !== null && input.high52Week !== undefined &&
    Number.isFinite(input.high52Week) && input.high52Week > tp1 && input.high52Week < rawTp2Target;
  const rawTp2 = tp2CappedBy52Week ? input.high52Week! : rawTp2Target;
  const tp2 = roundUp(rawTp2, tick);
  if (tp1 <= last || tp2 <= tp1) {
    const result = empty("no_valid_bracket", "The available resistance levels do not produce valid upside targets.");
    return { ...result, analysisMode, maturityStage: adaptive?.maturityStage ?? "developing", confidence, barsAvailable,
      anchoredVwap: adaptive?.anchoredVwap ?? null, listingDayHigh: adaptive?.listingDayHigh ?? null,
      listingDayLow: adaptive?.listingDayLow ?? null, atrPeriod, swingPeriod };
  }

  const rr1 = (tp1 - last) / risk;
  const rawProfitLock = last > averageCost ? averageCost + (last - averageCost) * profitLockRatio : null;
  const profitLockLevel = rawProfitLock === null ? null : roundDown(rawProfitLock, tick);
  const profitLockGainPerShare = profitLockLevel !== null && profitLockLevel > averageCost
    ? profitLockLevel - averageCost : null;
  const rr2 = (tp2 - last) / risk;
  const status: BracketStatus = rr1 < 1 ? "weak_reward_risk" : "ready";
  return {
    levelSource: "provisional",
    status,
    stopLoss: stop,
    takeProfit1: tp1,
    takeProfit2: tp2,
    riskReward1: rr1,
    riskReward2: rr2,
    support: swingLow,
    resistance,
    stopPctFromLast: pct(stop, last),
    takeProfit1PctFromLast: pct(tp1, last),
    takeProfit2PctFromLast: pct(tp2, last),
    stopPctFromAverageCost: pct(stop, averageCost),
    profitLockLevel: profitLockGainPerShare === null ? null : profitLockLevel,
    profitLockGainPerShare,
    profitLockPctFromLast: profitLockGainPerShare === null ? null : pct(profitLockLevel!, last),
    takeProfit1PctFromAverageCost: pct(tp1, averageCost),
    takeProfit2PctFromAverageCost: pct(tp2, averageCost),
    note: status === "weak_reward_risk"
      ? "TP1 is less than 1R above the latest close because nearby resistance limits the reward."
      : "The gain-lock floor is an advisory reference for the configured share of current unrealised gain relative to average cost. It recalculates from the latest close and is not enforced by the effective trailing stop or broker. Levels are educational references, not order instructions.",
    analysisMode, maturityStage: adaptive?.maturityStage ?? (barsAvailable >= 60 ? "mature" : "developing"),
    confidence, barsAvailable, anchoredVwap: adaptive?.anchoredVwap ?? null,
    listingDayHigh: adaptive?.listingDayHigh ?? null, listingDayLow: adaptive?.listingDayLow ?? null,
    atrPeriod, swingPeriod,
    targetMethod: tp1UsesResistance ? "technical_resistance" : "risk_multiple",
    takeProfit1Method: tp1UsesResistance ? "technical_resistance" : "risk_multiple",
    takeProfit1Reference: tp1UsesResistance ? resistance : null,
    takeProfit2Method: tp2CappedBy52Week ? "risk_multiple_capped_by_52_week_high" : "risk_multiple",
    takeProfit2Reference: tp2CappedBy52Week ? input.high52Week! : null,
  };
}
