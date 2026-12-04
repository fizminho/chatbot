import type { V2FeatureSet } from "../features";
import type { DecisionFeatureContribution } from "./types";
import type { DecisionFeatureWeights } from "../weights";
import type { FeatureFamily, FeatureKey } from "../weights";

const FAMILY_FEATURES: Record<FeatureFamily, FeatureKey[]> = {
  trend: ["trend_ma", "trend_slope", "breakout"],
  momentum: ["momentum_rsi", "momentum_macd"],
  relative_strength: ["rel_strength"],
  volume: ["volume_conf"],
  risk: ["risk_room", "reward_room"],
  news: ["news"],
};

export interface DecisionFeatureScore {
  score: number | null;
  coverage: number;
  agreementFactor: number | null;
  contributions: DecisionFeatureContribution[];
  drivers: DecisionFeatureContribution[];
  counterEvidence: DecisionFeatureContribution[];
}

export function scoreDecisionFeatures(features: V2FeatureSet | null, weights: DecisionFeatureWeights): DecisionFeatureScore {
  const totalWeight = Object.values(weights).reduce((sum, value) => sum + value, 0);
  if (!features || totalWeight <= 0) {
    return { score: null, coverage: 0, agreementFactor: null, contributions: [], drivers: [], counterEvidence: [] };
  }
  const contributions: DecisionFeatureContribution[] = [];
  let weightedTotal = 0;
  let activeWeight = 0;
  for (const [feature, weight] of Object.entries(weights) as Array<[FeatureKey, number]>) {
    const value = features.values[feature];
    if (weight <= 0 || value === null || !Number.isFinite(value)) continue;
    weightedTotal += value * weight;
    activeWeight += weight;
    contributions.push({ feature, value, weight, contribution: value * weight });
  }
  if (activeWeight <= 0) {
    return { score: null, coverage: 0, agreementFactor: null, contributions: [], drivers: [], counterEvidence: [] };
  }
  const score = Math.max(-1, Math.min(1, weightedTotal / activeWeight));
  const familyVotes = (Object.entries(FAMILY_FEATURES) as Array<[FeatureFamily, FeatureKey[]]>).map(([family, keys]) => {
    const familyItems = contributions.filter(item => keys.includes(item.feature));
    const weight = familyItems.reduce((sum, item) => sum + item.weight, 0);
    const contribution = familyItems.reduce((sum, item) => sum + item.contribution, 0);
    return { family, weight, score: weight > 0 ? contribution / weight : null };
  }).filter(item => item.score !== null);
  const familyWeight = familyVotes.reduce((sum, item) => sum + item.weight, 0);
  const alignedWeight = familyVotes.reduce((sum, item) => {
    if (score > 0 && item.score! > 0) return sum + item.weight;
    if (score < 0 && item.score! < 0) return sum + item.weight;
    if (item.score === 0) return sum + item.weight * 0.5;
    return sum;
  }, 0);
  const agreementFactor = familyWeight > 0 ? alignedWeight / familyWeight : null;
  const ordered = [...contributions].sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));
  const drivers = ordered.filter(item => score >= 0 ? item.contribution > 0 : item.contribution < 0).slice(0, 3);
  const counterEvidence = ordered.filter(item => score >= 0 ? item.contribution < 0 : item.contribution > 0).slice(0, 2);
  return {
    score,
    coverage: Math.max(0, Math.min(1, activeWeight / totalWeight)),
    agreementFactor,
    contributions: ordered,
    drivers,
    counterEvidence,
  };
}

export function buildReviewTriggers(input: {
  stopDistanceAtr: number | null;
  tp1Reached: boolean;
  tp2Reached: boolean;
  concentrationPct: number | null;
  portfolioStopExposurePct: number | null;
  eventWithin3TradingDays: boolean;
  stale: boolean;
  materialNegativeNews: boolean;
  regimeConfirmed: boolean;
  targetMissing: boolean;
}): string[] {
  const triggers: string[] = [];
  if (input.stopDistanceAtr !== null && input.stopDistanceAtr <= 0.5) triggers.push("Stop is within 0.5 ATR of the latest close.");
  if (input.tp2Reached) triggers.push("TP2 reference has been reached; review the remaining position.");
  else if (input.tp1Reached) triggers.push("TP1 reference has been reached; review staged-profit handling.");
  if (input.concentrationPct !== null && input.concentrationPct > 25) triggers.push("Combined NAV concentration exceeds 25%; review trimming.");
  if (input.portfolioStopExposurePct !== null && input.portfolioStopExposurePct > 5) triggers.push("Portfolio stop exposure exceeds the 5% NAV cap.");
  if (input.eventWithin3TradingDays) triggers.push("A configured event is within three estimated trading days.");
  if (input.stale) triggers.push("Market data is stale or its freshness is unknown.");
  if (input.materialNegativeNews) triggers.push("Material negative news requires thesis review.");
  if (!input.regimeConfirmed) triggers.push("Market regime is not yet confirmed by two daily closes.");
  if (input.targetMissing) triggers.push("No clean structural TP1 is available.");
  return triggers;
}

export function nextReviewText(eventDate: string | null, eventWithin3TradingDays: boolean): string {
  return eventWithin3TradingDays && eventDate
    ? `Review after the configured event on ${eventDate}.`
    : "Review after the next confirmed daily close.";
}
