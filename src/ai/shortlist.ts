import type { MarketLoser } from "../data/movers";

type Selection = {
  tickers: string[];
  provider?: "gemini" | "ilmu";
  model?: string;
  reason?: string;
  candidateCount?: number;
  eligibleCount?: number;
};

/**
 * Keep the historical export name and return shape for existing callers.
 * Selection is deterministic: AI providers must not rank or filter losers.
 * The options/fetcher parameters remain temporarily for call-site compatibility
 * and are intentionally ignored.
 */
export async function selectTradedValueShortlist(
  candidates: MarketLoser[],
  _market: "US" | "MY",
  _options: {
    geminiApiKey?: string;
    geminiModel?: string;
    geminiFallbacks?: string;
    ilmuApiKey?: string;
  } = {},
  _fetcher: typeof fetch = fetch,
): Promise<Selection> {
  const eligibleByTicker = new Map<string, MarketLoser>();
  for (const item of candidates) {
    const ticker = item.ticker.trim().toUpperCase();
    if (!ticker ||
      !(item.changePercent < 0) ||
      !Number.isFinite(item.price) ||
      item.price <= 0 ||
      item.volume === null ||
      !Number.isFinite(item.volume) ||
      item.volume <= 0 ||
      item.tradedValue === null ||
      !Number.isFinite(item.tradedValue) ||
      item.tradedValue <= 0
    ) continue;

    const normalized = { ...item, ticker };
    const existing = eligibleByTicker.get(ticker);
    if (!existing || normalized.tradedValue! > existing.tradedValue!) {
      eligibleByTicker.set(ticker, normalized);
    }
  }

  const eligible = [...eligibleByTicker.values()];
  const tickers = eligible
    .sort((a, b) =>
      (b.tradedValue ?? 0) - (a.tradedValue ?? 0) ||
      a.ticker.localeCompare(b.ticker)
    )
    .slice(0, 20)
    .map(item => item.ticker);

  return {
    tickers,
    reason: eligible.length
      ? "Deterministic shortlist sorted eligible declining shares by traded value (close × volume)."
      : "No candidates had complete positive traded-value evidence.",
    candidateCount: candidates.length,
    eligibleCount: eligible.length,
  };
}
