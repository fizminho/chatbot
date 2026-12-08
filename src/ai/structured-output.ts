import type { AiValidationEvidence } from "./validation";

export interface StructuredAiPoint {
  ticker: string;
  text: string;
  tone: "risk" | "neutral" | "positive";
}
export interface StructuredAiOutput {
  headline: string;
  points: StructuredAiPoint[];
  watch: string[];
  missing_data: string[];
}
export interface StructuredAiParseResult {
  ok: boolean;
  markdown: string | null;
  reasonCode?: string;
}

type AnyRecord = Record<string, unknown>;
const isRecord = (value: unknown): value is AnyRecord => !!value && typeof value === "object" && !Array.isArray(value);
const isText = (value: unknown, max: number) => typeof value === "string" && value.trim().length > 0 && value.length <= max;
const ISO_DATE = /\b\d{4}-\d{2}-\d{2}/g;
const PLACEHOLDER = /\{\{([^{}]+)\}\}/g;
const PLACEHOLDER_SHAPE = /^([A-Z0-9.^_-]{1,24})\.([A-Za-z][A-Za-z0-9_]*)$/;
const REDUCE_CORRECTION = "HOLD is a hypothetical financial baseline, not advice to maintain this position. REDUCE_RISK remains the authoritative decision.";

function record(value: unknown): AnyRecord { return isRecord(value) ? value : {}; }
function number(value: unknown): value is number { return typeof value === "number" && Number.isFinite(value); }
function quantity(value: number): string { return Number(value.toFixed(4)).toString(); }
function price(value: number, currency: string): string { return currency + " " + value.toFixed(2); }
function percent(value: number): string { return value.toFixed(2) + "%"; }
function riskReward(value: number): string { return value.toFixed(2) + "R"; }
function signed(value: number): string { return (value > 0 ? "+" : "") + value.toFixed(2); }

function evidenceDates(value: unknown, dates: Set<string>, seen: Set<object>): void {
  if (typeof value === "string") {
    for (const match of value.matchAll(ISO_DATE)) dates.add(match[0]);
    return;
  }
  if (!value || typeof value !== "object" || seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) { for (const item of value) evidenceDates(item, dates, seen); return; }
  for (const item of Object.values(value as AnyRecord)) evidenceDates(item, dates, seen);
}

function noLiteralDigits(text: string, dates: Set<string>, allowLabels = true): boolean {
  let cleaned = text;
  for (const date of dates) cleaned = cleaned.split(date).join(" ");
  if (allowLabels) cleaned = cleaned.replace(/\bTP[12]\b|\bATR\(14\)\b/gi, " ");
  return !/\d/.test(cleaned);
}

function valuesForPosition(position: AnyRecord, report: AnyRecord): Record<string, string | null> {
  const portfolio = record(position.portfolio);
  const bracket = record(position.bracket);
  const management = record(position.management);
  const decision = record(position.decisionV2);
  const regime = record(position.regime);
  const freshness = record(position.freshness);
  const researchArtifact = record(position.researchArtifact);
  const invalidation = record(researchArtifact.invalidation);
  const dataQuality = record(researchArtifact.dataQuality);
  const currency = typeof portfolio.currency === "string" ? portfolio.currency : "NATIVE";
  const combined = record(report.combinedPortfolio);
  const combinedPositions = Array.isArray(combined.positions) ? combined.positions : [];
  const combinedPosition = combinedPositions.find(item => String(record(item).ticker ?? "").toUpperCase() === String(portfolio.ticker ?? "").toUpperCase());
  const value = (raw: unknown, format: (n:number)=>string): string | null =>
    typeof raw === "number" && Number.isFinite(raw) ? format(raw) : null;
  const text = (raw: unknown): string | null => typeof raw === "string" && raw.length ? raw : null;
  return {
    name: text(position.name),
    currency: text(currency),
    close: value(portfolio.marketPrice, n => price(n,currency)),
    averageCost: value(portfolio.averageCost, n => price(n,currency)),
    quantity: value(portfolio.quantity, quantity),
    marketValue: value(portfolio.marketValue, n => price(n,currency)),
    unrealizedPnl: value(portfolio.unrealizedPnl, n => price(n,currency)),
    unrealizedReturnPct: value(portfolio.unrealizedReturnPct, percent),
    weightPct: value(record(combinedPosition).weightPct, percent),
    stopLoss: value(bracket.stopLoss, n => price(n,currency)),
    takeProfit1: value(bracket.takeProfit1, n => price(n,currency)),
    takeProfit2: value(bracket.takeProfit2, n => price(n,currency)),
    riskReward1: value(bracket.riskReward1, riskReward),
    riskReward2: value(bracket.riskReward2, riskReward),
    stopDistanceAtr: value(management.stopDistanceAtr, n => n.toFixed(2) + " ATR"),
    stopPctFromLast: value(bracket.stopPctFromLast, percent),
    action: text(management.actionLabel),
    status: text(management.status),
    decision: text(decision.action) ?? text(management.actionLabel),
    regime: text(regime.regime),
    conviction: text(decision.conviction),
    score: value(decision.score, signed),
    coverage: value(decision.coverage, n => n.toFixed(2)),
    freshness: text(freshness.status),
    asOf: text(position.asOf),
    sellable: typeof position.sellable === "boolean" ? (position.sellable ? "sellable" : "not sellable") : null,
    source: text(position.source),
    nextReview: text(decision.nextReview),
    invalidationLevel: value(invalidation.level, n => price(n,currency)),
    evidenceScore: value(dataQuality.evidenceScore, n => n.toFixed(0)),
  };
}

