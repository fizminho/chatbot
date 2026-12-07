import type { IndicatorSnapshotV2 } from "../indicators-v2";
import type { MarketRegime } from "../regime";
import type { V2FeatureSet } from "../features";
import type { BracketV2Result } from "../brackets-v2";

export type ActionV2 =
  | "ADD_CANDIDATE" | "HOLD" | "HOLD_NO_ADD" | "WATCH"
  | "TRIM_REVIEW" | "REDUCE_RISK" | "EXIT_REVIEW" | "WAIT" | "WAIT_DATA";
export type ConvictionV2 = "high" | "medium" | "low" | "none";
export type DecisionTransition = "unchanged" | "escalated" | "de-escalated" | "held_by_hysteresis";

export interface DecisionHistory {
  action: ActionV2;
  score: number | null;
  asOfDate: string;
  entryQualityMet?: boolean;
  hasActiveGate?: boolean;
}
export interface DecisionExplanationItem {
  key: string;
  contribution: number;
  text: string;
}
export interface DecisionV2 {
  policyVersion: "decision_v2.0";
  ticker: string;
  asOfDate: string;
  action: ActionV2;
  legacyActionLabel: "Hold" | "Wait" | "Add Candidate" | "Reduce Risk" | "Exit Review";
  legacyNewsDecision: "reduce_risk" | "hold" | "wait" | "review_thesis";
  score: number | null;
  conviction: ConvictionV2;
  coverage: number;
  regime: MarketRegime;
  highVol: boolean;
  gatesTriggered: string[];
  /** Every active condition that prevents an add candidate. */
  addBlockers: string[];
  /** Non-binding observations, such as a stalled position. */
  advisories: string[];
  drivers: DecisionExplanationItem[];
  counterEvidence: DecisionExplanationItem[];
  invalidation: { level: number | null; basis: string };
  reviewTriggers: Array<{ condition: string; level: number | null }>;
  nextReview: string;
  dataQualityFlags: string[];
  previousAction: ActionV2 | null;
  transition: DecisionTransition;
  isProbability: false;
  /** Add-candidate qualification is retained for audit and two-snapshot confirmation. */
  entryQualityMet: boolean;
}
export interface DecisionInput {
  ticker: string;
  asOfDate: string | null;
  quantity: number;
  close: number | null;
  stopLoss: number | null;
  freshness: "fresh" | "stale" | "unknown";
  managementStatus: string;
  analysisMode: string;
  barsAvailable: number;
  strategy: "trend" | "pullback" | "value" | "income" | "unknown";
  regime: MarketRegime;
  indicators: IndicatorSnapshotV2 | null;
  features: V2FeatureSet | null;
  bracketV2: BracketV2Result | null;
  combinedNavComplete: boolean;
  combinedWeightPct: number | null;
  aggregateStopExposurePct: number | null;
  projectedAddQuantity: number | null;
  projectedCombinedWeightPct: number | null;
  projectedStopExposurePct: number | null;
  riskContributionRank: number | null;
  nextEventDate: string | null;
  /** null means no reliable news assessment was available, not "no negative news". */
  negativeMaterialNews: boolean | null;
  /** Negative headline tone without a material topic; blocks additions but never forces a defensive action. */
  negativeNewsTone?: boolean;
  /** Trading sessions held in the current purchase cycle, when known. */
  barsHeld?: number | null;
  /** Current return from average cost measured in ATR units, when known. */
  positionReturnAtr?: number | null;
  previousDecisions: DecisionHistory[];
}
export interface DecisionQueueCandidate {
  ticker: string;
  decision: DecisionV2;
  stopBreached: boolean;
  stopWithinHalfAtr: boolean;
  concentrationOver25: boolean;
  tpPlanPending: boolean;
  riskContributionRank: number | null;
  staleData: boolean;
}
export interface DecisionQueueItem {
  ticker: string;
  action: ActionV2;
  priority: number;
  reasons: string[];
}
