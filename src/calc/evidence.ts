export type EvidenceLevel = "strong" | "adequate" | "limited" | "missing" | "stale";
export type EvidenceConfidence = "high" | "moderate" | "low";
export type EvidenceProvenanceState =
  | "available"
  | "stale"
  | "missing"
  | "estimated"
  | "partial"
  | "fetch_failed"
  | "fallback"
  | "not_supported";

export type EvidenceEpistemicType = "observed" | "derived" | "inferred" | "unknown";

export interface EvidenceProvenance {
  state: EvidenceProvenanceState;
  source: string;
  observedAt: string | null;
  detail: string;
}

export interface EvidenceDimension {
  key: "price_history" | "volatility" | "trend" | "exit_structure" | "risk_reward" | "data_freshness";
  label: string;
  level: EvidenceLevel;
  points: number;
  maxPoints: number;
  detail: string;
  status?: "assessed" | "provisional" | "pending" | "adverse";
  provenance: EvidenceProvenance;
  epistemic: EvidenceEpistemicType;
}

export interface PositionEvidenceAssessment {
  score: number;
  confidence: EvidenceConfidence;
  isProbability: false;
  dimensions: EvidenceDimension[];
  limitations: string[];
  nextEvidence: string[];
  assessedAt: string;
}

export interface PositionEvidenceInput {
  barsAvailable: number;
  atr: number | null;
  currentPrice: number | null;
  stopLoss: number | null;
  takeProfit1: number | null;
  takeProfit2: number | null;
  signal: "Positive" | "Neutral" | "Negative" | null;
  trendSignal?: "Positive" | "Neutral" | "Negative" | null;
  trendBasis?: "standard" | "provisional" | "pending";
  rsi: number | null;
  freshness: "fresh" | "stale" | "unknown" | "not_applicable";
  bracketStatus: "ready" | "weak_reward_risk" | "stop_breached" | "no_valid_bracket" | "cash_equivalent" | "insufficient_data";
  bracketNote?: string;
  assessedAt?: string;
  source?: "yahoo" | "cache" | "manual" | "unavailable";
  asOf?: string | null;
  assetType?: "equity" | "etf" | "mmf";
  fetchStatus?: "succeeded" | "failed" | "not_attempted";
  estimatedInputs?: boolean;
}

function provenanceFor(input: PositionEvidenceInput, dimension: Pick<EvidenceDimension, "level" | "status">): EvidenceProvenance {
  const source = input.source === "yahoo" ? "Yahoo Finance"
    : input.source === "cache" ? "Cached Yahoo Finance"
    : input.source === "manual" ? "Manual price"
    : input.source === "unavailable" ? "Unavailable"
    : "Source not supplied";
  const observedAt = input.asOf ?? null;
  let state: EvidenceProvenanceState;

  if (input.assetType === "mmf") state = "not_supported";
  else if (input.fetchStatus === "failed") state = input.currentPrice !== null ? "fallback" : "fetch_failed";
  else if (input.estimatedInputs) state = "estimated";
  else if (input.freshness === "stale") state = "stale";
  else if (input.source === "cache") state = "fallback";
  else if (dimension.status === "provisional") state = "partial";
  else if (dimension.level === "missing" || input.source === "unavailable") state = "missing";
  else if (input.source === "manual" || input.freshness === "unknown" || !observedAt) state = "partial";
  else state = "available";

  const dateLabel = observedAt ? " Observation date: " + observedAt + "." : " Observation date is unavailable.";
  const detail = state === "available" ? "Inputs are available from the dated market-data source." + dateLabel
    : state === "stale" ? "The available market observation is outside the freshness threshold." + dateLabel
    : state === "missing" ? input.fetchStatus === "not_attempted"
      ? "The Yahoo refresh was skipped to stay within the free Worker request budget. No dated market data is available; this is a data gap, not negative market evidence."
      : "Required evidence is not available; this is a data gap, not negative market evidence."
    : state === "estimated" ? "This assessment uses estimated inputs rather than a fully measured market observation." + dateLabel
    : state === "partial" ? input.fetchStatus === "not_attempted"
      ? "The Yahoo refresh was skipped to stay within the free Worker request budget. The manually entered price is retained, but dated market candles are unavailable."
      : input.source === "manual"
        ? input.fetchStatus === "failed"
          ? "Yahoo Finance retrieval failed. The manually entered price is retained as a fallback, but dated market candles are unavailable."
          : "A manually entered price is available, but dated market candles are not available for a complete technical assessment."
        : "Only part of the required evidence is available; the dimension remains incomplete." + dateLabel
    : state === "fetch_failed" ? "Market-data retrieval failed and no usable price fallback is available."
    : state === "fallback" ? input.fetchStatus === "failed"
      ? input.source === "manual"
        ? "Live Yahoo Finance retrieval failed; the manually entered price is being used as fallback." + dateLabel
        : "Live market-data retrieval failed; cached data is being used as fallback." + dateLabel
      : "Cached market data is being used instead of a live Yahoo Finance response." + dateLabel
    : "Technical evidence is not supported for this money-market fund.";
  return { state, source, observedAt, detail };
}

