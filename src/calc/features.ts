import type { IndicatorSnapshotV2 } from "./indicators-v2";
import type { MarketRegime } from "./regime";
import { FEATURE_FAMILY, weightsForRegime, type FeatureFamily, type FeatureKey } from "./weights";

export interface V2FeatureSet {
  regime: MarketRegime;
  values: Record<FeatureKey, number | null>;
  families: Record<Exclude<FeatureFamily, "news">, { contribution: number | null; weight: number; coverage: number }>;
  news: number | null;
  researchComposite: number | null;
  weightCoverage: number;
}

function clamp(value: number, minimum = -1, maximum = 1): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function optional(value: number | null, transform: (input: number) => number): number | null {
  return value === null || !Number.isFinite(value) ? null : clamp(transform(value));
}

function momentumRsi(rsi: number | null, regime: MarketRegime): number | null {
  if (rsi === null || !Number.isFinite(rsi) || regime === "UNKNOWN") return null;
  if (regime === "TREND_UP") {
    if (rsi < 40) return clamp((rsi - 40) / 40);
    if (rsi <= 50) return 0.25 + ((rsi - 40) / 10) * 0.25;
    if (rsi <= 70) return 0.5 + ((rsi - 50) / 20) * 0.3;
    if (rsi <= 80) return 0.8;
    return 0.5; // Overbought reduces conviction; it is not a bearish vote.
  }
  if (regime === "TREND_DOWN") return clamp((rsi - 50) / 50); // Oversold stays negative, not bullish by itself.
  if (regime === "RANGE") return clamp((50 - rsi) / 20);
  return clamp((50 - rsi) / 50);
}

function rewardRoom(riskReward: number | null): number | null {
  if (riskReward === null || !Number.isFinite(riskReward)) return null;
  if (riskReward < 1) return -1;
  if (riskReward < 2) return -1 + (riskReward - 1) * 1.3;
  if (riskReward < 3) return 0.3 + (riskReward - 2) * 0.5;
  return 0.8;
}

function riskRoom(distanceAtr: number | null): number | null {
  if (distanceAtr === null || !Number.isFinite(distanceAtr)) return null;
  if (distanceAtr <= 0.5) return -1;
  if (distanceAtr >= 2.5) return 0.5;
  return -1 + ((distanceAtr - 0.5) / 2) * 1.5;
}

export function calculateV2Features(input: {
  indicators: IndicatorSnapshotV2;
  regime: MarketRegime;
  stopLoss: number | null;
  riskReward1: number | null;
  newsSignal?: number | null;
}): V2FeatureSet {
  const v = input.indicators;
  const stopDistanceAtr = v.close !== null && input.stopLoss !== null && v.atr14 !== null && v.atr14 > 0
    ? (v.close - input.stopLoss) / v.atr14 : null;
  const upDown = v.upDownVolumeRatio;
  const values: Record<FeatureKey, number | null> = {
    trend_ma: optional(v.distanceSma60Atr, value => value / 2),
    trend_slope: optional(v.sma20SlopeAtr, value => value / 0.15),
    breakout: optional(v.donchian20.position, value => (value - 0.5) * 2),
    momentum_rsi: momentumRsi(v.rsi14, input.regime),
    momentum_macd: v.macd.histogram === null || v.atr14 === null || v.atr14 <= 0 ? null : clamp(
      Math.sign(v.macd.histogram) * Math.min(1, Math.abs(v.macd.histogram) / v.atr14 * 3) * 0.7 +
      (v.macd.histogramSlope === null ? 0 : clamp(v.macd.histogramSlope / v.atr14 * 3) * 0.3),
    ),
    rel_strength: optional(v.relativeStrength60, value => value / 0.10),
    volume_conf: !v.volumeAvailable ? 0 : upDown !== null && Number.isFinite(upDown) ? clamp((upDown - 1) / (upDown + 1))
      : (v.upVolume20 ?? 0) > 0 ? 1 : (v.downVolume20 ?? 0) > 0 ? -1 : 0,
    risk_room: riskRoom(stopDistanceAtr),
    reward_room: rewardRoom(input.riskReward1),
    news: input.newsSignal === null || input.newsSignal === undefined ? null
      : Math.max(-0.15, Math.min(0.15, Number.isFinite(input.newsSignal) ? input.newsSignal : 0)),
  };

  const weights = weightsForRegime(input.regime);
  const familyNames: Array<Exclude<FeatureFamily, "news">> = ["trend", "momentum", "relative_strength", "volume", "risk"];
  const families = {} as V2FeatureSet["families"];
  let weightedTotal = 0, activeWeight = 0, totalWeight = 0;
  for (const weight of Object.values(weights)) totalWeight += weight;
  for (const family of familyNames) {
    let contribution = 0, familyWeight = 0, availableWeight = 0;
    for (const [key, weight] of Object.entries(weights) as Array<[FeatureKey, number]>) {
      if (FEATURE_FAMILY[key] !== family) continue;
      familyWeight += weight;
      const value = values[key];
      if (value === null) continue;
      contribution += value * weight;
      availableWeight += weight;
    }
    const capped = familyWeight > 0 && availableWeight > 0 ? clamp(contribution, -familyWeight, familyWeight) : null;
    families[family] = {
      contribution: capped,
      weight: familyWeight,
      coverage: familyWeight > 0 ? availableWeight / familyWeight : 0,
    };
    if (capped !== null) {
      weightedTotal += capped;
      activeWeight += availableWeight;
    }
  }
  return {
    regime: input.regime,
    values,
    families,
    news: values.news,
    researchComposite: activeWeight > 0 ? clamp(weightedTotal / activeWeight) : null,
    weightCoverage: totalWeight > 0 ? activeWeight / totalWeight : 0,
  };
}
