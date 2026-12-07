import type { Candle } from "./indicators";
import type { IndicatorSnapshotV2 } from "./indicators-v2";
import type { MarketRegime } from "./regime";
import { estimateMoomooMyBuyFees, estimateMoomooMySellFees } from "./fees";
import { getPriceTick, roundDownToTick, roundUpToTick, type BursaEtfClass, type TickMarket } from "./ticks";
import { classifyVolatility, volatilityAtrMultiplier, type VolatilityClass } from "./volatility";

export type BracketV2Status = "ready" | "no_clean_target" | "no_valid_bracket" | "cash_equivalent" | "insufficient_data";
export type BracketV2TargetMethod = "structure" | "measured_move" | "volatility_projection" | "risk_multiple";

export interface BracketV2Input {
  assetType: "equity" | "etf" | "mmf";
  currency: "USD" | "MYR";
  market?: TickMarket;
  last: number | null;
  averageCost: number;
  atr14: number | null;
  swingLow20: number | null;
  candles: Candle[];
  indicatorsV2: IndicatorSnapshotV2 | null;
  regime: MarketRegime;
  atrPctPercentile?: number | null;
  p95AbsGapPct?: number | null;
  high52Week?: number | null;
  bollingerUpper20?: number | null;
  measuredMoveTarget?: number | null;
  maxLossPct?: number;
  bursaEtfClass?: BursaEtfClass | null;
  usdMyrRate?: number | null;
  feeQuantity?: number | null;
  /** Entry policy withholds weak targets; holding policy reports the nearest resistance honestly. */
  targetPolicy?: "entry" | "holding";
}

export interface BracketV2Result {
  status: BracketV2Status;
  stopLoss: number | null;
  stopBasis: "structure" | "atr" | "loss_cap" | null;
  lossCapBinding: boolean;
  volatilityClass: VolatilityClass | null;
  atrMultiplier: number | null;
  tickSize: number | null;
  tickSource: string | null;
  tickNote: string | null;
  takeProfit1: number | null;
  takeProfit2: number | null;
  riskReward1: number | null;
  riskReward2: number | null;
  targetMethod: BracketV2TargetMethod | null;
  target2Method: BracketV2TargetMethod | null;
  resistanceCandidates: number[];
  recentHigherLow: number | null;
  breakevenWinRateGross: number | null;
  breakevenWinRateNet: number | null;
  feeEstimateComplete: boolean;
  feeNote: string | null;
  note: string;
}

const empty = (status: BracketV2Status, note: string): BracketV2Result => ({
  status, stopLoss: null, stopBasis: null, lossCapBinding: false, volatilityClass: null, atrMultiplier: null,
  tickSize: null, tickSource: null, tickNote: null, takeProfit1: null, takeProfit2: null,
  riskReward1: null, riskReward2: null, targetMethod: null, target2Method: null, resistanceCandidates: [], recentHigherLow: null,
  breakevenWinRateGross: null, breakevenWinRateNet: null, feeEstimateComplete: false, feeNote: null, note,
});

const finitePositive = (value: number | null | undefined): value is number =>
  value !== null && value !== undefined && Number.isFinite(value) && value > 0;

function pivotHighs(candles: Candle[]): number[] {
  const sample = candles.slice(-60);
  const result: number[] = [];
  for (let i = 2; i < sample.length - 2; i++) {
    const high = sample[i].high;
    if (high >= sample[i - 1].high && high >= sample[i - 2].high &&
        high > sample[i + 1].high && high > sample[i + 2].high) result.push(high);
  }
  return result;
}

function mostRecentConfirmedHigherLow(candles: Candle[]): number | null {
  const sample = candles.slice(-60);
  const pivots: number[] = [];
  for (let i = 2; i < sample.length - 2; i++) {
    const low = sample[i].low;
    if (low <= sample[i - 1].low && low <= sample[i - 2].low &&
        low < sample[i + 1].low && low < sample[i + 2].low) pivots.push(low);
  }
  if (pivots.length < 2) return null;
  const previous = pivots[pivots.length - 2];
  const latest = pivots[pivots.length - 1];
  return latest > previous ? latest : null;
}

