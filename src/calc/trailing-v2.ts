import type { TrailingState } from "./trailing";
import { getPriceTick, roundDownToTick, roundUpToTick, type TickMarket } from "./ticks";

export interface TrailingStateV2 extends TrailingState {
  highestHigh: number;
  highWatermarkHighDate: string;
  highestCloseV2: number;
  highWatermarkCloseDate: string;
  watermarkMode: "close" | "high";
  initialRiskPerShare: number | null;
}

export interface TrailingUpdateV2Input {
  ticker: string;
  quantity: number;
  averageCost: number;
  close: number;
  high: number;
  atr14: number | null;
  technicalStop: number | null;
  asOf: string;
  updatedAt: string;
  previous: TrailingStateV2 | null;
  historicalHighestHigh?: number | null;
  historicalHighestHighDate?: string | null;
  historicalHighestClose?: number | null;
  historicalHighestCloseDate?: string | null;
  watermark?: "close" | "high";
  initialRiskPerShare: number | null;
  tp1Filled: boolean;
  newLotEntryPrice?: number | null;
  barsHeld?: number | null;
  decisionScore?: number | null;
  regularMarketPrice?: number | null;
  regularMarketTime?: number | null;
  nowEpochMs?: number | null;
  splitRatioSincePrevious?: number | null;
  currency?: "USD" | "MYR";
  assetType?: "equity" | "etf";
  market?: TickMarket;
}

export interface TrailingUpdateV2 {
  state: TrailingStateV2 | null;
  highestHigh: number | null;
  watermarkValue: number | null;
  watermarkMode: "close" | "high" | null;
  candidateChandelier: number | null;
  effectiveStop: number | null;
  previousStop: number | null;
  atrMultiplier: number | null;
  lotProtectiveStop: number | null;
  timeStopAdvisory: boolean;
  intradayStopBreachPossible: boolean;
  resetReason: "new_position" | "added_shares" | "cost_basis_changed" | "split_adjusted" | null;
  changed: boolean;
}

const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, Math.abs(a), Math.abs(b)) * 1e-8;

function stageMultiplier(watermarkValue: number, averageCost: number, initialRisk: number | null, tp1Filled: boolean): number {
  if (tp1Filled) return 2;
  if (initialRisk !== null && Number.isFinite(initialRisk) && initialRisk > 0 &&
      (watermarkValue - averageCost) / initialRisk >= 1) return 2.5;
  return 3;
}

