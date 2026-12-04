export type VolatilityClass = "low" | "normal" | "high";

/** Shared ATR%-plus-percentile classification. Null means insufficient evidence. */
export function classifyVolatility(atrPct: number | null, atrPctPercentile: number | null): VolatilityClass | null {
  if (atrPct !== null && (!Number.isFinite(atrPct) || atrPct < 0)) throw new Error("ATR percent must be finite and non-negative.");
  if (atrPctPercentile !== null && (!Number.isFinite(atrPctPercentile) || atrPctPercentile < 0 || atrPctPercentile > 100)) {
    throw new Error("ATR percentile must be between 0 and 100.");
  }
  if (atrPct === null && atrPctPercentile === null) return null;
  if ((atrPct ?? 0) >= 4 || (atrPctPercentile ?? 0) >= 80) return "high";
  if ((atrPct !== null && atrPct < 1.5) || (atrPctPercentile !== null && atrPctPercentile <= 20)) return "low";
  return "normal";
}

export function volatilityAtrMultiplier(volatility: VolatilityClass): number {
  return volatility === "low" ? 2 : volatility === "high" ? 3 : 2.5;
}
