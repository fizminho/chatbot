import { getTickSize, roundDownToTick, roundUpToTick } from "./ticks";

export interface TrailingState {
  ticker: string;
  quantity: number;
  averageCost: number;
  highestClose: number;
  highWatermarkDate: string;
  trailingStop: number | null;
  lastClose: number;
  lastCandleDate: string;
  atrMultiplier: number;
  updatedAt: string;
}

export interface TrailingUpdateInput {
  ticker: string;
  quantity: number;
  averageCost: number;
  close: number;
  atr14: number | null;
  technicalStop: number | null;
  asOf: string;
  updatedAt: string;
  previous: TrailingState | null;
  atrMultiplier?: number;
  /** Shares-after / shares-before. A 4-for-1 split is 4. */
  splitRatioSincePrevious?: number | null;
}

export interface TrailingUpdate {
  state: TrailingState | null;
  resetReason: "new_position" | "added_shares" | "cost_basis_changed" | "split_adjusted" | null;
  effectiveStop: number | null;
  candidateChandelier: number | null;
  previousStop: number | null;
  changed: boolean;
}

const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, Math.abs(a), Math.abs(b)) * 1e-8;

/**
 * Stateful long-only ATR chandelier. The watermark is based on daily closes,
 * not intraday highs. Existing stops only ratchet upward within the same
 * position lifecycle. A new/additional lot resets the watermark reference,
 * but never automatically lowers an already established stop.
 */
export function updateTrailingState(input: TrailingUpdateInput): TrailingUpdate {
  const multiplier = input.atrMultiplier ?? 2.5;
  if (!input.ticker || !validDate(input.asOf) || !Number.isFinite(input.quantity) || input.quantity < 0 ||
      !Number.isFinite(input.averageCost) || input.averageCost < 0 ||
      !Number.isFinite(input.close) || input.close <= 0 ||
      !Number.isFinite(multiplier) || multiplier <= 0 ||
      (input.atr14 !== null && (!Number.isFinite(input.atr14) || input.atr14 <= 0)) ||
      (input.technicalStop !== null && (!Number.isFinite(input.technicalStop) || input.technicalStop <= 0)) ||
      (input.splitRatioSincePrevious != null && (!Number.isFinite(input.splitRatioSincePrevious) || input.splitRatioSincePrevious <= 0))) {
    throw new Error("Invalid trailing-stop input.");
  }
  if (input.quantity === 0) return { state: null, resetReason: null, effectiveStop: null, candidateChandelier: null, previousStop: null, changed: input.previous !== null };

  const previous = input.previous;
  let resetReason: TrailingUpdate["resetReason"] = previous ? null : "new_position";
  let highestClose = input.close;
  let highWatermarkDate = input.asOf;
  let priorStop: number | null = null;
  if (previous && input.asOf < previous.lastCandleDate) {
    return { state: previous, resetReason: null, effectiveStop: previous.trailingStop, candidateChandelier: null, previousStop: previous.trailingStop, changed: false };
  }

  if (previous) {
    const splitRatio = input.splitRatioSincePrevious ?? 1;
    const splitAdjusted = splitRatio !== 1;
    const adjustedHigh = previous.highestClose / splitRatio;
    const adjustedStop = previous.trailingStop === null ? null : previous.trailingStop / splitRatio;
    const costChanged = !near(previous.averageCost / splitRatio, input.averageCost);
    const addedShares = input.quantity > previous.quantity * splitRatio + 1e-9;
    const newLifecycle = previous.quantity <= 0;
    if (newLifecycle) resetReason = "new_position";
    else if (addedShares) resetReason = "added_shares";
    else if (costChanged) resetReason = "cost_basis_changed";
    else if (splitAdjusted) resetReason = "split_adjusted";

    if (resetReason === "new_position" || resetReason === "added_shares" || resetReason === "cost_basis_changed") {
      highestClose = input.close;
      highWatermarkDate = input.asOf;
      priorStop = adjustedStop;
    } else {
      highestClose = Math.max(adjustedHigh, input.close);
      highWatermarkDate = input.close >= adjustedHigh ? input.asOf : previous.highWatermarkDate;
      priorStop = adjustedStop;
    }
  }

  const candidateChandelier = input.atr14 === null ? null : highestClose - multiplier * input.atr14;
  const candidates = [priorStop, candidateChandelier, input.technicalStop]
    .filter((value): value is number => value !== null && Number.isFinite(value) && value > 0);
  const effectiveStop = candidates.length ? Math.max(...candidates) : null;
  const state: TrailingState = {
    ticker: input.ticker,
    quantity: input.quantity,
    averageCost: input.averageCost,
    highestClose,
    highWatermarkDate,
    trailingStop: effectiveStop,
    lastClose: input.close,
    lastCandleDate: input.asOf,
    atrMultiplier: multiplier,
    updatedAt: input.updatedAt,
  };
  const changed = !previous || previous.quantity !== state.quantity ||
    previous.averageCost !== state.averageCost || previous.highestClose !== state.highestClose ||
    previous.highWatermarkDate !== state.highWatermarkDate || previous.trailingStop !== state.trailingStop ||
    previous.lastCandleDate !== state.lastCandleDate || previous.lastClose !== state.lastClose;
  return { state, resetReason, effectiveStop, candidateChandelier, previousStop: priorStop, changed };
}


