import { estimateMoomooMyBuyFees, estimateMoomooMySellFees } from "./fees";
import { getTickSize, roundDownToTick, roundUpToTick } from "./ticks";
import type { VolatilityClassV2 } from "./volatility";

export type BracketV2Status = "ready" | "insufficient_data" | "cash_equivalent" | "loss_cap_breached" | "no_valid_stop" | "no_clean_target";
export type StopBasisV2 = "atr" | "structure" | "loss_cap";
export type TargetMethodV2 = "structure" | "measured_move" | "volatility_projection";

export interface BracketV2Result {
  status: BracketV2Status;
  stopLoss: number | null;
  takeProfit1: number | null;
  takeProfit2: number | null;
  riskReward1: number | null;
  riskReward2: number | null;
  stopBasis: StopBasisV2 | null;
  targetMethod: TargetMethodV2 | null;
  target2Method: TargetMethodV2 | null;
  support: number | null;
  resistance: number | null;
  gapBuffer: number | null;
  tickSizeStop: number | null;
  tickSizeTp1: number | null;
  tickSizeTp2: number | null;
  volatilityClass: VolatilityClassV2;
  breakevenWinRate: number | null;
  breakevenWinRateNet: number | null;
  addCandidateEligible: boolean;
  empiricalSamples: number;
  note: string;
}

interface ResistanceCandidate {
  price: number;
  method: TargetMethodV2;
}

export interface BracketV2Input {
  assetType: "equity" | "etf" | "mmf";
  currency: "USD" | "MYR";
  exchange?: "BURSA" | "US_NMS" | "US_OTC" | "UNKNOWN";
  last: number | null;
  averageCost: number;
  quantity?: number;
  atr14: number | null;
  volatilityClass: VolatilityClassV2;
  regime: "UNKNOWN" | "TREND_UP" | "TREND_DOWN" | "RANGE" | "TRANSITION";
  swingLow20: number | null;
  confirmedHigherLow?: number | null;
  swingHighs60?: number[];
  donchian55High?: number | null;
  high52Week: number | null;
  bollingerUpper20?: number | null;
  priorHigh20?: number | null;
  priorLow20?: number | null;
  p95AbsGapPct?: number | null;
  maxLossPct?: number;
  minimumTargetRisk?: number;
  empiricalHitRate?: number | null;
  empiricalSamples?: number;
  usdMyrRate?: number | null;
}

const empty = (input: BracketV2Input, status: BracketV2Status, note: string): BracketV2Result => ({
  status, stopLoss: null, takeProfit1: null, takeProfit2: null,
  riskReward1: null, riskReward2: null, stopBasis: null, targetMethod: null, target2Method: null,
  support: input.confirmedHigherLow ?? input.swingLow20, resistance: null, gapBuffer: null,
  tickSizeStop: null, tickSizeTp1: null, tickSizeTp2: null, volatilityClass: input.volatilityClass,
  breakevenWinRate: null, breakevenWinRateNet: null, addCandidateEligible: false,
  empiricalSamples: input.empiricalSamples ?? 0, note,
});

export function calculateFeeAdjustedBreakevenWinRate(input: {
  currency: "USD" | "MYR";
  assetType: "equity" | "etf";
  quantity: number;
  entry: number;
  stop: number;
  target: number;
  usdMyrRate: number | null;
}): number | null {
  if (!Number.isFinite(input.quantity) || input.quantity <= 0) return null;
  const market = input.currency === "MYR" ? "MY" as const : "US" as const;
  const instrument = input.assetType === "etf" ? "etf" as const : "equity" as const;
  const fees = [
    estimateMoomooMyBuyFees({ market, instrument, quantity: input.quantity, price: input.entry, usdMyr: input.usdMyrRate }),
    estimateMoomooMySellFees({ market, instrument, quantity: input.quantity, price: input.target, usdMyr: input.usdMyrRate }),
    estimateMoomooMySellFees({ market, instrument, quantity: input.quantity, price: input.stop, usdMyr: input.usdMyrRate }),
  ];
  if (fees.some(item => item.completeness !== "complete")) return null;
  const buy = fees[0].totalKnownFees;
  const winFees = fees[1].totalKnownFees;
  const lossFees = fees[2].totalKnownFees;
  const netGain = (input.target - input.entry) * input.quantity - buy - winFees;
  const netLoss = (input.entry - input.stop) * input.quantity + buy + lossFees;
  return netGain > 0 && netLoss > 0 ? netLoss / (netGain + netLoss) : null;
}

