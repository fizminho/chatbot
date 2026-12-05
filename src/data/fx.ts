import type { KVNamespace } from "../types";
import { getYahooDailyData, persistYahooDailyDataForEvaluation, yahooCandleDate } from "./yahoo";
import { isFxRateFresh } from "../calc/fx";

export interface UsdMyrRate {
  symbol: "MYR=X";
  rate: number;
  asOf: string;
  source: "yahoo" | "cache";
  fetchedAt: string;
}

/** USD/MYR is quoted as MYR per 1 USD. The current quote is cached for one hour; the same fetched daily history is retained in KV for up to one year for historical MYR risk calculations. It never mutates wallet balances. */
export async function getUsdMyrRate(
  cache?: KVNamespace,
  fetcher: typeof fetch = fetch,
): Promise<UsdMyrRate> {
  const data = await getYahooDailyData("MYR=X", cache, fetcher, 3600);
  const latest = data.candles[data.candles.length - 1];
  if (data.currency !== "MYR" || !latest || !Number.isFinite(latest.close) || latest.close <= 0 || latest.close > 100) {
    throw new Error("Yahoo Finance returned an invalid USD/MYR rate.");
  }
  const asOf = yahooCandleDate(latest.timestamp, data.exchangeTimezone);
  if (!isFxRateFresh(asOf, new Date(), 3, data.exchangeTimezone ?? "UTC")) throw new Error("Yahoo USD/MYR daily close is stale.");
  // Retain a refreshed series once; avoid rewriting the one-year KV copy on every report.
  const retainedHistory = cache ? await cache.get("market:yahoo:evaluation:v1:MYR=X") : null;
  if (data.source === "yahoo" || !retainedHistory) await persistYahooDailyDataForEvaluation(data, cache);
  return {
    symbol: "MYR=X",
    rate: latest.close,
    asOf,
    source: data.source,
    fetchedAt: data.fetchedAt,
  };
}
