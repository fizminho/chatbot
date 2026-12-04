import { weightsForRegime } from "../weights";
import type { V2FeatureSet } from "../features";
import type { DecisionExplanationItem } from "./types";
import type { MarketRegime } from "../regime";

const LABELS: Record<string, string> = {
  trend_ma: "Price position versus SMA60",
  trend_slope: "SMA20 trend slope",
  breakout: "Donchian-20 channel position",
  momentum_rsi: "Regime-adjusted RSI momentum",
  momentum_macd: "MACD momentum and slope",
  rel_strength: "Relative strength versus benchmark",
  volume_conf: "Up-volume versus down-volume",
  risk_room: "Distance to protective stop",
  reward_room: "Structural reward/risk room",
};
export function explainDecision(features: V2FeatureSet | null, regime: MarketRegime, score: number | null): {
  drivers: DecisionExplanationItem[];
  counterEvidence: DecisionExplanationItem[];
} {
  if (!features || score === null || regime === "UNKNOWN") return { drivers: [], counterEvidence: [] };
  const weights = weightsForRegime(regime);
  const rows = Object.entries(features.values).flatMap(([key, value]) => {
    const weight = weights[key as keyof typeof weights] ?? 0;
    if (value === null || !Number.isFinite(value) || weight <= 0) return [];
    const contribution = value * weight;
    return [{ key, contribution, text: LABELS[key] ?? key }];
  });
  const ordered = rows.sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));
  const drivers = ordered.filter(row => score >= 0 ? row.contribution > 0 : row.contribution < 0).slice(0, 3);
  const counterEvidence = ordered.filter(row => score >= 0 ? row.contribution < 0 : row.contribution > 0).slice(0, 2);
  return { drivers, counterEvidence };
}
