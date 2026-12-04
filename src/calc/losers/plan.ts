import type { Candle } from "../indicators";
import type { TickMarket } from "../ticks";
import { getPriceTick, roundDownToTick, roundUpToTick } from "../ticks";
import type { DropCause, DropCauseResult } from "./drop-cause";
import type { LoserTrendAssessment } from "./stabilisation";
import type { MarketRegime } from "../regime";

export type LosersVerdict =
  | "candidate_stabilising" | "watch_trigger_pending" | "watch_only"
  | "avoid_falling_knife" | "avoid_news_driven" | "blocked_liquidity" | "insufficient_data";

export interface LosersPlanInput {
  candles: Candle[];
  market: TickMarket;
  currency: "USD" | "MYR";
  assetType: "equity" | "etf";
  drop: DropCauseResult;
  trend: LoserTrendAssessment;
  sessionsSinceDrop: number;
  earningsEvent?: boolean;
  materialNegativeNews: boolean | null;
  unexplainedGap?: boolean;
  regime?: MarketRegime;
  highVol?: boolean;
  liquidityPassed: boolean;
  relativeStrengthOk: boolean | null;
  capitulationLow: number | null;
  gapBuffer: number;
  resistanceCandidates: number[];
  bursaEtfClass?: "equity" | "bond" | "commodity" | null;
}

export type LegacyLosersVerdict = "potential_setup" | "wait_for_better_entry" | "avoid_adding_risk" | "insufficient_data";
export function mapLosersVerdictToLegacy(verdict: LosersVerdict): LegacyLosersVerdict {
  switch (verdict) {
    case "candidate_stabilising": return "potential_setup";
    case "watch_trigger_pending":
    case "watch_only": return "wait_for_better_entry";
    case "avoid_falling_knife":
    case "avoid_news_driven": return "avoid_adding_risk";
    case "blocked_liquidity":
    case "insufficient_data": return "insufficient_data";
  }
}

export interface LosersPlanResult {
  losersVerdict: LosersVerdict;
  legacyVerdict: LegacyLosersVerdict;
  trigger: number | null;
  triggerText: string;
  stopLoss: number | null;
  target: number | null;
  riskReward: number | null;
  volatilitySizeFactor: number;
  tickSize: number | null;
  reasons: string[];
}

const result = (losersVerdict: LosersVerdict, reason: string): LosersPlanResult => ({
  losersVerdict, legacyVerdict: mapLosersVerdictToLegacy(losersVerdict), trigger: null, triggerText: "Plan pending sufficient market data.",
  stopLoss: null, target: null, riskReward: null, volatilitySizeFactor: 1,
  tickSize: null, reasons: [reason],
});
const finitePositive = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;

