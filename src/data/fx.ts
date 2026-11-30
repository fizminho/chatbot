import type { KVNamespace } from "../types";
import { getYahooDailyData, yahooCandleDate } from "./yahoo";

export interface UsdMyrRate {
  symbol: "MYR=X";
  rate: number;
  asOf: string;
  source: "yahoo" | "cache";
  fetchedAt: string;
}

/** USD/MYR is quoted as MYR per 1 USD. Kept display-only and cached for one hour. */
export async function getUsdMyrRate(
  cache?: KVNamespace,
  fetcher: typeof fetch = fetch,
): Promise<UsdMyrRate> {
  const data = await getYahooDailyData("MYR=X", cache, fetcher, 3600);
  const latest = data.candles[data.candles.length - 1];
  if (data.currency !== "MYR" || !latest || !Number.isFinite(latest.close) || latest.close <= 0 || latest.close > 100) {
    throw new Error("Yahoo Finance returned an invalid USD/MYR rate.");
  }
  return {
    symbol: "MYR=X",
    rate: latest.close,
    asOf: yahooCandleDate(latest.timestamp, data.exchangeTimezone),
    source: data.source,
    fetchedAt: data.fetchedAt,
  };
}
