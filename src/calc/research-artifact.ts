import type { DecisionV2 } from "./decision/types";
import type { PositionEvidenceAssessment } from "./evidence";

export interface PreviousResearchSnapshot {
  action: string;
  asOfDate: string;
  gates: string[];
  driverKeys: string[];
  drivers?: Array<{ key: string; contribution: number | null }>;
  driverEvidenceAvailable?: boolean;
  counterEvidenceKeys?: string[];
  counterEvidenceAvailable?: boolean;
}

export interface ResearchEvidenceItem {
  key: string;
  text: string;
  contribution: number | null;
  source: string;
  asOf: string | null;
}

export interface ResearchArtifact {
  schemaVersion: "research_v1";
  kind: "holding" | "opportunity";
  ticker: string;
  currency: "USD" | "MYR";
  asOfDate: string | null;
  thesis: {
    strategy: string;
    regime: string;
    reason: string;
  };
  supportingEvidence: ResearchEvidenceItem[];
  counterEvidence: ResearchEvidenceItem[];
  invalidation: {
    level: number | null;
    basis: string;
  };
  nextAction: {
    action: string;
    label: string;
    reviewAt: string;
    triggers: Array<{ condition: string; level: number | null }>;
  };
  whatChanged: {
    previousAsOfDate: string | null;
    previousAction: string | null;
    actionChanged: boolean | null;
    transition: DecisionV2["transition"] | null;
    addedGates: string[];
    removedGates: string[];
    addedDrivers: string[];
    removedDrivers: string[];
    changedDrivers: Array<{ key: string; previousContribution: number | null; currentContribution: number | null }>;
    addedCounterEvidence: string[];
    removedCounterEvidence: string[];
    summary: string;
  };
  newsAssessment: { status: "checked" | "unavailable" | "not_assessed"; signal: string; checkedAt: string | null; note: string };
  dataQuality: {
    source: string;
    asOf: string | null;
    freshness: string;
    evidenceScore: number;
    evidenceConfidence: string;
    provenance: Array<{ key: string; label: string; state: string; epistemic: "observed" | "derived" | "inferred" | "unknown"; source: string; observedAt: string | null; detail: string }>;
    flags: string[];
    limitations: string[];
  };
  isProbability: false;
}

export interface ResearchArtifactInput {
  ticker: string;
  currency: "USD" | "MYR";
  strategy: string;
  regime: string;
  source: "yahoo" | "cache" | "manual" | "unavailable";
  asOf: string | null;
  freshness: string;
  evidence: PositionEvidenceAssessment;
  decision: DecisionV2;
  combinedWeightPct: number | null;
  negativeMaterialNews: boolean | null;
  negativeNewsTone: boolean;
  nextEventDate?: string | null;
  newsAssessment?: { status: "checked" | "unavailable"; signal: string; checkedAt: string; note: string };
  previous: PreviousResearchSnapshot | null;
}

function unique(values: string[]): string[] {
  return [...new Set(values.map(value => value.trim()).filter(Boolean))];
}

function sourceLabel(source: ResearchArtifactInput["source"]): string {
  if (source === "yahoo") return "Yahoo Finance daily candles";
  if (source === "cache") return "Cached Yahoo Finance daily candles";
  if (source === "manual") return "Manual price input";
  return "Market data unavailable";
}

function item(key: string, text: string, contribution: number | null, source: string, asOf: string | null): ResearchEvidenceItem {
  return { key, text, contribution, source, asOf };
}

