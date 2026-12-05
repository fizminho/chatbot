export type LoserBaselineRejectionReason =
  | "symbol_resolution_failed"
  | "original_session_hard_filter_failed"
  | "original_session_candle_missing"
  | "benchmark_session_misaligned"
  | "yahoo_history_fetch_failed"
  | "retry_exhausted_unclassified"
  | "missing_reason";

export interface LoserBaselineRejectionRow {
  market: "US" | "MY";
  attempts: number;
  last_error: string | null;
}

export interface LoserBaselineRejectionSummary {
  total: number;
  byMarket: Array<{
    market: "US" | "MY";
    reasons: Array<{ reason: LoserBaselineRejectionReason; count: number }>;
  }>;
}

export function classifyLoserBaselineRejection(
  lastError: string | null,
  attempts: number,
): LoserBaselineRejectionReason {
  const message = (lastError ?? "").trim().toLowerCase();
  if (!message) return "missing_reason";
  if (message.includes("bursa yahoo symbol could not be resolved")) return "symbol_resolution_failed";
  if (message.includes("original-session liquidity or trading-status filters did not pass")) return "original_session_hard_filter_failed";
  if (message.includes("yahoo history does not contain the original provider session")) return "original_session_candle_missing";
  if (message.includes("benchmark history is not aligned to the original provider session")) return "benchmark_session_misaligned";
  if (message.includes("yahoo") || message.includes("fetch") || message.includes("network") || message.includes("timeout")) {
    return "yahoo_history_fetch_failed";
  }
  return attempts >= 5 ? "retry_exhausted_unclassified" : "missing_reason";
}

export function summariseLoserBaselineRejections(
  rows: LoserBaselineRejectionRow[],
): LoserBaselineRejectionSummary {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (row.market !== "US" && row.market !== "MY") continue;
    const reason = classifyLoserBaselineRejection(row.last_error, row.attempts);
    const key = row.market + ":" + reason;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const byMarket = (["US", "MY"] as const).map(market => ({
    market,
    reasons: [...counts.entries()]
      .filter(([key]) => key.startsWith(market + ":"))
      .map(([key, count]) => ({ reason: key.slice(market.length + 1) as LoserBaselineRejectionReason, count }))
      .sort((a, b) => a.reason.localeCompare(b.reason)),
  })).filter(group => group.reasons.length > 0);
  return { total: byMarket.reduce((sum, group) => sum + group.reasons.reduce((n, item) => n + item.count, 0), 0), byMarket };
}
