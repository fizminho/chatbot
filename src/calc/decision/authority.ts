import type { ManagementAdvice } from "../management";
import type { DecisionV2 } from "./types";

/**
 * Applies the V2 action to the existing user-facing management contract.
 * Existing stop, data-quality and limited-history safeguards remain authoritative.
 * Stops, brackets, sizing and exit quantities are deliberately not changed here.
 */
export function applyDecisionV2Authority(
  management: ManagementAdvice,
  decision: DecisionV2 | null,
): ManagementAdvice {
  if (!decision) return management;

  // Preserve the existing defensive response for safety-critical V1 states.
  if (management.status === "stop_breached" || management.status === "stop_watch") {
    return { ...management, actionLabel: "Reduce Risk" };
  }
  if (management.status === "review_risk") {
    return { ...management, actionLabel: "Exit Review" };
  }
  if (management.status === "ipo_early_stage" || management.status === "limited_history" ||
      management.status === "insufficient_data") {
    return { ...management, actionLabel: "Wait" };
  }

  const labels: Record<DecisionV2["action"], ManagementAdvice["actionLabel"]> = {
    ADD_CANDIDATE: "Add Candidate",
    HOLD: "Hold",
    HOLD_NO_ADD: "Hold",
    WATCH: "Hold",
    TRIM_REVIEW: "Reduce Risk",
    REDUCE_RISK: "Reduce Risk",
    EXIT_REVIEW: "Exit Review",
    WAIT: "Wait",
    WAIT_DATA: "Wait",
  };
  const descriptions: Record<DecisionV2["action"], string> = {
    ADD_CANDIDATE: "Entry-quality conditions passed. Review the thesis and portfolio constraints; this is an advisory candidate, not an order.",
    HOLD: "The deterministic evidence supports maintaining the existing position for now.",
    HOLD_NO_ADD: "Maintain the existing position, but do not add exposure while the portfolio constraint remains active.",
    WATCH: "Continue monitoring. The evidence does not justify a more decisive action.",
    TRIM_REVIEW: "Review whether reducing exposure is appropriate in light of the negative evidence.",
    REDUCE_RISK: "The risk controls indicate that exposure deserves prompt review.",
    EXIT_REVIEW: "Review the original thesis and whether the position should remain in the portfolio.",
    WAIT: "Wait for fresher or more complete evidence before changing the position assessment.",
    WAIT_DATA: "A reliable position assessment is unavailable. Resolve the missing or invalid data first.",
  };
  const actionName = decision.action.replace(/_/g, " ").toLowerCase();
  return {
    ...management,
    title: "Decision v2: " + actionName,
    action: descriptions[decision.action],
    actionLabel: labels[decision.action],
    reasons: [...management.reasons, "User-facing management action is mapped from deterministic Decision Engine v2."],
  };
}
