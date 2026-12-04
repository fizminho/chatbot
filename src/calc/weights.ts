import type { MarketRegime } from "./regime";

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