export interface TrailingStopSourceInput {
  effectiveStop: number | null;
  technicalStop: number | null;
  chandelierCandidate: number | null;
  previousStop: number | null;
  analysisMode: string | null;
  barsAvailable: number | null;
  confidence: string | null;
}

/** Explain which independently calculated/persisted component set the effective stop. */
export function describeTrailingStopSource(input: TrailingStopSourceInput): string {
  if (input.effectiveStop === null || !Number.isFinite(input.effectiveStop)) return "Unavailable";
  const matches = (value: number | null) => value !== null && Number.isFinite(value) &&
    Math.abs(value - input.effectiveStop!) <= Math.max(1, Math.abs(input.effectiveStop!)) * 1e-8;
  const sources: string[] = [];
  if (matches(input.technicalStop)) sources.push("technical bracket");
  if (matches(input.chandelierCandidate)) sources.push("chandelier");
  if (matches(input.previousStop)) sources.push("previously ratcheted stop");
  const origin = sources.length > 1 ? "Combined: " + sources.join(" + ")
    : sources[0] ?? "Effective stop (source not independently identified)";
  if (input.analysisMode && input.analysisMode !== "standard") {
    return "Provisional " + origin + " (" + input.analysisMode.replaceAll("_", " ") +
      "; " + (input.barsAvailable ?? "unknown") + " bars; " + (input.confidence ?? "unknown") + " confidence)";
  }
  return origin.charAt(0).toUpperCase() + origin.slice(1);
}


export type TrailingStageV2 = "pre_1r" | "after_1r" | "after_tp1" | "breakeven_protected";

export interface TrailingStateV2 {
  ticker: string;
  quantity: number;
  averageCost: number;
  initialEntryPrice: number;
  initialRiskPerShare: number;
  highestHigh: number;
  highWatermarkDate: string;
  trailingStop: number | null;
  candidateChandelier: number | null;
  lotEntryPrice: number | null;
  lotProtectiveStop: number | null;
  lotProtectiveStopBasis: "latest_buy" | "average_cost_fallback" | null;
  lastClose: number;
  lastHigh: number;
  lastCandleDate: string;
  atrMultiplier: number;
  stage: TrailingStageV2;
  updatedAt: string;
}

export interface TrailingUpdateV2Input {
  ticker: string;
  quantity: number;
  averageCost: number;
  close: number;
  high: number;
  atr14: number | null;
  initialStop: number | null;
  technicalStop: number | null;
  latestBuyPrice?: number | null;
  tp1Filled: boolean;
  barsHeld?: number | null;
  researchComposite?: number | null;
  currency: "USD" | "MYR";
  assetType: "equity" | "etf";
  exchange?: "BURSA" | "US_NMS" | "US_OTC" | "UNKNOWN";
  asOf: string;
  updatedAt: string;
  previous: TrailingStateV2 | null;
  splitRatioSincePrevious?: number | null;
}

export interface TrailingUpdateV2 {
  state: TrailingStateV2 | null;
  resetReason: "new_position" | "added_shares" | "split_adjusted" | null;
  effectiveStop: number | null;
  candidateChandelier: number | null;
  previousStop: number | null;
  oneRReached: boolean;
  onePointFiveRReached: boolean;
  breakevenFloor: number | null;
  stalledPosition: boolean;
  changed: boolean;
}

/**
 * High-watermark v2 chandelier. Added shares create a separate lot-protective
 * stop but never reset the global high watermark or loosen the global stop.
 */