/** Builds one deterministic, serialisable research record from existing report and DecisionV2 evidence. */
export function buildResearchArtifact(input: ResearchArtifactInput): ResearchArtifact {
  const { decision, previous } = input;
  const source = sourceLabel(input.source);
  const currentGates = unique([...decision.gatesTriggered, ...decision.addBlockers]);
  const previousGates = previous?.gates ?? [];
  const currentDrivers = unique(decision.drivers.map(driver => driver.key));
  const previousDrivers = previous?.driverKeys ?? [];
  const addedGates = currentGates.filter(gate => !previousGates.includes(gate));
  const removedGates = previousGates.filter(gate => !currentGates.includes(gate));
  const previousDriversAvailable = previous?.driverEvidenceAvailable ?? !!previous?.drivers;
  const addedDrivers = previousDriversAvailable ? currentDrivers.filter(key => !previousDrivers.includes(key)) : [];
  const removedDrivers = previousDriversAvailable ? previousDrivers.filter(key => !currentDrivers.includes(key)) : [];
  const changedDrivers = previousDriversAvailable && previous?.drivers ? decision.drivers.flatMap(driver => {
    const prior = previous.drivers!.find(value => value.key === driver.key);
    return prior && prior.contribution !== driver.contribution
      ? [{ key: driver.key, previousContribution: prior.contribution, currentContribution: driver.contribution }]
      : [];
  }) : [];
  const previousCounterAvailable = previous?.counterEvidenceAvailable ?? !!previous?.counterEvidenceKeys;
  const currentCounterKeys = unique(decision.counterEvidence.map(item => item.key));
  const previousCounterKeys = previous?.counterEvidenceKeys ?? [];
  const addedCounterEvidence = previousCounterAvailable ? currentCounterKeys.filter(key => !previousCounterKeys.includes(key)) : [];
  const removedCounterEvidence = previousCounterAvailable ? previousCounterKeys.filter(key => !currentCounterKeys.includes(key)) : [];
  const actionChanged = previous ? previous.action !== decision.action : null;

  let changeSummary = "No prior DecisionV2 journal snapshot is available; no change is inferred.";
  if (previous) {
    const actionText = actionChanged
      ? "Action changed from " + previous.action + " to " + decision.action + " (" + decision.transition + ")."
      : decision.transition === "held_by_hysteresis"
        ? "Action remains " + decision.action + " because the hysteresis rule held the previous action (" + decision.transition + ")."
        : "Action remains " + decision.action + " (" + decision.transition + "); no new action transition was confirmed.";
    const gateText = addedGates.length || removedGates.length
      ? " Gate changes: added " + (addedGates.join(", ") || "none") + "; cleared " + (removedGates.join(", ") || "none") + "."
      : " No tracked gate changed.";
    const driverText = addedDrivers.length || removedDrivers.length || changedDrivers.length
      ? " Evidence drivers changed: added " + (addedDrivers.join(", ") || "none") + "; removed " + (removedDrivers.join(", ") || "none") + "; strength changed for " + (changedDrivers.map(value => value.key).join(", ") || "none") + "."
      : previousDriversAvailable ? " Top driver keys and their recorded strengths are unchanged." : " Previous journal snapshot does not contain driver-level evidence; no driver change is inferred.";
    const counterText = addedCounterEvidence.length || removedCounterEvidence.length
      ? " Counter-evidence changed: added " + (addedCounterEvidence.join(", ") || "none") + "; cleared " + (removedCounterEvidence.join(", ") || "none") + "."
      : previousCounterAvailable ? " Counter-evidence keys are unchanged." : " Previous journal snapshot does not contain counter-evidence history; no change is inferred.";
    changeSummary = actionText + gateText + driverText + counterText;
  }

  const supportingEvidence = decision.drivers.slice(0, 3).map(driver =>
    item(driver.key, driver.text, driver.contribution, source, input.asOf),
  );
  const counterEvidence = decision.counterEvidence.slice(0, 2).map(driver =>
    item(driver.key, driver.text, driver.contribution, source, input.asOf),
  );
  for (const gate of decision.gatesTriggered) {
    counterEvidence.push(item("gate:" + gate, "Safety gate active: " + gate.replaceAll("_", " ") + ".", null, "Decision Engine hard gate", input.asOf));
  }
  for (const blocker of decision.addBlockers) {
    counterEvidence.push(item("add_blocker:" + blocker, "Add-candidate blocker: " + blocker.replaceAll("_", " ") + ".", null, "Decision Engine eligibility gate", input.asOf));
  }
  for (const advisory of decision.advisories.slice(0, 2)) {
    counterEvidence.push(item("advisory:" + advisory, advisory, null, "Decision Engine advisory", input.asOf));
  }
  if (input.combinedWeightPct !== null && input.combinedWeightPct > 25) {
    counterEvidence.push(item("concentration_over_25", "Combined portfolio concentration exceeds the review threshold.", null, "Validated combined MYR portfolio valuation", input.asOf));
  }
  if (input.nextEventDate) {
    counterEvidence.push(item("configured_event_date", "Configured next event date: " + input.nextEventDate + ".", null, "Instrument configuration", input.asOf));
  }
  if (input.negativeMaterialNews === true) {
    counterEvidence.push(item("material_negative_news", "The current news assessment found material negative information.", null, "News assessment", input.asOf));
  } else if (input.negativeNewsTone) {
    counterEvidence.push(item("negative_news_tone", "Negative headline tone is present, but materiality is not established.", null, "News assessment", input.asOf));
  }

  const limitations = unique([
    ...input.evidence.limitations,
    ...input.evidence.dimensions
      .filter(dimension => dimension.provenance.state !== "available")
      .map(dimension => dimension.label + ": " + dimension.provenance.detail),
    ...(input.negativeMaterialNews === null ? ["Reliable material-news assessment is unavailable; absence of a finding is not evidence of no event risk."] : []),
    ...(input.nextEventDate ? [] : ["No next event date is configured; upcoming event risk is not assessed from the instrument calendar."]),
    ...(input.combinedWeightPct === null ? ["Combined portfolio weight is unavailable; no portfolio-wide concentration conclusion is inferred."] : []),
  ]);
  const flags = unique([
    ...decision.dataQualityFlags,
    ...input.evidence.dimensions.filter(dimension => dimension.provenance.state !== "available").map(dimension => dimension.key + ":" + dimension.provenance.state),
    ...(input.freshness !== "fresh" ? ["market_data_" + input.freshness] : []),
  ]);

  const strategy = input.strategy || "unknown";
  const reason = strategy === "unknown"
    ? "Strategy is not configured; the default trend thesis with a regime check applies. Regime context: " + input.regime + "."
    : "This position is monitored under the " + strategy + " strategy with " + input.regime + " market-regime context.";

  return {
    schemaVersion: "research_v1",
    kind: "holding",
    ticker: input.ticker,
    currency: input.currency,
    asOfDate: decision.asOfDate || input.asOf,
    thesis: { strategy, regime: input.regime, reason },
    supportingEvidence,
    counterEvidence: counterEvidence.slice(0, 8),
    invalidation: { level: decision.invalidation.level, basis: decision.invalidation.basis },
    nextAction: {
      action: decision.action,
      label: decision.legacyActionLabel,
      reviewAt: decision.nextReview,
      triggers: decision.reviewTriggers.map(trigger => ({ condition: trigger.condition, level: trigger.level })),
    },
    whatChanged: {
      previousAsOfDate: previous?.asOfDate ?? null,
      previousAction: previous?.action ?? null,
      actionChanged,
      transition: previous ? decision.transition : null,
      addedGates,
      removedGates,
      addedDrivers,
      removedDrivers,
      changedDrivers,
      addedCounterEvidence,
      removedCounterEvidence,
      summary: changeSummary,
    },
    newsAssessment: input.newsAssessment ?? { status: "unavailable", signal: "unavailable", checkedAt: null, note: "News context could not be loaded." },
    dataQuality: {
      source,
      asOf: input.asOf,
      freshness: input.freshness,
      evidenceScore: input.evidence.score,
      evidenceConfidence: input.evidence.confidence,
      provenance: input.evidence.dimensions.map(dimension => ({ key: dimension.key, label: dimension.label, state: dimension.provenance.state, epistemic: dimension.epistemic, source: dimension.provenance.source, observedAt: dimension.provenance.observedAt, detail: dimension.provenance.detail })),
      flags,
      limitations,
    },
    isProbability: false,
  };
}


