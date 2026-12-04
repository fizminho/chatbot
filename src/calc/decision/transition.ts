import type { ActionV2, DecisionHistory, DecisionTransition } from "./types";

const DEFENSIVENESS: Record<ActionV2, number> = {
  ADD_CANDIDATE: 0, HOLD: 1, HOLD_NO_ADD: 2, WATCH: 2,
  WAIT: 2, WAIT_DATA: 2, TRIM_REVIEW: 3, REDUCE_RISK: 4, EXIT_REVIEW: 5,
};

export interface TransitionResult {
  action: ActionV2;
  transition: DecisionTransition;
}

/** Pure anti-whipsaw state transition. History is supplied by the caller, never read here. */
export function applyDecisionHysteresis(input: {
  candidate: ActionV2;
  score: number | null;
  entryQualityMet: boolean;
  forcedByGate: boolean;
  previousDecisions: DecisionHistory[];
}): TransitionResult {
  const previous = input.previousDecisions[0];
  if (input.forcedByGate) {
    if (!previous) return { action: input.candidate, transition: "unchanged" };
    if (DEFENSIVENESS[input.candidate] < DEFENSIVENESS[previous.action]) {
      return { action: previous.action, transition: "held_by_hysteresis" };
    }
    return {
      action: input.candidate,
      transition: DEFENSIVENESS[input.candidate] > DEFENSIVENESS[previous.action] ? "escalated" : "unchanged",
    };
  }
  if (!previous) {
    if (input.candidate === "ADD_CANDIDATE" || input.candidate === "TRIM_REVIEW") {
      return { action: "WATCH", transition: "held_by_hysteresis" };
    }
    return { action: input.candidate, transition: "unchanged" };
  }

  if (input.candidate === "ADD_CANDIDATE") {
    const confirmed = input.entryQualityMet && input.score !== null && input.score >= 0.45 &&
      previous.entryQualityMet === true && previous.score !== null && previous.score >= 0.45;
    return confirmed
      ? { action: "ADD_CANDIDATE", transition: previous.action === "ADD_CANDIDATE" ? "unchanged" : "escalated" }
      : { action: previous.action, transition: "held_by_hysteresis" };
  }

  const priorRank = DEFENSIVENESS[previous.action];
  const candidateRank = DEFENSIVENESS[input.candidate];
  if (candidateRank > priorRank) {
    if (input.score !== null && input.score <= -0.45) return { action: input.candidate, transition: "escalated" };
    if (input.score !== null && input.score <= -0.25 && previous.score !== null && previous.score <= -0.25) {
      return { action: input.candidate, transition: "escalated" };
    }
    return { action: previous.action, transition: "held_by_hysteresis" };
  }
  if (candidateRank < priorRank) {
    const recoveryThreshold = previous.action === "TRIM_REVIEW" ? -0.15 :
      previous.action === "REDUCE_RISK" ? -0.35 : previous.action === "EXIT_REVIEW" ? -0.6 : 0.1;
    const recoveredTwice = previous.hasActiveGate !== true && input.score !== null && input.score >= recoveryThreshold &&
      previous.score !== null && previous.score >= recoveryThreshold;
    return recoveredTwice
      ? { action: input.candidate, transition: "de-escalated" }
      : { action: previous.action, transition: "held_by_hysteresis" };
  }
  return { action: input.candidate, transition: "unchanged" };
}