export function updateTrailingStateV2(input: TrailingUpdateV2Input): TrailingUpdateV2 {
  if (!input.ticker || !validDate(input.asOf) || !Number.isFinite(input.quantity) || input.quantity < 0 ||
      !Number.isFinite(input.averageCost) || input.averageCost < 0 ||
      !Number.isFinite(input.close) || input.close <= 0 ||
      !Number.isFinite(input.high) || input.high < input.close ||
      (input.atr14 !== null && (!Number.isFinite(input.atr14) || input.atr14 <= 0)) ||
      (input.initialStop !== null && (!Number.isFinite(input.initialStop) || input.initialStop <= 0)) ||
      (input.technicalStop !== null && (!Number.isFinite(input.technicalStop) || input.technicalStop <= 0)) ||
      (input.latestBuyPrice != null && (!Number.isFinite(input.latestBuyPrice) || input.latestBuyPrice <= 0)) ||
      (input.splitRatioSincePrevious != null && (!Number.isFinite(input.splitRatioSincePrevious) || input.splitRatioSincePrevious <= 0)) ||
      (input.barsHeld != null && (!Number.isInteger(input.barsHeld) || input.barsHeld < 0)) ||
      (input.researchComposite != null && !Number.isFinite(input.researchComposite))) {
    throw new Error("Invalid v2 trailing-stop input.");
  }
  if (input.quantity === 0) {
    return { state: null, resetReason: null, effectiveStop: null, candidateChandelier: null,
      previousStop: null, oneRReached: false, onePointFiveRReached: false,
      breakevenFloor: null, stalledPosition: false, changed: input.previous !== null };
  }
  const previous = input.previous;
  if (previous && input.asOf < previous.lastCandleDate) {
    const initialRisk = previous.initialRiskPerShare;
    const oneRReached = previous.highestHigh >= previous.initialEntryPrice + initialRisk;
    const onePointFiveRReached = previous.highestHigh >= previous.initialEntryPrice + 1.5 * initialRisk;
    return { state: previous, resetReason: null, effectiveStop: previous.trailingStop,
      candidateChandelier: previous.candidateChandelier, previousStop: previous.trailingStop,
      oneRReached, onePointFiveRReached, breakevenFloor: null, stalledPosition: false, changed: false };
  }

  const splitRatio = input.splitRatioSincePrevious ?? 1;
  const splitAdjusted = previous !== null && splitRatio !== 1;
  const adjustedHigh = previous ? previous.highestHigh / splitRatio : input.high;
  const adjustedStop = previous?.trailingStop == null ? null : previous.trailingStop / splitRatio;
  const adjustedInitialEntry = previous ? previous.initialEntryPrice / splitRatio : input.averageCost;
  const adjustedInitialRisk = previous ? previous.initialRiskPerShare / splitRatio : null;
  const adjustedLotEntry = previous?.lotEntryPrice == null ? null : previous.lotEntryPrice / splitRatio;
  const addedShares = previous !== null && input.quantity > previous.quantity * splitRatio + 1e-9;
  const resetReason: TrailingUpdateV2["resetReason"] = previous === null ? "new_position"
    : addedShares ? "added_shares" : splitAdjusted ? "split_adjusted" : null;

  const highestHigh = previous ? Math.max(adjustedHigh, input.high) : input.high;
  const highWatermarkDate = !previous || input.high >= adjustedHigh ? input.asOf : previous.highWatermarkDate;
  const initialEntryPrice = previous ? adjustedInitialEntry : input.averageCost;
  const initialRiskPerShare = adjustedInitialRisk !== null && adjustedInitialRisk > 0 ? adjustedInitialRisk
    : input.initialStop !== null && input.averageCost > input.initialStop
      ? input.averageCost - input.initialStop
      : (input.atr14 ?? 0) * 2.5;
  const oneRReached = initialRiskPerShare > 0 && highestHigh >= initialEntryPrice + initialRiskPerShare;
  const onePointFiveRReached = initialRiskPerShare > 0 && highestHigh >= initialEntryPrice + 1.5 * initialRiskPerShare;
  const multiplier = input.tp1Filled ? 2 : oneRReached ? 2.5 : 3;
  const candidateChandelier = input.atr14 === null ? null : highestHigh - multiplier * input.atr14;
  const breakevenTick = getTickSize({ currency: input.currency, exchange: input.exchange, price: input.averageCost, assetType: input.assetType }).tickSize;
  const breakevenFloor = input.tp1Filled && onePointFiveRReached && breakevenTick !== null
    ? roundUpToTick(input.averageCost, breakevenTick) : null;
  const candidates = [adjustedStop, candidateChandelier, input.technicalStop, breakevenFloor]
    .filter((value): value is number => value !== null && Number.isFinite(value) && value > 0);
  let effectiveStop = candidates.length ? Math.max(...candidates) : null;
  if (effectiveStop !== null) {
    const effectiveTick = getTickSize({ currency: input.currency, exchange: input.exchange, price: effectiveStop, assetType: input.assetType }).tickSize;
    if (effectiveTick !== null) {
      const rounded = breakevenFloor !== null && effectiveStop === breakevenFloor
        ? roundUpToTick(effectiveStop, effectiveTick)
        : roundDownToTick(effectiveStop, effectiveTick);
      effectiveStop = Math.max(adjustedStop ?? 0, rounded);
    }
  }

  let lotEntryPrice = adjustedLotEntry ?? input.latestBuyPrice ?? input.averageCost;
  let lotProtectiveStop = previous?.lotProtectiveStop == null ? null : previous.lotProtectiveStop / splitRatio;
  let lotProtectiveStopBasis = previous?.lotProtectiveStopBasis ?? null;
  if (!previous || addedShares) {
    lotEntryPrice = input.latestBuyPrice ?? input.averageCost;
    lotProtectiveStopBasis = input.latestBuyPrice == null ? "average_cost_fallback" : "latest_buy";
    lotProtectiveStop = null;
  }
  if (input.atr14 !== null) {
    const lotCandidate = lotEntryPrice - multiplier * input.atr14;
    lotProtectiveStop = previous && !addedShares && lotProtectiveStop !== null
      ? Math.max(lotProtectiveStop, lotCandidate) : lotCandidate;
    const lotTick = getTickSize({ currency: input.currency, exchange: input.exchange, price: lotProtectiveStop, assetType: input.assetType }).tickSize;
    lotProtectiveStop = lotTick !== null ? roundDownToTick(lotProtectiveStop, lotTick) : null;
  }

  const stalledPosition = input.barsHeld !== null && input.barsHeld !== undefined && input.barsHeld >= 30 &&
    input.atr14 !== null && Math.abs((input.close - input.averageCost) / input.atr14) < 0.5 &&
    input.researchComposite !== null && input.researchComposite !== undefined && input.researchComposite <= 0;
  const stage: TrailingStageV2 = input.tp1Filled && onePointFiveRReached ? "breakeven_protected"
    : input.tp1Filled ? "after_tp1" : oneRReached ? "after_1r" : "pre_1r";
  const state: TrailingStateV2 = {
    ticker: input.ticker, quantity: input.quantity, averageCost: input.averageCost,
    initialEntryPrice, initialRiskPerShare, highestHigh, highWatermarkDate,
    trailingStop: effectiveStop, candidateChandelier, lotEntryPrice, lotProtectiveStop,
    lotProtectiveStopBasis, lastClose: input.close, lastHigh: input.high,
    lastCandleDate: input.asOf, atrMultiplier: multiplier, stage, updatedAt: input.updatedAt,
  };
  const changed = !previous || previous.quantity !== state.quantity ||
    previous.averageCost !== state.averageCost || previous.initialEntryPrice !== state.initialEntryPrice ||
    previous.initialRiskPerShare !== state.initialRiskPerShare || previous.highestHigh !== state.highestHigh ||
    previous.highWatermarkDate !== state.highWatermarkDate || previous.trailingStop !== state.trailingStop ||
    previous.lastCandleDate !== state.lastCandleDate || previous.lastClose !== state.lastClose ||
    previous.lastHigh !== state.lastHigh || previous.stage !== state.stage ||
    previous.atrMultiplier !== state.atrMultiplier || previous.candidateChandelier !== state.candidateChandelier ||
    previous.lotEntryPrice !== state.lotEntryPrice || previous.lotProtectiveStop !== state.lotProtectiveStop ||
    previous.lotProtectiveStopBasis !== state.lotProtectiveStopBasis;
  return { state, resetReason, effectiveStop, candidateChandelier, previousStop: adjustedStop,
    oneRReached, onePointFiveRReached, breakevenFloor, stalledPosition, changed };
}