/** Deterministic, read-only Daily Losers plan. A trigger is a watch condition, never an order. */
export function buildLosersPlan(input: LosersPlanInput): LosersPlanResult {
  if (!input.liquidityPassed) return result("blocked_liquidity", "A mandatory liquidity, price, instrument, tick or freshness gate failed.");
  if (input.candles.length < 60 || input.trend.trendContext === "unknown" ||
      !finitePositive(input.trend.atr14) || input.candles.length < 6) {
    return result("insufficient_data", "At least 60 valid daily bars and a usable trend/ATR assessment are required.");
  }
  if (input.drop.dropCause === "unclassified" || input.drop.dropCause === "large_unexplained") {
    return result("watch_only", "Drop cause is not sufficiently explained to form a research candidate.");
  }
  if (input.trend.trendContext === "breakdown") {
    return result("avoid_falling_knife", "Price is below a declining SMA50 and has made a recent 20-bar low.");
  }
  if (input.materialNegativeNews === true) {
    return result("avoid_news_driven", "Material negative news blocks candidate status regardless of technical stabilisation.");
  }
  if (input.materialNegativeNews === null && ["gap_event","capitulation","drift_selloff"].includes(input.drop.dropCause)) {
    return result("watch_only", "Required recent-news evidence is unavailable; no positive verdict is inferred.");
  }
  const requiredSessions = input.drop.dropCause === "gap_event" ? (input.earningsEvent || input.unexplainedGap ? 5 : 3) : 0;
  if (input.sessionsSinceDrop < requiredSessions) {
    return result("avoid_news_driven", "The gap-event waiting period has not elapsed (" + requiredSessions + " sessions required).");
  }
  if (input.drop.dropCause === "market_wide" &&
      (input.trend.trendContext !== "pullback_in_uptrend" || input.relativeStrengthOk !== true)) {
    return result("watch_only", "A market-wide decline needs an intact uptrend and non-negative relative-strength assessment.");
  }
  if (input.drop.dropCause === "drift_selloff" &&
      (input.trend.trendContext !== "pullback_in_uptrend" || input.trend.stabilisationCount < 3)) {
    return result("avoid_falling_knife", "A drift selloff needs an uptrend and at least three stabilisation signals.");
  }
  if (input.drop.dropCause === "capitulation" &&
      input.candles[input.candles.length - 1].close <= input.candles[input.candles.length - 2].high) {
    return result("watch_only", "Capitulation requires a confirming close above the prior session high.");
  }
  if (input.trend.stabilisationCount < input.trend.requiredStabilisationCount) {
    return result("watch_only", "The required stabilisation checklist has not been met.");
  }
  const latest = input.candles[input.candles.length - 1];
  const previous = input.candles[input.candles.length - 2];
  const sma5 = input.candles.slice(-5).reduce((sum, candle) => sum + candle.close, 0) / 5;
  const triggerRaw = Math.max(previous.high, sma5);
  const atr = input.trend.atr14;
  if (!finitePositive(input.capitulationLow) || !Number.isFinite(input.gapBuffer) || input.gapBuffer < 0) {
    return result("insufficient_data", "Capitulation low or gap-buffer evidence is unavailable.");
  }
  const stopRaw = input.capitulationLow - 0.25 * atr - input.gapBuffer;
  const tick = getPriceTick({ currency: input.currency, price: latest.close, assetType: input.assetType, market: input.market, bursaEtfClass: input.bursaEtfClass });
  if (tick.size === null || !finitePositive(stopRaw) || stopRaw >= latest.close) {
    return result("insufficient_data", "A valid exchange tick and structural stop below the latest close are required.");
  }
  const stopLoss = roundDownToTick(stopRaw, tick.size);
  const trigger = roundUpToTick(triggerRaw, tick.size);
  const stopDistance = trigger - stopLoss;
  if (!(stopDistance > 0) || stopDistance > 3 * atr) {
    return { ...result("watch_only", "Structural stop distance exceeds three ATR or does not produce positive risk."), stopLoss, trigger, tickSize: tick.size };
  }
  const target = input.resistanceCandidates
    .filter(value => finitePositive(value) && value >= trigger + 2 * stopDistance)
    .sort((a, b) => a - b)[0] ?? null;
  if (target === null) {
    return { ...result("watch_only", "No observed structural resistance offers at least 2R above the trigger."), trigger, triggerText: "Candidate only after a close above " + trigger + " with volume at least 1.0× its 20-session average.", stopLoss, tickSize: tick.size };
  }
  const averageVolume = input.candles.slice(-21, -1).map(candle => candle.volume);
  const hasVolume = averageVolume.length === 20 && averageVolume.every(value => typeof value === "number" && Number.isFinite(value) && value >= 0) &&
    typeof latest.volume === "number" && Number.isFinite(latest.volume);
  const average = hasVolume ? averageVolume.reduce<number>((sum, value) => sum + (value ?? 0), 0) / 20 : null;
  if (average === null || average <= 0) return result("insufficient_data", "A complete 20-session volume baseline is required for trigger confirmation.");
  const volumeConfirmed = latest.volume! >= average;
  const triggerMet = latest.close > trigger && volumeConfirmed;
  const riskReward = (target - trigger) / stopDistance;
  if (riskReward < 2) return result("watch_only", "The nearest observed structural target is below the required 2R.");
  const reasons = [
    "Structural stop is below the capitulation low with a 0.25 ATR and gap buffer.",
    "Trigger requires a close above the prior high/SMA5 threshold and volume at least 1.0× the 20-session average.",
    "Nearest observed resistance provides at least 2R from the trigger.",
  ];
  const volatilitySizeFactor = input.drop.dropCause === "capitulation" || input.regime === "TREND_DOWN" || input.highVol === true ? 0.5 : 1;
  return {
    losersVerdict: triggerMet ? "candidate_stabilising" : "watch_trigger_pending",
    legacyVerdict: mapLosersVerdictToLegacy(triggerMet ? "candidate_stabilising" : "watch_trigger_pending"),
    trigger, triggerText: "Candidate only after a close above " + trigger + " with volume at least 1.0× its 20-session average.",
    stopLoss, target, riskReward, volatilitySizeFactor, tickSize: tick.size,
    reasons: [...reasons, ...(triggerMet ? ["The close and volume trigger is confirmed."] : ["The confirmation trigger is still pending."])],
  };
}
