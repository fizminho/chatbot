export type VolatilityClassV2 = "low" | "normal" | "high";

export interface VolatilityClassification {
  volatilityClass: VolatilityClassV2;
  atrPct: number | null;
  atrPctPercentile: number | null;
  source: "absolute_and_percentile" | "absolute_only" | "unavailable";
  note: string;
}

/** ATR% thresholds are 1.5% (low) and 4.0% (high); rolling percentile extremes override them. */
export function classifyVolatility(input: {
  close: number | null;
  atr14: number | null;
  atrPctPercentile: number | null;
}): VolatilityClassification {
  const atrPct = input.close !== null && input.atr14 !== null &&
    Number.isFinite(input.close) && Number.isFinite(input.atr14) &&
    input.close > 0 && input.atr14 > 0 ? input.atr14 / input.close * 100 : null;
  if (atrPct === null) {
    return { volatilityClass: "normal", atrPct: null, atrPctPercentile: input.atrPctPercentile,
      source: "unavailable", note: "Volatility class is provisional because ATR% is unavailable." };
  }
  if (input.atrPctPercentile !== null && Number.isFinite(input.atrPctPercentile)) {
    if (input.atrPctPercentile >= 80) {
      return { volatilityClass: "high", atrPct, atrPctPercentile: input.atrPctPercentile,
        source: "absolute_and_percentile", note: "High volatility: ATR% percentile is at or above 80." };
    }
    if (input.atrPctPercentile <= 20) {
      return { volatilityClass: "low", atrPct, atrPctPercentile: input.atrPctPercentile,
        source: "absolute_and_percentile", note: "Low volatility: ATR% percentile is at or below 20." };
    }
  }
  const volatilityClass: VolatilityClassV2 = atrPct < 1.5 ? "low" : atrPct >= 4 ? "high" : "normal";
  return { volatilityClass, atrPct, atrPctPercentile: input.atrPctPercentile,
    source: input.atrPctPercentile === null ? "absolute_only" : "absolute_and_percentile",
    note: "Volatility class uses ATR% with the 1.5% low and 4.0% high thresholds." };
}
