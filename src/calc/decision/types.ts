import type { FeatureKey } from "../weights";
import type { InstrumentStrategy } from "../instrument-config";
import type { MarketRegime, RegimeAssessment } from "../regime";
import type { V2FeatureSet } from "../features";
import type { BracketV2Result } from "../brackets-v2";
import type { ManagementAdvice } from "../management";

export type DecisionActionV2 =
  | "ADD_CANDIDATE" | "HOLD" | "HOLD_NO_ADD" | "WATCH"
  | "WAIT" | "WAIT_DATA" | "TRIM_REVIEW" | "REDUCE_RISK" | "EXIT_REVIEW";
export type DecisionConviction = "high" | "medium" | "low" | "unavailable";
export type DecisionTransition = "new" | "unchanged" | "escalated" | "de_escalated" | "held_by_hysteresis";

export interface PreviousDecisionV2 {
  asOfDate: string;
  action: DecisionActionV2;
  candidateAction: DecisionActionV2;
  score: number | null;
  coverage: number | null;
  gatesTriggered: string[];
}

export interface DecisionGateV2 {
  code: "G1_DATA_INVALID" | "G2_STOP_BREACH" | "G3_STALE" | "G4_LIMITED_HISTORY" |
    "G5_CONCENTRATION" | "G6_PORTFOLIO_RISK" | "G7_EVENT" | "G_NEWS_MATERIAL_NEGATIVE" |
    "G_ADD_HYSTERESIS" | "G_TRIM_HYSTERESIS";
  reason: string;
  action: DecisionActionV2;
}

export interface DecisionFeatureContribution {
  feature: FeatureKey;
  value: number;
  weight: number;
  contribution: number;
}

export interface DecisionV2 {
  policyVersion: "decision_v2.0";
  ticker: string;
  asOfDate: string;
  action: DecisionActionV2;
  candidateAction: DecisionActionV2;
  legacyActionLabel: ManagementAdvice["actionLabel"];
  score: number | null;
  conviction: DecisionConviction;
  convictionValue: number | null;
  coverage: number;
  agreementFactor: number | null;
  regime: MarketRegime;
  regimeCandidate: MarketRegime;
  regimeConfirmed: boolean;
  highVol: boolean | null;
  transition: DecisionTransition;
  previousAction: DecisionActionV2 | null;
  gatesTriggered: DecisionGateV2[];
  drivers: DecisionFeatureContribution[];
  counterEvidence: DecisionFeatureContribution[];
  featureWeights: Record<FeatureKey, number>;
  featureContributions: DecisionFeatureContribution[];
  invalidationLevel: number | null;
  invalidationBasis: string | null;
  reviewTriggers: string[];
  nextReview: string;
  dataQualityFlags: string[];
  newsSignal: string | null;
  newsDecision: "review_thesis" | null;
  combinedWeightPct: number | null;
  projectedWeightPct: number | null;
  portfolioStopExposurePct: number | null;
  projectedStopExposurePct: number | null;
  riskContributionRank: number | null;
  riskContributionPct: number | null;
  isProbability: false;
  note: string;
}

export interface DecisionV2Input {
  ticker: string;
  asOfDate: string;
  assetType: "equity" | "etf" | "mmf";
  quantity: number;
  averageCost: number;
  last: number | null;
  atr14: number | null;
  barsAvailable: number;
  analysisMode: "standard" | "limited_history" | "ipo_early_stage";
  freshnessStatus: "fresh" | "stale" | "unknown" | "not_applicable";
  bracketV2: BracketV2Result | null;
  trailingStop: number | null;
  regime: RegimeAssessment | null;
  features: V2FeatureSet | null;
  strategy: InstrumentStrategy;
  legacyActionLabel: ManagementAdvice["actionLabel"];
  managementStatus: ManagementAdvice["status"];
  combinedNavComplete: boolean;
  combinedWeightPct: number | null;
  projectedWeightPct: number | null;
  portfolioStopExposurePct: number | null;
  projectedStopExposurePct: number | null;
  portfolioStopExposureComplete: boolean;
  positionStopExposurePct: number | null;
  riskContributionPct: number | null;
  riskContributionRank: number | null;
  sizingAvailable: boolean;
  maximumAdditionalQuantity: number | null;
  distanceSma20Atr: number | null;
  donchian20Position: number | null;
  volumeRatio: number | null;
  relativeStrength60: number | null;
  pullbackWithin1Atr: boolean;
  breakoutConfirmed: boolean;
  rangeSupportStabilized: boolean;
  nextEventDate: string | null;
  tradingDaysToEvent: number | null;
  newsSignal?: string | null;
  materialNegativeNews?: boolean;
  previousDecisions?: PreviousDecisionV2[];
}

export interface ActionQueueItemV2 {
  ticker: string;
  action: DecisionActionV2;
  priority: number;
  reason: string;
  score: number | null;
  conviction: DecisionConviction;
  reviewTriggers: string[];
  riskContributionRank: number | null;
  combinedWeightPct: number | null;
}
