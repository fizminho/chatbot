export type AiOutputValidationMode = "off" | "shadow" | "on";

export interface AiValidationEvidence {
  report: unknown;
  newsContext?: unknown;
  newsDecision?: unknown;
  positionScenarios?: unknown;
}

export interface AiTextValidationResult {
  valid: boolean;
  unsupportedCount: number;
}

const NUMBER_TOKEN = /(?<![A-Za-z0-9_.])[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?%?(?![A-Za-z0-9_.])/g;
const ISO_DATE = /\b(\d{4})-(\d{2})-(\d{2})\b/g;
const TECHNICAL_LABELS = /\b(?:SMA|EMA|RSI|ATR|ADX|MACD)\s*\(?\d+(?:\s*,\s*\d+)*\)?/gi;

function normalizedNumber(value: number): string {
  return Object.is(value, -0) ? "0" : Number(value.toPrecision(12)).toString();
}

function collectEvidence(value: unknown, allowed: Set<string>, visited: Set<object>): void {
  if (typeof value === "number" && Number.isFinite(value)) {
    for (let digits = 0; digits <= 4; digits++) {
      allowed.add(normalizedNumber(Number(value.toFixed(digits))));
    }
    return;
  }
  if (typeof value === "string") {
    for (const match of value.matchAll(ISO_DATE)) {
      allowed.add(normalizedNumber(Number(match[1])));
      allowed.add(normalizedNumber(Number(match[2])));
      allowed.add(normalizedNumber(Number(match[3])));
    }
    return;
  }
  if (!value || typeof value !== "object" || visited.has(value)) return;
  visited.add(value);
  if (Array.isArray(value)) {
    for (const item of value) collectEvidence(item, allowed, visited);
    return;
  }
  for (const item of Object.values(value as Record<string, unknown>)) collectEvidence(item, allowed, visited);
}

/** Checks numeric tokens against deterministic report and evidence values only. */
export function validateAiText(text: string, evidence: AiValidationEvidence): AiTextValidationResult {
  if (typeof text !== "string" || !text.trim()) return { valid: false, unsupportedCount: 1 };
  const allowed = new Set<string>();
  const visited = new Set<object>();
  collectEvidence(evidence.report, allowed, visited);
  collectEvidence(evidence.newsContext, allowed, visited);
  collectEvidence(evidence.newsDecision, allowed, visited);
  collectEvidence(evidence.positionScenarios, allowed, visited);

  const scanText = text
    .replace(/[−–]/g, "-")
    .replace(/\\b\\d{1,8}\\.[A-Z]{1,5}\\b/g, " ")
    .replace(TECHNICAL_LABELS, " ")
    .replace(/\bTP[12]\b|\bSL\b/gi, " ");
  const tokens = scanText.match(NUMBER_TOKEN) ?? [];
  let unsupportedCount = 0;
  for (const token of tokens) {
    const parsed = Number(token.replace(/,/g, "").replace(/%$/, ""));
    if (!Number.isFinite(parsed) || !allowed.has(normalizedNumber(parsed))) unsupportedCount++;
  }
  return { valid: unsupportedCount === 0, unsupportedCount };
}
