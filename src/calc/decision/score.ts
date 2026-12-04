import type { ConvictionV2 } from "./types";
import type { V2FeatureSet } from "../features";

export interface DecisionScore {
  score: number | null;
  coverage: number;
  agreementFactor: number;
  conviction: ConvictionV2;
}
const clamp = (value: number, low = -1, high = 1) => Math.max(low, Math.min(high, value));

export function calculateDecisionScore(features: V2FeatureSet | null, negativeMaterialNews: boolean | null): DecisionScore {
  if (!features || features.researchComposite === null || !Number.isFinite(features.researchComposite)) {
    return { score: null, coverage: features?.weightCoverage ?? 0, agreementFactor: 0, conviction: "none" };
  }
  const score = clamp(features.researchComposite + (negativeMaterialNews === true ? -0.15 : 0));
  const families = Object.values(features.families).filter(item =>
    item.contribution !== null && Number.isFinite(item.contribution) && item.weight > 0
  );
  const activeWeight = families.reduce((sum, item) => sum + item.weight, 0);
  const matchingWeight = families.reduce((sum, item) =>
    sum + (score > 0 && item.contribution! > 0 || score < 0 && item.contribution! < 0 ? item.weight : 0), 0);
  const agreementFactor = activeWeight > 0 ? matchingWeight / activeWeight : 0;
  const convictionValue = Math.abs(score) * features.weightCoverage * agreementFactor;
  let conviction: ConvictionV2 = convictionValue >= 0.6 ? "high" : convictionValue >= 0.35 ? "medium" : "low";
  if (features.weightCoverage < 0.6) conviction = "low";
  return {
    score,
    coverage: Math.max(0, Math.min(1, features.weightCoverage)),
    agreementFactor,
    conviction,
  };
}
