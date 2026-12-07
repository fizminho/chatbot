import { describe, expect, it } from "vitest";
import { applyDecisionAuthority } from "../../src/calc/decision/authority";
import type { DecisionV2 } from "../../src/calc/decision/types";
import type { ManagementAdvice } from "../../src/calc/management";

const management = (status: ManagementAdvice["status"] = "monitor"): ManagementAdvice => ({
  status, title: "V1 title", action: "V1 action", reasons: ["existing reason"], flags: [],
  stopDistanceAtr: 1, actionLabel: "Hold", recoveryStatus: "not_applicable", recoverySignals: [],
});
const decision = (action: DecisionV2["action"]): DecisionV2 => ({
  policyVersion: "decision_v2.0", ticker: "TEST", asOfDate: "2026-12-05", action,
  legacyActionLabel: action === "ADD_CANDIDATE" ? "Add Candidate"
    : action === "TRIM_REVIEW" || action === "REDUCE_RISK" ? "Reduce Risk"
    : action === "EXIT_REVIEW" ? "Exit Review"
    : action === "WAIT" || action === "WAIT_DATA" ? "Wait" : "Hold",
  legacyNewsDecision: "hold", score: 0.2, conviction: "low", coverage: 0.7,
  regime: "TREND_UP", highVol: false, gatesTriggered: [], addBlockers: [], advisories: [], drivers: [], counterEvidence: [],
  invalidation: { level: 9, basis: "test" }, reviewTriggers: [], nextReview: "next daily close",
  dataQualityFlags: [], previousAction: null, transition: "unchanged", isProbability: false,
  entryQualityMet: action === "ADD_CANDIDATE",
});

describe("Decision v2 authoritative action mapping", () => {
  it.each([
    ["ADD_CANDIDATE", "Add Candidate"],
    ["HOLD", "Hold"],
    ["HOLD_NO_ADD", "Hold"],
    ["WATCH", "Hold"],
    ["TRIM_REVIEW", "Reduce Risk"],
    ["REDUCE_RISK", "Reduce Risk"],
    ["EXIT_REVIEW", "Exit Review"],
    ["WAIT", "Wait"],
    ["WAIT_DATA", "Wait"],
  ] as const)("maps %s to %s", (action, label) => {
    expect(applyDecisionAuthority(management(), decision(action)).actionLabel).toBe(label);
  });

  it("leaves V1 unchanged when V2 is unavailable", () => {
    const v1 = management();
    expect(applyDecisionAuthority(v1, null)).toEqual(v1);
  });

  it.each([
    ["stop_breached", "Reduce Risk"],
    ["stop_watch", "Reduce Risk"],
    ["ipo_early_stage", "Wait"],
    ["limited_history", "Wait"],
    ["insufficient_data", "Wait"],
  ] as const)("preserves the defensive V1 label for %s", (status, label) => {
    expect(applyDecisionAuthority(management(status), decision("HOLD")).actionLabel).toBe(label);
  });

  it("keeps Exit Review for provisional-history review_risk but lets the engine own mature positions", () => {
    expect(applyDecisionAuthority(management("review_risk"), decision("HOLD"), "limited_history").actionLabel).toBe("Exit Review");
    expect(applyDecisionAuthority(management("review_risk"), decision("HOLD"), "standard").actionLabel).toBe("Hold");
    expect(applyDecisionAuthority(management("review_risk"), decision("TRIM_REVIEW"), "standard").actionLabel).toBe("Reduce Risk");
  });

  it("does not alter status, stop distance, or flags", () => {
    const v1 = management("stop_watch");
    const result = applyDecisionAuthority(v1, decision("HOLD"));
    expect(result.status).toBe("stop_watch");
    expect(result.stopDistanceAtr).toBe(1);
    expect(result.flags).toEqual([]);
  });
});