function netBreakeven(input: BracketV2Input, tp1: number, stop: number): { rate: number | null; complete: boolean; note: string | null } {
  const quantity = input.feeQuantity ?? (input.currency === "MYR" ? 100 : 1);
  if (!finitePositive(quantity)) return { rate: null, complete: false, note: "Fee-adjusted breakeven unavailable: invalid fee quantity." };
  try {
    const market = input.currency === "MYR" ? "MY" : "US";
    const instrument = input.assetType === "etf" ? "etf" : "equity";
    const buy = estimateMoomooMyBuyFees({ market, instrument, quantity, price: input.last!, usdMyr: input.usdMyrRate });
    const winSell = estimateMoomooMySellFees({ market, instrument, quantity, price: tp1, usdMyr: input.usdMyrRate });
    const lossSell = estimateMoomooMySellFees({ market, instrument, quantity, price: stop, usdMyr: input.usdMyrRate });
    if (buy.completeness !== "complete" || winSell.completeness !== "complete" || lossSell.completeness !== "complete") {
      return { rate: null, complete: false, note: "Fee-adjusted breakeven withheld because the fee estimate is incomplete (USD/MYR may be required for Malaysian stamp duty)." };
    }
    const grossGain = quantity * (tp1 - input.last!);
    const grossLoss = quantity * (input.last! - stop);
    const netGain = grossGain - buy.totalKnownFees - winSell.totalKnownFees;
    const netLoss = grossLoss + buy.totalKnownFees + lossSell.totalKnownFees;
    if (netGain <= 0 || netLoss <= 0) return { rate: null, complete: true, note: "Fee-adjusted target does not produce a positive net gain." };
    return { rate: netLoss / (netGain + netLoss), complete: true, note: "Net breakeven includes the configured Moomoo MY fee estimate for one buy and one exit." };
  } catch {
    return { rate: null, complete: false, note: "Fee-adjusted breakeven unavailable because the fee estimate could not be calculated." };
  }
}