/** High-watermark Chandelier. Added lots retain the global watermark and receive a separate informational stop. */
export function updateTrailingStateV2(input: TrailingUpdateV2Input): TrailingUpdateV2 {
  const splitRatio = input.splitRatioSincePrevious ?? 1;
  if (!input.ticker || !validDate(input.asOf) || !Number.isFinite(input.quantity) || input.quantity < 0 ||
      !Number.isFinite(input.averageCost) || input.averageCost < 0 ||
      !Number.isFinite(input.close) || input.close <= 0 || !Number.isFinite(input.high) || input.high <= 0 || !Number.isFinite(splitRatio) || splitRatio <= 0 ||
      (input.atr14 !== null && (!Number.isFinite(input.atr14) || input.atr14 <= 0)) ||
      (input.technicalStop !== null && (!Number.isFinite(input.technicalStop) || input.technicalStop <= 0)) ||
      (input.initialRiskPerShare !== null && (!Number.isFinite(input.initialRiskPerShare) || input.initialRiskPerShare <= 0))) {
    throw new Error("Invalid v2 trailing-stop input.");
  }
  if (input.quantity === 0) return {
    state: null, highestHigh: null, watermarkValue: null, watermarkMode: null, candidateChandelier: null, effectiveStop: null, previousStop: null,
    atrMultiplier: null, lotProtectiveStop: null, timeStopAdvisory: false, intradayStopBreachPossible: false,
    resetReason: null, changed: input.previous !== null,
  };
  const previous = input.previous;
  if (previous && input.asOf < previous.lastCandleDate) {
    let lotProtectiveStop = input.newLotEntryPrice !== null && input.newLotEntryPrice !== undefined &&
      input.atr14 !== null ? input.newLotEntryPrice - previous.atrMultiplier * input.atr14 : null;
    if (lotProtectiveStop !== null && input.currency && input.assetType) {
      const lotTick = getPriceTick({ currency: input.currency, price: lotProtectiveStop, assetType: input.assetType, market: input.market }).size;
      if (lotTick !== null) lotProtectiveStop = roundDownToTick(lotProtectiveStop, lotTick);
    }
    return {
      state: previous, highestHigh: previous.highestHigh, watermarkValue: previous.watermarkMode === "high" ? previous.highestHigh : previous.highestCloseV2, watermarkMode: previous.watermarkMode, candidateChandelier: null,
      effectiveStop: previous.trailingStop, previousStop: previous.trailingStop,
      atrMultiplier: previous.atrMultiplier, lotProtectiveStop, timeStopAdvisory: false,
      intradayStopBreachPossible: false, resetReason: null, changed: false,
    };
  }

  let resetReason: TrailingUpdateV2["resetReason"] = previous ? null : "new_position";
  const watermarkMode = input.watermark ?? previous?.watermarkMode ?? "high";
  const observedHigh = Math.max(input.high, input.close);
  const historicalHigh = input.historicalHighestHigh !== null && input.historicalHighestHigh !== undefined && Number.isFinite(input.historicalHighestHigh) && input.historicalHighestHigh > 0 ? Math.max(observedHigh, input.historicalHighestHigh) : observedHigh;
  const historicalHighDate = historicalHigh > observedHigh && input.historicalHighestHighDate && validDate(input.historicalHighestHighDate) ? input.historicalHighestHighDate : input.asOf;
  const historicalClose = input.historicalHighestClose !== null && input.historicalHighestClose !== undefined && Number.isFinite(input.historicalHighestClose) && input.historicalHighestClose > 0 ? Math.max(input.close, input.historicalHighestClose) : input.close;
  const historicalCloseDate = historicalClose > input.close && input.historicalHighestCloseDate && validDate(input.historicalHighestCloseDate) ? input.historicalHighestCloseDate : input.asOf;
  let highestHigh = historicalHigh;
  let highWatermarkHighDate = historicalHighDate;
  let highestCloseV2 = historicalClose;
  let highWatermarkCloseDate = historicalCloseDate;
  let previousStop: number | null = null;
  if (previous) {
    const adjustedHigh = previous.highestHigh / splitRatio;
    const adjustedClose = previous.highestCloseV2 / splitRatio;
    const adjustedStop = previous.trailingStop === null ? null : previous.trailingStop / splitRatio;
    const costChanged = !near(previous.averageCost / splitRatio, input.averageCost);
    const added = input.quantity > previous.quantity * splitRatio + 1e-9;
    const splitAdjusted = splitRatio !== 1;
    if (previous.quantity <= 0) resetReason = "new_position";
    else if (added) resetReason = "added_shares";
    else if (costChanged) resetReason = "cost_basis_changed";
    else if (splitAdjusted) resetReason = "split_adjusted";
    // Both watermark series are global to the position. Added lots do not reset either series.
    highestHigh = Math.max(adjustedHigh, historicalHigh);
    highWatermarkHighDate = historicalHigh >= adjustedHigh ? historicalHighDate : previous.highWatermarkHighDate;
    highestCloseV2 = Math.max(adjustedClose, historicalClose);
    highWatermarkCloseDate = historicalClose >= adjustedClose ? historicalCloseDate : previous.highWatermarkCloseDate;
    previousStop = adjustedStop;
  }

  const watermarkValue = watermarkMode === "high" ? highestHigh : highestCloseV2;
  const initialRiskPerShare = previous?.initialRiskPerShare !== null && previous?.initialRiskPerShare !== undefined
    ? previous.initialRiskPerShare / splitRatio : input.initialRiskPerShare;
  const multiplier = stageMultiplier(watermarkValue, input.averageCost, initialRiskPerShare, input.tp1Filled);
  const candidate = input.atr14 === null ? null : watermarkValue - multiplier * input.atr14;
  let lotProtectiveStop = input.newLotEntryPrice !== null && input.newLotEntryPrice !== undefined &&
    input.atr14 !== null ? input.newLotEntryPrice - multiplier * input.atr14 : null;
  if (lotProtectiveStop !== null && input.currency && input.assetType) {
    const lotTick = getPriceTick({ currency: input.currency, price: lotProtectiveStop, assetType: input.assetType, market: input.market }).size;
    if (lotTick !== null) lotProtectiveStop = roundDownToTick(lotProtectiveStop, lotTick);
  }
  const breakevenFloor = input.tp1Filled && initialRiskPerShare !== null &&
    (watermarkValue - input.averageCost) / initialRiskPerShare >= 1.5 ? input.averageCost : null;
  const candidates = [previousStop, candidate, input.technicalStop, breakevenFloor]
    .filter((value): value is number => value !== null && Number.isFinite(value) && value > 0);
  let effectiveStop = candidates.length ? Math.max(...candidates) : null;
  if (effectiveStop !== null && input.currency && input.assetType) {
    const stopTick = getPriceTick({ currency: input.currency, price: effectiveStop, assetType: input.assetType, market: input.market }).size;
    if (stopTick !== null) {
      const rounded = breakevenFloor !== null
        ? roundUpToTick(effectiveStop, stopTick)
        : roundDownToTick(effectiveStop, stopTick);
      effectiveStop = Math.max(previousStop ?? 0, breakevenFloor ?? 0, rounded);
    }
  }
  const state: TrailingStateV2 = {
    ticker: input.ticker, quantity: input.quantity, averageCost: input.averageCost,
    highestClose: previous?.highestClose ?? input.close,
    highWatermarkDate: previous?.highWatermarkDate ?? input.asOf,
    highestHigh, highWatermarkHighDate, highestCloseV2, highWatermarkCloseDate, watermarkMode, initialRiskPerShare, trailingStop: effectiveStop, lastClose: input.close,
    lastCandleDate: input.asOf, atrMultiplier: multiplier, updatedAt: input.updatedAt,
  };
  const changed = !previous || previous.quantity !== state.quantity || previous.averageCost !== state.averageCost ||
    previous.highestHigh !== state.highestHigh || previous.highWatermarkHighDate !== state.highWatermarkHighDate || previous.highestCloseV2 !== state.highestCloseV2 || previous.highWatermarkCloseDate !== state.highWatermarkCloseDate || previous.watermarkMode !== state.watermarkMode || previous.initialRiskPerShare !== state.initialRiskPerShare ||
    previous.trailingStop !== state.trailingStop || previous.lastCandleDate !== state.lastCandleDate ||
    previous.lastClose !== state.lastClose || previous.atrMultiplier !== state.atrMultiplier;
  const elapsed = input.nowEpochMs !== null && input.nowEpochMs !== undefined &&
    input.regularMarketTime !== null && input.regularMarketTime !== undefined
      ? input.nowEpochMs - input.regularMarketTime * 1000 : Number.POSITIVE_INFINITY;
  const intradayStopBreachPossible = input.regularMarketPrice !== null && input.regularMarketPrice !== undefined &&
    Number.isFinite(input.regularMarketPrice) && input.regularMarketPrice > 0 &&
    elapsed >= 0 && elapsed < 20 * 60 * 1000 && effectiveStop !== null && input.regularMarketPrice < effectiveStop;
  const currentReturnAtr = input.atr14 !== null ? (input.close - input.averageCost) / input.atr14 : null;
  const timeStopAdvisory = (input.barsHeld ?? 0) >= 30 && currentReturnAtr !== null &&
    Math.abs(currentReturnAtr) < 0.5 && input.decisionScore !== null && input.decisionScore !== undefined &&
    Number.isFinite(input.decisionScore) && input.decisionScore <= 0;
  return {
    state, highestHigh, watermarkValue, watermarkMode, candidateChandelier: candidate, effectiveStop, previousStop,
    atrMultiplier: multiplier, lotProtectiveStop, timeStopAdvisory, intradayStopBreachPossible,
    resetReason, changed,
  };
}
