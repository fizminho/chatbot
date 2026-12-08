import type { DecisionV2 } from "./decision/types";
import type { PositionEvidenceAssessment } from "./evidence";

export interface PreviousResearchSnapshot {
  action: string;
  asOfDate: string;
  gates: string[];
  driverKeys: string[];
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
    action: DecisionV2["action"];
    label: DecisionV2["legacyActionLabel"];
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
    summary: string;
  };
  dataQuality: {
    source: string;
    asOf: string | null;
    freshness: string;
    evidenceScore: number;
    evidenceConfidence: string;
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
  const addedDrivers = currentDrivers.filter(key => !previousDrivers.includes(key));
  const removedDrivers = previousDrivers.filter(key => !currentDrivers.includes(key));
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
    const driverText = addedDrivers.length || removedDrivers.length
      ? " Evidence drivers changed: added " + (addedDrivers.join(", ") || "none") + "; removed " + (removedDrivers.join(", ") || "none") + "."
      : " Top driver keys are unchanged.";
    changeSummary = actionText + gateText + driverText;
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
      summary: changeSummary,
    },
    dataQuality: {
      source,
      asOf: input.asOf,
      freshness: input.freshness,
      evidenceScore: input.evidence.score,
      evidenceConfidence: input.evidence.confidence,
      flags,
      limitations,
    },
    isProbability: false,
  };
}
