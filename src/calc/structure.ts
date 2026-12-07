import type { Candle, IndicatorSnapshot } from "./indicators";
import { calculateIndicatorsV2, type IndicatorSnapshotV2 } from "./indicators-v2";
import { classifyRegime, regimeInputFromIndicators, type RegimeAssessment, type RegimeInput } from "./regime";
import { calculateBracketV2, type BracketV2Result } from "./brackets-v2";
import { classifyTickMarket } from "./ticks";

export interface StructureInput {
  candles: Candle[];
  indicators: IndicatorSnapshot;
  benchmarkCandles: Candle[] | null;
  currency: "USD" | "MYR";
  assetType: "equity" | "etf" | "mmf";
  exchangeName: string | null;
  fullExchangeName: string | null;
  last: number;
  averageCost: number;
  maxLossPct?: number;
  usdMyrRate?: number | null;
  feeQuantity?: number | null;
  targetPolicy: "entry" | "holding";
  swingLowSource?: "legacy" | "donchian20";
  previousRegimeInput?: RegimeInput | null;
}

export interface StructureResult {
  indicatorsV2: IndicatorSnapshotV2;
  regime: RegimeAssessment;
  bracketV2: BracketV2Result;
}

/**
 * Shared deterministic path from validated candles to V2 indicators, regime and structural bracket.
 * The caller supplies the legacy indicator snapshot so the bracket uses the same ATR and swing inputs
 * as the surrounding report or Daily Losers analysis. This helper performs no fetching or persistence.
 */
export function analyseStructure(input: StructureInput): StructureResult {
  const indicatorsV2 = calculateIndicatorsV2(input.candles, input.benchmarkCandles);
  const hasSuppliedPreviousRegime = Object.prototype.hasOwnProperty.call(input, "previousRegimeInput");
  const previousIndicatorsV2 = hasSuppliedPreviousRegime ? null : input.candles.length > 1
    ? calculateIndicatorsV2(input.candles.slice(0, -1), input.benchmarkCandles?.slice(0, -1) ?? null) : null;
  const regimeEvidence = hasSuppliedPreviousRegime
    ? input.previousRegimeInput ?? null
    : previousIndicatorsV2 ? regimeInputFromIndicators(previousIndicatorsV2) : null;
  const regime = classifyRegime(regimeInputFromIndicators(indicatorsV2), regimeEvidence);
  const market = classifyTickMarket(input.currency, input.exchangeName, input.fullExchangeName);
  const bracketV2 = calculateBracketV2({
    assetType: input.assetType,
    currency: input.currency,
    market,
    last: input.last,
    averageCost: input.averageCost,
    atr14: input.indicators.atr14,
    swingLow20: input.swingLowSource === "donchian20" ? indicatorsV2.donchian20.low : input.indicators.swing20.low,
    candles: input.candles,
    indicatorsV2,
    regime: regime.regime,
    atrPctPercentile: indicatorsV2.atrPctPercentile,
    p95AbsGapPct: indicatorsV2.p95AbsGapPct,
    high52Week: indicatorsV2.high52Week,
    bollingerUpper20: input.indicators.bollinger20.upper,
    maxLossPct: input.maxLossPct,
    usdMyrRate: input.usdMyrRate ?? null,
    feeQuantity: input.feeQuantity ?? null,
    targetPolicy: input.targetPolicy,
  });
  return { indicatorsV2, regime, bracketV2 };
}
