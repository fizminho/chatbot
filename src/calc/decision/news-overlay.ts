import type { DecisionGateV2, DecisionV2 } from "./types";

export interface MaterialNewsOverlay {
  signal: string | null;
  materialNegative: boolean;
}

const HARD_GATE_CODES: ReadonlySet<DecisionGateV2["code"]> = new Set(["G1_DATA_INVALID","G2_STOP_BREACH","G3_STALE","G4_LIMITED_HISTORY","G5_CONCENTRATION","G6_PORTFOLIO_RISK","G7_EVENT"]);

const ACTION_RANK: Record<DecisionV2["action"], number> = {
  ADD_CANDIDATE: 1, HOLD: 2, WATCH: 3, WAIT: 4, HOLD_NO_ADD: 5,
  TRIM_REVIEW: 6, EXIT_REVIEW: 7, REDUCE_RISK: 8, WAIT_DATA: 9,
};

export function applyMaterialNewsOverlay(decision: DecisionV2, news: MaterialNewsOverlay): DecisionV2 {
  const dataQualityFlags = decision.dataQualityFlags.filter(flag => flag !== "news_not_supplied_to_decision_snapshot");
  if (news.signal === "unavailable") dataQualityFlags.push("news_coverage_unavailable");
  if (news.signal === "no_recent_articles") dataQualityFlags.push("no_recent_headlines_returned");
  if (!news.materialNegative) return { ...decision, newsSignal: news.signal, dataQualityFlags };
  const gateCodes = new Set(decision.gatesTriggered.map(g => g.code));
  const alreadyGated = decision.gatesTriggered.some(gate => HARD_GATE_CODES.has(gate.code));
  const candidateAction = alreadyGated || ACTION_RANK[decision.candidateAction] >= ACTION_RANK.TRIM_REVIEW
    ? decision.candidateAction : "TRIM_REVIEW";
  const action = alreadyGated || ACTION_RANK[decision.action] >= ACTION_RANK.TRIM_REVIEW
    ? decision.action : "TRIM_REVIEW";
  const changed = action !== decision.action;
  const gatesTriggered = gateCodes.has("G_NEWS_MATERIAL_NEGATIVE") ? decision.gatesTriggered : [
    ...decision.gatesTriggered,
    { code: "G_NEWS_MATERIAL_NEGATIVE" as const, reason: "Material negative news requires thesis review; news cannot override higher-priority data, stop or portfolio gates.", action: "TRIM_REVIEW" as const },
  ];
  const reviewTriggers = decision.reviewTriggers.includes("Material negative news requires thesis review.")
    ? decision.reviewTriggers : [...decision.reviewTriggers, "Material negative news requires thesis review."];
  return {
    ...decision,
    action,
    candidateAction,
    transition: changed ? "escalated" : decision.transition,
    gatesTriggered,
    reviewTriggers,
    newsSignal: news.signal,
    newsDecision: "review_thesis",
    dataQualityFlags,
  };
}