/** Structural stop/target model. This is research-only and never changes the v1 bracket. */
export function calculateBracketV2(input: BracketV2Input): BracketV2Result {
  if (input.assetType === "mmf") return empty("cash_equivalent", "Money-market funds are cash equivalents; no v2 bracket is generated.");
  if (input.currency === "USD" && (input.market === "US_OTC" || input.market === "UNKNOWN")) {
    return empty("insufficient_data", input.market === "US_OTC"
      ? "US OTC listings are not NMS stocks; no SEC Rule 612 tick schedule is assumed."
      : "Yahoo exchange identity is unavailable; v2 US price levels are withheld until the listing market is known.");
  }
  const { last, averageCost, atr14, swingLow20 } = input;
  const maxLossPct = input.maxLossPct ?? 20;
  if (!Number.isFinite(maxLossPct) || maxLossPct <= 0 || maxLossPct > 100) throw new Error("Maximum loss must be greater than zero and no more than 100%.");
  if (!finitePositive(last) || !finitePositive(averageCost) || !finitePositive(atr14) || !finitePositive(swingLow20) ||
      input.candles.length < 20) return empty("insufficient_data", "A valid close, ATR, 20-bar swing low and candle history are required.");
  const atrPct = atr14 / last * 100;
  const volatilityClass = classifyVolatility(atrPct, input.atrPctPercentile ?? input.indicatorsV2?.atrPctPercentile ?? null);
  if (!volatilityClass) return empty("insufficient_data", "Volatility class could not be established.");
  const multiplier = volatilityAtrMultiplier(volatilityClass);
  const atrStop = last - multiplier * atr14;
  const recentHigherLow = mostRecentConfirmedHigherLow(input.candles);
  const structureReference = recentHigherLow !== null ? Math.max(swingLow20, recentHigherLow) : swingLow20;
  const structureStop = structureReference - 0.25 * atr14;
  const higherCandidate = Math.max(atrStop, structureStop);
  const chosenBasis: "structure" | "atr" = higherCandidate === atrStop ? "atr" : "structure";
  let rawStop = last - higherCandidate >= atr14 ? higherCandidate : structureStop;
  let stopBasis: "structure" | "atr" | "loss_cap" = last - higherCandidate >= atr14 ? chosenBasis : "structure";
  if (finitePositive(input.p95AbsGapPct)) rawStop -= rawStop * (0.5 * input.p95AbsGapPct / 100);
  const lossCap = last * (1 - maxLossPct / 100);
  const lossCapBinding = lossCap > rawStop;
  if (lossCapBinding) stopBasis = "loss_cap";
  rawStop = Math.max(rawStop, lossCap);
  const tick = getPriceTick({ currency: input.currency, price: last, assetType: input.assetType, bursaEtfClass: input.bursaEtfClass, market: input.market });
  const stop = roundDownToTick(rawStop, tick.size);
  if (!finitePositive(stop) || stop >= last) return { ...empty("no_valid_bracket", "The v2 stop inputs do not produce a valid stop below the latest close."), volatilityClass, atrMultiplier: multiplier, tickSize: tick.size, tickSource: tick.source, tickNote: tick.note, recentHigherLow };

  const risk = last - stop;
  const prior20 = input.candles.slice(-21, -1);
  const baseHigh = prior20.length === 20 ? Math.max(...prior20.map(candle => candle.high)) : null;
  const baseLow = prior20.length === 20 ? Math.min(...prior20.map(candle => candle.low)) : null;
  const derivedMeasuredMove = input.regime === "TREND_UP" && finitePositive(baseHigh) && finitePositive(baseLow) &&
    baseHigh > baseLow && last > baseHigh
      ? last + (baseHigh - baseLow) : null;
  const measuredMove = input.measuredMoveTarget ?? derivedMeasuredMove;
  const high52 = input.high52Week ?? input.indicatorsV2?.high52Week ?? null;
  const donchian55High = input.indicatorsV2?.donchian55.high ?? null;
  const candidateRecords: Array<{ price: number; method: "structure" | "measured_move" }> = [
    ...pivotHighs(input.candles).map(price => ({ price, method: "structure" as const })),
    ...(finitePositive(donchian55High) ? [{ price: donchian55High, method: "structure" as const }] : []),
    ...(finitePositive(high52) ? [{ price: high52, method: "structure" as const }] : []),
    ...(input.regime === "RANGE" && finitePositive(input.bollingerUpper20)
      ? [{ price: input.bollingerUpper20, method: "structure" as const }] : []),
    ...(finitePositive(measuredMove) ? [{ price: measuredMove, method: "measured_move" as const }] : []),
  ].filter(item => item.price > last);
  const byPrice = new Map<number, { price: number; method: "structure" | "measured_move" }>();
  for (const item of candidateRecords) {
    const key = Number(item.price.toFixed(8));
    const existing = byPrice.get(key);
    if (!existing || item.method === "structure") byPrice.set(key, { price: key, method: item.method });
  }
  const candidates = [...byPrice.values()].sort((a, b) => a.price - b.price);
  const resistanceCandidates = candidates.map(item => item.price);
  const holdingPolicy = input.targetPolicy === "holding";
  const minimumTarget = holdingPolicy ? last : last + 0.75 * risk;
  const eligible = candidates.map(item => ({ ...item, target: item.price + 0.1 * atr14 }))
    .filter(item => item.target >= minimumTarget).sort((a, b) => a.target - b.target);
  const firstTarget = eligible[0] ?? null;
  let tp1Raw: number | null = firstTarget?.target ?? null;
  let targetMethod: BracketV2TargetMethod | null = firstTarget?.method ?? null;
  if (tp1Raw === null && candidates.length === 0) {
    tp1Raw = last + 1.0 * atr14 * Math.sqrt(20);
    targetMethod = "volatility_projection";
  }
  if (tp1Raw === null) {
    return { ...empty("no_clean_target", "Nearby structure does not offer at least 0.75R; no clean TP1 is assigned."), stopLoss: stop, stopBasis, lossCapBinding, volatilityClass, atrMultiplier: multiplier, tickSize: tick.size, tickSource: tick.source, tickNote: tick.note, resistanceCandidates, recentHigherLow };
  }
  const tp1 = roundUpToTick(tp1Raw, tick.size);
  const nextTarget = candidates.map(item => ({ ...item, target: item.price + 0.1 * atr14 }))
    .filter(item => item.target > tp1).sort((a, b) => a.target - b.target)[0] ?? null;
  let tp2Raw: number | null = nextTarget?.target ?? null;
  let target2Method: BracketV2TargetMethod | null = nextTarget?.method ?? null;
  if (tp2Raw === null && (targetMethod === "volatility_projection" || holdingPolicy)) {
    tp2Raw = last + 1.6 * atr14 * Math.sqrt(20);
    target2Method = "volatility_projection";
  }
  if (tp2Raw !== null && finitePositive(high52) && !(holdingPolicy && target2Method === "volatility_projection")) {
    const capped = Math.min(tp2Raw, high52);
    tp2Raw = capped > tp1 ? capped : null;
  }
  const tp2 = tp2Raw !== null ? roundUpToTick(tp2Raw, tick.size) : null;
  const rr1 = tp1 > last && risk > 0 ? (tp1 - last) / risk : null;
  const rr2 = tp2 !== null && tp2 > tp1 && risk > 0 ? (tp2 - last) / risk : null;
  const beGross = rr1 !== null ? 1 / (1 + rr1) : null;
  const net = netBreakeven(input, tp1, stop);
  return {
    status: holdingPolicy ? "ready" : rr1 !== null && rr1 >= 0.75 ? "ready" : "no_clean_target",
    stopLoss: stop, stopBasis, lossCapBinding, volatilityClass, atrMultiplier: multiplier,
    tickSize: tick.size, tickSource: tick.source, tickNote: tick.note,
    takeProfit1: tp1, takeProfit2: tp2, riskReward1: rr1, riskReward2: rr2,
    targetMethod, target2Method, resistanceCandidates, recentHigherLow,
    breakevenWinRateGross: beGross, breakevenWinRateNet: net.rate,
    feeEstimateComplete: net.complete, feeNote: net.note,
    note: (lossCapBinding ? "The 20% maximum-loss cap is binding. " : "") +
      (tick.note ? tick.note + " " : "") +
      (holdingPolicy ? "Open-position policy: TP1 is the nearest observed structure, even when reward is weak. " : "") +
      (targetMethod === "volatility_projection" ? "TP1 uses a lower-confidence volatility projection because no resistance was found. " : targetMethod === "measured_move" ? "TP1 uses a measured-move projection from a confirmed 20-bar breakout. " : "Targets use observed structure where available. ") +
      "V2 structural levels are calculated independently; report orchestration activates them only for mature positions with valid history and exchange metadata. No order is placed.",
  };
}
