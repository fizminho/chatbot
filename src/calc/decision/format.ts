import type { ComputedReport } from "../report";

/** Visible one-line queue summary so urgent attention items lead the report. */
export function formatDecisionV2AttentionSummary(report: ComputedReport, authoritative = false): string {
  if (!report.actionQueue.length) return "";
  const items = report.actionQueue.slice(0, 5).map(item =>
    item.ticker + ": " + item.action + " (priority " + item.priority + ")",
  );
  return "**Attention queue (Decision v2 " + (authoritative ? "authoritative" : "shadow") + "):** " + items.join("; ") +
    ". Priority is an attention ranking, not expected return or probability.";
}

/** Safe Markdown fragment rendered as a collapsed, text-only details panel by the chat UI. */
export function formatDecisionV2ShadowPanel(report: ComputedReport, authoritative = false): string {
  if (!report.positions.some(position => position.decisionV2 !== null) && report.actionQueue.length === 0) return "";
  const lines = [
    ":::details Decision v2 (" + (authoritative ? "authoritative action" : "shadow") + ")",
    authoritative
      ? "Decision v2 supplies the user-facing management action for eligible positions. Existing defensive V1 labels remain in force for stop-breached, stop-watch, review-risk, IPO/limited-history and insufficient-data states; positions without a valid V2 decision fall back to V1. Stops, brackets, trailing levels, sizing and exit quantities remain unchanged. This is not a probability of profit. Thresholds and weights are documented starting defaults, not backtested or calibrated values. Missing news assessment blocks ADD_CANDIDATE rather than being treated as no risk."
      : "Deterministic research assessment only. It is not a probability of profit and does not change v1 management, stops, sizing or exit plans. Thresholds and weights are documented starting defaults, not backtested or calibrated values and not evidence of predictive edge. Missing news assessment blocks ADD_CANDIDATE rather than being treated as no risk.",
    "",
    "Ticker | Action | Score | Conviction | Coverage | Regime | Transition | Gates / data flags",
    "--- | --- | ---: | --- | ---: | --- | --- | ---",
  ];
  for (const position of report.positions) {
    const decision = position.decisionV2;
    if (!decision) continue;
    lines.push(
      decision.ticker + " | " + decision.action + " | " +
      (decision.score === null ? "N/A" : decision.score.toFixed(3)) + " | " +
      decision.conviction + " | " + (decision.coverage * 100).toFixed(1) + "% | " +
      decision.regime + " | " + decision.transition + " | " +
      [...decision.gatesTriggered, ...decision.dataQualityFlags].join(", "),
    );
    if (decision.drivers.length) lines.push("  - Drivers: " + decision.drivers.map(item => item.text).join("; ") + ".");
    if (decision.counterEvidence.length) lines.push("  - Counter-evidence: " + decision.counterEvidence.map(item => item.text).join("; ") + ".");
    lines.push(
      "  - Invalidation: " + (decision.invalidation.level === null ? "N/A" : decision.invalidation.level.toFixed(4)) +
      " (" + decision.invalidation.basis + "). Next review: " + decision.nextReview + ".",
    );
  }
  lines.push(
    "",
    "Portfolio attention queue (priority is an attention ranking, not expected return):",
    "",
    "Rank | Ticker | Action | Priority | Why it needs attention",
    "---: | --- | --- | ---: | ---",
  );
  report.actionQueue.forEach((item, index) =>
    lines.push((index + 1) + " | " + item.ticker + " | " + item.action + " | " + item.priority + " | " + item.reasons.join("; ")),
  );
  if (!report.actionQueue.length) lines.push("No positions currently meet the attention-queue triggers.");
  lines.push(":::");
  return lines.join("\n");
}
