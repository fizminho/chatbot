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
  changed: boolean;
}

const validDate = (value: string) => /^\\d{4}-\\d{2}-\\d{2}$/.test(value);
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
  if (input.quantity === 0) return { state: null, resetReason: null, effectiveStop: null, candidateChandelier: null, changed: input.previous !== null };

  const previous = input.previous;
  let resetReason: TrailingUpdate["resetReason"] = null;
  let highestClose = input.close;
  let highWatermarkDate = input.asOf;
  let priorStop: number | null = null;
  let adjustedPreviousClose: number | null = null;

  if (previous) {
    const splitRatio = input.splitRatioSincePrevious ?? 1;
    const splitAdjusted = splitRatio !== 1;
    const adjustedHigh = previous.highestClose / splitRatio;
    const adjustedStop = previous.trailingStop === null ? null : previous.trailingStop / splitRatio;
    adjustedPreviousClose = previous.lastClose / splitRatio;
    const costChanged = !near(previous.averageCost / splitRatio, input.averageCost);
    const addedShares = input.quantity > previous.quantity + 1e-9;
    const newLifecycle = previous.quantity <= 0;
    if (newLifecycle) resetReason = "new_position";
    else if (addedShares) resetReason = "added_shares";
    else if (costChanged) resetReason = "cost_basis_changed";
    else if (splitAdjusted) resetReason = "split_adjusted";

    const outOfOrder = input.asOf < previous.lastCandleDate;
    if (outOfOrder) {
      highestClose = adjustedHigh;
      highWatermarkDate = previous.highWatermarkDate;
      priorStop = adjustedStop;
    } else if (resetReason === "new_position" || resetReason === "added_shares" || resetReason === "cost_basis_changed") {
      highestClose = input.close;
      highWatermarkDate = input.asOf;
      priorStop = previous.trailingStop;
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
    lastCandleDate: previous && input.asOf < previous.lastCandleDate ? previous.lastCandleDate : input.asOf,
    atrMultiplier: multiplier,
    updatedAt: input.updatedAt,
  };
  const changed = !previous || previous.quantity !== state.quantity ||
    previous.averageCost !== state.averageCost || previous.highestClose !== state.highestClose ||
    previous.highWatermarkDate !== state.highWatermarkDate || previous.trailingStop !== state.trailingStop ||
    previous.lastCandleDate !== state.lastCandleDate || previous.lastClose !== state.lastClose;
  return { state, resetReason, effectiveStop, candidateChandelier, changed };
}