export interface OpportunityResearchArtifactInput {
  ticker: string;
  currency: "USD" | "MYR";
  source: "yahoo" | "cache" | "manual" | "unavailable";
  asOf: string | null;
  freshness: string;
  evidence: PositionEvidenceAssessment;
  regime: string;
  thesisReason: string;
  supportingEvidence: Array<{ key: string; text: string; contribution?: number | null }>;
  counterEvidence: string[];
  invalidationLevel: number | null;
  invalidationBasis: string;
  action: string;
  actionLabel: string;
  reviewAt: string;
  triggers: Array<{ condition: string; level: number | null }>;
}

/** Uses the same serialisable artifact contract for a standalone opportunity review. */
export function buildOpportunityResearchArtifact(input: OpportunityResearchArtifactInput): ResearchArtifact {
  const source = sourceLabel(input.source);
  const flags = unique([
    ...input.evidence.dimensions.filter(dimension => dimension.provenance.state !== "available").map(dimension => dimension.key + ":" + dimension.provenance.state),
    ...(input.freshness !== "fresh" ? ["market_data_" + input.freshness] : []),
  ]);
  const limitations = unique([
    ...input.evidence.limitations,
    ...input.evidence.dimensions.filter(dimension => dimension.provenance.state !== "available")
      .map(dimension => dimension.label + ": " + dimension.provenance.detail),
  ]);
  return {
    schemaVersion: "research_v1",
    kind: "opportunity",
    ticker: input.ticker,
    currency: input.currency,
    asOfDate: input.asOf,
    thesis: { strategy: "opportunity_review", regime: input.regime, reason: input.thesisReason },
    supportingEvidence: input.supportingEvidence.slice(0, 4).map(value =>
      item(value.key, value.text, value.contribution ?? null, source, input.asOf)),
    counterEvidence: input.counterEvidence.slice(0, 8).map((text, index) =>
      item("opportunity_risk_" + (index + 1), text, null, "Deterministic opportunity assessment", input.asOf)),
    invalidation: { level: input.invalidationLevel, basis: input.invalidationBasis },
    nextAction: {
      action: input.action,
      label: input.actionLabel,
      reviewAt: input.reviewAt,
      triggers: input.triggers,
    },
    whatChanged: {
      previousAsOfDate: null,
      previousAction: null,
      actionChanged: null,
      transition: null,
      addedGates: [],
      removedGates: [],
      addedDrivers: [],
      removedDrivers: [],
      changedDrivers: [],
      addedCounterEvidence: [],
      removedCounterEvidence: [],
      summary: "No prior opportunity journal snapshot is available; no change is inferred.",
    },
    newsAssessment: { status: "not_assessed", signal: "unavailable", checkedAt: null, note: "News was not assessed by the standalone opportunity endpoint." },
    dataQuality: {
      source,
      asOf: input.asOf,
      freshness: input.freshness,
      evidenceScore: input.evidence.score,
      evidenceConfidence: input.evidence.confidence,
      provenance: input.evidence.dimensions.map(dimension => ({ key: dimension.key, label: dimension.label, state: dimension.provenance.state, epistemic: dimension.epistemic, source: dimension.provenance.source, observedAt: dimension.provenance.observedAt, detail: dimension.provenance.detail })),
      flags,
      limitations,
    },
    isProbability: false,
  };
}