/** V2 structure/ATR bracket. It is additive and must not replace the v1 bracket until switch-over. */
export function calculateBracketV2(input: BracketV2Input): BracketV2Result {
  if (input.assetType === "mmf") return empty(input, "cash_equivalent", "Money-market funds are cash equivalents; no v2 bracket is generated.");
  const maxLossPct = input.maxLossPct ?? 20;
  const minimumTargetRisk = input.minimumTargetRisk ?? 0.75;
  const empiricalSamples = input.empiricalSamples ?? 0;
  if (!Number.isFinite(maxLossPct) || maxLossPct <= 0 || maxLossPct > 100 ||
      !Number.isFinite(minimumTargetRisk) || minimumTargetRisk <= 0 ||
      !Number.isInteger(empiricalSamples) || empiricalSamples < 0 ||
      (input.empiricalHitRate !== null && input.empiricalHitRate !== undefined &&
        (!Number.isFinite(input.empiricalHitRate) || input.empiricalHitRate < 0 || input.empiricalHitRate > 1))) {
    throw new Error("V2 bracket settings are invalid.");
  }
  const { last, averageCost, atr14 } = input;
  const support = input.confirmedHigherLow ?? input.swingLow20;
  if (last === null || atr14 === null || support === null ||
      ![last, averageCost, atr14, support].every(Number.isFinite) ||
      last <= 0 || averageCost <= 0 || atr14 <= 0 || support <= 0) {
    return empty(input, "insufficient_data", "A fresh close, ATR14 and confirmed structure support are required for a v2 bracket.");
  }

  const multiplier = input.volatilityClass === "low" ? 2 : input.volatilityClass === "high" ? 3 : 2.5;
  const atrStop = last - multiplier * atr14;
  const structureStop = support - 0.25 * atr14;
  const tighterStop = Math.max(atrStop, structureStop);
  const chosenStop = last - tighterStop >= atr14 ? tighterStop : structureStop;
  const stopBasis: StopBasisV2 = chosenStop === structureStop ? "structure" : "atr";
  const gapBuffer = input.p95AbsGapPct !== null && input.p95AbsGapPct !== undefined &&
    Number.isFinite(input.p95AbsGapPct) && input.p95AbsGapPct >= 0
      ? last * input.p95AbsGapPct / 100 * 0.5 : null;
  const bufferedStop = chosenStop - (gapBuffer ?? 0);
  const lossCap = averageCost * (1 - maxLossPct / 100);
  let stopCandidate = bufferedStop;
  let finalStopBasis = stopBasis;
  if (bufferedStop < lossCap) {
    if (lossCap >= last) {
      return { ...empty(input, "loss_cap_breached", "The position is already beyond the configured maximum-loss cap; a protective stop below the current price cannot satisfy that cap."),
        gapBuffer, support };
    }
    stopCandidate = lossCap;
    finalStopBasis = "loss_cap";
  }
  const stopTick = getTickSize({ currency: input.currency, exchange: input.exchange, price: stopCandidate, assetType: input.assetType }).tickSize;
  if (stopTick === null) return empty(input, "insufficient_data", "The exchange tick size is unavailable for the stop price.");
  const stopLoss = finalStopBasis === "loss_cap"
    ? roundUpToTick(stopCandidate, stopTick)
    : roundDownToTick(stopCandidate, stopTick);
  if (stopLoss <= 0 || stopLoss >= last) {
    return { ...empty(input, "no_valid_stop", "The ATR/structure stop does not produce a valid price below the current close."),
      gapBuffer, support, stopBasis: finalStopBasis, tickSizeStop: stopTick };
  }
  const risk = last - stopLoss;
  const cushion = last + 0.1 * atr14;
  const candidates: ResistanceCandidate[] = [];
  for (const price of input.swingHighs60 ?? []) {
    if (Number.isFinite(price) && price > cushion) candidates.push({ price, method: "structure" });
  }
  if (input.donchian55High !== null && input.donchian55High !== undefined &&
      Number.isFinite(input.donchian55High) && input.donchian55High > cushion) {
    candidates.push({ price: input.donchian55High, method: "structure" });
  }
  if (input.high52Week !== null && Number.isFinite(input.high52Week) && input.high52Week > cushion) {
    candidates.push({ price: input.high52Week, method: "structure" });
  }
  if (input.regime === "RANGE" && input.bollingerUpper20 !== null && input.bollingerUpper20 !== undefined &&
      Number.isFinite(input.bollingerUpper20) && input.bollingerUpper20 > cushion) {
    candidates.push({ price: input.bollingerUpper20, method: "structure" });
  }
  if (input.priorHigh20 !== null && input.priorHigh20 !== undefined &&
      input.priorLow20 !== null && input.priorLow20 !== undefined &&
      Number.isFinite(input.priorHigh20) && Number.isFinite(input.priorLow20) &&
      last > input.priorHigh20 && input.priorHigh20 > input.priorLow20) {
    const measuredMove = last + (input.priorHigh20 - input.priorLow20);
    if (measuredMove > cushion) candidates.push({ price: measuredMove, method: "measured_move" });
  }
  candidates.sort((a, b) => a.price - b.price);
  const unique = candidates.filter((item, index) => index === 0 || Math.abs(item.price - candidates[index - 1].price) > 1e-8);
  const projection1 = last + atr14 * Math.sqrt(20);
  const projection2 = last + 1.6 * atr14 * Math.sqrt(20);
  let tp1Raw: number, tp2Raw: number | null, targetMethod: TargetMethodV2, target2Method: TargetMethodV2 | null;
  let resistance: number | null = null;
  if (!unique.length) {
    tp1Raw = projection1;
    tp2Raw = projection2;
    targetMethod = "volatility_projection";
    target2Method = "volatility_projection";
  } else {
    resistance = unique[0].price;
    if ((resistance - last) / risk < minimumTargetRisk) {
      return { ...empty(input, "no_clean_target", "The nearest confirmed resistance is less than 0.75R away; no clean TP1 target is available."),
        stopLoss, stopBasis: finalStopBasis, support, resistance, gapBuffer, tickSizeStop: stopTick };
    }
    tp1Raw = resistance;
    targetMethod = unique[0].method;
    const next = unique.find(item => item.price > tp1Raw + 1e-8);
    if (next) {
      tp2Raw = next.price;
      target2Method = next.method;
    } else {
      tp2Raw = projection2 > tp1Raw ? projection2 : null;
      target2Method = tp2Raw === null ? null : "volatility_projection";
    }
  }
  const tp1Tick = getTickSize({ currency: input.currency, exchange: input.exchange, price: tp1Raw, assetType: input.assetType }).tickSize;
  if (tp1Tick === null) return { ...empty(input, "insufficient_data", "The exchange tick size is unavailable for TP1."),
    stopLoss, stopBasis: finalStopBasis, support, resistance, gapBuffer, tickSizeStop: stopTick };
  const takeProfit1 = roundUpToTick(tp1Raw, tp1Tick);
  let takeProfit2: number | null = null, tp2Tick: number | null = null;
  if (tp2Raw !== null) {
    if (input.high52Week !== null && input.high52Week !== undefined &&
        Number.isFinite(input.high52Week) && input.high52Week > takeProfit1 && tp2Raw > input.high52Week) {
      tp2Raw = input.high52Week;
      target2Method = "structure";
    } else if (input.high52Week !== null && input.high52Week !== undefined &&
        Number.isFinite(input.high52Week) && input.high52Week <= takeProfit1 && tp2Raw > input.high52Week) {
      tp2Raw = null;
      target2Method = null;
    }
    if (tp2Raw !== null && tp2Raw > takeProfit1) {
      tp2Tick = getTickSize({ currency: input.currency, exchange: input.exchange, price: tp2Raw, assetType: input.assetType }).tickSize;
      if (tp2Tick !== null) {
        const rounded = input.high52Week !== null && input.high52Week !== undefined && tp2Raw === input.high52Week
          ? roundDownToTick(tp2Raw, tp2Tick) : roundUpToTick(tp2Raw, tp2Tick);
        if (rounded > takeProfit1) takeProfit2 = rounded;
        else target2Method = null;
      } else target2Method = null;
    }
  }
  if (takeProfit1 <= last) {
    return { ...empty(input, "no_clean_target", "The nearest target does not clear the latest close after tick rounding."),
      stopLoss, stopBasis: finalStopBasis, support, resistance, gapBuffer, tickSizeStop: stopTick };
  }
  const riskReward1 = (takeProfit1 - last) / risk;
  const riskReward2 = takeProfit2 === null ? null : (takeProfit2 - last) / risk;
  const breakevenWinRate = 1 / (1 + riskReward1);
  const breakevenWinRateNet = calculateFeeAdjustedBreakevenWinRate({
    currency: input.currency, assetType: input.assetType, quantity: input.quantity ?? 1,
    entry: last, stop: stopLoss, target: takeProfit1, usdMyrRate: input.usdMyrRate ?? null,
  });
  const requiredHitRate = breakevenWinRateNet ?? breakevenWinRate;
  const addCandidateEligible = riskReward1 >= 2 ||
    (input.empiricalHitRate !== null && input.empiricalHitRate !== undefined &&
      empiricalSamples >= 30 && input.empiricalHitRate >= requiredHitRate + 0.10);
  return {
    status: "ready", stopLoss, takeProfit1, takeProfit2, riskReward1, riskReward2,
    stopBasis: finalStopBasis, targetMethod, target2Method, support, resistance,
    gapBuffer, tickSizeStop: stopTick, tickSizeTp1: tp1Tick, tickSizeTp2: tp2Tick,
    volatilityClass: input.volatilityClass, breakevenWinRate, breakevenWinRateNet,
    addCandidateEligible, empiricalSamples,
    note: "V2 bracket is shadow-only. Stop uses ATR/confirmed structure, a half-P95 overnight-gap buffer and a 20% maximum-loss safety rail. Targets use resistance/measured move or a square-root-of-time ATR projection. ADD_CANDIDATE requires at least 2R or 30 resolved samples with a hit rate 10 percentage points above fee-adjusted break-even.",
  };
}
