import type { MarketRegime } from "./regime";
import type { InstrumentStrategy } from "./instrument-config";

export type FeatureKey =
  | "trend_ma" | "trend_slope" | "breakout"
  | "momentum_rsi" | "momentum_macd"
  | "rel_strength" | "volume_conf" | "risk_room" | "reward_room" | "news";

export type FeatureFamily = "trend" | "momentum" | "relative_strength" | "volume" | "risk" | "news";

export const FEATURE_FAMILY: Record<FeatureKey, FeatureFamily> = {
  trend_ma: "trend",
  trend_slope: "trend",
  breakout: "trend",
  momentum_rsi: "momentum",
  momentum_macd: "momentum",
  rel_strength: "relative_strength",
  volume_conf: "volume",
  risk_room: "risk",
  reward_room: "risk",
  news: "news",
};

type WeightedFeature = Exclude<FeatureKey, "news">;
type RegimeWeights = Record<WeightedFeature, number>;

export const DEFAULT_FEATURE_WEIGHTS: Record<Exclude<MarketRegime, "UNKNOWN">, RegimeWeights> = {
  TREND_UP: {
    trend_ma: 0.20, trend_slope: 0.15, breakout: 0.10,
    momentum_rsi: 0.10, momentum_macd: 0.10, rel_strength: 0.15,
    volume_conf: 0.05, risk_room: 0.10, reward_room: 0.05,
  },
  TREND_DOWN: {
    trend_ma: 0.25, trend_slope: 0.20, breakout: 0.05,
    momentum_rsi: 0.10, momentum_macd: 0.10, rel_strength: 0.15,
    volume_conf: 0.05, risk_room: 0.05, reward_room: 0.05,
  },
  RANGE: {
    trend_ma: 0.05, trend_slope: 0.05, breakout: 0.10,
    momentum_rsi: 0.25, momentum_macd: 0.05, rel_strength: 0.10,
    volume_conf: 0.10, risk_room: 0.20, reward_room: 0.10,
  },
  TRANSITION: {
    trend_ma: 0.15, trend_slope: 0.10, breakout: 0.05,
    momentum_rsi: 0.15, momentum_macd: 0.10, rel_strength: 0.15,
    volume_conf: 0.05, risk_room: 0.15, reward_room: 0.10,
  },
};

export function weightsForRegime(regime: MarketRegime): Partial<Record<FeatureKey, number>> {
  return regime === "UNKNOWN" ? {} : DEFAULT_FEATURE_WEIGHTS[regime];
}


export type DecisionFeatureWeights = Record<FeatureKey, number>;

const THESIS_MULTIPLIERS: Record<InstrumentStrategy, Partial<Record<WeightedFeature, number>>> = {
  trend: { trend_ma: 1.15, trend_slope: 1.15, breakout: 1.10, risk_room: 0.95 },
  pullback: { trend_ma: 0.90, trend_slope: 0.90, breakout: 0.80, momentum_rsi: 1.25, momentum_macd: 1.10, volume_conf: 1.10, risk_room: 1.15, reward_room: 1.10 },
  value: { trend_ma: 0.70, trend_slope: 0.65, breakout: 0.60, momentum_rsi: 0.80, momentum_macd: 0.80, rel_strength: 1.10, risk_room: 1.25, reward_room: 1.25 },
  income: { trend_ma: 0.70, trend_slope: 0.65, breakout: 0.60, momentum_rsi: 0.80, momentum_macd: 0.80, rel_strength: 1.10, risk_room: 1.25, reward_room: 1.25 },
  unknown: {},
};

/** Decision v2 uses the regime table, applies a small thesis overlay, then normalises the technical weights. */
export function decisionWeightsFor(regime: MarketRegime, strategy: InstrumentStrategy): DecisionFeatureWeights {
  const empty: DecisionFeatureWeights = {
    trend_ma: 0, trend_slope: 0, breakout: 0, momentum_rsi: 0, momentum_macd: 0,
    rel_strength: 0, volume_conf: 0, risk_room: 0, reward_room: 0, news: 0,
  };
  if (regime === "UNKNOWN") return empty;
  const base = DEFAULT_FEATURE_WEIGHTS[regime];
  const multipliers = THESIS_MULTIPLIERS[strategy] ?? {};
  const adjusted = {} as Record<WeightedFeature, number>;
  let baseTotal = 0, adjustedTotal = 0;
  for (const [key, weight] of Object.entries(base) as Array<[WeightedFeature, number]>) {
    baseTotal += weight;
    adjusted[key] = weight * (multipliers[key] ?? 1);
    adjustedTotal += adjusted[key];
  }
  const scale = adjustedTotal > 0 ? baseTotal / adjustedTotal : 1;
  return {
    ...empty,
    ...Object.fromEntries(Object.entries(adjusted).map(([key, value]) => [key, value * scale])),
    news: 0.05,
  } as DecisionFeatureWeights;
}