/** Evidence score is a completeness/quality index, never a probability of profit. */
export function assessPositionEvidence(input: PositionEvidenceInput): PositionEvidenceAssessment {
  const dimensions: EvidenceDimension[] = [];
  const limitations: string[] = [];
  const nextEvidence: string[] = [];
  const add = (dimension: Omit<EvidenceDimension, "provenance" | "epistemic">) => {
    const provenance = provenanceFor(input, dimension);
    const unknownStates: EvidenceProvenanceState[] = ["missing", "stale", "fetch_failed", "not_supported"];
    const epistemic: EvidenceEpistemicType = unknownStates.includes(provenance.state) ||
      (provenance.state === "partial" && dimension.status === "pending")
      ? "unknown"
      : provenance.state === "estimated" ? "inferred"
      : dimension.key === "price_history" || dimension.key === "data_freshness" ? "observed"
      : dimension.key === "trend" && dimension.status === "provisional" ? "inferred"
      : "derived";
    const assessed: EvidenceDimension = { ...dimension, provenance, epistemic };
    dimensions.push(assessed);
    if (dimension.level === "limited" || dimension.level === "missing" || dimension.level === "stale") {
      limitations.push(dimension.detail);
    }
  };

  const bars = Number.isFinite(input.barsAvailable) ? Math.max(0, input.barsAvailable) : 0;
  const historyLevel: EvidenceLevel = bars >= 60 ? "strong" : bars >= 20 ? "adequate" : bars >= 5 ? "limited" : "missing";
  const historyPoints = bars >= 60 ? 20 : bars >= 20 ? 15 : bars >= 15 ? 10 : bars >= 5 ? 6 : 0;
  add({ key: "price_history", label: "Price history", level: historyLevel, points: historyPoints, maxPoints: 20,
    detail: bars >= 60 ? bars + " valid daily bars support the mature-history classification."
      : bars >= 20 ? bars + " valid daily bars support the standard technical lookback; mature-history evidence is still building."
      : bars >= 5 ? "Only " + bars + " valid daily bars are available; support, resistance and volatility estimates remain provisional."
      : "Fewer than five valid daily bars are available; a technical bracket cannot be validated." });
  if (bars < 60) nextEvidence.push("Accumulate more valid daily candles; 60 sessions are required for mature-history classification.");

  const atrValid = input.atr !== null && Number.isFinite(input.atr) && input.atr > 0;
  const atrPct = atrValid && input.currentPrice !== null && input.currentPrice > 0 ? input.atr! / input.currentPrice * 100 : null;
  const volatilityLevel: EvidenceLevel = !atrValid || atrPct === null ? "missing" : atrPct >= 10 ? "limited" : "adequate";
  const volatilityPoints = !atrValid || atrPct === null ? 0 : atrPct >= 10 ? 7 : 15;
  add({ key: "volatility", label: "Volatility", level: volatilityLevel, points: volatilityPoints, maxPoints: 15,
    detail: !atrValid || atrPct === null ? "A valid ATR and current price are required to measure volatility."
      : atrPct >= 10 ? "ATR is " + atrPct.toFixed(1) + "% of price; ordinary daily movement is large relative to the share price."
      : "ATR is available at " + atrPct.toFixed(1) + "% of price; volatility can be measured." });
  if (!atrValid || atrPct === null) nextEvidence.push("Obtain a valid ATR from dated daily OHLC candles.");
  else if (atrPct >= 10) nextEvidence.push("Continue monitoring volatility; high ATR is a genuine risk characteristic, not a data defect.");

  const trendSignal = input.trendSignal !== undefined ? input.trendSignal : input.signal;
  const trendBasis = input.trendBasis ?? (trendSignal !== null && input.rsi !== null ? "standard" : "pending");
  const trendValid = trendBasis !== "pending" && trendSignal !== null && input.rsi !== null && Number.isFinite(input.rsi);
  const trendPending = !trendValid;
  const trendProvisional = trendValid && trendBasis === "provisional";
  const trendLevel: EvidenceLevel = trendPending ? "missing" : trendSignal === "Negative" || trendProvisional ? "limited" : "adequate";
  const trendPoints = trendPending ? 0 : trendSignal === "Negative" ? (trendProvisional ? 5 : 10) : trendProvisional ? 10 : 20;
  const trendStatus = trendPending ? "pending" as const : trendSignal === "Negative" ? "adverse" as const : trendProvisional ? "provisional" as const : "assessed" as const;
  add({ key: "trend", label: "Trend", level: trendLevel, points: trendPoints, maxPoints: 20, status: trendStatus,
    detail: trendPending ? "Pending data: not enough independent technical inputs to assess trend. This is unassessed, not bearish."
      : trendProvisional ? "Provisional " + trendSignal + " trend from limited-history rules; not a mature 60-session signal. RSI " + input.rsi!.toFixed(1) + "."
      : trendSignal === "Negative" ? "Trend inputs are available, but the rule-count signal is Negative; this is adverse evidence, not a missing-data problem."
      : trendSignal + " signal and RSI " + input.rsi!.toFixed(1) + " are available." });
  if (trendPending) nextEvidence.push("Accumulate valid daily candles until two independent provisional inputs or the full 60-session signal are available.");

  const price = input.currentPrice;
  const levelsValid = price !== null && Number.isFinite(price) && price > 0 &&
    input.stopLoss !== null && Number.isFinite(input.stopLoss) && input.stopLoss > 0 &&
    input.takeProfit1 !== null && Number.isFinite(input.takeProfit1) && input.takeProfit1 > 0 &&
    input.takeProfit2 !== null && Number.isFinite(input.takeProfit2) && input.takeProfit2 > input.takeProfit1 &&
    input.stopLoss < price;
  const risk = levelsValid && price !== null && input.stopLoss !== null ? price - input.stopLoss : null;
  const rr1 = risk !== null && risk > 0 && input.takeProfit1 !== null && input.takeProfit1 > price! ? (input.takeProfit1 - price!) / risk : null;
  const rr2 = risk !== null && risk > 0 && input.takeProfit2 !== null && input.takeProfit2 > price! ? (input.takeProfit2 - price!) / risk : null;

  const exitLevel: EvidenceLevel = !levelsValid || input.bracketStatus === "stop_breached" || input.bracketStatus === "no_valid_bracket" || input.bracketStatus === "insufficient_data" || rr1 === null
    ? "missing" : rr1 < 1 ? "limited" : "adequate";
  const exitPoints = exitLevel === "missing" ? 0 : exitLevel === "limited" ? 10 : 20;
  const bracketStatusMismatch = input.bracketStatus === "weak_reward_risk" && rr1 !== null && rr1 >= 1;
  add({ key: "exit_structure", label: "Exit structure", level: exitLevel, points: exitPoints, maxPoints: 20,
    detail: exitLevel === "missing" ? "The effective stop has been reached or breached, or a valid stop below price and coherent target ladder are unavailable."
      : exitLevel === "limited" ? "TP1 provides " + rr1!.toFixed(2) + "R against the effective stop, below the 1.0R minimum. " + (input.bracketNote || "The target does not provide enough reward for the current stop distance.")
      : "A positive stop reference and coherent TP1/TP2 ladder are available; TP1 provides " + rr1!.toFixed(2) + "R against the effective stop, meeting the 1.0R minimum." + (bracketStatusMismatch ? " The supplied bracket status still flags weak reward/risk, so it is inconsistent with the effective-stop calculation." : "") });
  if (exitLevel === "missing") nextEvidence.push("Wait for a validated stop below the latest close and a coherent TP1/TP2 ladder.");

  const rrValid = rr1 !== null && rr2 !== null && rr1 >= 1 && rr2 >= 1.5;
  const rrLevel: EvidenceLevel = !levelsValid || rr1 === null || rr2 === null ? "missing" : rrValid ? "adequate" : "limited";
  const rrPoints = rrLevel === "missing" ? 0 : rrValid ? 15 : 6;
  add({ key: "risk_reward", label: "Risk / reward", level: rrLevel, points: rrPoints, maxPoints: 15,
    detail: rrLevel === "missing" ? "Risk/reward cannot be quantified because price, stop or untriggered target inputs are incomplete."
      : "Current reward/risk is " + rr1!.toFixed(2) + "R to TP1 and " + rr2!.toFixed(2) + "R to TP2." + (rrValid ? " Both meet the evidence thresholds." : " One or both objectives are below the 1.0R / 1.5R evidence thresholds.") });
  if (rrLevel === "missing") nextEvidence.push("Reassess risk/reward when a valid current close, stop and untriggered targets are available.");

  const freshnessLevel: EvidenceLevel = input.freshness === "fresh" ? "strong" : input.freshness === "stale" ? "stale" : input.freshness === "not_applicable" ? "adequate" : "missing";
  const freshnessPoints = input.freshness === "fresh" ? 10 : input.freshness === "not_applicable" ? 10 : 0;
  add({ key: "data_freshness", label: "Data freshness", level: freshnessLevel, points: freshnessPoints, maxPoints: 10,
    detail: input.freshness === "fresh" ? "The market observation is dated and currently within the freshness threshold."
      : input.freshness === "stale" ? "The latest dated market observation is stale; refresh before relying on this assessment."
      : input.freshness === "not_applicable" ? "Market freshness is not applicable to this asset."
      : "A dated, fresh market observation cannot be confirmed." });
  if (input.freshness !== "fresh" && input.freshness !== "not_applicable") nextEvidence.push("Refresh the market-data feed and confirm a current dated exchange daily close.");

  const score = dimensions.reduce((sum, dimension) => sum + dimension.points, 0);
  const criticalGates = bars >= 60 && input.freshness === "fresh" && atrValid && atrPct !== null && atrPct < 10 &&
    trendBasis === "standard" && trendValid && trendSignal !== "Negative" && levelsValid && rrValid && input.bracketStatus === "ready";
  const confidence: EvidenceConfidence = criticalGates && score >= 85 ? "high" : score >= 55 && trendBasis !== "pending" && input.freshness !== "stale" && levelsValid ? "moderate" : "low";
  return {
    score,
    confidence,
    isProbability: false,
    dimensions,
    limitations,
    nextEvidence: [...new Set(nextEvidence)],
    assessedAt: input.assessedAt ?? new Date().toISOString(),
  };
}
