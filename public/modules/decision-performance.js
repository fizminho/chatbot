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
  const performance = data?.performance || {};
  const buckets = (performance.buckets || []).map(row => {
    const sampleCount = Math.max(0, Number(row.sampleCount) || 0);
    const ready = sampleCount >= MIN_DECISION_SAMPLE;
    return {
      policyVersion: row.policyVersion,
      horizonDays: Number(row.horizonDays),
      dimension: row.dimension,
      bucket: row.bucket || "unknown",
      sampleCount,
      ready,
      metrics: ready ? {
        avgForwardReturnPct: row.avgForwardReturnPct ?? null,
        avgMaePct: row.avgMaePct ?? null,
        avgMfePct: row.avgMfePct ?? null,
        stopHitRatePct: row.stopHitRatePct ?? null,
        tp1HitRatePct: row.tp1HitRatePct ?? null,
        tp2HitRatePct: row.tp2HitRatePct ?? null,
        stopRegret10RatePct: Number(row.stopRegret10SampleCount) >= MIN_DECISION_SAMPLE
          ? row.stopRegret10RatePct ?? null : null,
      } : null,
    };
  });
  const defensiveActions = (performance.defensiveActions || []).map(row => {
    const sampleCount = Math.max(0, Number(row.sampleCount) || 0);
    const regretSampleCount = Math.max(0, Number(row.stopRegret10SampleCount) || 0);
    return {
      policyVersion: row.policyVersion,
      action: row.action,
      horizonDays: Number(row.horizonDays),
      sampleCount,
      ready: sampleCount >= MIN_DECISION_SAMPLE,
      avgMaePct: sampleCount >= MIN_DECISION_SAMPLE ? row.avgMaePct ?? null : null,
      stopRegret10RatePct: regretSampleCount >= MIN_DECISION_SAMPLE
        ? row.stopRegret10RatePct ?? null : null,
      stopRegret10SampleCount: regretSampleCount,
    };
  });
  const unresolvedByHorizon = (performance.unresolvedByHorizon || []).map(row => ({
    horizonDays: Number(row.horizonDays),
    journalRows: Math.max(0, Number(row.journalRows) || 0),
    resolvedRows: Math.max(0, Number(row.resolvedRows) || 0),
    unresolvedRows: Math.max(0, Number(row.unresolvedRows) || 0),
  }));
  const loserBaseline = (performance.loserBaseline || []).map(row => {
    const sampleCount = Math.max(0, Number(row.n) || 0);
    const baselineCount = Math.max(0, Number(row.baselineN) || 0);
    const ready = row.status === "ready" && sampleCount >= MIN_DECISION_SAMPLE;
    return {
      market: row.market,
      verdict: row.verdict,
      dropCause: row.dropCause || "unknown",
      horizonDays: Number(row.horizonDays),
      sampleCount,
      baselineCount,
      ready,
      meanExcessPct: ready ? row.meanExcessPct ?? null : null,
      meanMaePct: ready ? row.meanMaePct ?? null : null,
      stopHitRatePct: ready ? row.stopHitRatePct ?? null : null,
      baselineMeanExcessPct: baselineCount >= MIN_DECISION_SAMPLE ? row.baselineMeanExcessPct ?? null : null,
      excessVsBaselinePct: ready && baselineCount >= MIN_DECISION_SAMPLE
        ? row.excessVsBaselinePct ?? null : null,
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
    performance: {
      minimumSample: MIN_DECISION_SAMPLE,
      buckets,
      defensiveActions,
      unresolvedByHorizon,
      loserBaseline,
      notes: Array.isArray(performance.notes) ? performance.notes : [],
    },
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

  const details = model.performance;
  const unresolved = el("section", "decision-performance-group");
  unresolved.append(el("h3", "", "Journal coverage by trading-bar horizon"));
  for (const row of details.unresolvedByHorizon) {
    unresolved.append(el("p", "", row.horizonDays + " bars · " + row.resolvedRows +
      " resolved · " + row.unresolvedRows + " unresolved of " + row.journalRows));
  }
  root.append(unresolved);

  const breakdown = el("section", "decision-performance-group");
  breakdown.append(el("h3", "", "Outcome breakdowns"));
  for (const row of details.buckets) {
    const title = row.policyVersion + " · " + row.horizonDays + " bars · " +
      row.dimension + ": " + row.bucket + " · n=" + row.sampleCount;
    breakdown.append(el("strong", "", title));
    if (!row.ready) {
      breakdown.append(el("small", "", "Insufficient sample · metrics withheld until " +
        MIN_DECISION_SAMPLE + " resolved observations."));
      continue;
    }
    const m = row.metrics;
    breakdown.append(el("small", "", "Forward " + pct(m.avgForwardReturnPct) +
      " · MAE " + pct(m.avgMaePct) + " · MFE " + pct(m.avgMfePct)));
    breakdown.append(el("small", "", "Stop " + pct(m.stopHitRatePct) +
      " · TP1 " + pct(m.tp1HitRatePct) + " · TP2 " + pct(m.tp2HitRatePct) +
      (m.stopRegret10RatePct === null ? "" : " · Stop regret (10 bars) " + pct(m.stopRegret10RatePct))));
  }
  root.append(breakdown);

  const defensive = el("section", "decision-performance-group");
  defensive.append(el("h3", "", "Defensive decisions"));
  for (const row of details.defensiveActions) {
    defensive.append(el("strong", "", row.policyVersion + " · " + row.action +
      " · " + row.horizonDays + " bars · n=" + row.sampleCount));
    if (!row.ready) {
      defensive.append(el("small", "", "Insufficient sample · adverse excursion withheld."));
      continue;
    }
    defensive.append(el("small", "", "Average worst move after decision (MAE): " + pct(row.avgMaePct) +
      (row.stopRegret10RatePct === null ? "" : " · Stop-out regret: " + pct(row.stopRegret10RatePct))));
  }
  root.append(defensive);

  const losers = el("section", "decision-performance-group");
  losers.append(el("h3", "", "Daily Losers versus in-pool baseline"));
  for (const row of details.loserBaseline) {
    losers.append(el("strong", "", row.market + " · " + row.verdict + " · " +
      row.dropCause + " · " + row.horizonDays + " trading bars · n=" + row.sampleCount));
    if (!row.ready) {
      losers.append(el("small", "", "Insufficient sample · verdict metrics withheld until " +
        MIN_DECISION_SAMPLE + " resolved observations. In-pool baseline n=" + row.baselineCount + "."));
      continue;
    }
    losers.append(el("small", "", "Mean excess return " + pct(row.meanExcessPct) +
      " · MAE " + pct(row.meanMaePct) + " · Stop hit " + pct(row.stopHitRatePct)));
    if (row.excessVsBaselinePct !== null) {
      losers.append(el("small", "", "Difference versus in-pool baseline: " + pct(row.excessVsBaselinePct) +
        " · baseline n=" + row.baselineCount));
    } else {
      losers.append(el("small", "", "Baseline comparison withheld until " +
        MIN_DECISION_SAMPLE + " benchmark-complete in-pool observations."));
    }
  }
  root.append(losers);
  for (const note of details.notes) root.append(el("small", "decision-performance-note", note));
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
