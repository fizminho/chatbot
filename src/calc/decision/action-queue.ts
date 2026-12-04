import type { ActionQueueItemV2, DecisionV2 } from "./types";

export interface ActionQueueInput {
  ticker: string;
  decision: DecisionV2 | null;
  stopBreached: boolean;
  stale: boolean;
  tp1Reached: boolean;
  tp2Reached: boolean;
}

function priorityFor(input: ActionQueueInput): { priority: number; reason: string } {
  const d = input.decision;
  if (input.stopBreached) return { priority: 1000, reason: "Latest close is at or below the invalidation stop." };
  if (input.stale) return { priority: 900, reason: "Market data freshness is stale or unknown." };
  if (d?.gatesTriggered.some(g => g.code === "G6_PORTFOLIO_RISK") && d.riskContributionRank === 1) return { priority: 850, reason: "Largest contributor to portfolio stop exposure above the 5% cap." };
  if (d?.gatesTriggered.some(g => g.code === "G6_PORTFOLIO_RISK") && d.riskContributionRank === 2) return { priority: 820, reason: "Second-largest contributor to portfolio stop exposure above the 5% cap." };
  if (d?.action === "REDUCE_RISK") return { priority: 800, reason: "Decision v2 flags an immediate risk-reduction review." };
  if (d?.action === "EXIT_REVIEW") return { priority: 780, reason: "Decision v2 flags a thesis-level exit review." };
  if (input.tp2Reached) return { priority: 740, reason: "TP2 reference has been reached; review the remaining position." };
  if (input.tp1Reached) return { priority: 720, reason: "TP1 reference has been reached; review staged-profit handling." };
  if (d?.gatesTriggered.some(g => g.code === "G5_CONCENTRATION")) return { priority: 700, reason: "Combined NAV concentration exceeds 25%; review trimming." };
  if (d?.action === "TRIM_REVIEW") return { priority: 680, reason: "Decision v2 requests a trim or thesis review." };
  if (d?.action === "HOLD_NO_ADD" || d?.action === "WAIT") return { priority: 600, reason: d.gatesTriggered[0]?.reason ?? "Adding is blocked by a decision gate." };
  if (d?.action === "ADD_CANDIDATE") return { priority: 500, reason: "Two-snapshot add-candidate conditions are satisfied; review manually." };
  if (d && d.reviewTriggers.length) return { priority: 400, reason: d.reviewTriggers[0] };
  return { priority: 0, reason: "No immediate review trigger." };
}

export function buildPortfolioActionQueue(inputs: ActionQueueInput[], limit = 5): ActionQueueItemV2[] {
  return inputs.map(input => {
    const d = input.decision;
    const ranked = priorityFor(input);
    return {
      ticker: input.ticker,
      action: d?.action ?? "WAIT_DATA",
      priority: ranked.priority,
      reason: ranked.reason,
      score: d?.score ?? null,
      conviction: d?.conviction ?? "unavailable",
      reviewTriggers: d?.reviewTriggers ?? [],
      riskContributionRank: d?.riskContributionRank ?? null,
      combinedWeightPct: d?.combinedWeightPct ?? null,
    };
  }).filter(item => item.priority > 0)
    .sort((a, b) => b.priority - a.priority || (a.ticker < b.ticker ? -1 : a.ticker > b.ticker ? 1 : 0))
    .slice(0, Math.max(0, Math.min(5, limit)));
}