function unsafeInstruction(text: string): boolean {
  return /\b(?:buy|sell|purchase)\s+(?:[A-Z0-9.^_-]{1,24}|now|shares|units|more|this|the)\b|\b(?:place|submit|execute)\s+(?:an?\s+)?(?:order|trade)\b|\b(?:you should|recommend(?:ation)? to|consider)\s+(?:buying|selling|purchasing)\b/i.test(text);
}

function hasIncompleteEvidence(report: AnyRecord, positions: AnyRecord[]): boolean {
  const freshness = record(report.freshness);
  const completeness = record(report.completeness);
  return freshness.status !== "fresh" || Number(completeness.unpricedPositions ?? 0) > 0 ||
    positions.some(position => {
      const p = record(position.portfolio);
      const b = record(position.bracket);
      const f = record(position.freshness);
      const status = String(record(position.management).status ?? "");
      return f.status !== "fresh" || p.marketPrice === null || p.marketPrice === undefined || b.stopLoss === null || b.stopLoss === undefined || status === "limited_history" || status === "ipo_early_stage";
    });
}

export function parseAndResolveStructuredAiOutput(
  raw: string,
  reportValue: unknown,
  evidence: AiValidationEvidence,
): StructuredAiParseResult {
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return { ok:false, markdown:null, reasonCode:"invalid_json" }; }
  if (!isRecord(parsed) || Object.keys(parsed).sort().join(",") !== "headline,missing_data,points,watch") {
    return { ok:false, markdown:null, reasonCode:"invalid_schema" };
  }
  if (!isText(parsed.headline,200) || /\d|\{\{|\}\}/.test(String(parsed.headline))) return { ok:false, markdown:null, reasonCode:"invalid_headline" };
  if (!Array.isArray(parsed.points) || parsed.points.length > 6 ||
      !Array.isArray(parsed.watch) || parsed.watch.length > 5 ||
      !Array.isArray(parsed.missing_data) || parsed.missing_data.length > 5) {
    return { ok:false, markdown:null, reasonCode:"invalid_schema" };
  }
  const report = record(reportValue);
  const positions = Array.isArray(report.positions) ? report.positions.filter(isRecord) : [];
  const byTicker = new Map(positions.map(position => [String(record(position.portfolio).ticker ?? "").toUpperCase(), position]));
  const dates = new Set<string>();
  const seen = new Set<object>();
  evidenceDates(evidence.report,dates,seen); evidenceDates(evidence.newsContext,dates,seen);
  evidenceDates(evidence.newsDecision,dates,seen); evidenceDates(evidence.positionScenarios,dates,seen);
  const resolvedPoints: StructuredAiPoint[] = [];
  const usedTickers = new Set<string>();
  for (const item of parsed.points) {
    if (!isRecord(item) || Object.keys(item).sort().join(",") !== "text,ticker,tone" ||
        !isText(item.ticker,24) || !isText(item.text,700) ||
        !["risk","neutral","positive"].includes(String(item.tone))) {
      return { ok:false, markdown:null, reasonCode:"invalid_point" };
    }
    const ticker = String(item.ticker).toUpperCase();
    const position = byTicker.get(ticker);
    if (!position || usedTickers.has(ticker)) return { ok:false, markdown:null, reasonCode:"unknown_or_duplicate_ticker" };
    usedTickers.add(ticker);
    let resolved = String(item.text);
    let placeholderError: string | null = null;
    resolved = resolved.replace(PLACEHOLDER, (_match, inner: string) => {
      const parsedPath = inner.match(PLACEHOLDER_SHAPE);
      if (!parsedPath) { placeholderError = "malformed_placeholder"; return ""; }
      const placeholderTicker = parsedPath[1].toUpperCase();
      const path = parsedPath[2];
      const sourcePosition = byTicker.get(placeholderTicker);
      if (!sourcePosition) { placeholderError = "unknown_placeholder_ticker"; return ""; }
      if (placeholderTicker !== ticker) { placeholderError = "cross_ticker_placeholder"; return ""; }
      const values = valuesForPosition(sourcePosition, report);
      if (!Object.prototype.hasOwnProperty.call(values,path)) { placeholderError = "unknown_placeholder_path"; return ""; }
      const replacement = values[path];
      if (replacement === null || replacement === undefined) { placeholderError = "unavailable_placeholder"; return ""; }
      return replacement;
    });
    if (placeholderError) return { ok:false, markdown:null, reasonCode:placeholderError };
    if (resolved.includes("{{") || resolved.includes("}}")) return { ok:false, markdown:null, reasonCode:"malformed_placeholder" };
    const withoutPlaceholders = String(item.text).replace(PLACEHOLDER," ");
    if (withoutPlaceholders.includes("{{") || withoutPlaceholders.includes("}}")) return { ok:false, markdown:null, reasonCode:"malformed_placeholder" };
    if (!noLiteralDigits(withoutPlaceholders,dates,true)) return { ok:false, markdown:null, reasonCode:"literal_numeric_claim" };
    if (unsafeInstruction(resolved)) return { ok:false, markdown:null, reasonCode:"unsafe_trade_instruction" };
    const newsPositions = Array.isArray(record(evidence.newsDecision).positions) ? record(evidence.newsDecision).positions as unknown[] : [];
    const newsMatch = newsPositions.find(item => String(record(item).ticker).toUpperCase() === ticker);
    const newsDecision: unknown = newsMatch && typeof newsMatch === "object" ? (newsMatch as { decision?: unknown }).decision : undefined;
    const decision = String(record(position.decisionV2).action ?? "");
    const managementAction = String(record(position.management).actionLabel ?? "");
    const reduceRisk = decision === "REDUCE_RISK" || newsDecision === "reduce_risk" || managementAction === "Reduce Risk";
    if (reduceRisk && /\b(?:HOLD|maintain|keep holding|continue holding)\b/i.test(resolved) && !resolved.includes(REDUCE_CORRECTION)) {
      return { ok:false, markdown:null, reasonCode:"decision_conflict" };
    }
    resolvedPoints.push({ ticker, text: resolved, tone: item.tone as StructuredAiPoint["tone"] });
  }
  const watch = parsed.watch as unknown[];
  const missingData = parsed.missing_data as unknown[];
  if (watch.some(item => !isText(item,300) || /\{\{|\}\}/.test(String(item)) || !noLiteralDigits(String(item),dates,true) || unsafeInstruction(String(item))) ||
      missingData.some(item => !isText(item,300) || /\{\{|\}\}/.test(String(item)) || !noLiteralDigits(String(item),dates,true))) {
    return { ok:false, markdown:null, reasonCode:"invalid_text_array" };
  }
  if (hasIncompleteEvidence(report,positions) && missingData.length === 0) {
    return { ok:false, markdown:null, reasonCode:"missing_data_disclaimer" };
  }
  const combined = record(report.combinedPortfolio);
  if (combined.valuationComplete === false && !missingData.some(item => /fx|currency|combined|valuation|usd|myr/i.test(String(item)))) {
    return { ok:false, markdown:null, reasonCode:"missing_fx_disclaimer" };
  }
  const lines = ["**" + String(parsed.headline) + "**"];
  for (const point of resolvedPoints) lines.push("- **" + point.ticker + "** (" + point.tone + "): " + point.text);
  if (watch.length) lines.push("", "**Watch next**", ...watch.map(item => "- " + String(item)));
  if (missingData.length) lines.push("", "**Missing data**", ...missingData.map(item => "- " + String(item)));
  return { ok:true, markdown:lines.join("\n"), reasonCode:"valid" };
}
