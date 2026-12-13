import type { ManagementAdvice } from "../management";
import type { DecisionV2 } from "./types";

/**
 * Applies the decision-engine action to the user-facing management contract.
 *
 * Level-based safety states (stop reached / close to stop) and data-maturity states
 * (IPO, limited history, insufficient data) outrank the score. A weak TP1 reward/risk
 * on a mature (standard-mode) position is evidence the engine already scores through
 * its reward_room feature, so it no longer forces an Exit Review by itself.
 * Stops, brackets, sizing and exit quantities are deliberately not changed here.
 */
export function applyDecisionAuthority(
  management: ManagementAdvice,
  decision: DecisionV2 | null,
  analysisMode: "standard" | "limited_history" | "ipo_early_stage" = "standard",
): ManagementAdvice {
  if (!decision) return management;

  if (management.status === "stop_breached") {
    return { ...management, title: "Stop-loss breached", action: "The latest daily close is at or below the effective stop. Review exiting the position; do not add or average down.", actionLabel: "Exit Review" };
  }
  if (management.status === "stop_watch") {
    return { ...management, actionLabel: "Reduce Risk" };
  }
  if (management.status === "review_risk" && analysisMode !== "standard") {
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
    title: "Decision: " + actionName,
    action: descriptions[decision.action],
    actionLabel: labels[decision.action],
    reasons: [...management.reasons, "The user-facing action is produced by the deterministic decision engine."],
  };
}
