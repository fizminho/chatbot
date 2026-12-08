import { $, el } from "./dom.js";

export const MIN_DECISION_SAMPLE = 30;
const HORIZONS = [5, 20, 60];
const POLICIES = [
  { key: "decision_v1", label: "Decision V1" },
  { key: "decision_v2.0", label: "Decision V2" },
];
const pct = value => value === null || value === undefined || !Number.isFinite(Number(value))
  ? "N/A"
  : (Number(value) >= 0 ? "+" : "") + Number(value).toFixed(2) + "%";

/**
 * Apply the same minimum-sample display rule to every decision outcome metric.
 * Raw aggregate values remain in the API response but are not exposed in the UI
 * until the relevant group contains at least 30 resolved observations.
 */
export function decisionPerformanceViewModel(data) {
  const byPolicy = (data?.byPolicyVersion || []).map(row => ({
    policyVersion: row.policyVersion,
    horizonDays: Number(row.horizonDays),
    sampleCount: Math.max(0, Number(row.sampleCount) || 0),
    metrics: {
      avgForwardReturnPct: row.avgForwardReturnPct ?? null,
      avgMaePct: row.avgMaePct ?? null,
      avgMfePct: row.avgMfePct ?? null,
      stopHitRatePct: row.stopHitRatePct ?? null,
      tp1HitRatePct: row.tp1HitRatePct ?? null,
      tp2HitRatePct: row.tp2HitRatePct ?? null,
    },
  }));
  const horizons = HORIZONS.map(horizonDays => ({
    horizonDays,
    policies: POLICIES.map(policy => {
      const row = byPolicy.find(item =>
        item.policyVersion === policy.key && item.horizonDays === horizonDays
      );
      const sampleCount = row?.sampleCount ?? 0;
      return {
        ...policy,
        sampleCount,
        ready: sampleCount >= MIN_DECISION_SAMPLE,
        metrics: sampleCount >= MIN_DECISION_SAMPLE ? row.metrics : null,
      };
    }),
  }));
  const paired = data?.pairedDecisions || {};
  const pairedCount = Math.max(0, Number(paired.pairedCount) || 0);
  const pairedReady = pairedCount >= MIN_DECISION_SAMPLE;
  const flips = (data?.actionFlipRates || []).map(row => {
    const transitionCount = Math.max(0, Number(row.transitionCount) || 0);
    return {
      policyVersion: row.policyVersion,
      snapshotCount: Math.max(0, Number(row.snapshotCount) || 0),
      transitionCount,
      flipCount: Math.max(0, Number(row.flipCount) || 0),
      flipRatePct: transitionCount >= MIN_DECISION_SAMPLE ? row.flipRatePct ?? null : null,
      ready: transitionCount >= MIN_DECISION_SAMPLE,
    };
  });
  return {
    horizons,
    paired: {
      pairedCount,
      sameActionCount: Math.max(0, Number(paired.sameActionCount) || 0),
      changedActionCount: Math.max(0, Number(paired.changedActionCount) || 0),
      changedActionPct: pairedReady ? paired.changedActionPct ?? null : null,
      ready: pairedReady,
    },
    flips,
  };
}

function renderPolicy(row) {
  const item = el("div", "decision-performance-policy");
  item.append(el("strong", "", row.label + " · n=" + row.sampleCount));
  if (!row.ready) {
    item.append(el("small", "", "Insufficient sample · " + row.sampleCount + "/" + MIN_DECISION_SAMPLE + " resolved observations. Outcome metrics withheld."));
    return item;
  }
  const m = row.metrics;
  item.append(el("small", "", "Mean forward return " + pct(m.avgForwardReturnPct) +
    " · MAE " + pct(m.avgMaePct) + " · MFE " + pct(m.avgMfePct)));
  item.append(el("small", "", "Stop hit " + pct(m.stopHitRatePct) +
    " · TP1 hit " + pct(m.tp1HitRatePct) + " · TP2 hit " + pct(m.tp2HitRatePct)));
  return item;
}

export function renderDecisionPerformance(data) {
  const root = $("#decision-performance");
  if (!root) return;
  root.replaceChildren();
  const model = decisionPerformanceViewModel(data);
  const list = el("div", "decision-performance-list");
  for (const group of model.horizons) {
    const section = el("section", "decision-performance-group");
    section.append(el("h3", "", group.horizonDays + " trading sessions"));
    for (const policy of group.policies) section.append(renderPolicy(policy));
    list.append(section);
  }
  root.append(list);

  const meta = el("div", "decision-performance-meta");
  const paired = model.paired;
  meta.append(el("p", "", "Paired V1/V2 decisions: " + paired.pairedCount +
    " · Same action: " + paired.sameActionCount + " · Changed action: " + paired.changedActionCount +
    (paired.ready ? " · Changed-action rate: " + pct(paired.changedActionPct) :
      " · Percentage withheld until " + MIN_DECISION_SAMPLE + " paired decisions")));
  for (const flip of model.flips) {
    const label = POLICIES.find(policy => policy.key === flip.policyVersion)?.label || flip.policyVersion;
    meta.append(el("p", "", label + " action changes: " + flip.flipCount + " across " +
      flip.transitionCount + " transitions" +
      (flip.ready ? " · Flip rate: " + pct(flip.flipRatePct) :
        " · Rate withheld until " + MIN_DECISION_SAMPLE + " transitions")));
  }
  root.append(meta);
}

export async function loadDecisionPerformance() {
  const root = $("#decision-performance");
  if (!root) return;
  root.replaceChildren(el("p", "empty-note", "Loading decision outcomes…"));
  try {
    const response = await fetch("/api/decision-outcomes/evaluation", {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    const data = await response.json();
    if (!response.ok || data.status !== "available") {
      throw new Error(data.error || "Decision outcome evaluation is not available yet.");
    }
    renderDecisionPerformance(data);
  } catch (error) {
    root.replaceChildren(el("p", "form-error",
      error instanceof Error ? error.message : "Decision outcome evaluation could not be loaded."));
  }
}
